import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requestedWeek } from "@/lib/dates";
import { viewerToday } from "@/lib/viewerToday";
import { buildShoppingList, shoppingListSupport } from "@/lib/shoppingList";
import { requestedRange, SHOPPING_DAYS, shownRange, weekRange, type ShoppingDays } from "@/lib/shoppingDates";
import { listExtrasBetween } from "@/lib/shoppingExtras";
import { resolvePlanContext } from "@/lib/planContext";
import { buildCombinedList, daysInUnits, daysWithoutStaples } from "@/lib/shoppingCombine";
import { unitsFor } from "@/lib/unitPreference";
import {
  buildCombinedCsv,
  buildCombinedText,
  buildShoppingListCsv,
  buildShoppingListText,
  shoppingListFilename,
} from "@/lib/shoppingListExport";

/**
 * Server-rendered shopping list download.
 *
 * The panel already builds this file in the browser with `Blob` +
 * `URL.createObjectURL`, which works fine in a desktop browser but is a dead
 * end inside an Android WebView: a `blob:` URL never reaches the host app's
 * DownloadListener, so the button does nothing. Serving the same bytes from a
 * real URL with Content-Disposition lets the shell hand it to Android's
 * DownloadManager like any other file.
 *
 * The formatting is not reimplemented -- this shares the exact builders the
 * client uses, so the two paths cannot drift apart.
 *
 * Read access only, matching GET /api/shopping-list: exporting a checklist
 * discloses nothing the panel does not already show.
 *
 * `view` follows the panel's By meal | Combined switch: `meal` (the default,
 * and the file this route has always produced) or `combined`, by aisle.
 * Either way, lines a pantry staple covers are left out — they are not
 * things to buy.
 *
 * Amounts are in the units whoever is asking has chosen, as on their screen.
 *
 * The days are the panel's too: `from` and `to` when dates were picked,
 * otherwise `mode` — `today`, `next7`, or `week` for the week `week` is in.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const today = await viewerToday();

  const mode = (params.get("mode") || "week") as ShoppingDays;
  if (!SHOPPING_DAYS.includes(mode)) {
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  }
  const picked = requestedRange(params.get("from"), params.get("to"));
  const range = picked ?? (mode === "week" ? weekRange(requestedWeek(params.get("week"), today)) : shownRange(mode, today));

  const formatParam = params.get("format") || "txt";
  if (formatParam !== "txt" && formatParam !== "csv") {
    return NextResponse.json({ error: "Invalid format" }, { status: 400 });
  }

  const viewParam = params.get("view") || "meal";
  if (viewParam !== "meal" && viewParam !== "combined") {
    return NextResponse.json({ error: "Invalid view" }, { status: 400 });
  }

  const resolved = resolvePlanContext(
    session.user,
    params.get("scope"),
    params.get("userId"),
    "read"
  );
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const days = buildShoppingList(
    resolved.context.householdId,
    range,
    resolved.context.scope,
    resolved.context.userId
  );

  // Extras belong to the week rather than a day, so "today" includes them too:
  // they are what this trip to the shop is for.
  const extras = listExtrasBetween(resolved.context, range);
  const { staples, aisleCorrections } = shoppingListSupport(resolved.context.householdId);
  const units = unitsFor(session.user.id);
  let body: string;
  if (viewParam === "combined") {
    const list = buildCombinedList(days, extras, { staples, aisleCorrections, units });
    body = formatParam === "csv" ? buildCombinedCsv(list) : buildCombinedText(list);
  } else {
    const toBuy = daysInUnits(daysWithoutStaples(days, staples), units);
    body = formatParam === "csv" ? buildShoppingListCsv(toBuy, extras) : buildShoppingListText(toBuy, extras);
  }
  const mime = formatParam === "csv" ? "text/csv" : "text/plain";
  const filename = shoppingListFilename(range, picked ? "dates" : mode, formatParam, viewParam);

  return new NextResponse(body, {
    headers: {
      "Content-Type": `${mime}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
