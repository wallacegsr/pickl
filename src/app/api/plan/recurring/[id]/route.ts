import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { logAuditEntry } from "@/lib/audit";
import { householdScope, type SessionUser } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import {
  canonicalTagName,
  checkRuleTarget,
  deleteRule,
  describeSchedule,
  getRule,
  updateRule,
  viewRules,
} from "@/lib/recurring";
import { recurringRuleSchema } from "@/lib/validators";

/**
 * Finds a rule this person may change. Looked up within their household, then
 * authorized with the same check as a write to the calendar it belongs to, so
 * a rule on someone else's private plan is a 404 like anything else unseen.
 */
function findEditable(user: SessionUser, id: string) {
  const householdId = householdScope(user);
  if (!householdId) return { ok: false as const, status: 404, error: "Not found" };
  const rule = getRule(householdId, id);
  if (!rule) return { ok: false as const, status: 404, error: "Not found" };

  const read = resolvePlanContext(user, rule.scope, rule.userId || null, "read");
  if (!read.ok) return { ok: false as const, status: 404, error: "Not found" };
  const write = resolvePlanContext(user, rule.scope, rule.userId || null, "write");
  if (!write.ok) return { ok: false as const, status: write.status, error: write.error };
  return { ok: true as const, rule, context: write.context };
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await props.params;

  const found = findEditable(session.user, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  const parsed = recurringRuleSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }
  // A rule stays on the calendar it was made for; scope and owner in the body
  // are ignored rather than letting an edit move it.
  const { scope: _scope, userId: _userId, ...input } = parsed.data;
  const { householdId, scope, userId } = found.context;

  const problem = checkRuleTarget(householdId, scope, userId, input);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  input.tag = canonicalTagName(householdId, input.tag);

  const rule = updateRule(found.rule, input);
  logAuditEntry({
    userId: session.user.id,
    action: "recurring_update",
    scope,
    targetUserId: scope === "private" ? userId : null,
    mealType: rule.mealType,
    oldRecipeId: found.rule.recipeId,
    newRecipeId: rule.recipeId,
    notes: `${describeSchedule(rule)}${rule.tag ? `, tag "${rule.tag}"` : ""}${rule.enabled ? "" : " (paused)"}`,
  });
  return NextResponse.json({ rule: viewRules(householdId, [rule])[0] });
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await props.params;

  const found = findEditable(session.user, id);
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: found.status });

  deleteRule(found.rule);
  logAuditEntry({
    userId: session.user.id,
    action: "recurring_delete",
    scope: found.context.scope,
    targetUserId: found.context.scope === "private" ? found.context.userId : null,
    mealType: found.rule.mealType,
    oldRecipeId: found.rule.recipeId,
    notes: `${describeSchedule(found.rule)}${found.rule.tag ? `, tag "${found.rule.tag}"` : ""}`,
  });
  return NextResponse.json({ ok: true });
}
