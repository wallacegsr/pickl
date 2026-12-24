import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import * as device from "@/lib/savedShopping";
import type { SavedList } from "@/lib/savedShopping";
import { applyChanges, type ShoppingChange, type ShoppingListData } from "@/lib/shoppingChanges";
import * as outbox from "@/lib/shoppingOutbox";
import { clearToasts, currentToasts } from "@/lib/toast";

/**
 * The browser's half of the shopping list: what is waiting to be sent, and
 * the copy kept on the device. Run against just enough of a browser to hold
 * them, with the server's answers written out.
 */

const storage = new Map<string, string>();
const on = new Map<string, (e: unknown) => void>();
const browser = {
  localStorage: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  },
  addEventListener: (type: string, fn: (e: unknown) => void) => void on.set(type, fn),
};
Object.assign(globalThis, {
  window: browser,
  document: { addEventListener: () => {}, visibilityState: "visible" },
});

interface Sent {
  account: string;
  scope: string;
  changes: (ShoppingChange & { ageMs: number })[];
}
let sent: Sent[] = [];
let answer: (body: Sent) => Response | Promise<Response>;
const saved = (body: Sent) => Response.json({ results: body.changes.map(() => ({ status: "saved" })) });
const noSignal = () => {
  throw new TypeError("Failed to fetch");
};
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(String(init!.body)) as Sent;
  sent.push(body);
  return answer(body);
};

const HOUSEHOLD = { scope: "shared" as const, userId: "" };
const tick = (ingredientText: string, onHand = true): ShoppingChange => ({
  kind: "line", date: "2026-12-26", mealType: "dinner", recipeId: "curry", ingredientText, onHand,
});
const list = (...ticked: string[]): ShoppingListData => ({
  days: [
    {
      date: "2026-12-26",
      dayOfWeek: "Saturday",
      meals: [
        {
          mealType: "dinner", recipeId: "curry", recipeName: "Curry",
          ingredients: ["onions", "rice"].map((ingredientText) => ({ ingredientText, onHand: ticked.includes(ingredientText) })),
        },
      ],
    },
  ],
  extras: [],
  staples: [],
  aisleCorrections: {},
});
const tickedIn = (data: ShoppingListData) =>
  data.days.flatMap((d) => d.meals.flatMap((m) => m.ingredients.filter((i) => i.onHand).map((i) => i.ingredientText)));
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const waiting = () => outbox.outboxState().changes.filter((c) => c.savedAt === undefined).map((c) => c.change);
const copy = (more: Partial<SavedList> = {}): SavedList => ({
  owner: HOUSEHOLD, range: { from: "2026-12-20", to: "2026-12-29" }, picked: false, asOf: 1, data: list(), ...more,
});

beforeEach(() => {
  outbox.closeOutbox();
  clearToasts();
  storage.clear();
  sent = [];
  answer = saved;
  outbox.openOutbox("sam");
});

describe("sending", () => {
  it("sends a change at once, as the person who made it", async () => {
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0]!.account, "sam");
    assert.equal(outbox.hasUnsent(), false);
  });

  it("keeps changes through a lost signal and a closed app, and only the last word on each", async () => {
    answer = noSignal;
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    outbox.makeChanges(HOUSEHOLD, [tick("rice")]);
    await settle();
    outbox.makeChanges(HOUSEHOLD, [tick("onions", false)]);
    await settle();
    assert.equal(outbox.outboxState().link, "unreachable");
    assert.deepEqual(waiting(), [tick("rice"), tick("onions", false)]);
    assert.deepEqual(device.readQueue("sam").map((c) => c.change), waiting());

    answer = saved;
    sent = [];
    on.get("online")!({});
    await settle();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]!.changes.map(({ ageMs, ...c }) => (assert.ok(ageMs >= 0), c)), [tick("rice"), tick("onions", false)]);
    assert.equal(outbox.outboxState().link, "ok");
    assert.ok(outbox.outboxState().backAt);
    assert.deepEqual(device.readQueue("sam"), []);
  });

  it("sends what is made while the last lot is on its way", async () => {
    let reply!: () => void;
    answer = (body) => new Promise((resolve) => (reply = () => resolve(saved(body))));
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    outbox.makeChanges(HOUSEHOLD, [tick("rice")]);
    answer = saved;
    reply();
    await settle();
    assert.deepEqual(sent.map((s) => s.changes.length), [1, 1]);
    assert.equal(outbox.hasUnsent(), false);
  });

  it("puts back what the server won't have, says why, and keeps the rest", async () => {
    answer = (body) =>
      Response.json({
        results: body.changes.map((c) => (c.kind === "add" ? { status: "refused", error: "This week's list is full." } : { status: "saved" })),
      });
    outbox.makeChanges(HOUSEHOLD, [tick("onions"), { kind: "add", id: "x", week: "2026-12-26", text: "milk" }]);
    await settle();
    assert.deepEqual(outbox.outboxState().changes.map((c) => c.change), [tick("onions")]);
    assert.deepEqual(currentToasts().map((t) => t.text), ["This week's list is full."]);
    assert.equal(outbox.outboxState().stale, 1);
  });

  it("doesn't take somebody else's page for an answer", async () => {
    answer = () => new Response("<h1>Welcome to café Wi-Fi</h1>", { headers: { "Content-Type": "text/html" } });
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    assert.deepEqual(waiting(), [tick("onions")]);
  });

  it("stops when signed out, and keeps the changes but not the copies", async () => {
    device.saveList("sam", copy());
    answer = () => Response.json({ error: "Unauthorized" }, { status: 401 });
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    outbox.makeChanges(HOUSEHOLD, [tick("rice")]);
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(outbox.outboxState().link, "signed-out");
    assert.equal(device.readSavedLists(), null);
    assert.equal(device.readQueue("sam").length, 2);
  });
});

