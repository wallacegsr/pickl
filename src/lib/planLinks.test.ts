import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { itemHref, SIDEBAR_ITEMS } from "@/components/nav/navItems";
import { getRemainingDaysInWeek, requestedWeek } from "@/lib/dates";
import { planHref, weekName, weeksFromNow } from "@/lib/planLinks";

// A Wednesday; its week is 20 to 26 December.
const TODAY = "2026-12-23";

describe("requestedWeek", () => {
  it("takes any day of a week to that week's Sunday", () => {
    for (const day of ["2026-12-27", "2026-12-31", "2027-01-02"]) assert.equal(requestedWeek(day, TODAY), "2026-12-27");
  });

  it("means this week when it is missing or not a date", () => {
    for (const param of [undefined, null, "", "abc", "2026-02-30", "2026-13-01", "2026-12-23T00:00", ["2026-12-31", "x"]])
      assert.equal(requestedWeek(param, TODAY), "2026-12-20");
  });
});

describe("weekName", () => {
  it("counts weeks from Sunday to Saturday, not in sevens from today", () => {
    assert.equal(weekName("2026-12-20", TODAY), "This week");
    assert.equal(weekName("2026-12-26", TODAY), "This week");
    assert.equal(weekName("2026-12-27", TODAY), "Next week");
    assert.equal(weekName("2026-12-19", TODAY), "Last week");
    assert.equal(weekName("2027-01-10", TODAY), "In 3 weeks");
    assert.equal(weekName("2026-12-06", TODAY), "2 weeks ago");
  });

  it("is not thrown by the clocks changing", () => {
    // Both ends of the US and European changes in 2026.
    for (const [from, to] of [["2026-03-04", "2026-03-11"], ["2026-03-25", "2026-04-01"], ["2026-10-28", "2026-11-04"]])
      assert.equal(weeksFromNow(to!, from!), 1);
  });
});

describe("planHref", () => {
  it("leaves this week out, so the link never goes stale", () => {
    assert.equal(planHref("/plan", { week: "2026-12-20", today: TODAY, scope: "shared" }), "/plan?scope=shared");
  });

  it("names another week by its Sunday, and whose plan it is", () => {
    assert.equal(
      planHref("/shopping", { week: "2026-12-30", today: TODAY, scope: "private", userId: "u1" }),
      "/shopping?week=2026-12-27&scope=private&userId=u1"
    );
  });
});

describe("the menu", () => {
  const plan = SIDEBAR_ITEMS.find((i) => i.href === "/plan")!;
  const shopping = SIDEBAR_ITEMS.find((i) => i.href === "/shopping")!;
  const search = new URLSearchParams("week=2026-12-27&scope=private&userId=u1");

  it("takes the week along to the shopping list", () => {
    assert.equal(itemHref(shopping, "/plan", search), "/shopping?week=2026-12-27&scope=private&userId=u1");
  });

  it("comes back to this week from the page you are on", () => {
    assert.equal(itemHref(plan, "/plan", search), "/plan?scope=private&userId=u1");
  });
});

describe("getRemainingDaysInWeek", () => {
  it("is the rest of this week, all of a later one, and none of a past one", () => {
    const dates = (weekOf?: string) => getRemainingDaysInWeek(TODAY, weekOf).map((d) => d.date);
    assert.deepEqual(dates(), ["2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26"]);
    assert.equal(dates("2026-12-30").length, 7);
    assert.equal(dates("2026-12-30")[0], "2026-12-27");
    assert.deepEqual(dates("2026-12-19"), []);
  });
});
