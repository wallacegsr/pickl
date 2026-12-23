import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { planEntries, planTemplates, recipes, type MealType, type PlanTemplate } from "@/db/schema";
import type { AuditAction } from "@/lib/audit";
import { logAuditEntry } from "@/lib/audit";
import { getWeekDays } from "@/lib/dates";
import {
  getSlotEntries,
  getWeekPlan,
  isNoteEntry,
  ownerKey,
  setPlanEntry,
} from "@/lib/plan";
import { resolvePlanContext, type PlanContext } from "@/lib/planContext";
import { householdScope, type SessionUser } from "@/lib/permissions";
import {
  describeFill,
  itemsFromWeek,
  MAX_TEMPLATES,
  parseTemplateItems,
  planFill,
  shiftDate,
  type FillPlan,
  type TemplateItem,
} from "@/lib/planSlots";
import { ensureRecurringThrough } from "@/lib/recurring";

/**
 * Moving a meal, copying last week, and saved weeks ("templates").
 *
 * All three are made of ordinary slot writes through setPlanEntry, so the
 * audit log, the calendar push and the shopping list see them exactly as
 * they would the same edits made by hand. None of them is a standing rule:
 * copying or applying a week writes meals once and is done — repeating meals
 * are what keeps coming back.
 *
 * Every function takes a PlanContext that the route has already resolved and
 * authorised (resolvePlanContext), so nothing here decides who may do what.
 */

export type WeekOpResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: string };

const MEAL_WORD: Record<MealType, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };

/* ---------------------------------------------------------------- move -- */

/**
 * Moves one planned recipe, or a slot's note, to another slot of the same
 * calendar.
 *
 * Where it lands:
 *  - A recipe joins the end of whatever recipes the target already holds;
 *    if it is already there, it stays where it is and only leaves the source.
 *  - A recipe moved onto a note REPLACES the note. A note is a placeholder
 *    ("Leftovers") and dragging a real meal onto it is a clear statement that
 *    the plan changed; losing the words costs nothing and shows at once.
 *  - A note moved onto a noted slot replaces that note, which is the same
 *    gesture as retyping it.
 *  - A note moved onto a slot holding recipes is REFUSED. Taking those
 *    recipes off the plan as the side effect of a drag would also drop their
 *    shopping-list ticks and calendar events, and is easy not to notice;
 *    clearing a slot should be something a person does on purpose.
 *
 * The moved meal is a new row in its new slot, so a repeating meal moved by
 * hand stops belonging to its rule, like any other hand edit (see
 * src/lib/recurring.ts): editing the rule later will not pull it back.
 */
export function moveEntry(input: {
  context: PlanContext;
  today: string;
  entryId: string;
  toDate: string;
  toMealType: MealType;
  actingUserId: string;
}): WeekOpResult<{ moved: boolean; label: string }> {
  const { householdId, scope, userId } = input.context;
  const entry = db
    .select()
    .from(planEntries)
    .where(
      and(
        eq(planEntries.id, input.entryId),
        eq(planEntries.householdId, householdId),
        eq(planEntries.scope, scope),
        eq(planEntries.userId, ownerKey(scope, userId))
      )
    )
    .get();
  const note = entry && isNoteEntry(entry) ? entry.note! : null;
  if (!entry || (!entry.recipeId && !note)) {
    return { ok: false, status: 404, error: "That meal isn't on this plan any more. Reload to see the latest." };
  }
  if (entry.date < input.today || input.toDate < input.today) {
    return { ok: false, status: 409, error: "Days that have passed can't be changed, so meals can't move to or from them." };
  }

  const fromMeal = entry.mealType as MealType;
  const recipeName = entry.recipeId
    ? (db.select({ name: recipes.name }).from(recipes).where(eq(recipes.id, entry.recipeId)).get()?.name ?? "That meal")
    : null;
  const label = note ?? recipeName ?? "That meal";
  if (entry.date === input.toDate && fromMeal === input.toMealType) {
    return { ok: true, moved: false, label };
  }

  // A later week may not have its repeating meals yet, and the slot has to be
  // read with them in it: the meal joins Pizza Friday rather than taking its place.
  ensureRecurringThrough(householdId, input.toDate);
  const target = getSlotEntries(householdId, input.toDate, scope, userId, input.toMealType);
  const targetRecipeIds = target.filter((e) => e.recipeId).map((e) => e.recipeId!);
  if (note && targetRecipeIds.length > 0) {
    return {
      ok: false,
      status: 409,
      error: `That ${MEAL_WORD[input.toMealType]} already has meals planned. Clear it first, then move the note.`,
    };
  }
  const source = getSlotEntries(householdId, entry.date, scope, userId, fromMeal);
  const sourceRemaining = source
    .filter((e) => e.recipeId && e.id !== entry.id)
    .map((e) => e.recipeId!);

  const base = {
    householdId,
    today: input.today,
    scope,
    userId,
    actingUserId: input.actingUserId,
    action: "plan_move" as const,
  };

  db.transaction(() => {
    // Target first: if anything about it throws, the meal is still where it was.
    if (note) {
      setPlanEntry({
        ...base,
        date: input.toDate,
        mealType: input.toMealType,
        recipeIds: [],
        note,
        notes: `Moved from ${entry.date} ${MEAL_WORD[fromMeal]}`,
      });
    } else {
      const recipeId = entry.recipeId!;
      // Onto a noted slot the recipe replaces the note: `targetRecipeIds` is
      // empty there, and a recipe write clears a note.
      const recipeIds = targetRecipeIds.includes(recipeId)
        ? targetRecipeIds
        : [...targetRecipeIds, recipeId];
      setPlanEntry({
        ...base,
        date: input.toDate,
        mealType: input.toMealType,
        recipeIds,
        notes: `Moved from ${entry.date} ${MEAL_WORD[fromMeal]}`,
      });
    }
    // The rest of the source slot stays as it was, in its order.
    setPlanEntry({
      ...base,
      date: entry.date,
      mealType: fromMeal,
      recipeIds: sourceRemaining,
      notes: `Moved to ${input.toDate} ${MEAL_WORD[input.toMealType]}`,
    });
  });

  return { ok: true, moved: true, label };
}

