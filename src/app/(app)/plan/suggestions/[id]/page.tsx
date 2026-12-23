import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import { getSuggestion, viewSuggestion } from "@/lib/suggestions";
import { viewerToday } from "@/lib/viewerToday";
import { planHref } from "@/lib/planLinks";
import SuggestionReview from "@/components/plan/SuggestionReview";

export const metadata = { title: "Suggested meals" };

/**
 * An assistant's suggestion, to accept in whole or part or to turn down.
 * Linked from the assistant's own answer and from a banner on the plan.
 */
export default async function SuggestionPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const session = await auth();
  if (!session?.user) redirect("/login");
  const householdId = householdScope(session.user);
  if (!householdId) redirect("/plan");

  const suggestion = getSuggestion(householdId, id);
  const calendarUser = suggestion?.scope === "private" ? suggestion.userId : null;
  if (!suggestion || !resolvePlanContext(session.user, suggestion.scope, calendarUser, "read").ok) {
    notFound();
  }
  const canEdit = resolvePlanContext(session.user, suggestion.scope, calendarUser, "write").ok;
  const today = await viewerToday();
  const view = viewSuggestion(suggestion, today);

  // To the week the meals are for, so accepting them shows them.
  const backHref = planHref("/plan", {
    week: view.items[0]?.date ?? today,
    today,
    scope: suggestion.scope === "private" ? "private" : "shared",
    userId: suggestion.userId,
  });

  return (
    <div style={{ maxWidth: "40rem" }}>
      <Link href={backHref} className="small">
        ← The Menu
      </Link>
      <h2 className="mt-2 mb-1">Suggested meals</h2>
      <p className="text-body-secondary mb-3">
        From {suggestion.source}, for {suggestion.scope === "shared" ? "the household plan" : "a private plan"}.
        Nothing has been planned yet: tick the meals you want and accept them.
      </p>
      <SuggestionReview suggestion={view} canEdit={canEdit} planHref={backHref} />
    </div>
  );
}
