import { recipePhotoUrl } from "@/lib/photoPrepare";

/**
 * A recipe's cover thumbnail in a fixed square, so a tile is the same shape
 * before the image arrives as after it (no layout shift as a page of photos
 * streams in).
 *
 * The placeholder for a recipe with no photo is deliberately quiet — a faint
 * tint with the recipe's initial — rather than a grey "no image" box: most
 * jars start with few photos, and a page of empty frames reads as broken.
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
}: {
  recipeId: string;
  name: string;
  photoId: string | null;
  size: number;
}) {
  return (
    <div
      className="pickl-recipe-thumb flex-shrink-0"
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
        <span className="pickl-recipe-thumb-initial">{name.trim().charAt(0).toUpperCase() || "·"}</span>
      )}
    </div>
  );
}
