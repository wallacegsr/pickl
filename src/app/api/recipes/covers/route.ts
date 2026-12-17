import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import { recipes } from "@/db/schema";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { coverPhotoIds } from "@/lib/recipeImages";

/** More than any one screen asks for; keeps the IN list bounded. */
const MAX_IDS = 50;

/**
 * GET /api/recipes/covers?ids=a,b,c → `{ covers: { [recipeId]: photoId } }`
 *
 * Cover photo ids for a few recipes, so a client widget that already knows
 * which recipes it is showing (the dashboard's Recipe quick look) can draw
 * their thumbnails without the plan page having to ship a photo id for every
 * recipe in the pool. Ids only; the bytes come from the image route.
 *
 * Only recipes the viewer can read are answered — shared, or their own
 * private ones, in their household. Anything else is simply absent, the same
 * as a recipe with no photo, so the response says nothing about whether
 * someone else's private recipe exists.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);

  const ids = [
    ...new Set(
      (req.nextUrl.searchParams.get("ids") ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter((id) => id && id.length <= 100)
    ),
  ].slice(0, MAX_IDS);
  if (!householdId || ids.length === 0) return NextResponse.json({ covers: {} });

  const readable = db
    .select({ id: recipes.id })
    .from(recipes)
    .where(
      and(
        inArray(recipes.id, ids),
        eq(recipes.householdId, householdId),
        or(eq(recipes.visibility, "shared"), eq(recipes.ownerUserId, session.user.id))
      )
    )
    .all()
    .map((r) => r.id);

  return NextResponse.json(
    { covers: Object.fromEntries(coverPhotoIds(readable)) },
    { headers: { "Cache-Control": "private, no-store" } }
  );
}
