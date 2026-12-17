import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { getRatingCooks, getRatingRecipeRows, getRatingsReport, toCsv } from "@/lib/reports";

/**
 * The Ratings report: best rated, least liked, most cooked and recent notes,
 * from the cook log. See the Ratings section of src/lib/reports.ts for what
 * is visible to whom (in short: only recipes you can read).
 *
 * Query: startDate, endDate (YYYY-MM-DD, the day cooked), tag, and for an
 * admin userId (whose records). Scope and meal type are accepted and ignored
 * — they describe plan slots, not cooks.
 *
 * `format=csv` exports one row per recipe (average, ratings, times cooked,
 * last cooked). `format=csv&rows=cooks` exports every record instead — who,
 * what, when, stars and note — since that is the lossless version and the
 * one a spreadsheet can re-slice. The four ranked lists themselves are views
 * of those rows, not separate data, so they have no CSV of their own.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sp = req.nextUrl.searchParams;
  const filters = {
    startDate: sp.get("startDate") || undefined,
    endDate: sp.get("endDate") || undefined,
    tag: sp.get("tag") || undefined,
    userId: isAdmin(session.user) ? sp.get("userId") || undefined : undefined,
  };

  if (sp.get("format") === "csv") {
    const everyCook = sp.get("rows") === "cooks";
    const csv = everyCook
      ? toCsv(
          ["date", "userName", "recipeName", "scope", "rating", "note"],
          getRatingCooks(session.user, filters)
        )
      : toCsv(
          ["recipeName", "scope", "average", "ratings", "cooks", "lastCooked"],
          getRatingRecipeRows(session.user, filters)
        );
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${everyCook ? "cook-log" : "ratings"}.csv"`,
      },
    });
  }

  return NextResponse.json(getRatingsReport(session.user, filters));
}
