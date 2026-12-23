"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Form } from "react-bootstrap";
import type { SuggestionView } from "@/lib/suggestions";
import { apiFetch } from "@/lib/apiFetch";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MEALS: Record<string, string> = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };

/** "Fri 11 Dec". Built by hand so the server and the browser draw the same thing. */
function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[day]} ${d} ${MONTHS[m - 1]}`;
}

export default function SuggestionReview({
  suggestion,
  canEdit,
  planHref,
}: {
  suggestion: SuggestionView;
  canEdit: boolean;
  planHref: string;
}) {
  const router = useRouter();
  const pending = suggestion.status === "pending";
  // Empty days are ticked to start with. One that would replace a meal
  // already planned is not: that is a choice to make, not to fall into.
  const [chosen, setChosen] = useState<Set<number>>(
    () => new Set(suggestion.items.filter((i) => i.state === "empty").map((i) => i.index))
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectable = (state: string) => state === "empty" || state === "occupied";
  const anySelectable = suggestion.items.some((i) => selectable(i.state));

  function toggle(index: number) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  async function send(body: object) {
    setBusy(true);
    setError(null);
    const res = await apiFetch(`/api/plan/suggestions/${encodeURIComponent(suggestion.id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(data.error || "Something went wrong.");
      return;
    }
    router.push(planHref);
    router.refresh();
  }

  return (
    <div>
      {suggestion.note && (
        <blockquote className="border-start border-3 ps-3 mb-3 text-body-secondary">
          {suggestion.note}
        </blockquote>
      )}

      {!pending && (
        <Alert variant="secondary">
          This suggestion was {suggestion.status === "accepted" ? "accepted" : "turned down"}.
        </Alert>
      )}
      {pending && !canEdit && (
        <Alert variant="info">You can see this plan but not change it, so someone else will need to accept these.</Alert>
      )}
      {error && (
        <Alert variant="danger" dismissible onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <ul className="list-unstyled mb-4">
        {suggestion.items.map((item) => {
          const active = pending && canEdit && selectable(item.state);
          const status =
            item.state === "occupied"
              ? item.currentNote
                ? `Replaces the note “${item.currentNote}”`
                : item.replaces.length
                ? `Replaces ${item.replaces.join(" + ")}`
                : `Goes alongside ${item.current.join(" + ")}`
              : item.state === "same"
                ? "Already planned"
                : item.state === "past"
                  ? "This day has passed"
                  : item.state === "gone"
                    ? "This recipe is no longer available"
                    : "Nothing planned yet";
          return (
            <li key={item.index} className="border rounded p-2 mb-2">
              <Form.Check
                id={`suggestion-item-${item.index}`}
                type="checkbox"
                disabled={!active}
                checked={active && chosen.has(item.index)}
                onChange={() => toggle(item.index)}
                label={
                  <span>
                    <span className="fw-semibold">
                      {shortDate(item.date)} · {MEALS[item.mealType]}
                    </span>
                    {": "}
                    {item.recipeName ? (
                      <a href={`/recipes/${encodeURIComponent(item.recipeId)}`}>{item.recipeName}</a>
                    ) : (
                      <span className="text-body-secondary">a recipe that is gone</span>
                    )}
                    {/* Where it stands now only matters while it can still be accepted. */}
                    {pending && (
                      <>
                        <span className="visually-hidden">. </span>
                        <span
                          className={`d-block small ${item.state === "occupied" && (item.replaces.length || item.currentNote) ? "text-warning-emphasis" : "text-body-secondary"}`}
                        >
                          {status}
                        </span>
                      </>
                    )}
                  </span>
                }
              />
            </li>
          );
        })}
      </ul>

      {pending && canEdit && (
        <div className="d-flex flex-wrap gap-2">
          <Button
            disabled={busy || !anySelectable || chosen.size === 0}
            onClick={() => send({ action: "accept", items: [...chosen] })}
          >
            {busy ? "Saving…" : `Accept ${chosen.size === 1 ? "1 meal" : `${chosen.size} meals`}`}
          </Button>
          <Button variant="outline-secondary" disabled={busy} onClick={() => send({ action: "dismiss" })}>
            Turn down
          </Button>
        </div>
      )}
    </div>
  );
}
