"use client";

import { recipePhotoUrl } from "@/lib/photoPrepare";

/**
 * A recipe's cover photo, small, beside its name on the plan and in the slot
 * picker. Decorative — the name next to it says what it is — so `alt=""`.
 *
 * Fixed width and height, so the row is laid out before the image arrives
 * and nothing jumps when it does. A recipe without a photo renders nothing:
 * the chip simply starts with its name, as it always did.
 */
export default function PlanThumb({
  recipeId,
  photoId,
  size = 28,
}: {
  recipeId: string;
  photoId: string | null | undefined;
  size?: number;
}) {
  if (!photoId) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- stored photos are served as they are; Next's optimiser is switched off
    <img
      src={recipePhotoUrl(recipeId, photoId, { thumb: true })}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="pickl-plan-thumb"
      style={{ width: size, height: size }}
      draggable={false}
    />
  );
}
