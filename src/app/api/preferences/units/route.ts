import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";
import { UNIT_SYSTEMS } from "@/lib/unitSystem";

const schema = z.object({ units: z.enum(UNIT_SYSTEMS) });

/** The units this person reads amounts in. Their own only: the id comes from the session. */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  db.update(users).set({ units: parsed.data.units }).where(eq(users.id, session.user.id)).run();
  return NextResponse.json({ units: parsed.data.units });
}
