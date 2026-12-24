import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import { users } from "@/db/schema";

const schema = z.object({ show: z.boolean() });

/** Whether this person's plan shows each day's nutrition. Their own only: the id comes from the session. */
export async function PUT(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  }

  db.update(users).set({ showPlanNutrition: parsed.data.show }).where(eq(users.id, session.user.id)).run();
  return NextResponse.json({ show: parsed.data.show });
}
