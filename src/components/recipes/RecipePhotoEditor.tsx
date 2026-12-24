"use client";

import { useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from "react";
import { Button, Form, Spinner } from "react-bootstrap";
import { Camera, ImagePlus, Star, X } from "lucide-react";
import { newId } from "@/lib/newId";
import { preparePhoto, recipePhotoUrl } from "@/lib/photoPrepare";

/**
 * The Photos field of the recipe form.
 *
 * It edits a list, and nothing reaches the server from here: the form saves
 * the recipe first and only then uploads what was added, deletes what was
 * removed and stores the order (see RecipeForm). So Cancel really cancels,
 * and a new recipe can have photos before it has an id to hang them on.
 *
 * The first photo is the cover. "Make cover" moves one to the front.
 */

export const MAX_PHOTOS = 12;

export type PhotoItem =
  | { kind: "saved"; id: string; width: number; height: number }
  | { kind: "new"; key: string; blob: Blob; previewUrl: string; width: number; height: number };

export function photoKey(item: PhotoItem): string {
  return item.kind === "saved" ? item.id : item.key;
}

/** A coarse pointer means a phone or tablet, where a camera button makes sense. */
function subscribePointer(onChange: () => void) {
  const query = window.matchMedia("(pointer: coarse)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
const coarsePointer = () => window.matchMedia("(pointer: coarse)").matches;
const noPointer = () => false;

export default function RecipePhotoEditor({
  recipeId,
  items,
  onChange,
  disabled,
}: {
  /** The saved recipe, whose stored photos the "saved" items are. Absent while creating. */
  recipeId?: string;
  items: PhotoItem[];
  onChange: Dispatch<SetStateAction<PhotoItem[]>>;
  disabled?: boolean;
}) {
  const chooseRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [preparing, setPreparing] = useState(0);
  const [problems, setProblems] = useState<string[]>([]);
  const hasCamera = useSyncExternalStore(subscribePointer, coarsePointer, noPointer);

  const room = MAX_PHOTOS - items.length;

  async function addFiles(list: FileList | null) {
    const files = [...(list ?? [])];
    if (files.length === 0) return;
    const taking = files.slice(0, Math.max(0, room));
    const nextProblems: string[] = [];
    if (files.length > taking.length) {
      nextProblems.push(`A recipe can have ${MAX_PHOTOS} photos, so ${files.length - taking.length} were left out.`);
    }

    setPreparing((n) => n + taking.length);
    const added: PhotoItem[] = [];
    for (const file of taking) {
      try {
        const prepared = await preparePhoto(file);
        added.push({
          kind: "new",
          key: newId(),
          blob: prepared.blob,
          previewUrl: URL.createObjectURL(prepared.blob),
          width: prepared.width,
          height: prepared.height,
        });
      } catch (err) {
        nextProblems.push((err as Error).message);
      } finally {
        setPreparing((n) => n - 1);
      }
    }
    setProblems(nextProblems);
    // Against the list as it is now, not as it was when the files were
    // chosen: a photo removed while these were being prepared stays removed.
    if (added.length > 0) onChange((current) => [...current, ...added].slice(0, MAX_PHOTOS));
  }

  function remove(target: PhotoItem) {
    if (target.kind === "new") URL.revokeObjectURL(target.previewUrl);
    onChange((current) => current.filter((i) => photoKey(i) !== photoKey(target)));
  }

  function makeCover(target: PhotoItem) {
    onChange((current) => [target, ...current.filter((i) => photoKey(i) !== photoKey(target))]);
  }

  return (
    <Form.Group className="mb-3">
      <Form.Label as="div">
        Photos{" "}
        <span className="fw-normal text-body-secondary">(optional — the first is the cover)</span>
      </Form.Label>

      {items.length > 0 && (
        <ul className="list-unstyled d-flex flex-wrap gap-2 mb-2" aria-label="Photos">
          {items.map((item, i) => {
            const src = item.kind === "new" ? item.previewUrl : recipeId ? recipePhotoUrl(recipeId, item.id) : "";
            return (
              <li key={photoKey(item)} className="position-relative" style={{ width: "6.5rem" }}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a stored photo or a local preview; Next's optimiser is switched off */}
                <img
                  src={src}
                  alt={i === 0 ? "Cover photo" : `Photo ${i + 1}`}
                  width={item.width}
                  height={item.height}
                  className="rounded border d-block"
                  style={{ width: "6.5rem", height: "6.5rem", objectFit: "cover" }}
                />
                {i === 0 ? (
                  <span className="badge text-bg-success position-absolute top-0 start-0 m-1">Cover</span>
                ) : (
                  <Button
                    size="sm"
                    variant="light"
                    className="position-absolute top-0 start-0 m-1 p-1 lh-1"
                    title="Make this the cover"
                    aria-label={`Make photo ${i + 1} the cover`}
                    disabled={disabled}
                    onClick={() => makeCover(item)}
                  >
                    <Star size={14} aria-hidden="true" />
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="light"
                  className="position-absolute top-0 end-0 m-1 p-1 lh-1"
                  title="Remove this photo"
                  aria-label={`Remove photo ${i + 1}`}
                  disabled={disabled}
                  onClick={() => remove(item)}
                >
                  <X size={14} aria-hidden="true" />
                </Button>
                {item.kind === "new" && (
                  <span className="small text-body-secondary d-block text-center">Not saved yet</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="d-flex flex-wrap align-items-center gap-2">
        <Button
          variant="outline-secondary"
          size="sm"
          disabled={disabled || room <= 0}
          onClick={() => chooseRef.current?.click()}
        >
          <ImagePlus size={16} className="me-1" aria-hidden="true" />
          Add photos
        </Button>
        {hasCamera && (
          <Button
            variant="outline-secondary"
            size="sm"
            disabled={disabled || room <= 0}
            onClick={() => cameraRef.current?.click()}
          >
            <Camera size={16} className="me-1" aria-hidden="true" />
            Take a photo
          </Button>
        )}
        {preparing > 0 && (
          <span className="small text-body-secondary">
            <Spinner animation="border" size="sm" className="me-1" />
            Preparing…
          </span>
        )}
        {room <= 0 && <span className="small text-body-secondary">That&rsquo;s the most a recipe can have.</span>}
      </div>

      {/* Hidden inputs the buttons open. `capture` asks a phone for its camera
          rather than its gallery; elsewhere it is ignored. */}
      <input
        ref={chooseRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          void addFiles(e.target.files);
          e.target.value = "";
        }}
      />

      {problems.map((p) => (
        <Form.Text key={p} className="d-block text-danger">
          {p}
        </Form.Text>
      ))}
      <Form.Text muted className="d-block">
        Photos are made smaller before they upload, and anything stored in them about where or when they
        were taken is removed.
      </Form.Text>
    </Form.Group>
  );
}
