import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { runImport, type ImportItem, type ImportSource } from "@/lib/importRun";

interface Sent {
  recipes: { name: string; photos?: unknown[] }[];
  options: { run: string; addedUrls: string[]; visibility: string };
}

let sent: Sent[] = [];
/** What the server does with each part; the default takes everything. */
let answer: (part: Sent, n: number) => Response | Promise<Response>;
const took = (part: Sent) =>
  Response.json({ rows: part.recipes.map((r, index) => ({ index, name: r.name, status: "imported", photos: r.photos?.length ?? 0 })) });

beforeEach(() => {
  sent = [];
  answer = took;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const part = JSON.parse(String(init.body)) as Sent;
    sent.push(part);
    return answer(part, sent.length);
  }) as typeof fetch;
});

const source = (count: number, make: (n: number) => ImportItem = (n) => ({ recipe: { name: `R${n}` } })): ImportSource => ({
  count,
  read: async (n) => make(n),
});
const options = { visibility: "shared", allowDuplicates: false } as const;

it("sends a big file in parts and adds up what came back", async () => {
  const seen: number[] = [];
  const { summary, error } = await runImport(source(120), options, { onProgress: (n) => seen.push(n) });
  assert.equal(error, null);
  assert.deepEqual(sent.map((p) => p.recipes.length), [50, 50, 20]);
  assert.equal(new Set(sent.map((p) => p.options.run)).size, 1);
  assert.equal(summary.imported, 120);
  assert.deepEqual(summary.rows.map((r) => r.index), [...Array(120).keys()]);
  assert.ok(seen.every((n, i) => i === 0 || n >= seen[i - 1]!));
});

it("keeps parts small when there are photos, and sends a huge recipe alone", async () => {
  const photo = (size: number) => [{ data: "x".repeat(size) }];
  const sizes = [1_000_000, 1_000_000, 1_000_000, 9_000_000, 10];
  await runImport(source(5, (n) => ({ recipe: { name: `R${n}` }, photos: photo(sizes[n]!) })), options);
  assert.deepEqual(sent.map((p) => p.recipes.map((r) => r.name).join()), ["R0,R1", "R2", "R3", "R4"]);
});

it("one recipe that can't be read, or is left out, doesn't stop the rest", async () => {
  const { summary } = await runImport(
    {
      count: 4,
      read: async (n) => {
        if (n === 1) throw new Error("Damaged.");
        if (n === 2) return { leftOut: "In the trash.", name: "Old" };
        return { recipe: { name: `R${n}` }, photoProblems: n === 3 ? ["Photo 1 couldn't be read."] : [] };
      },
    },
    options
  );
  assert.deepEqual(summary.rows.map((r) => r.status), ["imported", "failed", "skipped", "imported"]);
  assert.equal(summary.rows[1]!.reason, "Damaged.");
  assert.deepEqual(summary.rows[3]!.photoProblems, ["Photo 1 couldn't be read."]);
});

it("tells later parts which addresses this file has just added", async () => {
  const at = (n: number) => `https://a.example/${n < 60 ? "one" : n}`;
  await runImport(source(110, (n) => ({ recipe: { name: `R${n}`, sourceUrl: at(n) } })), options);
  assert.deepEqual(sent.map((p) => p.options.addedUrls), [[], ["https://a.example/one"], []]);
});

it("tries a lost part again, then stops and says what was done", { timeout: 20_000 }, async () => {
  answer = (part, n) => (n === 2 ? Promise.reject(new TypeError("network")) : took(part));
  const once = await runImport(source(70), options);
  assert.equal(once.error, null);
  assert.equal(once.summary.imported, 70);

  sent = [];
  answer = (part, n) => (n >= 2 ? Promise.reject(new TypeError("network")) : took(part));
  const gone = await runImport(source(170), options);
  assert.match(gone.error!, /Lost touch/);
  assert.equal(gone.summary.imported, 50);
  assert.equal(sent.length, 3);

  // It may have arrived all the same, and with duplicates allowed it would go in twice.
  sent = [];
  assert.ok((await runImport(source(170), { ...options, allowDuplicates: true })).error);
  assert.equal(sent.length, 2);
});

it("explains a proxy's refusal, and stops when asked", async () => {
  answer = () => new Response("<html>413</html>", { status: 413, headers: { "Content-Type": "text/html" } });
  assert.match((await runImport(source(1), options)).error!, /reverse proxy/);

  answer = took;
  sent = [];
  const stop = new AbortController();
  const { stopped, summary } = await runImport(source(500), options, {
    signal: stop.signal,
    onProgress: (done) => done >= 100 && stop.abort(),
  });
  assert.equal(stopped, true);
  assert.equal(summary.imported, 100);
  assert.equal(sent.length, 2);
});
