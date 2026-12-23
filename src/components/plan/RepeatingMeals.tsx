"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Badge, Button, ButtonGroup, Form, ToggleButton } from "react-bootstrap";
import type { MealType, Scope } from "@/db/schema";
import type { RecurringRuleView } from "@/lib/recurring";
import { RepeatIcon } from "@/components/nav/icons";
import Sheet from "@/components/ui/Sheet";
import { apiFetch } from "@/lib/apiFetch";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MEALS: { value: MealType; label: string }[] = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
];
const REPEATS = [
  { value: 1, label: "Every week" },
  { value: 2, label: "Every other week" },
  { value: 3, label: "Every 3 weeks" },
  { value: 4, label: "Every 4 weeks" },
];

interface RecipeOption {
  id: string;
  name: string;
  mealTypes: string[];
}

interface Draft {
  weekday: number;
  mealType: MealType;
  kind: "recipe" | "tag";
  recipeId: string;
  tag: string;
  everyWeeks: number;
  startDate: string;
  endDate: string;
  enabled: boolean;
}

/** "Fri 11 Dec", from a YYYY-MM-DD, without the browser's zone moving it. */
function shortDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

export default function RepeatingMeals({
  scope,
  userId,
  canEdit,
  today,
  initialRules,
  recipes,
  tags,
}: {
  scope: Scope;
  userId: string | null;
  canEdit: boolean;
  today: string;
  initialRules: RecurringRuleView[];
  recipes: RecipeOption[];
  tags: string[];
}) {
  const router = useRouter();
  const [rules, setRules] = useState(initialRules);
  const [editing, setEditing] = useState<RecurringRuleView | "new" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const recipeName = useMemo(() => new Map(recipes.map((r) => [r.id, r.name])), [recipes]);

  // Recipes that suit the chosen meal first, then the rest: a rule may plan
  // anything by name, but the likely choices shouldn't be buried.
  const recipeChoices = useMemo(() => {
    if (!draft) return [];
    const term = search.trim().toLowerCase();
    const matching = recipes.filter((r) => !term || r.name.toLowerCase().includes(term));
    const suits = (r: RecipeOption) =>
      r.mealTypes.includes(draft.mealType) || r.mealTypes.includes("any");
    const ordered = [...matching.filter(suits), ...matching.filter((r) => !suits(r))];
    const shown = ordered.slice(0, 200);
    // Keep the current choice in the list even when the search hides it.
    if (draft.recipeId && !shown.some((r) => r.id === draft.recipeId)) {
      const current = recipes.find((r) => r.id === draft.recipeId);
      if (current) shown.unshift(current);
    }
    return shown;
  }, [draft, recipes, search]);

  function open(rule: RecurringRuleView | "new") {
    setEditing(rule);
    setFormError(null);
    setSearch("");
    setDraft(
      rule === "new"
        ? {
            weekday: weekdayOf(today),
            mealType: "dinner",
            kind: "recipe",
            recipeId: "",
            tag: tags[0] ?? "",
            everyWeeks: 1,
            startDate: today,
            endDate: "",
            enabled: true,
          }
        : {
            weekday: rule.weekday,
            mealType: rule.mealType,
            kind: rule.tag ? "tag" : "recipe",
            recipeId: rule.recipeId ?? "",
            tag: rule.tag ?? tags[0] ?? "",
            everyWeeks: rule.everyWeeks,
            startDate: rule.startDate,
            endDate: rule.endDate ?? "",
            enabled: rule.enabled,
          }
    );
  }

  function close() {
    setEditing(null);
    setDraft(null);
  }

  function bodyFor(d: Draft) {
    return {
      scope,
      userId,
      weekday: d.weekday,
      mealType: d.mealType,
      recipeId: d.kind === "recipe" ? d.recipeId || null : null,
      tag: d.kind === "tag" ? d.tag || null : null,
      everyWeeks: d.everyWeeks,
      startDate: d.startDate,
      endDate: d.endDate || null,
      enabled: d.enabled,
    };
  }

  async function send(
    url: string,
    method: "POST" | "PATCH" | "DELETE",
    body?: unknown
  ): Promise<{ rule?: RecurringRuleView } | null> {
    const res = await apiFetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
    return data;
  }

  async function save() {
    if (!draft || !editing) return;
    if (draft.kind === "recipe" && !draft.recipeId) {
      setFormError("Choose a recipe.");
      return;
    }
    if (draft.kind === "tag" && !draft.tag) {
      setFormError("Choose a tag.");
      return;
    }
    setBusy(true);
    setFormError(null);
    try {
      const data =
        editing === "new"
          ? await send("/api/plan/recurring", "POST", bodyFor(draft))
          : await send(`/api/plan/recurring/${editing.id}`, "PATCH", bodyFor(draft));
      const saved = data?.rule;
      if (saved) {
        setRules((current) =>
          [...current.filter((r) => r.id !== saved.id), saved].sort(
            (a, b) => a.weekday - b.weekday
          )
        );
      }
      close();
      // The plan behind this page has changed; make sure it is fresh on return.
      router.refresh();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function togglePaused(rule: RecurringRuleView) {
    setError(null);
    try {
      const data = await send(`/api/plan/recurring/${rule.id}`, "PATCH", {
        scope,
        userId,
        weekday: rule.weekday,
        mealType: rule.mealType,
        recipeId: rule.recipeId,
        tag: rule.tag,
        everyWeeks: rule.everyWeeks,
        startDate: rule.startDate,
        endDate: rule.endDate,
        enabled: !rule.enabled,
      });
      const saved = data?.rule;
      if (saved) setRules((current) => current.map((r) => (r.id === saved.id ? saved : r)));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(rule: RecurringRuleView) {
    const what = rule.recipeName ?? (rule.tag ? `"${rule.tag}" recipes` : "this meal");
    if (
      !window.confirm(
        `Stop repeating ${what} (${rule.schedule.toLowerCase()})? Its meals from tomorrow on are taken out of the plan; today's and earlier ones stay.`
      )
    ) {
      return;
    }
    setError(null);
    try {
      await send(`/api/plan/recurring/${rule.id}`, "DELETE");
      setRules((current) => current.filter((r) => r.id !== rule.id));
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const update = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  return (
    <div>
      {error && (
        <Alert variant="danger" dismissible onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {rules.length === 0 ? (
        <p className="text-body-secondary fst-italic">No repeating meals yet.</p>
      ) : (
        <ul className="list-unstyled mb-3">
          {rules.map((rule) => (
            <li key={rule.id} className="border rounded p-3 mb-2">
              <div className="d-flex flex-wrap align-items-start gap-2">
                <div className="flex-grow-1" style={{ minWidth: "12rem" }}>
                  <div className="fw-semibold d-flex align-items-center gap-2">
                    <RepeatIcon size={16} />
                    {rule.schedule} · {MEALS.find((m) => m.value === rule.mealType)?.label}
                    {!rule.enabled && (
                      <Badge bg="secondary" className="fw-normal">
                        Paused
                      </Badge>
                    )}
                  </div>
                  <div>
                    {rule.recipeId
                      ? (rule.recipeName ?? recipeName.get(rule.recipeId) ?? "A recipe")
                      : rule.tag
                        ? `Any recipe tagged "${rule.tag}", taking turns`
                        : "No recipe"}
                  </div>
                  <div className="small text-body-secondary">
                    {rule.enabled && rule.nextDate
                      ? `Next: ${shortDate(rule.nextDate)}`
                      : !rule.nextDate
                        ? "Ended"
                        : null}
                    {rule.endDate && rule.nextDate ? ` · until ${shortDate(rule.endDate)}` : ""}
                    {rule.startDate > today ? ` · starts ${shortDate(rule.startDate)}` : ""}
                  </div>
                  {rule.problem && <div className="small text-danger mt-1">{rule.problem}</div>}
                </div>
                {canEdit && (
                  <div className="d-flex gap-2">
                    <Button size="sm" variant="outline-primary" onClick={() => open(rule)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="outline-secondary" onClick={() => togglePaused(rule)}>
                      {rule.enabled ? "Pause" : "Resume"}
                    </Button>
                    <Button size="sm" variant="outline-danger" onClick={() => remove(rule)}>
                      Delete
                    </Button>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <Button onClick={() => open("new")}>Add a repeating meal</Button>
      ) : (
        <p className="small text-body-secondary">You can see this plan&apos;s repeating meals but not change them.</p>
      )}

      <Sheet
        show={editing !== null && draft !== null}
        title={editing === "new" ? "New repeating meal" : "Edit repeating meal"}
        onClose={close}
        onAction={save}
        busy={busy}
        footerNote={
          editing !== "new" && editing
            ? "Saving replaces this meal's weeks from tomorrow on. Weeks you changed yourself are left alone."
            : undefined
        }
      >
        {draft && (
          <Form
            className="p-3"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            {formError && <Alert variant="danger">{formError}</Alert>}

            <div className="d-flex gap-2 mb-3">
              <Form.Group className="flex-fill" controlId="rm-day">
                <Form.Label>Day</Form.Label>
                <Form.Select
                  value={draft.weekday}
                  onChange={(e) => update({ weekday: Number(e.target.value) })}
                >
                  {DAYS.map((day, i) => (
                    <option key={day} value={i}>
                      {day}
                    </option>
                  ))}
                </Form.Select>
              </Form.Group>
              <Form.Group className="flex-fill" controlId="rm-meal">
                <Form.Label>Meal</Form.Label>
                <Form.Select
                  value={draft.mealType}
                  onChange={(e) => update({ mealType: e.target.value as MealType })}
                >
                  {MEALS.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </Form.Select>
              </Form.Group>
            </div>

            <Form.Label className="d-block">What to plan</Form.Label>
            <ButtonGroup className="pickl-segmented mb-2">
              <ToggleButton
                id="rm-kind-recipe"
                type="radio"
                variant="outline-primary"
                name="rm-kind"
                value="recipe"
                checked={draft.kind === "recipe"}
                onChange={() => update({ kind: "recipe" })}
              >
                One recipe
              </ToggleButton>
              <ToggleButton
                id="rm-kind-tag"
                type="radio"
                variant="outline-primary"
                name="rm-kind"
                value="tag"
                checked={draft.kind === "tag"}
                onChange={() => update({ kind: "tag" })}
                disabled={tags.length === 0}
              >
                Rotate a tag
              </ToggleButton>
            </ButtonGroup>

            {draft.kind === "recipe" ? (
              <div className="mb-3">
                <Form.Control
                  type="search"
                  placeholder="Search recipes"
                  aria-label="Search recipes"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="mb-2"
                />
                <Form.Select
                  aria-label="Recipe"
                  htmlSize={6}
                  value={draft.recipeId}
                  onChange={(e) => update({ recipeId: e.target.value })}
                >
                  {recipeChoices.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Form.Select>
                {recipeChoices.length === 0 && (
                  <Form.Text>No recipe matches that search.</Form.Text>
                )}
              </div>
            ) : (
              <Form.Group className="mb-3" controlId="rm-tag">
                <Form.Select value={draft.tag} onChange={(e) => update({ tag: e.target.value })}>
                  {tags.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Form.Select>
                <Form.Text>
                  Each time, the {draft.mealType} recipe with this tag that was planned longest ago.
                </Form.Text>
              </Form.Group>
            )}

            <Form.Group className="mb-3" controlId="rm-repeat">
              <Form.Label>Repeat</Form.Label>
              <Form.Select
                value={draft.everyWeeks}
                onChange={(e) => update({ everyWeeks: Number(e.target.value) })}
              >
                {REPEATS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Form.Select>
            </Form.Group>

            <div className="d-flex gap-2">
              <Form.Group className="flex-fill" controlId="rm-start">
                <Form.Label>Starts</Form.Label>
                <Form.Control
                  type="date"
                  value={draft.startDate}
                  onChange={(e) => update({ startDate: e.target.value || today })}
                />
              </Form.Group>
              <Form.Group className="flex-fill" controlId="rm-end">
                <Form.Label>Ends (optional)</Form.Label>
                <Form.Control
                  type="date"
                  value={draft.endDate}
                  min={draft.startDate}
                  onChange={(e) => update({ endDate: e.target.value })}
                />
              </Form.Group>
            </div>
            {draft.everyWeeks > 1 && (
              <Form.Text>
                Counted from the week it starts, so the first one is the {DAYS[draft.weekday]} in
                the week of {shortDate(draft.startDate)}.
              </Form.Text>
            )}
          </Form>
        )}
      </Sheet>
    </div>
  );
}
