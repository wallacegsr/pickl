import Link from "next/link";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { parseRecipeMealTypes, recipes, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { householdScope, isAdmin } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import { householdToday } from "@/lib/householdTime";
import { listRules, viewRules } from "@/lib/recurring";
import { listVisibleTags } from "@/lib/tags";
import RepeatingMeals from "@/components/plan/RepeatingMeals";

export const metadata = { title: "Repeating meals · Pickl" };

/**
 * Repeating meals for one calendar — "Pizza on Fridays". Reached from the
 * plan's tabs, and scoped the same way the plan is: ?scope=shared for the
 * household, ?scope=private (&userId= for an admin) for a private plan.
 */
export default async function RepeatingMealsPage(props: {
  searchParams: Promise<{ scope?: string; userId?: string }>;
}) {
  const searchParams = await props.searchParams;
  const session = await auth();
  if (!session?.user) redirect("/login");
  if (!householdScope(session.user)) redirect("/plan");

  const read = resolvePlanContext(session.user, searchParams.scope, searchParams.userId, "read");
  if (!read.ok) redirect("/plan");
  const { householdId, scope, userId } = read.context;
  const canEdit = resolvePlanContext(session.user, scope, userId || null, "write").ok;

  // The recipes this calendar may plan: the House Jar, plus the owner's own
  // stash on a private plan. Names and meal tags only; the form needs no more.
  const recipeOptions = db
    .select({
      id: recipes.id,
      name: recipes.name,
      mealType: recipes.mealType,
      visibility: recipes.visibility,
      ownerUserId: recipes.ownerUserId,
    })
    .from(recipes)
    .where(eq(recipes.householdId, householdId))
    .all()
    .filter(
      (r) => r.visibility === "shared" || (scope === "private" && r.ownerUserId === userId)
    )
    .map((r) => ({ id: r.id, name: r.name, mealTypes: parseRecipeMealTypes(r.mealType) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

  const tagNames = listVisibleTags(session.user)
    .map((t) => t.name)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

  let ownerName: string | null = null;
  if (scope === "private" && userId !== session.user.id && isAdmin(session.user)) {
    ownerName =
      db.select({ name: users.name }).from(users).where(eq(users.id, userId)).get()?.name ?? null;
  }

  const backHref = `/plan?scope=${scope}${scope === "private" && searchParams.userId ? `&userId=${encodeURIComponent(searchParams.userId)}` : ""}`;

  return (
    <div style={{ maxWidth: "48rem" }}>
      <Link href={backHref} className="small">
        ← The Menu
      </Link>
      <h2 className="mt-2 mb-1">Repeating meals</h2>
      <p className="text-body-secondary mb-3">
        {scope === "shared"
          ? "For the household plan."
          : ownerName
            ? `For ${ownerName}'s private plan.`
            : "For your private plan."}{" "}
        A repeating meal goes into the plan four weeks ahead, only on a day that has
        nothing planned yet for that meal. Weekly Picks works around it, and you can
        still change or remove any single week.
      </p>
      <RepeatingMeals
        scope={scope}
        userId={scope === "private" ? userId : null}
        canEdit={canEdit}
        today={householdToday(householdId)}
        initialRules={viewRules(householdId, listRules(householdId, scope, userId))}
        recipes={recipeOptions}
        tags={tagNames}
      />
    </div>
  );
}
