"use client";

import { useState } from "react";
import { Alert, Form } from "react-bootstrap";
import Sheet from "@/components/ui/Sheet";
import { apiFetch } from "@/lib/apiFetch";

/**
 * "How was it?" — records that a recipe was cooked, with an optional 1–5
 * rating and note. One sheet for every place that asks: a past meal on the
 * plan, the recipe page, the dashboard's nudge about last night.
 *
 * Given a `planEntryId` it rates that planned meal, and a second rating of the
 * same meal by the same person changes the first (the server keys it so).
 * Without one it records a cook on `date` (default today).
 *
 * Owns its own request; the caller only hears `onSaved` with the record the
 * server returned, so it can update whatever it was showing.
 */

/** Fired on window with the saved record (detail: SavedCook) whenever a cook is saved. */
export const COOK_SAVED_EVENT = "pickl:cook-saved";

export interface SavedCook {
  id: string;
  recipeId: string;
  date: string;
  rating: number | null;
  note: string | null;
  planEntryId: string | null;
}

export default function CookRatingSheet({
  show,
  recipeId,
  recipeName,
  planEntryId,
  date,
  /** An existing record of the viewer's, to edit rather than add. */
  existing,
  onClose,
  onSaved,
}: {
  show: boolean;
  recipeId: string;
  recipeName: string;
  planEntryId?: string | null;
  date?: string | null;
  existing?: { id: string; rating: number | null; note: string | null } | null;
  onClose: () => void;
  onSaved: (cook: SavedCook) => void;
}) {
  // Seeded from `existing` each time the sheet opens: the parent remounts it
  // per meal via `key`, so this initial state is the right one.
  const [rating, setRating] = useState<number | null>(existing?.rating ?? null);
  const [note, setNote] = useState(existing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const res = existing
        ? await apiFetch(`/api/cooks/${encodeURIComponent(existing.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ rating, note: note.trim() || null }),
          })
        : await apiFetch(`/api/recipes/${encodeURIComponent(recipeId)}/cooks`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              planEntryId: planEntryId ?? null,
              date: planEntryId ? null : date ?? null,
              rating,
              note: note.trim() || null,
            }),
          });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Couldn't save that. Try again.");
        return;
      }
      const cook = data.cook as SavedCook;
      // Announced as well as passed back: the same meal can be on screen in
      // more than one place (the plan grid and the quick look's "How was
      // it?" nudge), and each should stop asking once it is rated anywhere.
      window.dispatchEvent(new CustomEvent<SavedCook>(COOK_SAVED_EVENT, { detail: cook }));
      onSaved(cook);
    } catch {
      setError("Couldn't reach Pickl. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      show={show}
      title="How was it?"
      subtitle={recipeName}
      onClose={onClose}
      onAction={save}
      actionLabel={existing ? "Save" : "We made it"}
      busy={busy}
      footerNote="Everyone who can see this recipe can see your rating and note."
    >
      <div className="p-3">
      {error && <Alert variant="danger">{error}</Alert>}
      <fieldset className="mb-3">
        <legend className="form-label fs-6">Rating (optional)</legend>
        <div className="pickl-stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              className={`pickl-star${rating !== null && n <= rating ? " is-on" : ""}`}
              onClick={() => setRating(rating === n ? null : n)}
            >
              ★
            </button>
          ))}
          {rating !== null && (
            <button type="button" className="btn btn-link btn-sm ms-2" onClick={() => setRating(null)}>
              Clear
            </button>
          )}
        </div>
        <Form.Text muted>Higher-rated recipes come up more often when you shake.</Form.Text>
      </fieldset>
      <Form.Group controlId="cook-note">
        <Form.Label>Note (optional)</Form.Label>
        <Form.Control
          as="textarea"
          rows={3}
          maxLength={2000}
          value={note}
          placeholder="Needed more salt. Kids loved it."
          onChange={(e) => setNote(e.target.value)}
        />
      </Form.Group>
      </div>
    </Sheet>
  );
}

/** Read-only stars, for showing a rating ("★★★★☆"). */
export function Stars({ value, label }: { value: number; label?: string }) {
  const rounded = Math.round(value);
  return (
    <span className="pickl-stars-static" role="img" aria-label={label ?? `${value.toFixed(1)} out of 5`} title={label ?? `${value.toFixed(1)} out of 5`}>
      {"★".repeat(rounded)}
      <span className="pickl-stars-off">{"★".repeat(5 - rounded)}</span>
    </span>
  );
}
