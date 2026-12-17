import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { suspensionError } from "@/lib/households";
import { deleteCook, MAX_RATING, MIN_RATING, updateCook } from "@/lib/cookLog";

/** Changes or removes one of your own "We made it" records. Someone else's is a 404. */

const patchSchema = z.object({
  rating: z.number().int().min(MIN_RATING).max(MAX_RATING).nullable().optional(),
  note: z.string().max(2000, "Keep the note under 2,000 characters.").nullable().optional(),
});

async function context() {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) } as const;
  const householdId = householdScope(session.user);
  if (!householdId) return { error: NextResponse.json({ error: "Not found." }, { status: 404 }) } as const;
  const suspended = suspensionError(householdId);
  if (suspended) return { error: NextResponse.json({ error: suspended.error }, { status: suspended.status }) } as const;
  return { user: session.user, householdId } as const;
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await context();
  if ("error" in ctx) return ctx.error;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  const result = updateCook(ctx.user, ctx.householdId, params.id, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ cook: result.cook });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const ctx = await context();
  if ("error" in ctx) return ctx.error;
  const result = deleteCook(ctx.user, ctx.householdId, params.id);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
