"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, Form, Modal, Nav } from "react-bootstrap";
import type { MealType, Scope } from "@/db/schema";
import { minAnimationElapsed } from "@/lib/shakeMotion";
import type { ShoppingListDayData } from "@/lib/shoppingChanges";
import PlanDashboard, { DASHBOARD_MENU_SLOT_ID } from "@/components/plan/PlanDashboard";
import { RepeatIcon } from "@/components/nav/icons";
import SlotPicker, { type SlotPickerChips } from "@/components/plan/SlotPicker";
import CookRatingSheet, { COOK_SAVED_EVENT, type SavedCook } from "@/components/recipes/CookRatingSheet";
import { formatPlanDate, useBrowserLocale } from "@/components/plan/PlanDate";
import {
  PlanContextProvider,
  type OverlayResponse,
  type ExternalEventView,
} from "@/components/plan/PlanContext";
import type { DashboardLayout } from "@/lib/dashboard/widgets";
import { usePickerRecipes } from "@/components/plan/usePickerRecipes";
import type { Nutrition } from "@/lib/nutrition";
import type { PlannedRecipeDetail } from "@/lib/planRecipes";
import type { UnitSystem } from "@/lib/unitSystem";
import { tagOptionsFor, type TagMealCounts } from "@/lib/mealMask";
import { apiFetch, errorFrom, wasUnreachable } from "@/lib/apiFetch";
import { clearToasts, showToast } from "@/lib/toast";
import { getWeekDays } from "@/lib/dates";
import { planHref, weeksFromNow } from "@/lib/planLinks";
import { shiftDate } from "@/lib/planSlots";
import WeekNav from "@/components/plan/WeekNav";

const MEAL_LABELS: Record<MealType, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
};

export interface PlannedRecipeData {
  entryId: string;
  recipe: { id: string; name: string };
  position: number;
  /** Drives the chip colour: desserts are told apart by category, not order. */
  isDessert: boolean;
  /** Placed by a repeating-meal rule; the chip shows a repeat mark. */
  recurring?: boolean;
  /** The recipe's first photo, for the small thumbnail; null when it has none. */
  coverPhotoId?: string | null;
  /**
   * The viewer's own "How was it?" record, on meals from today back (see
   * src/lib/planRatings.ts): null when they haven't recorded one, absent on
   * a future day.
   */
  myCook?: { id: string; rating: number | null; note: string | null } | null;
  /**
   * What one serving has, for the day's total (see DayNutrition): null when
   * the recipe doesn't say, absent when the viewer has turned it off.
   */
  nutrition?: Nutrition | null;
}

export interface PlanMealSlotData {
  mealType: MealType;
  /** Every recipe in this slot, in order. Empty is the "Empty jar" case. */
  recipes: PlannedRecipeData[];
  /** Words instead of recipes ("Eating out"); `recipes` is then empty. */
  note?: { entryId: string; text: string } | null;
}

export interface PlanDayData {
  date: string;
  dayOfWeek: string;
  meals: Record<MealType, PlanMealSlotData>;
}

/**
 * The /plan page's client root.
 *
 * Since the dashboard phase this component renders almost nothing itself.
 * What it owns is the page's *state* — the week's plan, the shake requests
 * and their two modals, and the calendar overlay fetch — while the visible
 * pieces live in removable widgets under src/components/plan/widgets and
 * read that state from PlanContext.
 *
 * Two things stayed here rather than moving into a widget, both for the same
 * reason: they must not disappear when a widget is taken off the board.
 *
 *  - The scope tabs and the admin's user picker decide *whose plan* the whole
 *    board is showing. They are page chrome, not a widget.
 *  - The 409 overwrite-confirmation modal and the manual slot editor are
 *    owned by whoever owns the request that opens them. A confirmation dialog
 *    that vanished mid-request because its widget was hidden would be a real
 *    bug; keeping both here makes that impossible.
 */
