import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog } from "@/db/schema";
import { logAuditEntry } from "@/lib/audit";
import type { ImportSummary } from "@/lib/recipeImport";

type Totals = Pick<ImportSummary, "imported" | "skipped" | "failed" | "photos">;

/**
 * Imports under way: the import page sends a big file in parts, and one import
 * is one line in the audit log (see recipe_import in src/lib/audit.ts). Kept
 * in memory only, since all that is lost with it is the joining up: after a
 * restart the rest of an import gets a line of its own.
 */
const underWay = new Map<string, { userId: string; auditId: string | null; totals: Totals }>();
const MAX_UNDER_WAY = 100;

/** Logs one request's worth of an import. `run` is the page's id for the whole of it. */
export function recordImport(userId: string, summary: Totals, run?: string) {
  const known = run ? underWay.get(run) : undefined;
  const earlier = known?.userId === userId ? known : undefined;
  const add = (key: keyof Totals) => (earlier?.totals[key] ?? 0) + summary[key];
  const totals = { imported: add("imported"), skipped: add("skipped"), failed: add("failed"), photos: add("photos") };

  let auditId = earlier?.auditId ?? null;
  if (auditId) {
    db.update(auditLog)
      .set({ notes: describe(totals) })
      .where(and(eq(auditLog.id, auditId), eq(auditLog.userId, userId)))
      .run();
  } else if (totals.imported > 0 || totals.failed > 0 || totals.photos > 0) {
    auditId = logAuditEntry({ userId, action: "recipe_import", notes: describe(totals) });
  }

  if (!run || (known && !earlier)) return;
  if (!known && underWay.size >= MAX_UNDER_WAY) underWay.delete(underWay.keys().next().value!);
  underWay.set(run, { userId, auditId, totals });
}

function describe({ imported, skipped, failed, photos }: Totals): string {
  return (
    `Imported ${imported} recipe(s)` +
    (skipped ? `, skipped ${skipped} already in the jar` : "") +
    (photos ? `, stored ${photos} photo(s)` : "") +
    (failed ? `, ${failed} could not be read` : "")
  );
}
