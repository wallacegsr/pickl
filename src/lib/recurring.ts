import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import {
  planEntries,
  recipes,
  recurringMeals,
  tags,
  users,
  type MealType,
  type RecurringMeal,
  type Scope,
} from "@/db/schema";
import { DAY_NAMES, getSundayOfWeek, parseDateString, toDateString } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { suspensionError } from "@/lib/households";
import { tagKey } from "@/lib/tagNames";
import {
  getRecipePool,
  getSlotEntries,
  lastPlannedByRecipe,
  ownerKey,
  setPlanEntry,
  shuffle,
} from "@/lib/plan";

/**
 * Repeating meals: rules like "Pizza on Fridays", written into the plan ahead
 * of time.
 *
 * A rule is turned into ordinary plan entries rather than being worked out
 * whenever the plan is read. Everything that reads the plan — the grid, the
 * shopping list, the iCal feed, Google Calendar, Weekly Picks, the API — then
 * sees the meal with no changes of its own, and a person can swap or remove
 * any one occurrence exactly as they would any other meal.
 *
 * Three rules keep that from ever fighting the person using the plan:
 *
 *  - A rule only fills an EMPTY slot. A meal already planned for that day
 *    stays, and the rule skips that week.
 *  - Each date is considered once. `filledThrough` records how far ahead a
 *    rule has been written, so a Pizza Friday deleted from the plan stays
 *    deleted instead of coming back an hour later.
 *  - Editing or deleting a rule takes back only the meals from tomorrow on
 *    that it still owns (plan_entries.recurringId). A meal someone put there
 *    by hand is theirs, and today and history are never touched.
 *
 * Rules are written HORIZON_DAYS ahead by an hourly pass (src/instrumentation.ts),
 * straight away when one is saved, and further when someone looks at a later
 * week of the plan (ensureRecurringThrough).
 */

/** How far ahead every rule is kept written. Covers the iCal feed's three weeks. */
export const HORIZON_DAYS = 28;

/** The furthest ahead a viewed week will write rules into the plan. */
export const MAX_LOOKAHEAD_DAYS = 182;

export const MAX_EVERY_WEEKS = 8;

const DAY_MS = 24 * 60 * 60 * 1000;

export function addDays(date: string, days: number): string {
  const d = parseDateString(date);
  d.setDate(d.getDate() + days);
  return toDateString(d);
}

/** Whether a rule falls on this date, ignoring what is already planned there. */
export function occursOn(
  rule: Pick<RecurringMeal, "weekday" | "everyWeeks" | "startDate" | "endDate">,
  date: string
): boolean {
  if (date < rule.startDate) return false;
  if (rule.endDate && date > rule.endDate) return false;
  if (parseDateString(date).getDay() !== rule.weekday) return false;
  const every = Math.max(1, rule.everyWeeks);
  if (every === 1) return true;
  // Whole weeks between the Sundays that start each week. Rounded, because a
  // daylight-saving change makes one of those weeks an hour short or long.
  const weeks = Math.round(
    (getSundayOfWeek(date).getTime() - getSundayOfWeek(rule.startDate).getTime()) / (7 * DAY_MS)
  );
  return weeks % every === 0;
}

/** "Every Friday", "Every 2 weeks on Sunday". */
export function describeSchedule(rule: Pick<RecurringMeal, "weekday" | "everyWeeks">): string {
  const day = DAY_NAMES[rule.weekday] ?? "?";
  if (rule.everyWeeks <= 1) return `Every ${day}`;
  if (rule.everyWeeks === 2) return `Every other ${day}`;
  return `Every ${rule.everyWeeks} weeks on ${day}`;
}

/**
 * Picks the recipe a rule puts on `date`, or null when it has nothing it can
 * place (its recipe was deleted, or no recipe has its tag).
 *
 * A tag rotates by history: the recipe planned longest ago (or never) goes
 * first, so "Pizza on Fridays" works through every pizza before repeating
 * one. The history includes meals already written ahead, so writing four
 * Fridays at once still gives four different pizzas.
 */
