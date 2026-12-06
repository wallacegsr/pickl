import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { resolvePlanContext } from "@/lib/planContext";
import {
  canonicalTagName,
  checkRuleTarget,
  createRule,
  describeSchedule,
  listRules,
  viewRules,
} from "@/lib/recurring";
import { recurringRuleSchema } from "@/lib/validators";

/**
 * Repeating meals for one calendar: the household's, or a private plan.
 * Permissions are the plan's own (resolvePlanContext): whoever may change
 * that calendar may manage its rules, and whoever may see it may list them.
 */
export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const resolved = resolvePlanContext(
    session.user,
    req.nextUrl.searchParams.get("scope"),
    req.nextUrl.searchParams.get("userId"),
    "read"
  );
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });

  const { householdId, scope, userId } = resolved.context;
  return NextResponse.json({ rules: viewRules(householdId, listRules(householdId, scope, userId)) });
}

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = recurringRuleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }
  const { scope: scopeRaw, userId: targetUserId, ...input } = parsed.data;

  const resolved = resolvePlanContext(session.user, scopeRaw, targetUserId, "write");
  if (!resolved.ok) return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  const { householdId, scope, userId } = resolved.context;

  const problem = checkRuleTarget(householdId, scope, userId, input);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  input.tag = canonicalTagName(householdId, input.tag);

  const rule = createRule({ householdId, scope, userId, actingUserId: session.user.id, input });
  logAuditEntry({
    userId: session.user.id,
    action: "recurring_create",
    scope,
    targetUserId: scope === "private" ? userId : null,
    mealType: rule.mealType,
    newRecipeId: rule.recipeId,
    notes: `${describeSchedule(rule)}${rule.tag ? `, tag "${rule.tag}"` : ""}`,
  });

  return NextResponse.json({ rule: viewRules(householdId, [rule])[0] }, { status: 201 });
}
