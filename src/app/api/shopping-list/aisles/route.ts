import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { isAisleId } from "@/lib/aisles";
import { clearAisleCorrection, setAisleCorrection } from "@/lib/aisleCorrections";
import { suspensionError } from "@/lib/households";
import { canViewSharedCalendar, householdScope } from "@/lib/permissions";
import { foodKeySchema } from "@/lib/validators";

/**
 * The household's aisle corrections: "Move to aisle…" on an item of the
 * Combined shopping list, and "Reset to default".
 *
 * Who may: anyone who may tick the household's list, which is the rule for
 * every shopping-list change — a checklist, not a plan edit, so seeing the
 * list is enough (canViewSharedCalendar). Corrections are household-wide, like
 * the shop everyone walks round, so the household list's rule is the one that
 * applies even when the move was made from a private list.
 *
 * No audit row: where the eggs are kept is an arrangement preference, like a
 * dashboard layout, not a change to anything the household plans or eats.
 * Anyone can see and undo it in one tap.
 */

async function household(): Promise<string | NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const householdId = householdScope(session.user);
  if (!householdId) {
    return NextResponse.json({ error: "This account is not part of a household." }, { status: 403 });
  }
  if (!canViewSharedCalendar(session.user)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const suspended = suspensionError(householdId);
  if (suspended) return NextResponse.json({ error: suspended.error }, { status: suspended.status });
  return householdId;
}

const putSchema = z.object({
  foodKey: foodKeySchema,
  aisle: z.string().refine(isAisleId, "Unknown aisle"),
});

export async function PUT(req: NextRequest) {
  const householdId = await household();
  if (householdId instanceof NextResponse) return householdId;

  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  const { foodKey, aisle } = parsed.data;
  if (!isAisleId(aisle)) return NextResponse.json({ error: "Unknown aisle" }, { status: 400 });

  setAisleCorrection(householdId, foodKey, aisle);
  return NextResponse.json({ foodKey, aisle });
}

/** `?foodKey=` — back to the built-in guess. Deleting what is not there is fine. */
export async function DELETE(req: NextRequest) {
  const householdId = await household();
  if (householdId instanceof NextResponse) return householdId;

  const parsed = foodKeySchema.safeParse(req.nextUrl.searchParams.get("foodKey") ?? "");
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }
  clearAisleCorrection(householdId, parsed.data);
  return NextResponse.json({ foodKey: parsed.data, reset: true });
}