/* ---------------------------------------------------------- week fills -- */

/**
 * Recipe ids from `ids` that may still be planned in this calendar: they
 * exist in the household, and a private recipe only on its owner's own plan.
 * The same rule as the recipe pool (getRecipePool), asked of a known list.
 */
function usableRecipeIds(context: PlanContext, ids: string[]): Set<string> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Set();
  const rows = db
    .select({ id: recipes.id, visibility: recipes.visibility, ownerUserId: recipes.ownerUserId })
    .from(recipes)
    .where(and(eq(recipes.householdId, context.householdId), inArray(recipes.id, unique)))
    .all();
  return new Set(
    rows
      .filter(
        (r) =>
          r.visibility === "shared" ||
          (context.scope === "private" && r.visibility === "private" && r.ownerUserId === context.userId)
      )
      .map((r) => r.id)
  );
}

export interface FillResult {
  placed: number;
  occupied: number;
  past: number;
  unavailable: number;
  message: string;
}

/**
 * Writes template items into the empty slots of the week containing
 * `weekOf`, today onwards. Shared by copy-week and applying a saved week.
 */
function fillWeek(input: {
  context: PlanContext;
  today: string;
  weekOf: string;
  items: TemplateItem[];
  actingUserId: string;
  action: AuditAction;
  notes: string;
}): FillResult {
  const { householdId, scope, userId } = input.context;
  const weekDays = getWeekDays(input.weekOf);
  // Repeating meals are written first, so a week filled ahead of the hourly
  // pass still keeps Pizza Friday: the rule takes its slot, and the fill sees
  // that slot as taken.
  ensureRecurringThrough(householdId, weekDays[6]!.date);

  const usable = usableRecipeIds(input.context, input.items.flatMap((i) => i.recipeIds));
  const plan: FillPlan = planFill(
    input.items,
    weekDays,
    input.today,
    (date, mealType) => getSlotEntries(householdId, date, scope, userId, mealType).length > 0,
    (id) => usable.has(id)
  );

  db.transaction(() => {
    for (const write of plan.writes) {
      setPlanEntry({
        householdId,
        today: input.today,
        date: write.date,
        scope,
        userId,
        mealType: write.mealType,
        recipeIds: write.recipeIds,
        note: write.note,
        actingUserId: input.actingUserId,
        action: input.action,
        notes: input.notes,
      });
    }
  });

  const placed = plan.writes.length;
  return {
    placed,
    occupied: plan.occupied,
    past: plan.past,
    unavailable: plan.unavailable,
    message: describeFill(plan, placed),
  };
}

/** Copies the week before `weekOf`'s week into its empty slots, today onwards. */
export function copyPreviousWeek(input: {
  context: PlanContext;
  today: string;
  weekOf: string;
  actingUserId: string;
}): FillResult {
  const { householdId, scope, userId } = input.context;
  const sunday = getWeekDays(input.weekOf)[0]!.date;
  const previous = getWeekPlan(householdId, shiftDate(sunday, -7), scope, userId);
  return fillWeek({
    ...input,
    items: itemsFromWeek(previous),
    action: "plan_copy_week",
    notes: `Copied from the week of ${previous[0]!.date}`,
  });
}

/* ----------------------------------------------------------- templates -- */

export interface TemplateView {
  id: string;
  name: string;
  /** Slots it fills: one per planned breakfast, lunch or dinner. */
  mealCount: number;
  createdAt: string;
  updatedAt: string;
}

