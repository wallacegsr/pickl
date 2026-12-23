import { recipePhotoUrl, THUMB_MAX_EDGE } from "@/lib/photoPrepare";

/**
 * Which palette colour a photo-less recipe's placeholder is tinted with.
 *
 * Picked from the recipe's id rather than its name, so it never changes when
 * the recipe is renamed, and so twelve recipes without photos read as a
 * deliberate row of colours instead of twelve copies of one empty box. Only
 * the calm theme colours: a red tile would look like an error.
 */
const TINTS = ["primary", "success", "info", "warning"] as const;

export function recipeTint(recipeId: string): (typeof TINTS)[number] {
  let h = 0;
  for (let i = 0; i < recipeId.length; i++) h = (h * 31 + recipeId.charCodeAt(i)) | 0;
  return TINTS[Math.abs(h) % TINTS.length];
}

function initialOf(name: string): string {
  return name.trim().charAt(0).toUpperCase() || "·";
}

/**
 * A recipe's cover thumbnail in a fixed square, so a tile is the same shape
 * before the image arrives as after it (no layout shift as a page of photos
 * streams in).
 *
 * The placeholder for a recipe with no photo is deliberately quiet — a faint
 * tint with the recipe's initial — rather than a grey "no image" box: most
 * jars start with few photos, and a page of empty frames reads as broken.
 * `tinted` gives it the recipe's palette colour, matching its tile.
 *
 * `alt=""` because the recipe's name is right beside it; announcing a photo
 * of "Carbonara" next to the link "Carbonara" is noise. Lazy, since a long
 * page of tiles should only fetch what scrolls into view.
 */
export default function RecipeThumb({
  recipeId,
  name,
  photoId,
  size,
  tinted = false,
}: {
  recipeId: string;
  name: string;
  photoId: string | null;
  size: number;
  tinted?: boolean;
}) {
  const tint = tinted && !photoId ? ` pickl-recipe-tint pickl-recipe-tint-${recipeTint(recipeId)}` : "";
  return (
    <div
      className={`pickl-recipe-thumb flex-shrink-0${tint}`}
      style={{ width: size, height: size }}
      aria-hidden={photoId ? undefined : true}
    >
      {photoId ? (
        // eslint-disable-next-line @next/next/no-img-element -- served by our own route, already resized; next/image would re-encode it
        <img
          src={recipePhotoUrl(recipeId, photoId, { thumb: true })}
          alt=""
          loading="lazy"
          decoding="async"
          width={size}
          height={size}
        />
      ) : (
        <span className="pickl-recipe-thumb-initial">{initialOf(name)}</span>
      )}
    </div>
  );
}

/**
 * The picture across the top of a recipe tile: a 4:3 box the photo fills
 * (cropped, never letterboxed), or the recipe's tint and initial.
 *
 * The small copy is up to THUMB_MAX_EDGE wide, sharp on every tile size there
 * is short of a very wide one on a dense screen; the full photo is offered
 * beside it through srcset so the browser can take that where it is needed.
 * The width given here has to be the real one: declared too small, the browser
 * fetched the full photo for every tile.
 * A photo with no small copy yet still shows: its thumb URL falls back to the
 * full image.
 */
export function RecipeCover({
  recipeId,
  name,
  photoId,
  sizes,
}: {
  recipeId: string;
  name: string;
  photoId: string | null;
  /** The tile's rendered width, as an <img sizes> value. */
  sizes: string;
}) {
  if (!photoId) {
    return (
      <div className={`pickl-recipe-cover pickl-recipe-tint pickl-recipe-tint-${recipeTint(recipeId)}`} aria-hidden="true">
        <span className="pickl-recipe-cover-initial">{initialOf(name)}</span>
      </div>
    );
  }
  const thumb = recipePhotoUrl(recipeId, photoId, { thumb: true });
  const full = recipePhotoUrl(recipeId, photoId);
  return (
    <div className="pickl-recipe-cover">
      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route, already resized; next/image would re-encode it */}
      <img
        src={thumb}
        srcSet={`${thumb} ${THUMB_MAX_EDGE}w, ${full} 1600w`}
        sizes={sizes}
        alt=""
        loading="lazy"
        decoding="async"
        width={400}
        height={300}
      />
    </div>
  );
}
