"use client";

import { useEffect } from "react";
import { recipePhotoUrl, uploadPhotoThumb } from "@/lib/photoPrepare";

/**
 * Makes the missing thumbnails for a recipe's saved photos, quietly, when
 * someone who may edit it opens its form. Renders nothing.
 *
 * Thumbnails are made in the browser because the server has no image library,
 * so photos from before they existed — and every photo an import or the
 * scraper added — have none. Doing it here, rather than in a one-off job,
 * means it happens on a device that can decode the photo, by someone allowed
 * to change it, without asking them to do anything.
 *
 * One photo at a time and best-effort: a failure leaves that photo served full
 * size, exactly as before, and the next visit to the form tries again.
 */
export default function PhotoThumbBackfill({
  recipeId,
  photoIds,
}: {
  recipeId: string;
  /** The saved photos that have no thumbnail yet. */
  photoIds: string[];
}) {
  const key = photoIds.join(",");
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    void (async () => {
      for (const photoId of key.split(",")) {
        if (cancelled) return;
        try {
          const res = await fetch(recipePhotoUrl(recipeId, photoId));
          if (!res.ok) continue;
          await uploadPhotoThumb(recipeId, photoId, await res.blob());
        } catch {
          // Offline, or the photo was removed in the meantime: leave it.
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [recipeId, key]);
  return null;
}
