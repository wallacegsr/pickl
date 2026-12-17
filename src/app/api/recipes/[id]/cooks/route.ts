import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { findReadableRecipe } from "@/lib/recipes";
import { listCooksForRecipe, MAX_RATING, MIN_RATING, ratingSummaries, recordCook } from "@/lib/cookLog";
import { viewerToday } from "@/lib/viewerToday";

/**
 * "We made it" for one recipe: GET lists who cooked it and how it went, POST
 * records a cook (optionally for a planned meal, which then cannot be rated
 * twice by the same person — a second POST changes the first).
 */

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  // Unreadable and nonexistent look the same, as on every recipe route.
  if (!householdId || !findReadableRecipe(householdId, session.user.id, params.id)) {
    return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
  }
  const summary = ratingSummaries(householdId, [params.id]).get(params.id) ?? null;
  return NextResponse.json({
    cooks: listCooksForRecipe(householdId, params.id, session.user.id),
    summary,
  });
}

const postSchema = z.object({
  planEntryId: z.string().min(1).max(100).nullable().optional(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Give the date as YYYY-MM-DD.")
    .nullable()
    .optional(),
  rating: z.number().int().min(MIN_RATING).max(MAX_RATING).nullable().optional(),
  note: z.string().max(2000, "Keep the note under 2,000 characters.").nullable().optional(),
});

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });

  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }

  const result = recordCook({
    user: session.user,
    householdId,
    recipeId: params.id,
    today: await viewerToday(),
    planEntryId: parsed.data.planEntryId ?? null,
    date: parsed.data.date ?? null,
    rating: parsed.data.rating ?? null,
    note: parsed.data.note ?? null,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ cook: result.cook }, { status: 201 });
}
