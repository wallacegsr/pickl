/**
 * Runs once when the server starts (Next.js calls `register` at boot).
 *
 * Pickl's one background job lives here: the hourly pass that keeps repeating
 * meals written into the plan a few weeks ahead (src/lib/recurring.ts). Being
 * ahead matters for the readers that never open the plan page: the iCal feed,
 * Google Calendar and the shopping list.
 *
 * Only in the Node.js runtime (the database is a native module), and never
 * while `next build` is collecting pages: a build must not write to a
 * database. The timer is unref'd so it never keeps a stopping process alive.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (globalThis.__picklRecurringTimer) return;

  const HOUR = 60 * 60 * 1000;
  const run = async () => {
    try {
      const { applyRecurringMeals } = await import("@/lib/recurring");
      const placed = applyRecurringMeals();
      if (placed > 0) console.log(`[recurring] placed ${placed} repeating meal(s)`);
    } catch (err) {
      console.error("[recurring] pass failed:", err);
    }
  };

  // A minute after boot, so start-up (and its migrations) are out of the way,
  // then hourly. Hourly is plenty: each pass writes four weeks ahead, and a
  // newly saved rule is written straight away rather than waiting for this.
  setTimeout(run, 60 * 1000).unref();
  globalThis.__picklRecurringTimer = setInterval(run, HOUR);
  globalThis.__picklRecurringTimer.unref();
}

declare global {
  var __picklRecurringTimer: ReturnType<typeof setInterval> | undefined;
}
