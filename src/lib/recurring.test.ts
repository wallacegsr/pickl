import { makeHousehold, makeRecipe } from "@/test/database";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MealType } from "@/db/schema";
import { getSundayOfWeek, parseDateString, toDateString } from "@/lib/dates";
import { householdToday } from "@/lib/householdTime";
import { getSlotEntries, setPlanEntry } from "@/lib/plan";
import {
  addDays,
  applyRecurringMeals,
  createRule,
  deleteRule,
  describeSchedule,
  HORIZON_DAYS,
  nextOccurrence,
  occursOn,
  updateRule,
  type RecurringRuleInput,
} from "@/lib/recurring";

type Home = Awaited<ReturnType<typeof makeHousehold>>;

const DINNER: MealType = "dinner";

function schedule(more: Partial<Parameters<typeof occursOn>[0]> = {}) {
  return { weekday: 5, everyWeeks: 1, startDate: "2026-01-01", endDate: null, ...more };
}

describe("occursOn", () => {
  it("falls on its weekday, between its start and its end", () => {
    const rule = schedule({ startDate: "2026-01-09", endDate: "2026-01-23" });
    const dates = ["2026-01-02", "2026-01-08", "2026-01-09", "2026-01-16", "2026-01-23", "2026-01-30"];
    assert.deepEqual(dates.filter((d) => occursOn(rule, d)), ["2026-01-09", "2026-01-16", "2026-01-23"]);
  });

  it("counts whole weeks from the week it starts in, whichever day that is", () => {
    // Starts on a Wednesday; its first Friday is in the same week.
    const rule = schedule({ startDate: "2026-01-07", everyWeeks: 2 });
    const fridays = ["2026-01-09", "2026-01-16", "2026-01-23", "2026-01-30"];
    assert.deepEqual(fridays.filter((d) => occursOn(rule, d)), ["2026-01-09", "2026-01-23"]);
  });

  it("keeps count across a daylight-saving change and a new year", () => {
    const rule = schedule({ weekday: 0, startDate: "2025-10-05", everyWeeks: 2 });
    let date = "2025-10-05";
    const hits: string[] = [];
    for (let i = 0; i < 40; i++, date = addDays(date, 7)) if (occursOn(rule, date)) hits.push(date);
    assert.equal(hits.length, 20);
    hits.slice(1).forEach((d, i) => assert.equal(d, addDays(hits[i]!, 14)));
  });
});

describe("nextOccurrence", () => {
  const rule = (more: object) => schedule(more) as Parameters<typeof nextOccurrence>[0];

  it("finds the next date, today included", () => {
    assert.equal(nextOccurrence(rule({}), "2026-01-09"), "2026-01-09");
    assert.equal(nextOccurrence(rule({}), "2026-01-10"), "2026-01-16");
    assert.equal(nextOccurrence(rule({ startDate: "2026-03-01" }), "2026-01-10"), "2026-03-06");
  });

  it("is null once the rule has ended", () => {
    assert.equal(nextOccurrence(rule({ endDate: "2026-01-15" }), "2026-01-10"), null);
  });
});

it("describes a schedule in words", () => {
  assert.equal(describeSchedule({ weekday: 5, everyWeeks: 1 }), "Every Friday");
  assert.equal(describeSchedule({ weekday: 5, everyWeeks: 2 }), "Every other Friday");
  assert.equal(describeSchedule({ weekday: 0, everyWeeks: 3 }), "Every 3 weeks on Sunday");
});

