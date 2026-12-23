import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getDaysBetween } from "@/lib/dates";
import { planHref } from "@/lib/planLinks";
import { dayNamer } from "@/lib/shoppingCombine";
import {
  dayToAddTo,
  loadedRange,
  MAX_SHOPPING_DAYS,
  rangeLength,
  requestedRange,
  shownRange,
  weekTouches,
} from "@/lib/shoppingDates";
import { shoppingListFilename } from "@/lib/shoppingListExport";

// A Wednesday; its week is 20 to 26 December.
const TODAY = "2026-12-23";

describe("requestedRange", () => {
  it("takes two real dates, whichever way round", () => {
    const range = { from: "2026-12-30", to: "2027-01-02" };
    assert.deepEqual(requestedRange(range.from, range.to), range);
    assert.deepEqual(requestedRange(range.to, range.from), range);
    assert.deepEqual(requestedRange(TODAY, TODAY), { from: TODAY, to: TODAY });
  });

  it("is nothing when either is missing or not a date", () => {
    for (const bad of [undefined, null, "", "soon", "2026-02-30", ["2026-12-23", "x"]]) {
      assert.equal(requestedRange(TODAY, bad), null);
      assert.equal(requestedRange(bad, TODAY), null);
    }
  });

  it("cuts a long one to what a list can hold", () => {
    const range = requestedRange("2026-01-01", "2030-01-01")!;
    assert.equal(range.from, "2026-01-01");
    assert.equal(rangeLength(range), MAX_SHOPPING_DAYS);
  });
});

describe("the days of a list", () => {
  it("loads this week through the end of the next seven days, and other weeks as they are", () => {
    assert.deepEqual(loadedRange("2026-12-20", TODAY), { from: "2026-12-20", to: "2026-12-29" });
    assert.deepEqual(loadedRange("2026-12-27", TODAY), { from: "2026-12-27", to: "2027-01-02" });
    // On a Sunday the next seven days are the week.
    assert.deepEqual(loadedRange("2026-12-20", "2026-12-20"), { from: "2026-12-20", to: "2026-12-26" });
  });

  it("has every quick choice inside what was loaded, on every day of a week", () => {
    for (const { date } of getDaysBetween("2026-12-20", "2026-12-26")) {
      const loaded = loadedRange(date, date);
      for (const days of ["today", "next7", "week"] as const) {
        const shown = shownRange(days, date);
        assert.ok(shown.from >= loaded.from && shown.to <= loaded.to, `${days} on ${date}`);
      }
    }
  });

  it("counts days across a year end and the clocks changing", () => {
    assert.equal(getDaysBetween("2026-12-30", "2027-01-02").length, 4);
    for (const [from, to] of [["2026-03-07", "2026-03-30"], ["2026-10-24", "2026-11-16"], ["2026-04-01", "2026-04-24"]]) {
      const days = getDaysBetween(from!, to!);
      assert.equal(days.length, 24);
      assert.equal(days.at(-1)!.date, to);
      assert.equal(new Set(days.map((d) => d.date)).size, 24);
    }
    assert.deepEqual(getDaysBetween("2026-12-30", "2026-12-29"), []);
  });
});

describe("things added by hand", () => {
  it("show on any list that touches their week", () => {
    const shows = (week: string) => (["today", "next7", "week"] as const).filter((d) => weekTouches(week, shownRange(d, TODAY)));
    assert.deepEqual(shows("2026-12-13"), []);
    assert.deepEqual(shows("2026-12-20"), ["today", "next7", "week"]);
    assert.deepEqual(shows("2026-12-27"), ["next7"]);
  });

  it("go under today when it is on the list, else the first day", () => {
    assert.equal(dayToAddTo({ from: "2026-12-20", to: "2026-12-29" }, TODAY), TODAY);
    assert.equal(dayToAddTo({ from: "2026-12-30", to: "2027-01-04" }, TODAY), "2026-12-30");
  });
});

it("links to picked dates by both ends, even in this week", () => {
  const range = { from: "2026-12-24", to: "2027-01-03" };
  assert.equal(
    planHref("/shopping", { range, today: TODAY, scope: "private", userId: "u1" }),
    "/shopping?from=2026-12-24&to=2027-01-03&scope=private&userId=u1"
  );
});

it("adds the day of the month only when a weekday comes round twice", () => {
  const names = (from: string, to: string) => {
    const days = getDaysBetween(from, to);
    return days.map(dayNamer(days));
  };
  assert.deepEqual(names("2026-12-23", "2026-12-29"), ["Wed", "Thu", "Fri", "Sat", "Sun", "Mon", "Tue"]);
  assert.equal(names("2026-12-23", "2026-12-30").at(-1), "Wed 30");
});

it("names a download after its days", () => {
  const range = { from: "2026-12-23", to: "2026-12-29" };
  assert.equal(shoppingListFilename(range, "next7", "txt"), "shopping-list-2026-12-23-next-7-days.txt");
  assert.equal(shoppingListFilename(range, "dates", "csv", "combined"), "shopping-list-2026-12-23-to-2026-12-29-combined.csv");
  // As it always was.
  assert.equal(shoppingListFilename({ from: "2026-12-20", to: "2026-12-26" }, "week", "txt"), "shopping-list-2026-12-20-week.txt");
});