describe("what stays on the device", () => {
  it("is read back only by whoever it belongs to, and is gone once someone else signs in", async () => {
    answer = noSignal;
    device.saveList("sam", copy());
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    assert.deepEqual(device.readQueue("robin"), []);
    outbox.openOutbox("robin");
    assert.equal(outbox.outboxState().changes.length, 0);
    assert.equal(device.readSavedLists(), null);
    assert.deepEqual(device.readQueue("sam"), []);
  });

  it("is all gone after signing out", async () => {
    device.saveList("sam", copy());
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    outbox.closeOutbox();
    assert.equal(storage.size, 0);
  });

  it("has a tick in it as soon as the server does", async () => {
    device.saveList("sam", copy());
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    assert.deepEqual(tickedIn(device.readSavedLists()!.lists[0]!.data), ["onions"]);
  });

  it("keeps the newest few lists, and makes room when storage is full", () => {
    for (let n = 1; n <= 8; n++) {
      const day = `2026-12-0${n}`;
      device.saveList("sam", copy({ range: { from: day, to: day }, picked: true, asOf: n }));
    }
    assert.deepEqual(device.readSavedLists()!.lists.map((l) => l.asOf), [8, 7, 6, 5, 4, 3]);
    const { setItem } = browser.localStorage;
    browser.localStorage.setItem = (k, v) => {
      if (v.length > 700) throw new DOMException("full", "QuotaExceededError");
      setItem(k, v);
    };
    device.saveList("sam", copy({ asOf: 9 }));
    browser.localStorage.setItem = setItem;
    const kept = device.readSavedLists()!.lists.map((l) => l.asOf);
    assert.equal(kept[0], 9);
    assert.ok(kept.length < 6);
  });

  it("picks the copy with the most of the days asked for", () => {
    const thisWeek = copy();
    const nextWeek = copy({ range: { from: "2026-12-27", to: "2027-01-02" }, asOf: 5 });
    const mine = copy({ owner: { scope: "private", userId: "sam" }, asOf: 9 });
    const lists = [thisWeek, nextWeek, mine];
    assert.equal(device.bestSavedList(lists, HOUSEHOLD, { from: "2026-12-20", to: "2026-12-30" }), thisWeek);
    assert.equal(device.bestSavedList(lists, HOUSEHOLD, { from: "2026-12-27", to: "2027-01-02" }), nextWeek);
    assert.equal(device.bestSavedList(lists, HOUSEHOLD, { from: "2027-03-01", to: "2027-03-07" }), null);
    assert.equal(device.bestSavedList(lists, { scope: "private", userId: "sam" }, { from: "2026-12-20", to: "2026-12-26" }), mine);
  });
});

describe("laying changes over a list", () => {
  it("covers a change until a copy asked for after it was saved", async () => {
    const before = performance.now();
    outbox.makeChanges(HOUSEHOLD, [tick("onions")]);
    await settle();
    const { changes } = outbox.outboxState();
    // An answer that was already on its way doesn't have the tick in it.
    assert.deepEqual(tickedIn(applyChanges(list(), outbox.changesSince(changes, HOUSEHOLD, before))), ["onions"]);
    // One asked for since does, and by now may say someone unticked it.
    assert.deepEqual(outbox.changesSince(changes, HOUSEHOLD, performance.now()), []);
    assert.deepEqual(outbox.changesSince(changes, { scope: "private", userId: "sam" }, before), []);
  });

  it("adds, ticks and removes in the order it happened", () => {
    const add: ShoppingChange = { kind: "add", id: "m", week: "2026-12-26", text: "milk" };
    const ticked = applyChanges(list("rice"), [add, add, { kind: "extra", id: "m", onHand: true }, tick("rice", false)]);
    assert.deepEqual(ticked.extras, [{ id: "m", text: "milk", onHand: true, week: "2026-12-20" }]);
    assert.deepEqual(tickedIn(ticked), []);
    assert.deepEqual(applyChanges(ticked, [{ kind: "remove", id: "m" }]).extras, []);
  });
});
