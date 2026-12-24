"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Col, Form, Row, Spinner } from "react-bootstrap";
import type { RecipeWithTags } from "@/db/schema";
import { formatTagInput } from "@/lib/tagNames";
import TagAutocompleteField from "@/components/TagAutocompleteField";
import RecipePhotoEditor, { photoKey, type PhotoItem } from "@/components/recipes/RecipePhotoEditor";
import type { RecipePhoto } from "@/lib/recipeImages";
import { uploadPhotoThumb, type PreparedPhoto } from "@/lib/photoPrepare";
import { apiFetch } from "@/lib/apiFetch";
import { newId } from "@/lib/newId";

/** A photo over a slow phone connection takes longer than an ordinary save. */
const PHOTO_UPLOAD_TIMEOUT_MS = 90_000;

const MEAL_TYPE_OPTIONS = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
  { value: "any", label: "Any meal" },
  // A category, not a slot: a dessert is planned alongside a meal rather than
  // into a column of its own, so it sits outside the "any" override below.
  { value: "dessert", label: "Dessert" },
] as const;

export interface RecipeFormValues {
  name: string;
  ingredients: string;
  instructions: string;
  prepTimeMinutes: string;
  cookTimeMinutes: string;
  servings: string;
  tags: string;
  sourceUrl: string;
  notes: string;
  visibility: "shared" | "private";
  mealType: string[];
  /** Per serving; all optional. */
  caloriesPerServing: string;
  proteinGrams: string;
  carbsGrams: string;
  fatGrams: string;
}

const NUTRITION_FIELDS = [
  { key: "caloriesPerServing", label: "Calories", unit: "kcal", max: 20000 },
  { key: "proteinGrams", label: "Protein", unit: "g", max: 2000 },
  { key: "carbsGrams", label: "Carbs", unit: "g", max: 2000 },
  { key: "fatGrams", label: "Fat", unit: "g", max: 2000 },
] as const;

function recipeToFormValues(recipe?: RecipeWithTags | null, isAdmin?: boolean): RecipeFormValues {
  return {
    name: recipe?.name ?? "",
    ingredients: recipe?.ingredients ?? "",
    instructions: recipe?.instructions ?? "",
    prepTimeMinutes: recipe?.prepTimeMinutes?.toString() ?? "",
    cookTimeMinutes: recipe?.cookTimeMinutes?.toString() ?? "",
    servings: recipe?.servings?.toString() ?? "",
    // Trailing separator on purpose. In the tags field everything before the
    // last comma is a committed pill and the tail is what you are typing —
    // without it, the last saved tag would open as loose text in the input
    // rather than as a pill like its siblings.
    tags: recipe && recipe.tags.length > 0 ? `${formatTagInput(recipe.tags)}, ` : "",
    sourceUrl: recipe?.sourceUrl ?? "",
    notes: recipe?.notes ?? "",
    visibility:
      (recipe?.visibility as "shared" | "private" | undefined) ??
      (isAdmin ? "shared" : "private"),
    mealType: recipe?.mealType
      ? recipe.mealType.split(",").map((t) => t.trim()).filter(Boolean)
      : ["any"],
    caloriesPerServing: recipe?.caloriesPerServing?.toString() ?? "",
    proteinGrams: recipe?.proteinGrams?.toString() ?? "",
    carbsGrams: recipe?.carbsGrams?.toString() ?? "",
    fatGrams: recipe?.fatGrams?.toString() ?? "",
  };
}

