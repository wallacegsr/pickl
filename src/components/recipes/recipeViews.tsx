"use client";

import Link from "next/link";
import { Copy, Pencil, Trash2 } from "lucide-react";
import type { RecipeListRow } from "@/lib/recipeQueryParams";
import RecipeThumb, { RecipeCover } from "@/components/recipes/RecipeThumb";
import OverflowMenu from "@/components/ui/OverflowMenu";
import PlanDate, { DATE_WITH_YEAR } from "@/components/plan/PlanDate";

/**
 * The two ways the recipe list can be laid out — tiles and rows — taking one
 * set of props, so selecting, copying and deleting behave identically in
 * both. Switching view changes where things sit and nothing else.
 */
export interface RecipeViewProps {
  recipes: RecipeListRow[];
  /**
   * Select mode. Off, a recipe is a link and nothing else is in the way; on,
   * each one grows a checkbox and clicking it ticks rather than opens.
   */
  selecting: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
  canEdit: (recipe: RecipeListRow) => boolean;
  /** Where this recipe may be copied, or null when it may not be copied. */
  copyTarget: (recipe: RecipeListRow) => "private" | "shared" | null;
  onCopy: (recipe: RecipeListRow, target: "private" | "shared") => void;
  onDelete: (recipe: RecipeListRow) => void;
  /** The viewer's own star on this recipe. */
  isFavorite: (recipe: RecipeListRow) => boolean;
  onToggleFavorite: (recipe: RecipeListRow) => void;
}

/**
 * The star. A toggle button with aria-pressed, so it announces as "Favorite,
 * pressed" rather than as an unexplained glyph, and named after the recipe for
 * the same reason the checkboxes are.
 */
function Star({
  recipe,
  on,
  onToggle,
  className,
}: {
  recipe: RecipeListRow;
  on: boolean;
  onToggle: (recipe: RecipeListRow) => void;
  className: string;
}) {
  return (
    <button
      type="button"
      className={`${className}${on ? " is-on" : ""}`}
      aria-pressed={on}
      aria-label={`Favorite ${recipe.name}`}
      title={on ? "Starred — click to unstar" : "Star this recipe"}
      onClick={() => onToggle(recipe)}
    >
      <span aria-hidden="true">{on ? "★" : "☆"}</span>
    </button>
  );
}

function totalMinutes(recipe: RecipeListRow): string | null {
  if (recipe.prepTimeMinutes == null && recipe.cookTimeMinutes == null) return null;
  return `${(recipe.prepTimeMinutes ?? 0) + (recipe.cookTimeMinutes ?? 0)} min`;
}

