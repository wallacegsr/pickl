"use client";

import { useState, type ReactNode } from "react";
import { Alert, Button, Form, Spinner } from "react-bootstrap";
import { CalendarRange, CopyPlus } from "lucide-react";
import OverflowMenu from "@/components/ui/OverflowMenu";
import Sheet from "@/components/ui/Sheet";
import ListRow, { ListRows, ListSection } from "@/components/ui/ListRow";
import { usePlanContext } from "@/components/plan/PlanContext";
import { MAX_TEMPLATE_NAME_LENGTH } from "@/lib/planSlots";
import { apiFetch } from "@/lib/apiFetch";
import { weekName, weeksFromNow } from "@/lib/planLinks";

interface TemplateSummary {
  id: string;
  name: string;
  mealCount: number;
}

/**
 * The menu named after the week in the Meal plan widget's header: "Copy last week" and
 * "Saved weeks…", then whatever `exportItems` the caller adds (see
 * PlanWeekMenu).
 *
 * Both only ever fill EMPTY slots from today on, so neither needs an undo:
 * nothing already planned is touched, repeating meals included. Applying a
 * saved week still asks first, because it can place a whole week at once and
 * that deserves a moment's thought; copying last week is a single, obvious
 * button whose result is reported straight after.
 *
 * Owns its own requests and its sheet. What changed on the plan is reported
 * through the page's message area, and the grid and shopping list are
 * refreshed through refreshPlan, exactly as after any other edit.
 */