function chooseRecipe(rule: RecurringMeal): string | null {
  const mealType = rule.mealType as MealType;
  const scope = rule.scope as Scope;
  if (rule.recipeId) {
    // Still readable in this calendar? A private recipe never appears in the
    // household's plan, and a recipe moved into someone's stash since the
    // rule was made drops out of it. Its meal tags are not consulted: the
    // person chose this recipe for this slot by name.
    const recipe = db
      .select({ visibility: recipes.visibility, ownerUserId: recipes.ownerUserId })
      .from(recipes)
      .where(and(eq(recipes.id, rule.recipeId), eq(recipes.householdId, rule.householdId)))
      .get();
    if (!recipe) return null;
    const visible =
      recipe.visibility === "shared" ||
      (scope === "private" && recipe.ownerUserId === rule.userId);
    return visible ? rule.recipeId : null;
  }
  if (!rule.tag) return null;

  const pool = getRecipePool(rule.householdId, scope, rule.userId, mealType, "any", {
    tags: [rule.tag],
  });
  if (pool.length === 0) return null;
  const last = lastPlannedByRecipe(rule.householdId, scope, rule.userId);
  // Shuffled first, so recipes that tie (never planned, say) come up in no
  // fixed order; the sort is stable, so the shuffle survives among equals.
  const ordered = shuffle(pool).sort((a, b) =>
    (last.get(a.id) ?? "").localeCompare(last.get(b.id) ?? "")
  );
  return ordered[0]?.id ?? null;
}

/**
 * Who a rule's changes are recorded as. Its creator when they are still in
 * the household; otherwise the calendar's owner (private) or a household
 * admin (shared), so a rule outlives the person who made it.
 */
function actingUserFor(rule: RecurringMeal): string | null {
  const candidates = [rule.createdByUserId, rule.scope === "private" ? rule.userId : null];
  for (const id of candidates) {
    if (!id) continue;
    const found = db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, id), eq(users.householdId, rule.householdId)))
      .get();
    if (found) return found.id;
  }
  const admin = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.householdId, rule.householdId), eq(users.role, "admin")))
    .get();
  return admin?.id ?? null;
}

/**
 * Writes one rule into the plan for every date it falls on, from the first
 * date it has not considered yet through `through`. Returns how many meals it
 * placed.
 */
function applyRule(rule: RecurringMeal, today: string, through: string): number {
  if (!rule.enabled) return 0;
  const from = [today, rule.startDate, rule.filledThrough ? addDays(rule.filledThrough, 1) : ""]
    .filter(Boolean)
    .sort()
    .at(-1)!;
  const until = rule.endDate && rule.endDate < through ? rule.endDate : through;
  if (from > until) {
    if (!rule.filledThrough || rule.filledThrough < through) markFilled(rule.id, through);
    return 0;
  }

  const actor = actingUserFor(rule);
  if (!actor) return 0;

  let placed = 0;
  for (let date = from; date <= until; date = addDays(date, 1)) {
    if (!occursOn(rule, date)) continue;
    const mealType = rule.mealType as MealType;
    const scope = rule.scope as Scope;
    // Only an empty slot. A meal already there was someone's choice, and so
    // is a note: "Eating out" on a Friday means no Pizza Friday this week.
    // Any row counts, which is what makes a note block the rule.
    if (getSlotEntries(rule.householdId, date, scope, rule.userId, mealType).length > 0) continue;
    const recipeId = chooseRecipe(rule);
    if (!recipeId) continue;

    const slot = setPlanEntry({
      householdId: rule.householdId,
      today,
      date,
      scope,
      userId: rule.userId,
      mealType,
      recipeIds: [recipeId],
      actingUserId: actor,
      action: "plan_recurring",
      notes: `Repeating meal: ${describeSchedule(rule)}`,
    });
    const row = slot.find((e) => e.recipeId === recipeId);
    if (row) {
      db.update(planEntries).set({ recurringId: rule.id }).where(eq(planEntries.id, row.id)).run();
    }
    placed++;
  }
  markFilled(rule.id, through);
  return placed;
}

function markFilled(ruleId: string, through: string) {
  db.update(recurringMeals)
    .set({ filledThrough: through })
    .where(eq(recurringMeals.id, ruleId))
    .run();
}

/**
 * Brings every enabled rule (of one household, or of all of them) up to
 * `throughDays` days from the household's today. Safe to call often: a rule
 * already written that far is skipped by the query, before any work.
 */
