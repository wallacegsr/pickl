"use client";

import { useState } from "react";
import { Button, Modal } from "react-bootstrap";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { RecipePhoto } from "@/lib/recipeImages";
import { recipePhotoUrl } from "@/lib/photoPrepare";

/**
 * A recipe's photos on its page: the cover, a strip of the others, and a
 * full-size view that opens from either.
 *
 * The cover is shown cropped to a band rather than at its own height, so a
 * tall phone photo does not push the ingredients off the first screen. The
 * full-size view shows each photo whole.
 */
export default function RecipePhotos({
  recipeId,
  recipeName,
  photos,
}: {
  recipeId: string;
  recipeName: string;
  photos: RecipePhoto[];
}) {
  const [open, setOpen] = useState<number | null>(null);
  if (photos.length === 0) return null;

  const cover = photos[0];
  const shown = open === null ? null : photos[open];
  const step = (delta: number) =>
    setOpen((i) => (i === null ? i : (i + delta + photos.length) % photos.length));

  return (
    <section className="mb-4" aria-label="Photos">
      <button
        type="button"
        className="border-0 p-0 bg-transparent d-block w-100"
        onClick={() => setOpen(0)}
        aria-label={`Open the photo of ${recipeName}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- stored photos are served as they are; Next's optimiser is switched off */}
        <img
          src={recipePhotoUrl(recipeId, cover.id)}
          alt={recipeName}
          width={cover.width}
          height={cover.height}
          className="rounded d-block w-100"
          style={{ height: "auto", maxHeight: "22rem", objectFit: "cover" }}
        />
      </button>

      {photos.length > 1 && (
        <ul className="list-unstyled d-flex gap-2 mt-2 mb-0 overflow-x-auto pb-1">
          {photos.map((photo, i) => (
            <li key={photo.id} className="flex-shrink-0">
              <button
                type="button"
                className="border-0 p-0 bg-transparent d-block"
                onClick={() => setOpen(i)}
                aria-label={`Open photo ${i + 1} of ${photos.length}`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
                <img
                  src={recipePhotoUrl(recipeId, photo.id)}
                  alt=""
                  width={photo.width}
                  height={photo.height}
                  loading="lazy"
                  className="rounded border d-block"
                  style={{ width: "4.5rem", height: "4.5rem", objectFit: "cover" }}
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        show={shown !== null}
        onHide={() => setOpen(null)}
        size="xl"
        centered
        fullscreen="sm-down"
        onKeyDown={(e: React.KeyboardEvent) => {
          if (photos.length < 2) return;
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
      >
        <Modal.Header closeButton>
          <Modal.Title className="h6 mb-0">
            {recipeName}
            {photos.length > 1 && open !== null && (
              <span className="text-body-secondary fw-normal ms-2">
                {open + 1} of {photos.length}
              </span>
            )}
          </Modal.Title>
        </Modal.Header>
        <Modal.Body className="d-flex align-items-center justify-content-center gap-2 p-2">
          {photos.length > 1 && (
            <Button variant="light" onClick={() => step(-1)} aria-label="Previous photo">
              <ChevronLeft aria-hidden="true" />
            </Button>
          )}
          {shown && (
            // eslint-disable-next-line @next/next/no-img-element -- as above
            <img
              src={recipePhotoUrl(recipeId, shown.id)}
              alt={open === 0 ? recipeName : `${recipeName}, photo ${(open ?? 0) + 1}`}
              width={shown.width}
              height={shown.height}
              className="rounded"
              style={{ maxWidth: "100%", maxHeight: "80vh", width: "auto", height: "auto", objectFit: "contain", minWidth: 0 }}
            />
          )}
          {photos.length > 1 && (
            <Button variant="light" onClick={() => step(1)} aria-label="Next photo">
              <ChevronRight aria-hidden="true" />
            </Button>
          )}
        </Modal.Body>
      </Modal>
    </section>
  );
}