export default function PlanWeekTools({ exportItems }: { exportItems?: ReactNode }) {
  const { week, today, scope, requestedUserId, isEditable, refreshPlan, showMessage } = usePlanContext();

  const [copying, setCopying] = useState(false);
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<TemplateSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  /** The template waiting for "Apply it?" to be confirmed. */
  const [confirming, setConfirming] = useState<TemplateSummary | null>(null);
  const [deleting, setDeleting] = useState<TemplateSummary | null>(null);

  const shownWeek = weekName(week, today);
  const isThisWeek = weeksFromNow(week, today) === 0;
  // A week that has passed can be saved to reuse, but not planned.
  const isOver = weeksFromNow(week, today) < 0;

  const menu = (planning: ReactNode) => (
    <OverflowMenu label={`Actions for the week: ${shownWeek}`} text={shownWeek} className="pickl-week-menu">
      {planning}
      {exportItems}
    </OverflowMenu>
  );

  // A plan the viewer can only look at can still be exported.
  if (!isEditable) return menu(null);

  const calendar = {
    scope,
    userId: scope === "private" ? requestedUserId : undefined,
  };

  async function copyPreviousWeek() {
    setCopying(true);
    try {
      const res = await apiFetch("/api/plan/copy-week", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...calendar, weekOf: week }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showMessage("error", data.error || "Couldn't copy that week.");
        return;
      }
      showMessage(data.placed > 0 ? "success" : "info", data.message);
      if (data.placed > 0) await refreshPlan();
    } catch {
      showMessage("error", "Could not reach the server. Please try again.");
    } finally {
      setCopying(false);
    }
  }

  async function loadTemplates() {
    setLoadError(null);
    const params = new URLSearchParams({ scope });
    if (scope === "private") params.set("userId", requestedUserId);
    try {
      const res = await apiFetch(`/api/plan/templates?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setLoadError(data.error || "Couldn't load your saved weeks.");
        return;
      }
      setTemplates(data.templates ?? []);
    } catch {
      setLoadError("Could not reach the server. Please try again.");
    }
  }

  function openSheet() {
    setOpen(true);
    setSheetError(null);
    setConfirming(null);
    setDeleting(null);
    setName("");
    setTemplates(null);
    void loadTemplates();
  }

  async function saveWeek() {
    if (!name.trim()) {
      setSheetError("Give the week a name first.");
      return;
    }
    setBusy(true);
    setSheetError(null);
    try {
      const res = await apiFetch("/api/plan/templates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...calendar, name: name.trim(), weekOf: week }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSheetError(data.error || "Couldn't save this week.");
        return;
      }
      setName("");
      showMessage(
        "success",
        data.replaced ? `Updated “${data.template.name}” with this week.` : `Saved this week as “${data.template.name}”.`
      );
      await loadTemplates();
    } catch {
      setSheetError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function applyConfirmed() {
    if (!confirming) return;
    setBusy(true);
    setSheetError(null);
    try {
      const res = await apiFetch(`/api/plan/templates/${encodeURIComponent(confirming.id)}/apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ weekOf: week }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSheetError(data.error || "Couldn't apply that saved week.");
        return;
      }
      setOpen(false);
      setConfirming(null);
      showMessage(data.placed > 0 ? "success" : "info", data.message);
      if (data.placed > 0) await refreshPlan();
    } catch {
      setSheetError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteConfirmed() {
    if (!deleting) return;
    setBusy(true);
    setSheetError(null);
    try {
      const res = await apiFetch(`/api/plan/templates/${encodeURIComponent(deleting.id)}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSheetError(data.error || "Couldn't delete that saved week.");
        return;
      }
      setDeleting(null);
      await loadTemplates();
    } catch {
      setSheetError("Could not reach the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const meals = (n: number) => `${n} meal${n === 1 ? "" : "s"}`;

  // The sheet's header action changes with what is being confirmed, so the
  // decision sits where a thumb already is.
  const action = confirming
    ? { label: "Apply", run: applyConfirmed, variant: "primary" as const }
    : deleting
      ? { label: "Delete", run: deleteConfirmed, variant: "danger" as const }
      : null;

  return (
    <>
      {menu(
        <>
          {!isOver && (
            <OverflowMenu.Item
              as="button"
              type="button"
              onClick={() => void copyPreviousWeek()}
              disabled={copying}
              title="Copy the meals and notes of the week before into this week's empty slots, from today on."
            >
              <CopyPlus size={16} aria-hidden="true" />
              {copying ? "Copying…" : isThisWeek ? "Copy last week" : "Copy the week before"}
            </OverflowMenu.Item>
          )}
          <OverflowMenu.Item
            as="button"
            type="button"
            onClick={openSheet}
            title="Save the week on screen to reuse later, or fill it from one you saved."
          >
            <CalendarRange size={16} aria-hidden="true" />
            Saved weeks…
          </OverflowMenu.Item>
          {exportItems && <OverflowMenu.Divider />}
        </>
      )}

      <Sheet
        show={open}
        title={confirming ? "Apply this week?" : deleting ? "Delete this saved week?" : "Saved weeks"}
        subtitle={confirming?.name ?? deleting?.name ?? shownWeek}
        onClose={() => {
          if (confirming || deleting) {
            setConfirming(null);
            setDeleting(null);
          } else {
            setOpen(false);
          }
        }}
        onAction={action ? () => void action.run() : undefined}
        actionLabel={action?.label}
        actionVariant={action?.variant}
        busy={busy}
        footerAction={Boolean(action)}
      >
        {sheetError && (
          <Alert variant="danger" className="py-2 mx-3 mt-3">
            {sheetError}
          </Alert>
        )}

        {confirming ? (
          <p className="px-3 pt-3">
            This fills the <strong>empty</strong> slots of the week on screen, from today on, with{" "}
            {meals(confirming.mealCount)} from &ldquo;{confirming.name}&rdquo;. Anything already
            planned stays as it is, and recipes that have been deleted are skipped.
          </p>
        ) : deleting ? (
          <p className="px-3 pt-3">
            &ldquo;{deleting.name}&rdquo; will be forgotten. Meals it already put on the plan stay
            there.
          </p>
        ) : (
          <>
            <ListSection>Save this week</ListSection>
            <Form
              className="d-flex gap-2 mb-3 px-3"
              onSubmit={(e) => {
                e.preventDefault();
                void saveWeek();
              }}
            >
              <Form.Control
                size="sm"
                value={name}
                maxLength={MAX_TEMPLATE_NAME_LENGTH}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name it — School week, say"
                aria-label="Name for this saved week"
              />
              <Button size="sm" type="submit" disabled={busy || !name.trim()}>
                Save
              </Button>
            </Form>
            <p className="pickl-sheet-note mt-n2 mb-3">
              Saving under a name you already use updates that one.
            </p>

            <ListSection>{isOver ? "Saved weeks" : "Use a saved week"}</ListSection>
            {loadError && <p className="text-danger small px-3">{loadError}</p>}
            {!templates && !loadError && (
              <div className="py-3 text-center">
                <Spinner size="sm" animation="border" role="status">
                  <span className="visually-hidden">Loading saved weeks</span>
                </Spinner>
              </div>
            )}
            {templates && templates.length === 0 && (
              <p className="pickl-sheet-note">
                Nothing saved yet. Plan a week you like, then save it here to reuse it.
              </p>
            )}
            {templates && templates.length > 0 && (
              <ListRows label="Saved weeks">
                {templates.map((t) => (
                  <div key={t.id} className="pickl-week-template-row">
                    <ListRow
                      title={t.name}
                      meta={meals(t.mealCount)}
                      trailing={isOver ? "" : "Apply"}
                      onClick={isOver ? undefined : () => setConfirming(t)}
                    />
                    <Button
                      size="sm"
                      variant="link"
                      className="text-danger"
                      onClick={() => setDeleting(t)}
                      aria-label={`Delete ${t.name}`}
                    >
                      Delete
                    </Button>
                  </div>
                ))}
              </ListRows>
            )}
          </>
        )}
      </Sheet>
    </>
  );
}
