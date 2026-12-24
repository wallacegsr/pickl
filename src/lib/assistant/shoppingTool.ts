import { db } from "@/db";
import type { ApiPrincipal } from "@/lib/apiTokens";
import { apiPlanContext } from "@/lib/api/v1";
import { logAuditEntry } from "@/lib/audit";
import { householdToday } from "@/lib/householdTime";
import { suspensionError } from "@/lib/households";
import { addExtra, listExtras, MAX_EXTRA_LENGTH, weekKey } from "@/lib/shoppingExtras";
import type { ToolResult } from "@/lib/assistant/tools";

/**
 * add_to_shopping_list: the one assistant tool that changes something
 * directly, rather than leaving a suggestion for a person to accept.
 *
 * Why it may when suggest_meals may not:
 *  - it only adds. Nothing on the list is removed, ticked or reworded, and
 *    the plan is untouched — the plan stays suggest-only;
 *  - the harm of a wrong add is one stray line on a checklist, visible to
 *    everyone the next time they open the list, and gone with one tap (✕);
 *  - it is what "we're out of milk" needs. A suggestion someone has to go and
 *    accept before milk is on the list is milk nobody buys.
 *
 * The same rules a person has: adding to a list needs only that you can see
 * it (src/app/api/shopping-list/changes), a suspended household is frozen, and
 * the household's API access switch is checked on every call by
 * authenticateApiToken before any tool runs. Recorded in the audit log as the
 * token's owner, with the token named in `notes`, as suggestions are.
 */

export const MAX_ITEMS_PER_CALL = 20;

export const ADD_TO_SHOPPING_LIST_TOOL = {
  name: "add_to_shopping_list",
  title: "Add to the shopping list",
  description:
    "Add things to buy to this week's shopping list in Pickl, e.g. when someone says \"we're out of " +
    'milk" or "put bin bags on the list". This changes the list straight away; it does not change ' +
    "the meal plan. Anything already on the list and not yet bought is skipped.",
  inputSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        minItems: 1,
        maxItems: MAX_ITEMS_PER_CALL,
        items: { type: "string", maxLength: MAX_EXTRA_LENGTH },
        description: 'What to add, one thing each, e.g. ["milk", "2 lemons", "bin bags"].',
      },
      // `calendar`, as the other four tools call it, so a model that has
      // learned one tool's argument gets this one right too.
      calendar: {
        type: "string",
        enum: ["household", "personal"],
        description: 'Whose list: "household" (the shared family list, the default) or "personal" (your own).',
      },
    },
    required: ["items"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
} as const;

const fail = (text: string): ToolResult => ({ text, isError: true });

/** addExtra said no partway through; thrown to roll the transaction back. */
class Refused extends Error {}

/** "milk", "milk and eggs", "milk, eggs and bread". */
function spoken(list: string[]): string {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`;
}

const sameText = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

export function addToShoppingList(principal: ApiPrincipal, input: Record<string, unknown>): ToolResult {
  // Forgiving, for small models: one string is taken as a comma-separated list.
  const raw = typeof input.items === "string" ? input.items.split(/[,\n]/) : input.items;
  if (!Array.isArray(raw)) return fail('Give "items": a list of things to buy, like ["milk", "eggs"].');
  const items = raw
    .map((i) => (typeof i === "string" ? i.replace(/\s+/g, " ").trim() : ""))
    .filter(Boolean);
  if (items.length === 0) return fail('Give "items": a list of things to buy, like ["milk", "eggs"].');
  if (items.length > MAX_ITEMS_PER_CALL) return fail(`At most ${MAX_ITEMS_PER_CALL} items at a time.`);
  const tooLong = items.find((i) => i.length > MAX_EXTRA_LENGTH);
  if (tooLong) return fail(`"${tooLong.slice(0, 40)}…" is too long. Keep each item under ${MAX_EXTRA_LENGTH} characters.`);

  const planText = (typeof input.calendar === "string" ? input.calendar : "household").trim().toLowerCase();
  const scope =
    planText === "household" || planText === "shared" || planText === ""
      ? "shared"
      : planText === "private" || planText === "personal" || planText === "mine"
        ? "private"
        : null;
  if (!scope) return fail('calendar must be "household" or "personal".');

  const resolved = apiPlanContext(principal, scope, "read");
  if (!resolved.ok) {
    return fail(
      scope === "shared" ? "This account can't see the household's list. Try calendar \"personal\"." : resolved.error
    );
  }
  const context = resolved.context;
  const suspended = suspensionError(context.householdId);
  if (suspended) return fail(suspended.error);

  const today = householdToday(context.householdId);
  // Already on the list and not yet bought: saying "we need milk" twice should
  // not put milk on twice. A ticked one was bought — this is a new need.
  const waiting = new Set(listExtras(context, today).filter((x) => !x.onHand).map((x) => sameText(x.text)));
  const toAdd: string[] = [];
  const skipped: string[] = [];
  const asked = new Set<string>();
  for (const item of items) {
    const key = sameText(item);
    // The same thing twice in one request is just said twice.
    if (asked.has(key)) continue;
    asked.add(key);
    if (waiting.has(key)) skipped.push(item);
    else toAdd.push(item);
  }

  const which = scope === "shared" ? "the household" : "your private";
  if (toAdd.length === 0) {
    const what = spoken(skipped);
    return {
      text: `${what[0]!.toUpperCase()}${what.slice(1)} ${skipped.length === 1 ? "is" : "are"} already on ${which} shopping list.`,
    };
  }

  // All or nothing: if the week's list is full partway through, the model is
  // told so and nothing half-done is left for it to reason about.
  try {
    db.transaction(() => {
      for (const text of toAdd) {
        const result = addExtra(context, today, text, principal.user.id);
        if (!result.ok) throw new Refused(result.error);
      }
    });
  } catch (err) {
    if (err instanceof Refused) return fail(`Nothing was added: ${err.message}`);
    throw err;
  }

  logAuditEntry({
    userId: principal.user.id,
    action: "shopping_assistant_add",
    scope,
    targetUserId: scope === "private" ? context.userId : null,
    notes: `${toAdd.length} item${toAdd.length === 1 ? "" : "s"} via API token "${principal.token.name}": ${toAdd
      .join(", ")
      .slice(0, 300)}`,
  });

  return {
    text: [
      `Added ${spoken(toAdd)} to ${which} shopping list for the week of ${weekKey(today)}.`,
      skipped.length ? `Already on it: ${spoken(skipped)}.` : null,
      `Anyone can remove ${toAdd.length === 1 ? "it" : "them"} in Pickl with one tap.`,
    ]
      .filter(Boolean)
      .join(" "),
  };
}
