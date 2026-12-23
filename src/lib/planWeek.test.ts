import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MealType } from "@/db/schema";
import { getWeekDays } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { getSlotEntries, setPlanEntry } from "@/lib/plan";
import { shiftDate, weekdayOfDate } from "@/lib/planSlots";
import { copyPreviousWeek, moveEntry } from "@/lib/planWeek";
import { createRule, HORIZON_DAYS } from "@/lib/recurring";

const DINNER: MealType = "dinner";

async function setUp() {
  const home = await makeHousehold();
  const soup = await makeRecipe(home, "Soup");
  const pizza = await makeRecipe(home, "Pizza");
  const today = householdToday(home.householdId);
  const context = { householdId: home.householdId, scope: "shared" as const, userId: home.userId };
  const slot = (date: string) => getSlotEntries(home.householdId, date, "shared", home.userId, DINNER);
  const at = (date: string) => slot(date).map((e) => e.recipeId);
  const put = (date: string, recipeId: string) =>
    setPlanEntry({
      ...context,
      today,
      date,
      mealType: DINNER,
      recipeIds: [recipeId],
      actingUserId: home.userId,
      action: "manual_set",
    });
  return { home, soup, pizza, today, context, slot, at, put };
}

describe("moveEntry", () => {
  it("takes a meal to another week", async () => {
    const { home, soup, today, context, slot, at, put } = await setUp();
    put(today, soup);
    const toDate = shiftDate(today, 7);
    const result = moveEntry({
      context, today, entryId: slot(today)[0]!.id, toDate, toMealType: DINNER, actingUserId: home.userId,
    });
    assert.ok(result.ok && result.moved);
    assert.deepEqual([at(today), at(toDate)], [[], [soup]]);
  });

  it("joins a repeating meal in a week too far off to have been written yet", async () => {
    const { home, soup, pizza, today, context, slot, at, put } = await setUp();
    const toDate = shiftDate(today, HORIZON_DAYS + 14);
    createRule({
      ...context,
      actingUserId: home.userId,
      input: {
        weekday: weekdayOfDate(toDate), mealType: DINNER, recipeId: pizza, tag: null,
        everyWeeks: 1, startDate: toDate, endDate: null, enabled: true,
      },
    });
    assert.deepEqual(at(toDate), []);
    put(today, soup);
    moveEntry({ context, today, entryId: slot(today)[0]!.id, toDate, toMealType: DINNER, actingUserId: home.userId });
    assert.deepEqual(at(toDate), [pizza, soup]);
  });
});

describe("copyPreviousWeek", () => {
  it("fills next week from this one, and leaves what is already there", async () => {
    const { home, soup, pizza, today, context, at, put } = await setUp();
    const week = getWeekDays(today).map((d) => d.date);
    const next = week.map((d) => shiftDate(d, 7));
    // The last day of the week is never in the past, whatever day this runs.
    put(week[6]!, soup);
    put(next[0]!, pizza);
    const result = copyPreviousWeek({ context, today, weekOf: next[2]!, actingUserId: home.userId });
    assert.equal(result.placed, 1);
    assert.deepEqual([at(next[6]!), at(next[0]!)], [[soup], [pizza]]);
  });
});
