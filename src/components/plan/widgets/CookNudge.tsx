"use client";

import { useEffect, useState } from "react";
import { Button } from "react-bootstrap";
import type { MealType, Scope } from "@/db/schema";
import CookRatingSheet, { COOK_SAVED_EVENT, type SavedCook } from "@/components/recipes/CookRatingSheet";
import { addDays } from "@/lib/mealTimes";
import { parseDateString } from "@/lib/dates";

/**
 * "How was Carbonara last night?" — a one-line nudge in the Recipe quick
 * look to rate a recent meal, with Rate and Dismiss.
 *
 * Fetched after mount, never during the server render: it is a nicety, and
 * the dashboard must not wait on it. Until it answers, and whenever there is
 * nothing to ask, it renders nothing at all.
 *
 * Dismissing is remembered per planned meal in localStorage, not on the
 * server: "not now" on this phone is not a fact about the meal worth a
 * database row, and the question expires by itself after a few days anyway
 * (see src/lib/cookPending.ts).
 */

interface PendingCook {
  planEntryId: string;
  recipeId: string;
  recipeName: string;
  date: string;
  mealType: MealType;
}

const DISMISSED_KEY = "pickl.cookNudge.dismissed";
/** Entries older than the nudge's window are useless; this just bounds the list. */
const MAX_REMEMBERED = 60;

/**
 * One request per calendar per page view. The dashboard renders its static
 * board first and then swaps in the grid, which remounts every widget; this
 * keeps that from asking the server twice.
 */
const requests = new Map<string, { at: number; promise: Promise<PendingCook[]> }>();
const REUSE_MS = 30_000;

function fetchPending(scope: Scope, targetUserId: string): Promise<PendingCook[]> {
  const key = `${scope}|${targetUserId}`;
  const cached = requests.get(key);
  if (cached && Date.now() - cached.at < REUSE_MS) return cached.promise;
  const params = new URLSearchParams({ scope });
  if (scope === "private" && targetUserId) params.set("targetUserId", targetUserId);
  const promise = fetch(`/api/cooks/pending?${params}`, { cache: "no-store" })
    .then((res) => (res.ok ? res.json() : { pending: [] }))
    .then((data) => (Array.isArray(data?.pending) ? (data.pending as PendingCook[]) : []))
    .catch(() => []);
  requests.set(key, { at: Date.now(), promise });
  return promise;
}

function readDismissed(): string[] {
  try {
    const raw = window.localStorage.getItem(DISMISSED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function rememberDismissed(entryId: string) {
  try {
    const next = [entryId, ...readDismissed().filter((id) => id !== entryId)].slice(0, MAX_REMEMBERED);
    window.localStorage.setItem(DISMISSED_KEY, JSON.stringify(next));
  } catch {
    // Private mode or a full quota: it will simply ask again next time.
  }
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "last night", "at lunch yesterday", "on Tuesday" — how a person would ask. */
export function whenAsked(date: string, meal: MealType, today: string): string {
  if (date === addDays(today, -1)) {
    if (meal === "dinner") return "last night";
    return meal === "lunch" ? "at lunch yesterday" : "at breakfast yesterday";
  }
  return `on ${WEEKDAYS[parseDateString(date).getDay()]}`;
}

export default function CookNudge({
  scope,
  targetUserId,
  today,
}: {
  scope: Scope;
  targetUserId: string;
  today: string;
}) {
  const [pending, setPending] = useState<PendingCook[] | null>(null);
  // Which meal the sheet is for, kept after it closes so the sheet can play
  // its closing animation instead of vanishing mid-slide.
  const [sheetFor, setSheetFor] = useState<PendingCook | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchPending(scope, targetUserId).then((list) => {
      if (cancelled) return;
      const dismissed = new Set(readDismissed());
      setPending(list.filter((p) => !dismissed.has(p.planEntryId)));
    });
    return () => {
      cancelled = true;
    };
  }, [scope, targetUserId]);

  // A meal rated somewhere else on the page (the plan grid) stops being asked about here.
  useEffect(() => {
    const onSaved = (e: Event) => {
      const entryId = (e as CustomEvent<SavedCook>).detail?.planEntryId;
      if (!entryId) return;
      setPending((list) => (list ? list.filter((p) => p.planEntryId !== entryId) : list));
      requests.delete(`${scope}|${targetUserId}`);
    };
    window.addEventListener(COOK_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(COOK_SAVED_EVENT, onSaved);
  }, [scope, targetUserId]);

  function drop(entryId: string) {
    setPending((list) => (list ? list.filter((p) => p.planEntryId !== entryId) : list));
    // The cached answer still lists it; forget it so a remount asks afresh.
    requests.delete(`${scope}|${targetUserId}`);
  }

  const current = pending?.[0] ?? null;

  return (
    <>
      {current && (
        <div className="pickl-cook-nudge small d-flex flex-wrap align-items-center gap-2 mb-2">
          <span className="me-auto">
            How was <strong>{current.recipeName}</strong> {whenAsked(current.date, current.mealType, today)}?
          </span>
          {/* One group, so the two answers wrap together rather than leaving
              Dismiss alone on a line of its own. */}
          <span className="d-inline-flex align-items-center gap-2">
            <Button
              size="sm"
              variant="outline-primary"
              onClick={() => {
                setSheetFor(current);
                setSheetOpen(true);
              }}
            >
              Rate
            </Button>
            <Button
              size="sm"
              variant="link"
              className="text-body-secondary px-1"
              aria-label={`Dismiss — don't ask about ${current.recipeName} again`}
              onClick={() => {
                rememberDismissed(current.planEntryId);
                drop(current.planEntryId);
              }}
            >
              Dismiss
            </Button>
          </span>
        </div>
      )}
      {sheetFor && (
        <CookRatingSheet
          key={sheetFor.planEntryId}
          show={sheetOpen}
          recipeId={sheetFor.recipeId}
          recipeName={sheetFor.recipeName}
          planEntryId={sheetFor.planEntryId}
          onClose={() => setSheetOpen(false)}
          onSaved={() => {
            drop(sheetFor.planEntryId);
            setSheetOpen(false);
          }}
        />
      )}
    </>
  );
}
