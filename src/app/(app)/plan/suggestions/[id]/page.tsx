import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { householdScope } from "@/lib/permissions";
import { resolvePlanContext } from "@/lib/planContext";
import { getSuggestion, viewSuggestion } from "@/lib/suggestions";
import { viewerToday } from "@/lib/viewerToday";
import SuggestionReview from "@/components/plan/SuggestionReview";

export const metadata = { title: "Suggested meals · Pickl" };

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
  const view = viewSuggestion(suggestion, await viewerToday());

  const isOwnPrivate = suggestion.scope === "private" && suggestion.userId === session.user.id;
  const planHref =
    suggestion.scope === "shared"
      ? "/plan?scope=shared"
      : `/plan?scope=private${isOwnPrivate ? "" : `&userId=${encodeURIComponent(suggestion.userId)}`}`;

  return (
    <div style={{ maxWidth: "40rem" }}>
      <Link href={planHref} className="small">
        ← The Menu
      </Link>
      <h2 className="mt-2 mb-1">Suggested meals</h2>
      <p className="text-body-secondary mb-3">
        From {suggestion.source}, for {suggestion.scope === "shared" ? "the household plan" : "a private plan"}.
        Nothing has been planned yet: tick the meals you want and accept them.
      </p>
      <SuggestionReview suggestion={view} canEdit={canEdit} planHref={planHref} />
    </div>
  );
}