export function applyRecurringMeals(options: {
  householdId?: string;
  ruleId?: string;
  /** A date to write through, instead of today + HORIZON_DAYS. */
  through?: string;
} = {}): number {
  const conditions = [eq(recurringMeals.enabled, true)];
  if (options.householdId) conditions.push(eq(recurringMeals.householdId, options.householdId));
  if (options.ruleId) conditions.push(eq(recurringMeals.id, options.ruleId));

  const rules = db
    .select()
    .from(recurringMeals)
    .where(and(...conditions))
    .orderBy(asc(recurringMeals.createdAt))
    .all();

  let placed = 0;
  const todayByHousehold = new Map<string, string | null>();
  for (const rule of rules) {
    if (!todayByHousehold.has(rule.householdId)) {
      // A suspended household is frozen: nothing writes to its plan.
      todayByHousehold.set(
        rule.householdId,
        suspensionError(rule.householdId) ? null : householdToday(rule.householdId)
      );
    }
    const today = todayByHousehold.get(rule.householdId);
    if (!today) continue;

    const furthest = addDays(today, MAX_LOOKAHEAD_DAYS);
    let through = options.through ?? addDays(today, HORIZON_DAYS);
    if (through > furthest) through = furthest;
    if (rule.filledThrough && rule.filledThrough >= through) continue;
    placed += applyRule(rule, today, through);
  }
  return placed;
}

/**
 * Makes sure a calendar's rules have been written through `date` — used
 * before showing a week further ahead than the hourly pass reaches.
 */
export function ensureRecurringThrough(householdId: string, date: string): void {
  const pending = db
    .select({ id: recurringMeals.id })
    .from(recurringMeals)
    .where(
      and(
        eq(recurringMeals.householdId, householdId),
        eq(recurringMeals.enabled, true),
        or(isNull(recurringMeals.filledThrough), lt(recurringMeals.filledThrough, date))
      )
    )
    .get();
  if (pending) applyRecurringMeals({ householdId, through: date });
}

/**
 * Takes a rule's meals back out of the plan from tomorrow on: the ones it
 * placed and that are still exactly where it put them. Today's is left, as
 * it may already be on the stove. Each goes through setPlanEntry, so the
 * audit log and any synced calendar hear about it.
 */
export function withdrawRule(rule: RecurringMeal, today: string): number {
  const actor = actingUserFor(rule);
  const owned = db
    .select()
    .from(planEntries)
    .where(
      and(
        eq(planEntries.recurringId, rule.id),
        gte(planEntries.date, addDays(today, 1)),
        isNotNull(planEntries.recipeId)
      )
    )
    .all();
  if (!actor) return 0;
  for (const entry of owned) {
    const mealType = entry.mealType as MealType;
    const scope = entry.scope as Scope;
    const remaining = getSlotEntries(rule.householdId, entry.date, scope, rule.userId, mealType)
      .filter((e) => e.id !== entry.id && e.recipeId)
      .map((e) => e.recipeId as string);
    setPlanEntry({
      householdId: rule.householdId,
      today,
      date: entry.date,
      scope,
      userId: rule.userId,
      mealType,
      recipeIds: remaining,
      actingUserId: actor,
      action: "plan_recurring",
      notes: `Repeating meal changed: ${describeSchedule(rule)}`,
    });
  }
  return owned.length;
}

export interface RecurringRuleInput {
  weekday: number;
  mealType: MealType;
  recipeId: string | null;
  tag: string | null;
  everyWeeks: number;
  startDate: string;
  endDate: string | null;
  enabled: boolean;
}

export function listRules(householdId: string, scope: Scope, userId: string): RecurringMeal[] {
  return db
    .select()
    .from(recurringMeals)
    .where(
      and(
        eq(recurringMeals.householdId, householdId),
        eq(recurringMeals.scope, scope),
        eq(recurringMeals.userId, ownerKey(scope, userId))
      )
    )
    .orderBy(asc(recurringMeals.weekday), asc(recurringMeals.createdAt))
    .all();
}

export function getRule(householdId: string, id: string): RecurringMeal | undefined {
  return db
    .select()
    .from(recurringMeals)
    .where(and(eq(recurringMeals.id, id), eq(recurringMeals.householdId, householdId)))
    .get();
}

export function createRule(options: {
  householdId: string;
  scope: Scope;
  userId: string;
  actingUserId: string;
  input: RecurringRuleInput;
}): RecurringMeal {
  const id = randomUUID();
  db.insert(recurringMeals)
    .values({
      id,
      householdId: options.householdId,
      scope: options.scope,
      userId: ownerKey(options.scope, options.userId),
      ...options.input,
      createdByUserId: options.actingUserId,
    })
    .run();
  applyRecurringMeals({ householdId: options.householdId, ruleId: id });
  return getRule(options.householdId, id)!;
}

/**
 * Saves a changed rule. Its future meals are taken back and it is written
 * again from today, so a change of day, recipe or tag shows at once. Meals a
 * person put in its place are left alone.
 */