export default function RecipeForm({
  recipe,
  recipeId,
  draft,
  isAdmin = false,
  existingTags = [],
  photos = [],
  draftPhotos = [],
}: {
  recipe?: RecipeWithTags | null;
  recipeId?: string;
  /** The recipe's stored photos, cover first. */
  photos?: RecipePhoto[];
  /**
   * Seeds the form with values that are not a saved recipe — today, the
   * result of parsing a pasted one.
   *
   * Separate from `recipe` because a draft is not a RecipeWithTags: it has no
   * id, no household and no timestamps, and inventing them so it could be
   * passed as one would mean a half-real recipe object floating around. Merged
   * over the defaults, so a field the parser could not work out keeps whatever
   * the form would otherwise have shown.
   */
  draft?: Partial<RecipeFormValues>;
  /**
   * Photos that come with a draft — today, the one link import found on the
   * recipe's page. Already through preparePhoto, so they are sized like any
   * photo picked here. They join the list as unsaved photos and upload with
   * everything else on Save, so removing one before saving means it never
   * reaches the server.
   */
  draftPhotos?: PreparedPhoto[];
  isAdmin?: boolean;
  /**
   * Tag names this user may see, for the autocomplete. Passed in from the page
   * rather than fetched here: which tags are visible is a permission question,
   * and that rule lives server-side in listVisibleTags.
   */
  existingTags?: string[];
}) {
  const router = useRouter();
  const [values, setValues] = useState<RecipeFormValues>(() => ({
    ...recipeToFormValues(recipe, isAdmin),
    ...draft,
  }));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Folded away unless the recipe already has some, so the form stays as
  // short as it was for the many people who never count anything.
  const [showNutrition, setShowNutrition] = useState(() =>
    NUTRITION_FIELDS.some((f) => values[f.key] !== "")
  );

  // The photos as edited here, and the ids the server holds. They differ
  // until Save: see syncPhotos.
  const [photoItems, setPhotoItems] = useState<PhotoItem[]>(() => [
    ...photos.map((p) => ({ kind: "saved" as const, id: p.id, width: p.width, height: p.height })),
    ...draftPhotos.map((p) => ({
      kind: "new" as const,
      key: newId(),
      blob: p.blob,
      previewUrl: URL.createObjectURL(p.blob),
      width: p.width,
      height: p.height,
    })),
  ]);
  const [storedPhotoIds, setStoredPhotoIds] = useState<string[]>(() => photos.map((p) => p.id));

  // Set once a new recipe has been created, so that if its photos then fail
  // to upload, saving again updates that recipe rather than creating another.
  const [savedId, setSavedId] = useState<string | undefined>(recipeId);
  const isEdit = Boolean(savedId);
  // Only admins may choose "shared" — a non-admin's recipes are always private.
  const canChooseVisibility = isAdmin;

  function update<K extends keyof RecipeFormValues>(
    key: K,
    value: RecipeFormValues[K]
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
  }

  /**
   * "Any meal" is an override, not a fourth option: it already covers every
   * slot, so it clears the specific meals and they are disabled while it is
   * on. Ticking a specific meal turns it back off. The same collapse happens
   * in the zod schema, so the rule does not depend on this component.
   */
  function toggleMealType(value: string) {
    setValues((prev) => {
      const has = prev.mealType.includes(value);

      // "dessert" is a category, not a slot, so it sits outside the "any"
      // override entirely: a trifle can be both "any" and "dessert", and
      // ticking one must not clear the other.
      if (value === "dessert") {
        const next = has
          ? prev.mealType.filter((v) => v !== "dessert")
          : [...prev.mealType, "dessert"];
        // Dessert alone says what a recipe *is* but not when it may be
        // planned, so it keeps a slot alongside it.
        return {
          ...prev,
          mealType: next.some((v) => v !== "dessert") ? next : ["any", "dessert"],
        };
      }

      const dessert = prev.mealType.filter((v) => v === "dessert");

      if (value === "any") {
        // Turning it off leaves nothing selected, so fall back to dinner
        // rather than an invalid empty state.
        return {
          ...prev,
          mealType: has ? ["dinner", ...dessert] : ["any", ...dessert],
        };
      }

      // Picking a specific meal supersedes "any".
      const base = prev.mealType.filter((v) => v !== "any" && v !== "dessert");
      const next = has ? base.filter((v) => v !== value) : [...base, value];
      return {
        ...prev,
        mealType: next.length > 0 ? [...next, ...dessert] : ["any", ...dessert],
      };
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const payload = {
      name: values.name,
      ingredients: values.ingredients,
      instructions: values.instructions,
      prepTimeMinutes: values.prepTimeMinutes
        ? Number(values.prepTimeMinutes)
        : null,
      cookTimeMinutes: values.cookTimeMinutes
        ? Number(values.cookTimeMinutes)
        : null,
      servings: values.servings ? Number(values.servings) : null,
      tags: values.tags,
      sourceUrl: values.sourceUrl || null,
      notes: values.notes || null,
      visibility: canChooseVisibility ? values.visibility : "private",
      mealType: values.mealType,
      caloriesPerServing: values.caloriesPerServing ? Number(values.caloriesPerServing) : null,
      proteinGrams: values.proteinGrams ? Number(values.proteinGrams) : null,
      carbsGrams: values.carbsGrams ? Number(values.carbsGrams) : null,
      fatGrams: values.fatGrams ? Number(values.fatGrams) : null,
    };

    const url = isEdit ? `/api/recipes/${savedId}` : "/api/recipes";
    const method = isEdit ? "PUT" : "POST";

    const res = await apiFetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      setLoading(false);
      setError(data.error || "Something went wrong.");
      return;
    }

    const id: string = savedId ?? data.id;
    setSavedId(id);

    const photoError = await syncPhotos(id);
    setLoading(false);
    if (photoError) {
      setError(`The recipe is saved, but ${photoError} Save again to retry.`);
      return;
    }

    router.push("/recipes");
    router.refresh();
  }

  /**
   * Brings the server's photos in line with the list on screen: deletes what
   * was removed, uploads what was added, then stores the order. Runs after the
   * recipe itself has saved, because a new recipe has no id to attach photos
   * to before that.
   *
   * Returns a sentence describing the first failure, or null. Whatever did
   * succeed is kept in state, so saving again carries on from there.
   */
  async function syncPhotos(id: string): Promise<string | null> {
    let stored = [...storedPhotoIds];
    const items = [...photoItems];
    let failure: string | null = null;

    const keep = new Set(items.filter((i) => i.kind === "saved").map((i) => photoKey(i)));
    for (const photoId of stored.filter((p) => !keep.has(p))) {
      const res = await apiFetch(`/api/recipes/${id}/images/${photoId}`, { method: "DELETE" });
      if (res.ok || res.status === 404) stored = stored.filter((p) => p !== photoId);
      else failure ??= "a photo could not be removed.";
    }

    for (let i = 0; i < items.length && !failure; i++) {
      const item = items[i];
      if (item.kind !== "new") continue;
      const res = await apiFetch(`/api/recipes/${id}/images`, {
        timeoutMs: PHOTO_UPLOAD_TIMEOUT_MS,
        method: "POST",
        headers: { "Content-Type": item.blob.type || "image/jpeg" },
        body: item.blob,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        failure = `a photo could not be uploaded: ${body.error ?? "something went wrong."}`;
        break;
      }
      // The small copy for tiles and strips. Best-effort: without it the photo
      // is served full size, so a failure here is not a failure to save.
      await uploadPhotoThumb(id, body.photo.id, item.blob);
      URL.revokeObjectURL(item.previewUrl);
      items[i] = { kind: "saved", id: body.photo.id, width: item.width, height: item.height };
      stored.push(body.photo.id);
    }

    setStoredPhotoIds(stored);
    setPhotoItems(items);
    if (failure) return failure;

    // New photos land at the end on the server; this puts them, and any
    // "Make cover", where the list says.
    const order = items.map((i) => photoKey(i));
    if (order.length > 1 && order.join() !== stored.join()) {
      const res = await apiFetch(`/api/recipes/${id}/images`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ order }),
      });
      if (!res.ok) return "the photo order could not be saved.";
      setStoredPhotoIds(order);
    }
    return null;
  }

  return (
    <Form onSubmit={handleSubmit}>
      {error && <Alert variant="danger">{error}</Alert>}

      <Form.Group className="mb-3" controlId="recipe-name">
        <Form.Label>Name</Form.Label>
        <Form.Control
          required
          value={values.name}
          onChange={(e) => update("name", e.target.value)}
        />
      </Form.Group>

      <Row>
        <Col md={4}>
          <Form.Group className="mb-3" controlId="recipe-prep">
            <Form.Label>Prep Time (minutes)</Form.Label>
            <Form.Control
              type="number"
              min={0}
              value={values.prepTimeMinutes}
              onChange={(e) => update("prepTimeMinutes", e.target.value)}
            />
          </Form.Group>
        </Col>
        <Col md={4}>
          <Form.Group className="mb-3" controlId="recipe-cook">
            <Form.Label>Cook Time (minutes)</Form.Label>
            <Form.Control
              type="number"
              min={0}
              value={values.cookTimeMinutes}
              onChange={(e) => update("cookTimeMinutes", e.target.value)}
            />
          </Form.Group>
        </Col>
        <Col md={4}>
          <Form.Group className="mb-3" controlId="recipe-servings">
            <Form.Label>Servings</Form.Label>
            <Form.Control
              type="number"
              min={0}
              value={values.servings}
              onChange={(e) => update("servings", e.target.value)}
            />
          </Form.Group>
        </Col>
      </Row>

      <div className="mb-3">
        <Button
          variant="link"
          size="sm"
          className="p-0 text-body-secondary"
          aria-expanded={showNutrition}
          aria-controls="recipe-nutrition"
          onClick={() => setShowNutrition((v) => !v)}
        >
          {showNutrition ? "Hide nutrition" : "Add nutrition per serving"}{" "}
          <span className="fw-normal">(optional)</span>
        </Button>
        {showNutrition && (
          <fieldset id="recipe-nutrition" className="mt-2">
            <legend className="visually-hidden">Nutrition per serving</legend>
            <Row className="g-2">
              {NUTRITION_FIELDS.map((f) => (
                <Col xs={6} md={3} key={f.key}>
                  <Form.Group controlId={`recipe-${f.key}`}>
                    <Form.Label className="small mb-1">
                      {f.label} <span className="text-body-secondary">({f.unit})</span>
                    </Form.Label>
                    <Form.Control
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={f.max}
                      step={1}
                      value={values[f.key]}
                      onChange={(e) => update(f.key, e.target.value)}
                    />
                  </Form.Group>
                </Col>
              ))}
            </Row>
            <Form.Text muted>Per serving, as the recipe states it.</Form.Text>
          </fieldset>
        )}
      </div>

      <Form.Group className="mb-3" controlId="recipe-ingredients">
        <Form.Label>
          Ingredients{" "}
          <span className="fw-normal text-body-secondary">
            (one per line — optional)
          </span>
        </Form.Label>
        <Form.Control
          as="textarea"
          rows={6}
          value={values.ingredients}
          onChange={(e) => update("ingredients", e.target.value)}
        />
      </Form.Group>

      <Form.Group className="mb-3" controlId="recipe-instructions">
        <Form.Label>
          Instructions{" "}
          <span className="fw-normal text-body-secondary">(optional)</span>
        </Form.Label>
        <Form.Control
          as="textarea"
          rows={6}
          value={values.instructions}
          onChange={(e) => update("instructions", e.target.value)}
        />
      </Form.Group>

      <RecipePhotoEditor
        recipeId={savedId}
        items={photoItems}
        onChange={setPhotoItems}
        disabled={loading}
      />

      {/* Not controlId: that would put the id on the Form.Control inside
          TagAutocompleteField, where the combobox wiring needs to own it. */}
      <Form.Group className="mb-3">
        {/* No longer "(comma separated)": a comma still commits a tag, but the
            field presents them as pills, so describing it as comma-separated
            text would be describing the old control. */}
        <Form.Label htmlFor="recipe-tags">Tags</Form.Label>
        <TagAutocompleteField
          id="recipe-tags"
          value={values.tags}
          onChange={(next) => update("tags", next)}
          suggestions={existingTags}
          placeholder="e.g. vegetarian, quick, pasta"
          describedBy="recipe-tags-help"
        />
        <Form.Text id="recipe-tags-help" muted>
          Type a tag and press comma or Enter to add it; matching existing tags
          appear as you type. Backspace removes the last one. Anything new
          becomes a tag, and an existing tag is matched however you capitalise
          it. Manage the whole list from Tags in the sidebar.
        </Form.Text>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label>Meal types</Form.Label>
        <div className="d-flex flex-wrap gap-3">
          {MEAL_TYPE_OPTIONS.map((opt) => (
            <Form.Check
              key={opt.value}
              type="checkbox"
              id={`recipe-meal-${opt.value}`}
              label={opt.label}
              checked={values.mealType.includes(opt.value)}
              // Dessert stays available under "Any meal": it says what the
              // recipe is, not which slot it belongs to.
              disabled={
                opt.value !== "any" &&
                opt.value !== "dessert" &&
                values.mealType.includes("any")
              }
              onChange={() => toggleMealType(opt.value)}
            />
          ))}
        </div>
        <Form.Text muted>
          &quot;Any meal&quot; makes this recipe eligible for every slot, so it
          replaces the individual choices rather than adding to them. Tick a
          specific meal to switch back.
        </Form.Text>
      </Form.Group>

      <Form.Group className="mb-3">
        <Form.Label>Visibility</Form.Label>
        {canChooseVisibility ? (
          <Form.Select
            value={values.visibility}
            onChange={(e) =>
              update("visibility", e.target.value as "shared" | "private")
            }
          >
            <option value="shared">Shared (household pool)</option>
            <option value="private">Private (only me)</option>
          </Form.Select>
        ) : (
          <Form.Control disabled value="Private (only me)" />
        )}
        {!canChooseVisibility && (
          <Form.Text muted>
            Only admins can add recipes to the shared household pool.
          </Form.Text>
        )}
      </Form.Group>

      <Form.Group className="mb-3" controlId="recipe-source">
        <Form.Label>Source URL</Form.Label>
        <Form.Control
          type="url"
          value={values.sourceUrl}
          placeholder="https://..."
          onChange={(e) => update("sourceUrl", e.target.value)}
        />
      </Form.Group>

      <Form.Group className="mb-3" controlId="recipe-notes">
        <Form.Label>Notes</Form.Label>
        <Form.Control
          as="textarea"
          rows={3}
          value={values.notes}
          onChange={(e) => update("notes", e.target.value)}
        />
      </Form.Group>

      <div className="d-flex gap-2">
        <Button type="submit" disabled={loading}>
          {loading ? (
            <Spinner animation="border" size="sm" />
          ) : isEdit ? (
            "Save Changes"
          ) : (
            "Create Recipe"
          )}
        </Button>
        <Button
          variant="outline-secondary"
          type="button"
          onClick={() => router.push("/recipes")}
        >
          Cancel
        </Button>
      </div>
    </Form>
  );
}