describe("rules in the plan", () => {
  /** Tomorrow's weekday, so every date the rule fills is one that may still be changed. */
  function setUp(home: Home, input: Partial<RecurringRuleInput>) {
    const today = householdToday(home.householdId);
    const first = addDays(today, 1);
    const dates: string[] = [];
    for (let d = first; d <= addDays(today, HORIZON_DAYS); d = addDays(d, 7)) dates.push(d);
    const full: RecurringRuleInput = {
      weekday: parseDateString(first).getDay(),
      mealType: DINNER,
      recipeId: null,
      tag: null,
      everyWeeks: 1,
      startDate: today,
      endDate: null,
      enabled: true,
      ...input,
    };
    const make = () =>
      createRule({
        householdId: home.householdId,
        scope: "shared",
        userId: home.userId,
        actingUserId: home.userId,
        input: full,
      });
    return { today, dates, full, make };
  }

  const at = (home: Home, date: string) =>
    getSlotEntries(home.householdId, date, "shared", home.userId, DINNER).map((e) => e.note ?? e.recipeId);

  function put(home: Home, today: string, date: string, what: { recipeIds?: string[]; note?: string }) {
    setPlanEntry({
      householdId: home.householdId,
      today,
      date,
      scope: "shared",
      userId: home.userId,
      mealType: DINNER,
      recipeIds: what.recipeIds ?? [],
      note: what.note,
      actingUserId: home.userId,
      action: "manual_set",
    });
  }

  it("fills every week up to the horizon", async () => {
    const home = await makeHousehold();
    const pizza = await makeRecipe(home, "Pizza");
    const { dates, make } = setUp(home, { recipeId: pizza });
    make();
    assert.ok(dates.length >= 4);
    for (const date of dates) assert.deepEqual(at(home, date), [pizza]);
  });

  it("leaves a meal or a note that was there first", async () => {
    const home = await makeHousehold();
    const pizza = await makeRecipe(home, "Pizza");
    const soup = await makeRecipe(home, "Soup");
    const { today, dates, make } = setUp(home, { recipeId: pizza });
    put(home, today, dates[0]!, { recipeIds: [soup] });
    put(home, today, dates[1]!, { note: "Eating out" });
    make();
    assert.deepEqual(at(home, dates[0]!), [soup]);
    assert.deepEqual(at(home, dates[1]!), ["Eating out"]);
    assert.deepEqual(at(home, dates[2]!), [pizza]);
  });

  it("doesn't bring back a meal someone removed", async () => {
    const home = await makeHousehold();
    const pizza = await makeRecipe(home, "Pizza");
    const { today, dates, make } = setUp(home, { recipeId: pizza });
    make();
    put(home, today, dates[1]!, { recipeIds: [] });
    assert.equal(applyRecurringMeals({ householdId: home.householdId }), 0);
    assert.deepEqual(at(home, dates[1]!), []);
  });

  it("works through every recipe with its tag before repeating one", async () => {
    const home = await makeHousehold();
    const pizzas = [];
    for (const name of ["Margherita", "Funghi", "Marinara"]) pizzas.push(await makeRecipe(home, name, { tag: "Pizza" }));
    await makeRecipe(home, "Soup", { tag: "Soup" });
    const { dates, make } = setUp(home, { tag: "Pizza" });
    make();
    const placed = dates.map((date) => at(home, date)[0]!);
    assert.deepEqual(placed.slice(0, 3).sort(), [...pizzas].sort());
    assert.equal(placed[3], placed[0]);
  });

  it("takes back only its own meals when it is changed or deleted", async () => {
    const home = await makeHousehold();
    const pizza = await makeRecipe(home, "Pizza");
    const pasta = await makeRecipe(home, "Pasta");
    const soup = await makeRecipe(home, "Soup");
    const { today, dates, full, make } = setUp(home, { recipeId: pizza });
    const rule = make();
    put(home, today, dates[0]!, { recipeIds: [soup] });

    const changed = updateRule(rule, { ...full, recipeId: pasta });
    assert.deepEqual(at(home, dates[0]!), [soup]);
    assert.deepEqual(at(home, dates[1]!), [pasta]);

    deleteRule(changed);
    assert.deepEqual(at(home, dates[0]!), [soup]);
    for (const date of dates.slice(1)) assert.deepEqual(at(home, date), []);
  });

  it("never puts someone's private recipe in the household's plan", async () => {
    const home = await makeHousehold();
    const secret = await makeRecipe(home, "Secret", { privateTo: home.userId });
    const { dates, make } = setUp(home, { recipeId: secret });
    make();
    for (const date of dates) assert.deepEqual(at(home, date), []);
  });
});

it("adds days across months, years and leap days", () => {
  assert.equal(addDays("2027-12-31", 1), "2028-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(toDateString(getSundayOfWeek("2026-01-01")), "2025-12-28");
});