export function updateRule(rule: RecurringMeal, input: RecurringRuleInput): RecurringMeal {
  const today = householdToday(rule.householdId);
  withdrawRule(rule, today);
  db.update(recurringMeals)
    .set({ ...input, filledThrough: null, updatedAt: new Date() })
    .where(eq(recurringMeals.id, rule.id))
    .run();
  applyRecurringMeals({ householdId: rule.householdId, ruleId: rule.id });
  return getRule(rule.householdId, rule.id)!;
}

/** Deletes a rule and its meals from tomorrow on; earlier ones stay as history. */
export function deleteRule(rule: RecurringMeal): void {
  withdrawRule(rule, householdToday(rule.householdId));
  db.delete(recurringMeals).where(eq(recurringMeals.id, rule.id)).run();
}

/** A rule as the /plan/repeating page shows it. */
export interface RecurringRuleView {
  id: string;
  weekday: number;
  mealType: MealType;
  recipeId: string | null;
  recipeName: string | null;
  tag: string | null;
  everyWeeks: number;
  startDate: string;
  endDate: string | null;
  enabled: boolean;
  schedule: string;
  /** Why the rule is placing nothing, when it is not. */
  problem: string | null;
  /** The next date it falls on, from today; null when it has ended. */
  nextDate: string | null;
}

export function nextOccurrence(rule: RecurringMeal, today: string): string | null {
  const from = rule.startDate > today ? rule.startDate : today;
  // Every pattern repeats within MAX_EVERY_WEEKS weeks.
  for (let i = 0, date = from; i < 7 * MAX_EVERY_WEEKS; i++, date = addDays(date, 1)) {
    if (rule.endDate && date > rule.endDate) return null;
    if (occursOn(rule, date)) return date;
  }
  return null;
}

export function viewRules(householdId: string, rules: RecurringMeal[]): RecurringRuleView[] {
  const today = householdToday(householdId);
  const ids = rules.map((r) => r.recipeId).filter((id): id is string => Boolean(id));
  const names = new Map(
    ids.length
      ? db
          .select({ id: recipes.id, name: recipes.name })
          .from(recipes)
          .where(and(eq(recipes.householdId, householdId), inArray(recipes.id, ids)))
          .all()
          .map((r) => [r.id, r.name] as const)
      : []
  );
  return rules.map((rule) => {
    let problem: string | null = null;
    if (!rule.recipeId && !rule.tag) {
      problem = "Its recipe was deleted. Choose another to start it again.";
    } else if (rule.enabled && !chooseRecipe(rule)) {
      problem = rule.recipeId
        ? "Its recipe isn't visible in this plan any more."
        : `No ${rule.mealType} recipe has the tag "${rule.tag}".`;
    }
    return {
      id: rule.id,
      weekday: rule.weekday,
      mealType: rule.mealType as MealType,
      recipeId: rule.recipeId,
      recipeName: rule.recipeId ? (names.get(rule.recipeId) ?? null) : null,
      tag: rule.tag,
      everyWeeks: rule.everyWeeks,
      startDate: rule.startDate,
      endDate: rule.endDate,
      enabled: rule.enabled,
      schedule: describeSchedule(rule),
      problem,
      nextDate: nextOccurrence(rule, today),
    };
  });
}

/**
 * Whether a rule may plan this recipe or tag in this calendar: the recipe
 * must be readable there (the household's plan never shows a private
 * recipe), and the tag must exist in the household.
 */
export function checkRuleTarget(
  householdId: string,
  scope: Scope,
  userId: string,
  input: Pick<RecurringRuleInput, "recipeId" | "tag">
): string | null {
  if (input.recipeId) {
    const recipe = db
      .select({ visibility: recipes.visibility, ownerUserId: recipes.ownerUserId })
      .from(recipes)
      .where(and(eq(recipes.id, input.recipeId), eq(recipes.householdId, householdId)))
      .get();
    const visible =
      recipe &&
      (recipe.visibility === "shared" || (scope === "private" && recipe.ownerUserId === userId));
    return visible ? null : "That recipe isn't available in this plan.";
  }
  if (input.tag) {
    const found = db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.householdId, householdId), eq(tags.nameKey, tagKey(input.tag))))
      .get();
    return found ? null : `There is no tag called "${input.tag}".`;
  }
  return "Choose a recipe or a tag to rotate through.";
}

/** A tag as the household spells it ("Pizza"), from however it was typed. */
export function canonicalTagName(householdId: string, tag: string | null): string | null {
  if (!tag) return null;
  return (
    db
      .select({ name: tags.name })
      .from(tags)
      .where(and(eq(tags.householdId, householdId), eq(tags.nameKey, tagKey(tag))))
      .get()?.name ?? tag
  );
}