function viewTemplate(t: PlanTemplate): TemplateView {
  return {
    id: t.id,
    name: t.name,
    mealCount: parseTemplateItems(t.items).length,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

function calendarTemplates(context: PlanContext): PlanTemplate[] {
  return db
    .select()
    .from(planTemplates)
    .where(
      and(
        eq(planTemplates.householdId, context.householdId),
        eq(planTemplates.scope, context.scope),
        eq(planTemplates.userId, ownerKey(context.scope, context.userId))
      )
    )
    .orderBy(asc(planTemplates.name))
    .all();
}

export function listTemplates(context: PlanContext): TemplateView[] {
  return calendarTemplates(context).map(viewTemplate);
}

/**
 * A template by id, within this household. The caller still checks it may
 * see (or change) the template's calendar, from its scope and userId.
 */
export function getTemplate(householdId: string, id: string): PlanTemplate | undefined {
  return db
    .select()
    .from(planTemplates)
    .where(and(eq(planTemplates.id, id), eq(planTemplates.householdId, householdId)))
    .get();
}

/**
 * Saves the week containing `weekOf` under `name`. Saving again under a name
 * this calendar already uses (ignoring case) updates that template instead
 * of making a second "School week" — re-saving is how a template is edited.
 */
export function saveTemplate(input: {
  context: PlanContext;
  name: string;
  weekOf: string;
  actingUserId: string;
}): WeekOpResult<{ template: TemplateView; replaced: boolean }> {
  const { householdId, scope, userId } = input.context;
  const name = input.name.replace(/\s+/g, " ").trim();
  const items = itemsFromWeek(getWeekPlan(householdId, input.weekOf, scope, userId));
  if (items.length === 0) {
    return { ok: false, status: 400, error: "Nothing is planned that week, so there's nothing to save." };
  }

  const existing = calendarTemplates(input.context);
  const same = existing.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (!same && existing.length >= MAX_TEMPLATES) {
    return {
      ok: false,
      status: 409,
      error: `You can keep up to ${MAX_TEMPLATES} saved weeks. Delete one you no longer use first.`,
    };
  }

  const now = new Date();
  let id: string;
  if (same) {
    id = same.id;
    db.update(planTemplates)
      .set({ name, items: JSON.stringify(items), updatedAt: now })
      .where(eq(planTemplates.id, same.id))
      .run();
  } else {
    id = randomUUID();
    db.insert(planTemplates)
      .values({
        id,
        householdId,
        scope,
        userId: ownerKey(scope, userId),
        name,
        items: JSON.stringify(items),
        createdByUserId: input.actingUserId,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }

  logAuditEntry({
    userId: input.actingUserId,
    action: "plan_template_create",
    scope,
    targetUserId: scope === "private" ? userId : null,
    date: getWeekDays(input.weekOf)[0]!.date,
    notes: `${same ? "Updated" : "Saved"} "${name}" (${items.length} meal${items.length === 1 ? "" : "s"})`,
  });

  return { ok: true, template: viewTemplate(getTemplate(householdId, id)!), replaced: Boolean(same) };
}

/**
 * A template the session may see — and, for "write", change — with the
 * calendar it belongs to. The template's own scope and owner decide which
 * calendar that is; nothing in the request can point it elsewhere. One that
 * does not exist and one the session may not see are the same 404.
 */
export function resolveTemplateAccess(
  user: SessionUser,
  id: string,
  mode: "read" | "write"
): WeekOpResult<{ template: PlanTemplate; context: PlanContext }> {
  const notFound = { ok: false as const, status: 404, error: "Saved week not found." };
  const householdId = householdScope(user);
  const template = householdId ? getTemplate(householdId, id) : undefined;
  if (!template) return notFound;
  const owner = template.scope === "private" ? template.userId : null;
  const read = resolvePlanContext(user, template.scope, owner, "read");
  if (!read.ok) return notFound;
  if (mode === "read") return { ok: true, template, context: read.context };
  const write = resolvePlanContext(user, template.scope, owner, "write");
  if (!write.ok) return write;
  return { ok: true, template, context: write.context };
}

export function deleteTemplate(template: PlanTemplate, actingUserId: string): void {
  db.delete(planTemplates).where(eq(planTemplates.id, template.id)).run();
  logAuditEntry({
    userId: actingUserId,
    action: "plan_template_delete",
    scope: template.scope as PlanContext["scope"],
    targetUserId: template.scope === "private" ? template.userId : null,
    notes: `Deleted "${template.name}"`,
  });
}

/**
 * Lays a saved week onto the week containing `weekOf`: empty slots only,
 * today onwards, skipping recipes that are gone or not visible in this
 * calendar. Each slot it fills is audited by setPlanEntry as
 * plan_template_apply with the template's name, so the log says where a meal
 * came from; applying one that places nothing changes nothing and logs nothing.
 */
export function applyTemplate(input: {
  context: PlanContext;
  template: PlanTemplate;
  today: string;
  weekOf: string;
  actingUserId: string;
}): FillResult {
  return fillWeek({
    context: input.context,
    today: input.today,
    weekOf: input.weekOf,
    items: parseTemplateItems(input.template.items),
    actingUserId: input.actingUserId,
    action: "plan_template_apply",
    notes: `From saved week "${input.template.name}"`,
  });
}
