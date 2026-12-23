"use client";

import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { Alert, Button } from "react-bootstrap";
import { ChefHat, Pencil, Trash2 } from "lucide-react";
import OverflowMenu from "@/components/ui/OverflowMenu";
import CookRatingSheet, { Stars } from "@/components/recipes/CookRatingSheet";
import type { CookRecord, RatingSummary } from "@/lib/cookLog";
import { parseDateString, toDateString } from "@/lib/dates";
import { apiFetch } from "@/lib/apiFetch";

/**
 * "We made it" on the recipe page: the household's average in the header, the
 * button that records a cook, and the history further down.
 *
 * Those three sit far apart on the page with server-rendered content between
 * them, so they share one small context rather than one component: the
 * provider wraps the page, and each piece reads from it. The first paint comes
 * from the server (the page passes the records in); after a change the
 * provider asks the server again, since the average is the server's sum and
 * not something to re-derive from a list capped at 200.
 *
 * Cook mode's last step offers "We made it" through the same context, when
 * there is one (the public share page has none). Arriving from a planned meal
 * (`?entry=`, already checked by the page), that offer rates the meal on the
 * plan instead, so cooking it and rating it from the plan later are one
 * record, not two.
 */

interface CookLogValue {
  cooks: CookRecord[];
  summary: RatingSummary | null;
  /** The planned meal this visit is cooking, when it came from the plan and checks out. */
  planEntryId: string | null;
  /** Opens the sheet: a new record, or editing one of yours. */
  openSheet: (existing?: CookRecord) => void;
  /**
   * Opens the sheet for the end of cooking: for the planned meal if there is
   * one (editing your rating of it if you already gave one), else a plain cook.
   */
  openForCook: () => void;
  remove: (cook: CookRecord) => Promise<void>;
  error: string | null;
}

const CookLogContext = createContext<CookLogValue | null>(null);

/** The cook log, if this page has one. */
export function useCookLog(): CookLogValue | null {
  return useContext(CookLogContext);
}