export default function PlanView({
  week,
  today,
  scope,
  targetUserId,
  requestedUserId,
  initialDays,
  shoppingListDays,
  plannedRecipes,
  units,
  tagCounts,
  pickerChips,
  canEditShared,
  isAdmin,
  currentUserId,
  householdUsers,
  overlayEnabled,
  dashboardLayout,
}: {
  /** The Sunday of the week on screen. */
  week: string;
  /** Today where the viewer is, from the server (see src/lib/viewerToday.ts). */
  today: string;
  scope: Scope;
  targetUserId: string;
  requestedUserId: string;
  initialDays: PlanDayData[];
  /**
   * Passed straight down to the shopping-list widget by reference — see the
   * note in PlanContext. Its identity changing is what tells that widget a
   * shake has landed, so this must not be transformed on the way through.
   */
  shoppingListDays: ShoppingListDayData[];
  /** Tags and ingredients of the recipes planned this week, by recipe id. */
  plannedRecipes: Record<string, PlannedRecipeDetail>;
  /** What the viewer reads amounts in, whoever's plan it is. */
  units: UnitSystem;
  /** What the shake's tag filter can offer, counted per combination of meals. */
  tagCounts: TagMealCounts[];
  /** Which tag chips the slot picker offers; see the Appearance preferences. */
  pickerChips: SlotPickerChips;
  canEditShared: boolean;
  isAdmin: boolean;
  currentUserId: string;
  householdUsers: { id: string; name: string; email: string }[];
  /**
   * The viewer's opt-in for the calendar read-back overlay. A hint only:
   * the server re-checks it, and re-checks whose plan this is, before any
   * calendar is read. When it's false no request is made at all.
   */
  overlayEnabled: boolean;
  /** This user's own dashboard arrangement, already reconciled server-side. */
  dashboardLayout: DashboardLayout;
}) {
  const router = useRouter();

  const isEditable = scope === "shared" ? canEditShared : true;

  // Every recipe, for the slot picker only: asked for when it is about to be
  // needed rather than sent with the page and again after every change.
  const picker = usePickerRecipes(scope, requestedUserId);

  const [days, setDays] = useState<PlanDayData[]>(initialDays);
  // This component outlives the server render that made it: switching between
  // Household and Private, choosing another person's plan and router.refresh()
  // all hand it new days without mounting it again. The server's copy is the
  // plan, so take it whenever a new one arrives. Adjusted during render rather
  // than in an effect, so the old week never paints under the new tab.
  const [syncedDays, setSyncedDays] = useState(initialDays);
  if (syncedDays !== initialDays) {
    setSyncedDays(initialDays);
    setDays(initialDays);
  }

  // --- Calendar read-back overlay ------------------------------------------
  // Deliberately fetched from the client AFTER the grid has painted, rather
  // than awaited during the server render. The guarantee this owes is that a
  // slow, hung or broken calendar cannot delay or break the plan: the
  // cheapest way to keep that promise is for the server render never to
  // touch the calendar at all. The grid is complete on first paint and the
  // overlay drops in when (or if) it arrives.
  //
  // The dashboard did not change this. The grid widget and the calendar
  // widget both read the single result held here, so adding the calendar
  // widget to the board cannot introduce a second request, and the fetch
  // still starts after paint regardless of which widgets are placed.
  //
  // The overlay is never shown on someone else's plan. That is enforced
  // server-side in src/lib/calendar/read.ts; skipping the request here just
  // avoids asking a question we already know the answer to.
  const overlayApplies =
    overlayEnabled && (scope === "shared" || requestedUserId === currentUserId);
  const [overlay, setOverlay] = useState<OverlayResponse | null>(null);
  // A new week or plan starts with no overlay until its own response lands.
  const overlayView = { overlayApplies, week, scope, requestedUserId };
  const [prevOverlayView, setPrevOverlayView] = useState(overlayView);
  if (
    prevOverlayView.overlayApplies !== overlayApplies ||
    prevOverlayView.week !== week ||
    prevOverlayView.scope !== scope ||
    prevOverlayView.requestedUserId !== requestedUserId
  ) {
    setPrevOverlayView(overlayView);
    setOverlay(null);
  }

  useEffect(() => {
    if (!overlayApplies) return;
    // Ignore a response that lands after the user has navigated to another
    // week or plan, so one view can never render another view's events.
    let cancelled = false;
    const params = new URLSearchParams({ week, scope });
    if (scope === "private") params.set("userId", requestedUserId);
    fetch(`/api/calendar/overlay?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OverlayResponse | null) => {
        if (cancelled) return;
        setOverlay(
          data && Array.isArray(data.events)
            ? data
            : // A transport failure is the same quiet non-event as a
              // provider failure: an inline note, never an error alert.
              { status: "error", events: [], message: "Couldn't load your calendar events." }
        );
      })
      .catch(() => {
        if (!cancelled) {
          setOverlay({
            status: "error",
            events: [],
            message: "Couldn't load your calendar events.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [overlayApplies, week, scope, requestedUserId]);

  const [expandedOverlayDates, setExpandedOverlayDates] = useState<string[]>([]);

  const overlayByDate = new Map<string, ExternalEventView[]>();
  for (const event of overlay?.events ?? []) {
    const list = overlayByDate.get(event.date);
    if (list) list.push(event);
    else overlayByDate.set(event.date, [event]);
  }

  const [selectedMeals, setSelectedMeals] = useState<MealType[]>(["dinner"]);
  // Off by default: a shake should not start proposing cake unless asked.
  const [includeDessert, setIncludeDessert] = useState(false);
  const [overwriteWeek, setOverwriteWeek] = useState(false);
  // What the jar may pick from, beyond the meal type. Empty tags and no
  // favorites means "everything", which is how it behaved before these existed.
  const [spinTags, setSpinTags] = useState<string[]>([]);
  const [spinTagMatch, setSpinTagMatch] = useState<"all" | "any">("all");
  const [spinFavoritesOnly, setSpinFavoritesOnly] = useState(false);
  // Offered tags come from the recipes the jar could actually pick, so a tag
  // no eligible recipe carries is never on the menu.
  const spinTagOptions = useMemo(() => tagOptionsFor(tagCounts, selectedMeals), [tagCounts, selectedMeals]);

  const [crunchingToday, setCrunchingToday] = useState(false);
  const [shakingWeek, setShakingWeek] = useState(false);

  // What Crunch Time would replace. A slot holds recipes or a note, so each
  // conflict names one or the other.
  const [conflicts, setConflicts] = useState<
    { mealType: MealType; currentRecipes?: { name: string }[]; note?: string | null }[]
  >([]);
  const [confirmReplaceToday, setConfirmReplaceToday] = useState(false);

  const [editingSlot, setEditingSlot] = useState<{
    date: string;
    dayOfWeek: string;
    mealType: MealType;
    /** Ordered: an id's index here becomes the slot's display order. */
    recipeIds: string[];
    /**
     * Words instead of recipes, as typed; "" for none. Exclusive with
     * `recipeIds`: the picker clears one when the other is chosen, and the
     * server treats a non-blank note as the whole slot.
     */
    note: string;
  } | null>(null);
  const [savingSlot, setSavingSlot] = useState(false);
  const [moving, setMoving] = useState(false);
  const locale = useBrowserLocale();

  // The "How was it?" sheet for a meal already eaten. Owned here rather than
  // by the grid for the same reason as the slot editor: a dialog must not
  // disappear because the widget that opened it was hidden.
  const [rating, setRating] = useState<{
    entryId: string;
    recipeId: string;
    recipeName: string;
    date: string;
    existing: { id: string; rating: number | null; note: string | null } | null;
  } | null>(null);

  // What "Move to…" in the slot picker offers: what is saved in the slot
  // being edited (not the unsaved picks), and the days from today on in the
  // week on screen and the ones either side of it.
  const editingSaved = editingSlot
    ? days.find((d) => d.date === editingSlot.date)?.meals[editingSlot.mealType]
    : undefined;
  const editingSlotSources = editingSaved
    ? editingSaved.note
      ? [{ entryId: editingSaved.note.entryId, label: `“${editingSaved.note.text}”` }]
      : editingSaved.recipes.map((p) => ({ entryId: p.entryId, label: p.recipe.name }))
    : [];
  const moveTargets = [-7, 0, 7]
    .flatMap((shift) => getWeekDays(shiftDate(week, shift)))
    .filter((d) => d.date >= today)
    .map((d) => ({
      date: d.date,
      label: `${d.dayOfWeek}${locale ? ` ${formatPlanDate(d.date, locale)}` : ""}${d.date === today ? " (today)" : ""}`,
    }));

  function navScope(nextScope: Scope, userId?: string) {
    router.push(planHref("/plan", { week, today, scope: nextScope, userId: userId || currentUserId }));
  }

  // Which plan is on screen, for an answer that arrives after it has changed.
  const viewKey = `${week}|${scope}|${requestedUserId}`;
  const currentView = useRef(viewKey);
  useEffect(() => {
    currentView.current = viewKey;
  }, [viewKey]);

  async function fetchLatestDays() {
    const params = new URLSearchParams({ week, scope });
    if (scope === "private") params.set("userId", requestedUserId);
    const res = await apiFetch(`/api/plan?${params.toString()}`);
    const data = res.ok ? await res.json().catch(() => null) : null;
    if (data?.days && currentView.current === viewKey) setDays(data.days);
  }

  function toggleMeal(mealType: MealType) {
    setSelectedMeals((prev) =>
      prev.includes(mealType) ? prev.filter((m) => m !== mealType) : [...prev, mealType]
    );
  }

  async function handleCrunchToday(force = false) {
    if (selectedMeals.length === 0) {
      showToast("error", "Pick at least one meal to shake for.");
      return;
    }
    clearToasts();
    setCrunchingToday(true);
    // The pickle starts crunching on this render; the request is already in flight
    // below, so the two overlap rather than queueing.
    const startedAt = Date.now();

    const res = await apiFetch("/api/plan/spin-today", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mealTypes: selectedMeals,
        includeDessert,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
        force,
        tags: spinTags,
        tagMatch: spinTagMatch,
        favoritesOnly: spinFavoritesOnly,
      }),
    });

    // Failures (including the 409 overwrite-confirmation flow) short-circuit
    // the minimum animation time so the dialog or message appears at once.
    if (res.status === 409) {
      setCrunchingToday(false);
      const data = await res.json().catch(() => ({}));
      setConflicts(data.conflicts ?? []);
      setConfirmReplaceToday(true);
      return;
    }

    if (!res.ok) {
      setCrunchingToday(false);
      setConfirmReplaceToday(false);
      showToast("error", await errorFrom(res, "Could not pick a recipe for tonight."));
      return;
    }

    const data = await res.json().catch(() => ({}));
    await minAnimationElapsed(startedAt);
    setCrunchingToday(false);

    const picked: string[] = (data.results ?? [])
      .map((r: { recipe: { name: string } | null }) => r.recipe?.name)
      .filter(Boolean);
    if (picked.length > 0) showToast("success", `Out of the jar: ${picked.join(", ")}`);
    if (data.note) showToast("info", data.note);
    setConfirmReplaceToday(false);
    await refreshPlan();
  }

  async function handleShakeWeek() {
    if (selectedMeals.length === 0) {
      showToast("error", "Pick at least one meal to shake for.");
      return;
    }
    clearToasts();
    setShakingWeek(true);
    const startedAt = Date.now();

    const res = await apiFetch("/api/plan/spin-week", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        weekOf: week,
        mealTypes: selectedMeals,
        includeDessert,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
        overwriteExisting: overwriteWeek,
        tags: spinTags,
        tagMatch: spinTagMatch,
        favoritesOnly: spinFavoritesOnly,
      }),
    });

    if (!res.ok) {
      setShakingWeek(false);
      showToast("error", await errorFrom(res, "Could not fill the week."));
      return;
    }

    const data = await res.json().catch(() => ({}));
    await minAnimationElapsed(startedAt);
    setShakingWeek(false);

    const filled: number = (data.filledDates ?? []).length;
    const isThisWeek = weeksFromNow(week, today) === 0;
    if (filled > 0) {
      showToast("success", `Shaken out ${filled} meal${filled === 1 ? "" : "s"}${isThisWeek ? " through Saturday" : ""}.`);
    } else if (!data.note) {
      showToast("info", `Nothing to fill — ${isThisWeek ? "the rest of the week" : "the whole week"} is already planned.`);
    }
    if (data.note) showToast("info", data.note);
    await refreshPlan();
  }

  function openSlotEditor(day: PlanDayData, mealType: MealType) {
    if (!isEditable) return;
    // Past days are read-only; the server refuses too.
    if (day.date < today) return;
    picker.load();
    setEditingSlot({
      date: day.date,
      dayOfWeek: day.dayOfWeek,
      mealType,
      recipeIds: (day.meals[mealType]?.recipes ?? []).map((p) => p.recipe.id),
      note: day.meals[mealType]?.note?.text ?? "",
    });
  }

  /** Pulls the week again and rebuilds the server half (the shopping list). */
  async function refreshPlan() {
    await fetchLatestDays();
    // Rebuilds the server component, which is what hands the shopping-list
    // widget a fresh `shoppingListDays` array — the same as after any edit.
    router.refresh();
  }

  /** "Thursday dinner" / "Thu 18 Dec dinner" for messages about a slot. */
  function slotLabel(date: string, mealType: MealType): string {
    const day = days.find((d) => d.date === date);
    const when = day
      ? day.dayOfWeek
      : locale
        ? formatPlanDate(date, locale, { weekday: "short", day: "numeric", month: "short" })
        : date;
    return `${when} ${MEAL_LABELS[mealType].toLowerCase()}`;
  }

  /**
   * Moves one recipe, or a slot's note, to another slot — from a drag on the
   * grid or "Move to…" in the slot picker. The server decides what the
   * target ends up holding (see moveEntry in src/lib/planWeek.ts).
   */
  async function moveEntry(entryId: string, toDate: string, toMealType: MealType): Promise<boolean> {
    if (!isEditable || toDate < today) return false;
    clearToasts();
    setMoving(true);
    const res = await apiFetch("/api/plan/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entryId,
        toDate,
        toMealType,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (data.moved) showToast("success", `Moved ${data.label} to ${slotLabel(toDate, toMealType)}.`);
    } else {
      showToast("error", await errorFrom(res, "Couldn't move that meal."));
    }
    // After a refusal too: the plan changing under us is usually why a move
    // fails, so show what is actually there now.
    if (!wasUnreachable(res)) await refreshPlan();
    setMoving(false);
    return res.ok;
  }

  function openRating(day: PlanDayData, planned: PlannedRecipeData) {
    // Today and before only — a meal that hasn't happened can't be rated yet,
    // and the server refuses it too.
    if (day.date > today) return;
    setRating({
      entryId: planned.entryId,
      recipeId: planned.recipe.id,
      recipeName: planned.recipe.name,
      date: day.date,
      existing: planned.myCook ?? null,
    });
  }

  /**
   * Shows a new rating on its chip at once, without refetching the week.
   *
   * Listens for every save on the page rather than only this view's own
   * sheet, so a meal rated from the quick look's "How was it?" nudge gets its
   * stars in the grid too.
   */
  useEffect(() => {
    const onSaved = (e: Event) => {
      const cook = (e as CustomEvent<SavedCook>).detail;
      const entryId = cook?.planEntryId;
      if (!entryId) return;
      setDays((prev) =>
      prev.map((day) => ({
        ...day,
        meals: Object.fromEntries(
          Object.entries(day.meals).map(([meal, slot]) => [
            meal,
            {
              ...slot,
              recipes: slot.recipes.map((p) =>
                p.entryId === entryId
                  ? { ...p, myCook: { id: cook.id, rating: cook.rating, note: cook.note } }
                  : p
              ),
            },
          ])
        ) as PlanDayData["meals"],
      }))
      );
    };
    window.addEventListener(COOK_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(COOK_SAVED_EVENT, onSaved);
  }, []);

  function ratingSaved() {
    setRating(null);
  }

  /**
   * Saves the slot. Takes an optional list so double-clicking a result can
   * pick and save in one gesture: setEditingSlot is async, so reading it back
   * here would save whatever was selected before the double-click.
   */
  async function saveSlot(recipeIdsOverride?: string[]) {
    if (!editingSlot) return;
    const recipeIds = recipeIdsOverride ?? editingSlot.recipeIds;
    // Picking a recipe by double-click means recipes, whatever was typed.
    const note = recipeIdsOverride ? "" : editingSlot.note.trim();
    setSavingSlot(true);
    const res = await apiFetch("/api/plan", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: editingSlot.date,
        mealType: editingSlot.mealType,
        recipeIds: note ? [] : recipeIds,
        note: note || null,
        scope,
        userId: scope === "private" ? requestedUserId : undefined,
      }),
    });
    setSavingSlot(false);
    if (res.ok) {
      setEditingSlot(null);
      await refreshPlan();
    } else {
      // The picker stays open with the choices in it, so Save can be tried again.
      showToast("error", await errorFrom(res, "Could not update this slot."));
    }
  }

  return (
    <div>
      <Nav
        variant="tabs"
        activeKey={scope}
        className="mb-3"
        onSelect={(k) => navScope((k as Scope) ?? "shared")}
      >
        <Nav.Item>
          <Nav.Link eventKey="shared">Household</Nav.Link>
        </Nav.Item>
        <Nav.Item>
          <Nav.Link eventKey="private">My Private Plan</Nav.Link>
        </Nav.Item>
        <Nav.Item className="ms-auto align-self-center d-flex align-items-center gap-1">
          <Link
            href={`/plan/repeating?scope=${scope}${scope === "private" ? `&userId=${encodeURIComponent(requestedUserId)}` : ""}`}
            className="small d-inline-flex align-items-center gap-1 px-2 pickl-repeating-link"
            title="Repeating meals"
          >
            <RepeatIcon size={14} />
            {/* Icon alone on a narrow phone, where the words pushed the
                link onto a line of its own under the tabs. */}
            <span className="d-none d-sm-inline">Repeating meals</span>
            <span className="visually-hidden d-sm-none">Repeating meals</span>
          </Link>
          {/* PlanDashboard portals its "Arrange this page" menu in here. */}
          <span id={DASHBOARD_MENU_SLOT_ID} className="pickl-dashboard-menu-slot" />
        </Nav.Item>
      </Nav>

      {scope === "private" && isAdmin && (
        <Form.Group className="mb-3" style={{ maxWidth: 320 }}>
          <Form.Label className="small text-muted">Viewing calendar for</Form.Label>
          <Form.Select
            value={requestedUserId}
            onChange={(e) => navScope("private", e.target.value)}
          >
            {householdUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.id === currentUserId ? `${u.name} (you)` : u.name}
              </option>
            ))}
          </Form.Select>
        </Form.Group>
      )}

      {scope === "shared" && !isEditable && (
        <Alert variant="secondary" className="py-2">
          You have view-only access to the household calendar.
        </Alert>
      )}

      <WeekNav week={week} today={today} scope={scope} userId={requestedUserId} />

      <PlanContextProvider
        value={{
          week,
          scope,
          requestedUserId,
          today,
          isEditable,
          days,
          plannedRecipes,
          units,
          warmPicker: picker.load,
          openSlotEditor,
          selectedMeals,
          toggleMeal,
          includeDessert,
          setIncludeDessert,
          overwriteWeek,
          setOverwriteWeek,
          spinTags,
          setSpinTags,
          spinTagMatch,
          setSpinTagMatch,
          spinFavoritesOnly,
          setSpinFavoritesOnly,
          spinTagOptions,
          crunchingToday,
          shakingWeek,
          onCrunchToday: () => handleCrunchToday(false),
          onShakeWeek: handleShakeWeek,
          shoppingListDays,
          overlayEnabled,
          overlayApplies,
          overlay,
          overlayByDate,
          expandedOverlayDates,
          expandOverlayDate: (date) =>
            setExpandedOverlayDates((prev) => [...prev, date]),
          collapseOverlayDate: (date) =>
            setExpandedOverlayDates((prev) => prev.filter((d) => d !== date)),
          moveEntry,
          moving,
          openRating,
          refreshPlan,
          showMessage: (kind, text) => void showToast(kind, text),
        }}
      >
        <PlanDashboard initialLayout={dashboardLayout} />
      </PlanContextProvider>

      {/* Confirm replace today's conflicting meals */}
      <Modal show={confirmReplaceToday} onHide={() => setConfirmReplaceToday(false)}>
        <Modal.Header closeButton>
          <Modal.Title>Replace today&apos;s picks?</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <p>These meals today already have something planned:</p>
          <ul>
            {conflicts.map((c) => (
              <li key={c.mealType}>
                {MEAL_LABELS[c.mealType]}:{" "}
                {c.note ? (
                  // A note reads as what it is, not as a recipe name.
                  <em>{c.note}</em>
                ) : c.currentRecipes?.length ? (
                  c.currentRecipes.map((r) => r.name).join(" + ")
                ) : (
                  "a recipe"
                )}
              </li>
            ))}
          </ul>
          <p>Replace them with new random picks?</p>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setConfirmReplaceToday(false)}>
            Cancel
          </Button>
          <Button variant="danger" disabled={crunchingToday} onClick={() => handleCrunchToday(true)}>
            Replace
          </Button>
        </Modal.Footer>
      </Modal>

      {/* Manual slot editor — a sheet on a phone, a dialog at a desk. */}
      <SlotPicker
        show={Boolean(editingSlot)}
        title={editingSlot ? `${editingSlot.dayOfWeek} ${MEAL_LABELS[editingSlot.mealType].toLowerCase()}` : ""}
        subtitle={
          editingSlot
            ? `${locale ? formatPlanDate(editingSlot.date, locale) : editingSlot.date}${
                editingSlot.note.trim()
                  ? " · note"
                  : editingSlot.recipeIds.length
                    ? ` · ${editingSlot.recipeIds.length} chosen`
                    : ""
              }`
            : ""
        }
        recipes={picker.recipes}
        recipesError={picker.error}
        onRetryRecipes={picker.load}
        savedNames={editingSaved?.recipes.map((p) => p.recipe) ?? []}
        selectedIds={editingSlot?.recipeIds ?? []}
        chips={pickerChips}
        saving={savingSlot}
        // A slot holds recipes or a note: choosing a recipe drops the note,
        // and choosing a note drops the recipes, so what is on screen is
        // always what Save will store.
        onChange={(ids) =>
          setEditingSlot((prev) =>
            prev ? { ...prev, recipeIds: ids, note: ids.length > 0 ? "" : prev.note } : prev
          )
        }
        note={editingSlot?.note ?? ""}
        onNoteChange={(note) =>
          setEditingSlot((prev) =>
            prev ? { ...prev, note, recipeIds: note.trim() ? [] : prev.recipeIds } : prev
          )
        }
        onSave={() => void saveSlot()}
        onCancel={() => setEditingSlot(null)}
        slotDate={editingSlot?.date}
        slotMealType={editingSlot?.mealType}
        moveSources={editingSlotSources}
        moveTargets={moveTargets}
        moving={moving}
        onMove={(entryId, toDate, toMealType) => {
          setEditingSlot(null);
          void moveEntry(entryId, toDate, toMealType);
        }}
      />

      {/* "How was it?" for a meal from today or before. Keyed per meal so the
          sheet starts from that meal's own rating and note. */}
      {rating && (
        <CookRatingSheet
          key={rating.entryId}
          show
          recipeId={rating.recipeId}
          recipeName={rating.recipeName}
          planEntryId={rating.entryId}
          date={rating.date}
          existing={rating.existing}
          onClose={() => setRating(null)}
          onSaved={ratingSaved}
        />
      )}
    </div>
  );
}
