import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { requestedWeek } from "@/lib/dates";
import { viewerToday } from "@/lib/viewerToday";
import { buildShoppingListWeek, shoppingListSupport } from "@/lib/shoppingList";
import { listExtras } from "@/lib/shoppingExtras";
import { resolvePlanContext } from "@/lib/planContext";
import { buildCombinedList, daysWithoutStaples } from "@/lib/shoppingCombine";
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
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const week = requestedWeek(params.get("week"), await viewerToday());

  const modeParam = params.get("mode") || "week";
  if (modeParam !== "today" && modeParam !== "week") {
    return NextResponse.json({ error: "Invalid mode" }, { status: 400 });
  }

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

  const allDays = buildShoppingListWeek(
    resolved.context.householdId,
    week,
    resolved.context.scope,
    resolved.context.userId
  );

  // Mirrors the panel's `visibleDays`: "today" narrows to the current date,
  // and falls back to an empty list when today is outside the requested week.
  const today = (await viewerToday());
  const days =
    modeParam === "today" ? allDays.filter((day) => day.date === today) : allDays;

  // Extras belong to the week rather than a day, so "today" includes them too:
  // they are what this trip to the shop is for.
  const extras = listExtras(resolved.context, week);
  const { staples, aisleCorrections } = shoppingListSupport(resolved.context.householdId);
  let body: string;
  if (viewParam === "combined") {
    const list = buildCombinedList(days, extras, { staples, aisleCorrections });
    body = formatParam === "csv" ? buildCombinedCsv(list) : buildCombinedText(list);
  } else {
    const toBuy = daysWithoutStaples(days, staples);
    body = formatParam === "csv" ? buildShoppingListCsv(toBuy, extras) : buildShoppingListText(toBuy, extras);
  }
  const mime = formatParam === "csv" ? "text/csv" : "text/plain";
  const filename = shoppingListFilename(modeParam === "today" ? today : week, modeParam, formatParam, viewParam);

  return new NextResponse(body, {
    headers: {
      "Content-Type": `${mime}; charset=utf-8`,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