export function CookLogProvider({
  recipeId,
  recipeName,
  initialCooks,
  initialSummary,
  planEntryId = null,
  children,
}: {
  recipeId: string;
  recipeName: string;
  initialCooks: CookRecord[];
  initialSummary: RatingSummary | null;
  planEntryId?: string | null;
  children: ReactNode;
}) {
  const [cooks, setCooks] = useState(initialCooks);
  const [summary, setSummary] = useState(initialSummary);
  const [sheet, setSheet] = useState<{
    key: number;
    existing: CookRecord | null;
    planEntryId: string | null;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    try {
      const res = await apiFetch(`/api/recipes/${encodeURIComponent(recipeId)}/cooks`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { cooks: CookRecord[]; summary: RatingSummary | null };
      setCooks(data.cooks);
      setSummary(data.summary);
    } catch {
      // The sheet already said it saved; the list catches up on the next visit.
    }
  }

  async function remove(cook: CookRecord) {
    setError(null);
    try {
      const res = await apiFetch(`/api/cooks/${encodeURIComponent(cook.id)}`, { method: "DELETE" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? "Couldn't remove that. Try again.");
        return;
      }
      setCooks((list) => list.filter((c) => c.id !== cook.id));
      await refresh();
    } catch {
      setError("Couldn't reach Pickl. Check your connection and try again.");
    }
  }

  const value: CookLogValue = {
    cooks,
    summary,
    error,
    remove,
    planEntryId,
    openSheet: (existing) => setSheet({ key: Date.now(), existing: existing ?? null, planEntryId: null }),
    openForCook: () =>
      setSheet({
        key: Date.now(),
        existing: planEntryId ? (cooks.find((c) => c.mine && c.planEntryId === planEntryId) ?? null) : null,
        planEntryId,
      }),
  };

  return (
    <CookLogContext.Provider value={value}>
      {children}
      {sheet && (
        <CookRatingSheet
          key={sheet.key}
          show
          recipeId={recipeId}
          recipeName={recipeName}
          planEntryId={sheet.planEntryId}
          existing={sheet.existing}
          onClose={() => setSheet(null)}
          onSaved={() => {
            setSheet(null);
            void refresh();
          }}
        />
      )}
    </CookLogContext.Provider>
  );
}

/**
 * "★★★★☆ 4.2 (5)" for the header's meta line, or nothing while unrated. The
 * stars carry the full sentence for a screen reader; the count is spelt out
 * on hover.
 */
export function CookRatingSummary() {
  const log = useCookLog();
  const summary = log?.summary;
  if (!summary || summary.count === 0) return null;
  const average = Math.round(summary.average * 10) / 10;
  const ratings = `${summary.count} rating${summary.count === 1 ? "" : "s"}`;
  return (
    <span className="pickl-rating-summary">
      <Stars value={summary.average} label={`Rated ${average} out of 5 by your household, from ${ratings}`} />
      <span aria-hidden="true" title={`From ${ratings}`}>
        {average.toFixed(1)} <span className="text-body-secondary">({summary.count})</span>
      </span>
    </span>
  );
}

export function WeMadeItButton() {
  const log = useCookLog();
  if (!log) return null;
  return (
    <Button variant="outline-primary" onClick={() => log.openSheet()}>
      <ChefHat size={18} className="me-2" aria-hidden="true" />
      We made it
    </Button>
  );
}

// Today in the browser's own zone, for "Today" / "Yesterday". Null while
// rendering on the server, so the server never guesses the reader's day.
const subscribeNever = () => () => undefined;
const browserToday = () => toDateString(new Date());
const noToday = () => null;

function friendlyDate(date: string, today: string | null): string {
  if (!today) return date;
  const day = parseDateString(date);
  const diff = Math.round((parseDateString(today).getTime() - day.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return day.toLocaleDateString(undefined, { weekday: "long" });
  const sameYear = date.slice(0, 4) === today.slice(0, 4);
  return day.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

/** Who made it, when and how it went: newest first, with your own records editable. */
export function CookHistory() {
  const log = useCookLog();
  const today = useSyncExternalStore(subscribeNever, browserToday, noToday);
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!log) return null;

  return (
    <section className="pickl-cook-history" aria-labelledby="cook-history-heading">
      <div className="d-flex align-items-baseline gap-2 mb-2">
        <h2 className="h5 mb-0" id="cook-history-heading">
          Cooked
        </h2>
        {log.cooks.length > 0 && (
          <span className="small text-body-secondary">
            {log.cooks.length === 1 ? "once" : `${log.cooks.length} times`}
          </span>
        )}
      </div>
      {log.error && <Alert variant="danger">{log.error}</Alert>}
      {log.cooks.length === 0 ? (
        <p className="small text-body-secondary mb-0">
          Nobody has said they made this yet. Tap &ldquo;We made it&rdquo; after you do, and rate it if you like —
          better-liked recipes come up more often when you shake.
        </p>
      ) : (
        <ul className="list-unstyled mb-0">
          {log.cooks.map((cook) => (
            <li key={cook.id} className="pickl-cook-entry">
              <div className="pickl-cook-entry-head">
                <span className="fw-semibold">{cook.mine ? "You" : cook.userName}</span>
                <time dateTime={cook.date} className="text-body-secondary small">
                  {friendlyDate(cook.date, today)}
                </time>
                {cook.rating !== null && <Stars value={cook.rating} label={`${cook.rating} out of 5`} />}
                {cook.mine &&
                  (confirming === cook.id ? (
                    <span className="ms-auto d-inline-flex align-items-center gap-1">
                      <span className="small">Remove this?</span>
                      <Button
                        size="sm"
                        variant="outline-danger"
                        onClick={() => {
                          setConfirming(null);
                          void log.remove(cook);
                        }}
                      >
                        Remove
                      </Button>
                      <Button size="sm" variant="link" onClick={() => setConfirming(null)}>
                        Keep
                      </Button>
                    </span>
                  ) : (
                    <OverflowMenu
                      className="ms-auto"
                      label={`Your cook on ${friendlyDate(cook.date, today)}: edit or remove`}
                      size={16}
                    >
                      <OverflowMenu.Item as="button" onClick={() => log.openSheet(cook)}>
                        <Pencil size={16} aria-hidden="true" />
                        Edit
                      </OverflowMenu.Item>
                      <OverflowMenu.Divider />
                      <OverflowMenu.Item as="button" className="text-danger" onClick={() => setConfirming(cook.id)}>
                        <Trash2 size={16} aria-hidden="true" />
                        Remove…
                      </OverflowMenu.Item>
                    </OverflowMenu>
                  ))}
              </div>
              {cook.note && <p className="pickl-cook-entry-note">{cook.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
