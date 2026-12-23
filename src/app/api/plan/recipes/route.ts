import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { resolvePlanContext } from "@/lib/planContext";
import { pickerRecipes } from "@/lib/planRecipes";

/**
 * Every recipe one calendar's slots can hold, for the slot picker to filter
 * as someone types. Asked for when the picker opens; see src/lib/planRecipes.ts.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resolved = resolvePlanContext(
    session.user,
    req.nextUrl.searchParams.get("scope"),
    req.nextUrl.searchParams.get("userId"),
    "read"
  );
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  return NextResponse.json({ recipes: pickerRecipes(session.user, resolved.context) });
}
