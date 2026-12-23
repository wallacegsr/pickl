import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { recipes } from "@/db/schema";
import { planEntrySchema } from "@/lib/validators";
import { getWeekPlan, normalizePlanNote, setPlanEntry } from "@/lib/plan";
import { attachMyCooks, forPlanGrid } from "@/lib/planRatings";
import { viewerToday } from "@/lib/viewerToday";
import { getWeekDays, requestedWeek } from "@/lib/dates";
import { ensureRecurringThrough } from "@/lib/recurring";
import { resolvePlanContext } from "@/lib/planContext";

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const week = requestedWeek(req.nextUrl.searchParams.get("week"), await viewerToday());
  const scopeParam = req.nextUrl.searchParams.get("scope");
  const targetUserId = req.nextUrl.searchParams.get("userId");

  const resolved = resolvePlanContext(session.user, scopeParam, targetUserId, "read");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  ensureRecurringThrough(resolved.context.householdId, getWeekDays(week)[6]!.date);
  // With the viewer's own ratings of the meals already eaten — the page does
  // the same, so the grid looks the same after a refetch as on first load.
  const plan = attachMyCooks(
    getWeekPlan(resolved.context.householdId, week, resolved.context.scope, resolved.context.userId),
    session.user.id,
    await viewerToday()
  );

  return NextResponse.json({
    week,
    scope: resolved.context.scope,
    userId: resolved.context.userId || null,
    days: forPlanGrid(plan),
  });
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => null);
  const parsed = planEntrySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const { date, scope, mealType, userId } = parsed.data;
  // A note wins over recipes: the slot holds one or the other.
  const note = normalizePlanNote(parsed.data.note);
  const recipeIds = note ? [] : parsed.data.recipeIds;

  // A day that has passed is history, and history is what the reports read.
  // Changing it now would rewrite what the household actually ate, so past
  // slots are read-only here — the one place a person edits a slot by hand.
  const today = (await viewerToday());
  if (date < today) {
    return NextResponse.json(
      { error: "That day has already passed, so its meals can't be changed." },
      { status: 409 }
    );
  }

  const resolved = resolvePlanContext(session.user, scope, userId, "write");
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  if (recipeIds.length > 0) {
    // Checked in one query rather than a loop: a slot holds few recipes, but
    // a caller can send any list and each one still has to exist.
    const found = db
      .select({ id: recipes.id })
      .from(recipes)
      .where(
        and(
          eq(recipes.householdId, resolved.context.householdId),
          inArray(recipes.id, recipeIds)
        )
      )
      .all();
    if (found.length !== new Set(recipeIds).size) {
      return NextResponse.json({ error: "Recipe not found" }, { status: 404 });
    }
  }

  const updated = setPlanEntry({
    householdId: resolved.context.householdId,
    date,
    today,
    scope: resolved.context.scope,
    userId: resolved.context.userId,
    mealType,
    recipeIds,
    note,
    actingUserId: session.user.id,
    action: note ? "plan_note" : recipeIds.length > 0 ? "manual_set" : "manual_clear",
  });

  return NextResponse.json(updated);
}
