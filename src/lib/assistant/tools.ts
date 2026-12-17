import { and, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { parseRecipeMealTypes, planEntries, recipes, type MealType, type Recipe, type Scope } from "@/db/schema";
import type { ApiPrincipal } from "@/lib/apiTokens";
import { apiPlanContext } from "@/lib/api/v1";
import { totalMinutes } from "@/lib/api/serialize";
import { getAppBaseUrl } from "@/lib/appUrl";
import { logAuditEntry } from "@/lib/audit";
import { addDays, ensureRecurringThrough } from "@/lib/recurring";
import { getWeekDays } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { splitIngredients, splitSteps } from "@/lib/ingredients";
import { getWeekPlan, MEAL_TYPE_LIST } from "@/lib/plan";
import { queryRecipes, parseRecipeQuery } from "@/lib/recipeQuery";
import type { RecipeListRow } from "@/lib/recipeQueryParams";
import {
  createSuggestion,
  MAX_DAYS_AHEAD,
  MAX_ITEMS,
  MAX_NOTE_LENGTH,
  viewSuggestion,
  type SuggestionItem,
} from "@/lib/suggestions";
import { attachTagsToRecipe } from "@/lib/tags";
import { ADD_TO_SHOPPING_LIST_TOOL, addToShoppingList } from "@/lib/assistant/shoppingTool";

/**
 * The tools Pickl offers a conversation agent over MCP (src/app/api/mcp).
 *
 * Written for the smallest model likely to call them — a 12B model running
 * locally behind Home Assistant — so: four tools, flat arguments, forgiving
 * input ("friday" as well as 2026-12-11, a recipe's name as well as its id),
 * and answers as short plain text a model can repeat aloud, not JSON for it
 * to pick apart. Every error says what to do instead, since the model reads
 * it and tries again.
 *
 * Nothing here writes to the plan. suggest_meals leaves a suggestion that a
 * person accepts in Pickl (src/lib/suggestions.ts). The one direct write is
 * add_to_shopping_list, which only adds to the week's list — see
 * src/lib/assistant/shoppingTool.ts for why that one may.
 */

export interface ToolResult {
  text: string;
  isError?: boolean;
}

class ToolError extends Error {}

const CALENDAR_PROP = {
  type: "string",
  enum: ["household", "personal"],
  description: 'Which plan: "household" (the shared family plan, the default) or "personal" (your own private plan).',
};

export const TOOLS = [
  {
    name: "find_recipes",
    title: "Find recipes",
    description:
      "Search the household's recipes in Pickl. Use `ingredients` for what someone has on hand " +
      '(e.g. "chicken thighs, potatoes, bell peppers"): recipes using the most of them come first. ' +
      "Returns names with ids, cooking time, and when each was last planned.",
    inputSchema: {
      type: "object",
      properties: {
        ingredients: {
          type: "string",
          description: "Ingredients on hand, separated by commas.",
        },
        query: {
          type: "string",
          description: 'Words to find in the recipe name, tags or ingredients, e.g. "soup" or "vegetarian".',
        },
        meal: {
          type: "string",
          enum: ["breakfast", "lunch", "dinner", "dessert"],
          description: "Only recipes for this meal.",
        },
        favorites_only: { type: "boolean", description: "Only your starred recipes." },
        max_minutes: { type: "integer", minimum: 1, description: "Prep plus cook time at most this many minutes." },
        limit: { type: "integer", minimum: 1, maximum: 15, description: "How many to return (default 5)." },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_recipe",
    title: "Get a recipe",
    description: "One recipe in full: ingredients, steps, times and servings.",
    inputSchema: {
      type: "object",
      properties: {
        recipe: { type: "string", description: "The recipe's id or its name." },
      },
      required: ["recipe"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_meal_plan",
    title: "Get the meal plan",
    description:
      "What is planned for breakfast, lunch and dinner, day by day, and which meals are still empty. " +
      'A meal can be a note instead of a recipe (e.g. "Eating out"); that meal is planned, not empty. ' +
      "Also tells you today's date.",
    inputSchema: {
      type: "object",
      properties: {
        start: {
          type: "string",
          description: 'First day: "today" (the default), "tomorrow", a weekday like "monday", or YYYY-MM-DD.',
        },
        days: { type: "integer", minimum: 1, maximum: 14, description: "How many days (default 7)." },
        calendar: CALENDAR_PROP,
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "suggest_meals",
    title: "Suggest meals",
    description:
      "Suggest recipes for days in the meal plan. This does NOT change the plan: it sends the " +
      "suggestion to Pickl, where a person reviews and accepts it. Tell the user it is waiting for them there.",
    inputSchema: {
      type: "object",
      properties: {
        meals: {
          type: "array",
          minItems: 1,
          maxItems: MAX_ITEMS,
          description: "The meals to suggest.",
          items: {
            type: "object",
            properties: {
              date: {
                type: "string",
                description: '"today", "tomorrow", a weekday like "friday", or YYYY-MM-DD.',
              },
              meal: { type: "string", enum: ["breakfast", "lunch", "dinner"] },
              recipe: { type: "string", description: "The recipe's id (from find_recipes) or its exact name." },
            },
            required: ["date", "meal", "recipe"],
            additionalProperties: false,
          },
        },
        note: { type: "string", description: "Optional: why these, in a sentence, shown with the suggestion." },
        calendar: CALENDAR_PROP,
      },
      required: ["meals"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  ADD_TO_SHOPPING_LIST_TOOL,
] as const;

export type ToolName = (typeof TOOLS)[number]["name"];

export function callTool(principal: ApiPrincipal, name: string, args: unknown): ToolResult {
  const input = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  try {
    switch (name) {
      case "find_recipes":
        return findRecipes(principal, input);
      case "get_recipe":
        return getRecipe(principal, input);
      case "get_meal_plan":
        return getMealPlan(principal, input);
      case "suggest_meals":
        return suggestMeals(principal, input);
      case "add_to_shopping_list":
        return addToShoppingList(principal, input);
      default:
        return { text: `There is no tool called "${name}".`, isError: true };
    }
  } catch (err) {
    if (err instanceof ToolError) return { text: err.message, isError: true };
    throw err;
  }
}

/* ------------------------------------------------------------ arguments -- */

function str(input: Record<string, unknown>, key: string, max = 500): string | null {
  const value = input[key];
  if (value == null || value === "") return null;
  if (typeof value !== "string") throw new ToolError(`"${key}" must be text.`);
  return value.trim().slice(0, max) || null;
}

function int(input: Record<string, unknown>, key: string, min: number, max: number): number | null {
  const value = input[key];
  if (value == null || value === "") return null;
  const n = typeof value === "string" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) throw new ToolError(`"${key}" must be a number.`);
  return Math.min(Math.max(Math.round(n), min), max);
}

function bool(input: Record<string, unknown>, key: string): boolean {
  const value = input[key];
  return value === true || value === "true" || value === 1;
}

/** "household" or "personal", resolved and checked against the token owner's permissions. */
function calendarFor(principal: ApiPrincipal, input: Record<string, unknown>, mode: "read") {
  const raw = (str(input, "calendar", 20) ?? "household").toLowerCase();
  const scope =
    raw === "household" || raw === "shared"
      ? "shared"
      : raw === "personal" || raw === "private" || raw === "mine"
        ? "private"
        : null;
  if (!scope) throw new ToolError('calendar must be "household" or "personal".');
  const resolved = apiPlanContext(principal, scope, mode);
  if (!resolved.ok) {
    throw new ToolError(
      scope === "shared"
        ? "This account can't see the household plan. Try calendar \"personal\"."
        : resolved.error
    );
  }
  return resolved.context;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

/**
 * A day as a person (or a model) says it. A bare weekday is the next one,
 * today included; "next friday" is the one after today.
 */
export function resolveDay(text: string, today: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, " ");
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
    const [y, m, d] = t.split("-").map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m! - 1 && dt.getUTCDate() === d ? t : null;
  }
  if (t === "today" || t === "tonight") return today;
  if (t === "tomorrow") return addDays(today, 1);
  const match = t.match(/^(this |next )?([a-z]+?)(day)?s?$/);
  if (!match) return null;
  const word = match[2] + (match[3] ?? "");
  const index = WEEKDAYS.findIndex((d) => d === word || d.slice(0, 3) === word);
  if (index < 0) return null;
  const todayIndex = new Date(`${today}T00:00:00Z`).getUTCDay();
  let ahead = (index - todayIndex + 7) % 7;
  if (match[1] === "next " && ahead === 0) ahead = 7;
  return addDays(today, ahead);
}

function weekdayOf(date: string): string {
  const name = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  return name[0]!.toUpperCase() + name.slice(1);
}

/* -------------------------------------------------------------- recipes -- */

/**
 * The words of an ingredient as they might appear in a recipe: lower case,
 * singular. "Bell peppers" is found in "1 red bell pepper, sliced", and
 * "potatoes" in "2 lb potato".
 */
function stems(term: string): string[] {
  return term
    .toLowerCase()
    .replace(/[^a-z\s-]/g, " ")
    .split(/[\s-]+/)
    .filter((w) => w.length > 1)
    .map((w) => {
      if (w.length > 4 && w.endsWith("ies")) return `${w.slice(0, -3)}y`;
      if (w.length > 4 && w.endsWith("oes")) return w.slice(0, -2);
      if (w.length > 4 && /(ches|shes|xes|sses)$/.test(w)) return w.slice(0, -2);
      if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
      return w;
    });
}

function usesIngredient(ingredientText: string, term: string): boolean {
  const words = stems(term);
  return words.length > 0 && words.every((w) => ingredientText.includes(w));
}

/**
 * When each recipe was last on the plan, and when it is next — apart, since a
 * repeating meal is written weeks ahead and "last planned" in January reads
 * as if it had just been eaten. From the household plan and the token
 * owner's own, as everywhere else.
 */
function planDates(principal: ApiPrincipal, ids: string[], today: string) {
  const out = new Map<string, { last: string | null; next: string | null }>();
  if (ids.length === 0) return out;
  const rows = db
    .select({
      recipeId: planEntries.recipeId,
      last: sql<string | null>`max(case when ${planEntries.date} <= ${today} then ${planEntries.date} end)`,
      next: sql<string | null>`min(case when ${planEntries.date} > ${today} then ${planEntries.date} end)`,
    })
    .from(planEntries)
    .where(
      and(
        eq(planEntries.householdId, principal.householdId),
        inArray(planEntries.recipeId, ids),
        or(
          eq(planEntries.scope, "shared"),
          and(eq(planEntries.scope, "private"), eq(planEntries.userId, principal.user.id))
        )
      )
    )
    .groupBy(planEntries.recipeId)
    .all();
  for (const r of rows) if (r.recipeId) out.set(r.recipeId, { last: r.last, next: r.next });
  return out;
}

function recipeLine(
  row: Pick<RecipeListRow, "id" | "name" | "prepTimeMinutes" | "cookTimeMinutes" | "isFavorite">,
  dates: { last: string | null; next: string | null } | undefined,
  extra?: string
): string {
  const parts = [`${row.name} (id: ${row.id})`];
  if (extra) parts.push(extra);
  const minutes = totalMinutes(row);
  if (minutes) parts.push(`${minutes} min`);
  if (row.isFavorite) parts.push("a favorite");
  if (dates?.last) parts.push(`last planned ${dates.last}`);
  if (dates?.next) parts.push(`${dates.last ? "coming up again" : "coming up"} on ${dates.next}`);
  if (!dates?.last && !dates?.next) parts.push("never planned");
  return parts.join("; ");
}

function findRecipes(principal: ApiPrincipal, input: Record<string, unknown>): ToolResult {
  const ingredientText = str(input, "ingredients");
  const query = str(input, "query", 200);
  const meal = str(input, "meal", 20)?.toLowerCase() ?? null;
  if (meal && !["breakfast", "lunch", "dinner", "dessert"].includes(meal)) {
    throw new ToolError('meal must be "breakfast", "lunch", "dinner" or "dessert".');
  }
  const limit = int(input, "limit", 1, 15) ?? 5;
  const favoritesOnly = bool(input, "favorites_only");
  const maxMinutes = int(input, "max_minutes", 1, 1440);

  // The shared House Jar and the token owner's own Secret Stash, with the
  // same filters as the Recipes page. A recipe for "any" meal counts for
  // dinner, as it does when planning.
  const base = {
    q: query ?? undefined,
    meal: meal ? (meal === "dessert" ? ["dessert"] : [meal, "any"]) : [],
    fav: favoritesOnly ? "1" : undefined,
    max: maxMinutes ? String(maxMinutes) : undefined,
    sort: "planned_least",
    limit: "5000",
  };
  const rows = (["shared", "mine"] as const).flatMap(
    (tab) =>
      queryRecipes(principal.householdId, principal.user.id, parseRecipeQuery({ ...base, tab })).rows
  );

  const wanted = ingredientText
    ? ingredientText
        .split(/[,;]|\band\b/)
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];

  let ranked: { row: RecipeListRow; uses: string[] }[] = rows.map((row) => ({ row, uses: [] }));
  if (wanted.length > 0) {
    const ids = rows.map((r) => r.id);
    const text = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 500) {
      for (const r of db
        .select({ id: recipes.id, ingredients: recipes.ingredients })
        .from(recipes)
        .where(inArray(recipes.id, ids.slice(i, i + 500)))
        .all()) {
        text.set(r.id, r.ingredients.toLowerCase());
      }
    }
    ranked = ranked
      .map(({ row }) => ({ row, uses: wanted.filter((w) => usesIngredient(text.get(row.id) ?? "", w)) }))
      .filter((r) => r.uses.length > 0);
  }

  // Most of what's on hand first; then favourites; then whatever has waited
  // longest since it was last planned, so the same few don't come up every time.
  ranked.sort(
    (a, b) =>
      b.uses.length - a.uses.length ||
      Number(b.row.isFavorite) - Number(a.row.isFavorite) ||
      (a.row.lastPlanned ?? "").localeCompare(b.row.lastPlanned ?? "") ||
      a.row.name.localeCompare(b.row.name)
  );

  const filters = [
    meal && `for ${meal}`,
    query && `matching "${query}"`,
    favoritesOnly && "among favorites",
    maxMinutes && `taking ${maxMinutes} minutes or less`,
  ].filter(Boolean);

  if (ranked.length === 0) {
    return {
      text: wanted.length
        ? `No recipes in Pickl use ${wanted.join(", ")}${filters.length ? ` ${filters.join(", ")}` : ""}.`
        : `No recipes found${filters.length ? ` ${filters.join(", ")}` : ""}.`,
    };
  }

  const shown = ranked.slice(0, limit);
  const dates = planDates(principal, shown.map((r) => r.row.id), householdToday(principal.householdId));
  const lines = shown.map(({ row, uses }, i) => {
    const missing = wanted.filter((w) => !uses.includes(w));
    const extra = wanted.length
      ? `uses ${uses.join(", ")}${missing.length ? ` (not ${missing.join(", ")})` : ""}`
      : undefined;
    return `${i + 1}. ${recipeLine(row, dates.get(row.id), extra)}`;
  });
  const head = `${ranked.length} recipe${ranked.length === 1 ? "" : "s"} found${
    filters.length ? ` ${filters.join(", ")}` : ""
  }${ranked.length > shown.length ? `, showing the best ${shown.length}` : ""}:`;
  return { text: [head, ...lines].join("\n") };
}

/** Recipes this calendar may use: the House Jar, plus the owner's own on a personal plan. */
function visibleRecipeCondition(principal: ApiPrincipal, scope: Scope | "any") {
  return and(
    eq(recipes.householdId, principal.householdId),
    scope === "shared"
      ? eq(recipes.visibility, "shared")
      : or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, principal.user.id))
  );
}

/** A recipe by id or by name, or a ToolError saying how to find the right one. */
function resolveRecipe(principal: ApiPrincipal, text: string, scope: Scope | "any"): Recipe {
  const candidates = db.select().from(recipes).where(visibleRecipeCondition(principal, scope)).all();
  const byId = candidates.find((r) => r.id === text);
  if (byId) return byId;

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const wanted = norm(text);
  const exact = candidates.filter((r) => norm(r.name) === wanted);
  if (exact.length >= 1) return exact[0]!;
  const partial = wanted ? candidates.filter((r) => norm(r.name).includes(wanted)) : [];
  if (partial.length === 1) return partial[0]!;
  if (partial.length > 1) {
    const names = partial.slice(0, 6).map((r) => `"${r.name}" (id: ${r.id})`);
    throw new ToolError(`More than one recipe matches "${text}": ${names.join(", ")}. Use the id.`);
  }
  throw new ToolError(
    scope === "shared"
      ? `No household recipe called "${text}". Use find_recipes to look it up.`
      : `No recipe called "${text}". Use find_recipes to look it up.`
  );
}

function getRecipe(principal: ApiPrincipal, input: Record<string, unknown>): ToolResult {
  const text = str(input, "recipe", 200);
  if (!text) throw new ToolError("Say which recipe: its id or its name.");
  const recipe = resolveRecipe(principal, text, "any");
  const tags = attachTagsToRecipe(principal.householdId, recipe).tags;
  const minutes = totalMinutes(recipe);

  const facts = [
    `For: ${parseRecipeMealTypes(recipe.mealType).join(", ")}`,
    tags.length ? `Tags: ${tags.join(", ")}` : null,
    recipe.prepTimeMinutes ? `Prep: ${recipe.prepTimeMinutes} min` : null,
    recipe.cookTimeMinutes ? `Cook: ${recipe.cookTimeMinutes} min` : null,
    minutes && recipe.prepTimeMinutes && recipe.cookTimeMinutes ? `Total: ${minutes} min` : null,
    recipe.servings ? `Serves: ${recipe.servings}` : null,
  ].filter(Boolean);

  const steps = splitSteps(recipe.instructions);
  return {
    text: [
      `${recipe.name} (id: ${recipe.id})`,
      ...facts,
      "",
      "Ingredients:",
      ...splitIngredients(recipe.ingredients).map((i) => `- ${i}`),
      "",
      "Steps:",
      ...steps.map((s, i) => `${i + 1}. ${s}`),
      "",
      `In Pickl: ${getAppBaseUrl()}/recipes/${encodeURIComponent(recipe.id)}`,
    ].join("\n"),
  };
}

/* ----------------------------------------------------------------- plan -- */

const MEAL_LABEL: Record<MealType, string> = { breakfast: "breakfast", lunch: "lunch", dinner: "dinner" };

function getMealPlan(principal: ApiPrincipal, input: Record<string, unknown>): ToolResult {
  const { householdId, scope, userId } = calendarFor(principal, input, "read");
  const today = householdToday(householdId);
  const startText = str(input, "start", 40) ?? "today";
  const start = resolveDay(startText, today);
  if (!start) throw new ToolError(`I couldn't read "${startText}" as a day. Use "today", a weekday, or YYYY-MM-DD.`);
  const count = int(input, "days", 1, 14) ?? 7;
  const last = addDays(start, count - 1);

  ensureRecurringThrough(householdId, getWeekDays(last)[6]!.date);
  const byDate = new Map<string, ReturnType<typeof getWeekPlan>[number]>();
  for (let d = start; d <= last; d = addDays(d, 7)) {
    for (const day of getWeekPlan(householdId, d, scope, userId)) byDate.set(day.date, day);
  }
  for (const day of getWeekPlan(householdId, last, scope, userId)) byDate.set(day.date, day);

  const empty: Record<MealType, string[]> = { breakfast: [], lunch: [], dinner: [] };
  const lines: string[] = [];
  for (let d = start; d <= last; d = addDays(d, 1)) {
    const day = byDate.get(d);
    const meals = MEAL_TYPE_LIST.map((mealType) => {
      const planned = day?.meals[mealType].recipes ?? [];
      const note = day?.meals[mealType].note;
      // A note is a plan ("Eating out"), not a gap: said as what it is, and
      // never listed among the empty meals an assistant might offer to fill.
      if (planned.length === 0 && note) {
        return `${MEAL_LABEL[mealType]}: "${note.text}" (a note, not a recipe)`;
      }
      if (planned.length === 0) {
        if (d >= today) empty[mealType].push(weekdayOf(d));
        return `${MEAL_LABEL[mealType]}: nothing`;
      }
      const names = planned.map(
        (p) => `${p.recipe.name}${p.isDessert ? " (dessert)" : ""}${p.recurring ? " (repeating)" : ""}`
      );
      return `${MEAL_LABEL[mealType]}: ${names.join(" + ")}`;
    });
    const label = d === today ? " (today)" : d < today ? " (past)" : "";
    lines.push(`${weekdayOf(d)} ${d}${label} — ${meals.join("; ")}`);
  }

  const which = scope === "shared" ? "Household plan" : "Personal plan";
  return {
    text: [
      `Today is ${weekdayOf(today)} ${today}. ${which}:`,
      ...lines,
      ...openSlots(empty, count),
    ].join("\n"),
  };
}

/** "Dinner is not planned on Sunday, Monday." — by meal, which reads better aloud than by day. */
function openSlots(empty: Record<MealType, string[]>, days: number): string[] {
  const lines = MEAL_TYPE_LIST.filter((m) => empty[m].length > 0).map((m) => {
    const label = MEAL_LABEL[m][0]!.toUpperCase() + MEAL_LABEL[m].slice(1);
    return empty[m].length === days
      ? `${label} is not planned on any of these days.`
      : `${label} is not planned on ${empty[m].join(", ")}.`;
  });
  return lines.length ? lines : ["Every meal from today on is planned."];
}

function suggestMeals(principal: ApiPrincipal, input: Record<string, unknown>): ToolResult {
  const { householdId, scope, userId } = calendarFor(principal, input, "read");
  const today = householdToday(householdId);
  const meals = input.meals;
  if (!Array.isArray(meals) || meals.length === 0) {
    throw new ToolError('Give "meals": a list of { date, meal, recipe }.');
  }
  if (meals.length > MAX_ITEMS) throw new ToolError(`At most ${MAX_ITEMS} meals at a time.`);
  const note = str(input, "note", MAX_NOTE_LENGTH);

  const problems: string[] = [];
  const items: SuggestionItem[] = [];
  const furthest = addDays(today, MAX_DAYS_AHEAD);
  meals.forEach((raw, i) => {
    const m = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const label = `Meal ${i + 1}`;
    const dateText = typeof m.date === "string" ? m.date : "";
    const date = resolveDay(dateText, today);
    const meal = typeof m.meal === "string" ? m.meal.trim().toLowerCase() : "";
    const recipeText = typeof m.recipe === "string" ? m.recipe.trim() : "";
    if (!date) return problems.push(`${label}: "${dateText}" is not a day I understand.`);
    if (date < today) return problems.push(`${label}: ${date} has already passed (today is ${today}).`);
    if (date > furthest) return problems.push(`${label}: ${date} is more than ${MAX_DAYS_AHEAD} days away.`);
    if (!MEAL_TYPE_LIST.includes(meal as MealType)) {
      return problems.push(`${label}: meal must be breakfast, lunch or dinner.`);
    }
    if (!recipeText) return problems.push(`${label}: say which recipe.`);
    try {
      const recipe = resolveRecipe(principal, recipeText, scope);
      items.push({ date, mealType: meal as MealType, recipeId: recipe.id });
    } catch (err) {
      if (!(err instanceof ToolError)) throw err;
      problems.push(`${label}: ${err.message}`);
    }
  });
  if (problems.length > 0) {
    throw new ToolError(`Nothing was suggested. Fix these and try again:\n${problems.join("\n")}`);
  }

  const suggestion = createSuggestion({
    householdId,
    scope,
    userId,
    items,
    note,
    createdByUserId: principal.user.id,
    source: `"${principal.token.name}"`,
  });
  logAuditEntry({
    userId: principal.user.id,
    action: "suggestion_create",
    scope,
    targetUserId: scope === "private" ? userId : null,
    notes: `${items.length} meal${items.length === 1 ? "" : "s"} via API token "${principal.token.name}"`,
  });

  const view = viewSuggestion(suggestion, today);
  const lines = view.items.map((item) => {
    const where = `${weekdayOf(item.date)} ${item.date} ${item.mealType}: ${item.recipeName}`;
    if (item.state === "occupied") {
      if (item.currentNote) return `- ${where} (would replace the note "${item.currentNote}")`;
      return item.replaces.length
        ? `- ${where} (would replace ${item.replaces.join(" + ")})`
        : `- ${where} (alongside ${item.current.join(" + ")})`;
    }
    if (item.state === "same") return `- ${where} (already planned)`;
    return `- ${where}`;
  });
  return {
    text: [
      `Sent ${items.length} suggestion${items.length === 1 ? "" : "s"} to Pickl for the ${
        scope === "shared" ? "household" : "personal"
      } plan. Nothing is planned until someone accepts them in Pickl:`,
      ...lines,
      `Review: ${getAppBaseUrl()}/plan/suggestions/${suggestion.id}`,
    ].join("\n"),
  };
}