function mealTypesOf(recipe: RecipeListRow): string[] {
  return recipe.mealType
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * The one quiet line under a recipe's name on a tile: how long it takes and
 * how many it serves. Plain grey text, because the name is what people scan
 * for and should be the loudest thing there. The list adds meals and tags.
 */
function describeRecipe(recipe: RecipeListRow): string {
  return [
    recipe.visibility === "private" ? "Private" : null,
    totalMinutes(recipe),
    recipe.servings != null ? `serves ${recipe.servings}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function describeRow(recipe: RecipeListRow): string {
  const meals = mealTypesOf(recipe).join(", ");
  return [
    recipe.visibility === "private" ? "Private" : null,
    meals ? meals.charAt(0).toUpperCase() + meals.slice(1) : null,
    totalMinutes(recipe),
    recipe.servings != null ? `serves ${recipe.servings}` : null,
    ...recipe.tags,
  ]
    .filter(Boolean)
    .join(" · ");
}

function copyLabel(target: "private" | "shared") {
  return target === "private" ? "Copy to my Secret Stash" : "Copy to the House Jar";
}

/**
 * The checkbox for one recipe, shown only in select mode.
 *
 * Its accessible name is the recipe's, not "Select": a screen reader moving
 * through twenty checkboxes each announced as "Select, checkbox" tells nobody
 * which recipe they are about to delete.
 */
function SelectBox({
  recipe,
  checked,
  onToggle,
  className,
}: {
  recipe: RecipeListRow;
  checked: boolean;
  onToggle: (id: string) => void;
  className: string;
}) {
  return (
    // A label, so its whole 44px square ticks the box, not just the box.
    <label className={className}>
      <input
        type="checkbox"
        className="form-check-input m-0"
        id={`select-recipe-${recipe.id}`}
        checked={checked}
        onChange={() => onToggle(recipe.id)}
        aria-label={`Select ${recipe.name}`}
      />
    </label>
  );
}

/**
 * Edit, copy and delete, behind "⋯". They were three buttons on every tile —
 * a page of twelve recipes carried twelve red Deletes — for things done to
 * one recipe now and then. Delete goes last, after a divider, and still asks
 * first (RecipeBulkConfirm).
 */
function RecipeMenu({
  recipe,
  canEdit,
  copyTarget,
  onCopy,
  onDelete,
  className,
}: {
  recipe: RecipeListRow;
  canEdit: boolean;
  copyTarget: "private" | "shared" | null;
  onCopy: RecipeViewProps["onCopy"];
  onDelete: RecipeViewProps["onDelete"];
  className: string;
}) {
  // Keeps the slot, so names line up whether or not a recipe has actions.
  if (!canEdit && !copyTarget) return <span className={`${className} is-empty`} aria-hidden="true" />;
  return (
    <OverflowMenu label={`More actions for ${recipe.name}`} className={className}>
      {canEdit && (
        <OverflowMenu.Item as={Link} href={`/recipes/${recipe.id}/edit`}>
          <Pencil size={16} aria-hidden="true" />
          Edit
        </OverflowMenu.Item>
      )}
      {copyTarget && (
        <OverflowMenu.Item as="button" onClick={() => onCopy(recipe, copyTarget)}>
          <Copy size={16} aria-hidden="true" />
          {copyLabel(copyTarget)}
        </OverflowMenu.Item>
      )}
      {canEdit && (
        <>
          <OverflowMenu.Divider />
          <OverflowMenu.Item as="button" className="text-danger" onClick={() => onDelete(recipe)}>
            <Trash2 size={16} aria-hidden="true" />
            Delete
          </OverflowMenu.Item>
        </>
      )}
    </OverflowMenu>
  );
}

/**
 * What covers the whole tile or row. Normally the recipe's own link stretches
 * over it (CSS, `.pickl-rl-open::after`), so the card opens the recipe while
 * the star and "⋯" sit above it and stay their own buttons. In select mode
 * this label for the checkbox takes its place, so a click anywhere ticks.
 * It has no text of its own: the checkbox already says which recipe.
 */
function SelectCover({ recipe, selecting }: { recipe: RecipeListRow; selecting: boolean }) {
  if (!selecting) return null;
  return <label htmlFor={`select-recipe-${recipe.id}`} className="pickl-rl-cover" aria-hidden="true" />;
}

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

/** How wide a tile is at each breakpoint, for the browser's choice of photo. */
const TILE_SIZES = "(max-width: 575.98px) 50vw, (max-width: 1199.98px) 33vw, 300px";
/** Beyond these the tile shows "+N" rather than a third pill. */
const TILE_TAGS = 2;

export function RecipeCards(props: RecipeViewProps) {
  const { recipes, selecting, selected, onToggle, canEdit, copyTarget, onCopy, onDelete, isFavorite, onToggleFavorite } =
    props;

  return (
    <ul className={`pickl-rl-grid list-unstyled mb-0${selecting ? " is-selecting" : ""}`}>
      {recipes.map((recipe) => {
        const isSelected = selected.has(recipe.id);
        const extraTags = recipe.tags.length - TILE_TAGS;
        return (
          <li key={recipe.id} className={`pickl-rl-card${isSelected ? " is-selected" : ""}`}>
            {/* Positioned over the photo, but first in the source so Tab
                reaches tick, star, name, ⋯ in reading order. */}
            {selecting && (
              <SelectBox recipe={recipe} checked={isSelected} onToggle={onToggle} className="pickl-rl-check pickl-rl-check-photo" />
            )}
            <Star
              recipe={recipe}
              on={isFavorite(recipe)}
              onToggle={onToggleFavorite}
              className="pickl-rl-star pickl-rl-star-photo"
            />
            <RecipeCover recipeId={recipe.id} name={recipe.name} photoId={recipe.coverPhotoId} sizes={TILE_SIZES} />
            <div className="pickl-rl-card-body">
              <div className="pickl-rl-card-head">
                <h3 className="pickl-rl-card-title">
                  <Link href={`/recipes/${recipe.id}`} className="pickl-rl-open">
                    {recipe.name}
                  </Link>
                </h3>
                <RecipeMenu
                  recipe={recipe}
                  canEdit={canEdit(recipe)}
                  copyTarget={copyTarget(recipe)}
                  onCopy={onCopy}
                  onDelete={onDelete}
                  className="pickl-rl-menu"
                />
              </div>
              {describeRecipe(recipe) && <div className="pickl-rl-meta">{describeRecipe(recipe)}</div>}
              {recipe.tags.length > 0 && (
                <div className="pickl-rl-tags" title={recipe.tags.join(", ")}>
                  {recipe.tags.slice(0, TILE_TAGS).map((t) => (
                    <span key={t} className="pickl-tag pickl-rl-tag">
                      {t}
                    </span>
                  ))}
                  {extraTags > 0 && <span className="pickl-rl-tag-more">+{extraTags}</span>}
                </div>
              )}
            </div>
            <SelectCover recipe={recipe} selecting={selecting} />
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------------
// List
// ---------------------------------------------------------------------------

/**
 * The compact layout, for a big jar: one line per recipe with its small
 * thumb, the same quiet meta line as a tile plus its tags, and when it was
 * last planned — the one thing the list has room for that tiles don't.
 */
export function RecipeTable(props: RecipeViewProps) {
  const { recipes, selecting, selected, onToggle, canEdit, copyTarget, onCopy, onDelete, isFavorite, onToggleFavorite } =
    props;

  return (
    <ul className={`pickl-rl-list list-unstyled mb-0${selecting ? " is-selecting" : ""}`}>
      {recipes.map((recipe) => {
        const isSelected = selected.has(recipe.id);
        return (
          <li key={recipe.id} className={`pickl-rl-row${isSelected ? " is-selected" : ""}`}>
            {selecting && (
              <SelectBox recipe={recipe} checked={isSelected} onToggle={onToggle} className="pickl-rl-check" />
            )}
            <RecipeThumb recipeId={recipe.id} name={recipe.name} photoId={recipe.coverPhotoId} size={48} tinted />
            <div className="pickl-rl-row-text">
              <Link href={`/recipes/${recipe.id}`} className="pickl-rl-open pickl-rl-row-title">
                {recipe.name}
              </Link>
              <div className="pickl-rl-meta">{describeRow(recipe)}</div>
            </div>
            <div
              className="pickl-rl-row-planned d-none d-lg-block"
              title={
                recipe.lastPlanned
                  ? `Planned ${recipe.timesPlanned} time${recipe.timesPlanned === 1 ? "" : "s"}`
                  : undefined
              }
            >
              {recipe.lastPlanned ? (
                <>
                  Planned <PlanDate date={recipe.lastPlanned} options={DATE_WITH_YEAR} />
                </>
              ) : (
                "Never planned"
              )}
            </div>
            <SelectCover recipe={recipe} selecting={selecting} />
            <Star recipe={recipe} on={isFavorite(recipe)} onToggle={onToggleFavorite} className="pickl-rl-star" />
            <RecipeMenu
              recipe={recipe}
              canEdit={canEdit(recipe)}
              copyTarget={copyTarget(recipe)}
              onCopy={onCopy}
              onDelete={onDelete}
              className="pickl-rl-menu"
            />
          </li>
        );
      })}
    </ul>
  );
}
