/**
 * Shrinks and re-encodes a chosen photo in the browser, before it is uploaded.
 *
 * A phone photo is 3–8 MB at 12 megapixels or more, and nobody reads a recipe
 * at that size. Drawing it onto a canvas and saving that as a JPEG brings it
 * to 1600 pixels on the long side and a few hundred kilobytes, and drops every
 * byte of metadata on the way (the server strips it again regardless; see
 * src/lib/imageFile.ts). The browser applies the photo's EXIF orientation when
 * it decodes it, so what comes out is upright with no orientation tag needed.
 *
 * Decoding goes through an <img> rather than createImageBitmap because that is
 * the path every browser rotates correctly. A format the browser cannot decode
 * (HEIC in most browsers outside Safari) is reported rather than uploaded.
 */

export const PHOTO_MAX_EDGE = 1600;
const JPEG_QUALITY = 0.85;

export interface PreparedPhoto {
  blob: Blob;
  width: number;
  height: number;
}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  try {
    return await shrinkImage(file, PHOTO_MAX_EDGE, JPEG_QUALITY);
  } catch (err) {
    if (err instanceof DecodeError) throw new Error(`Couldn't read "${file.name}". Try a JPEG or PNG photo.`);
    if (err instanceof EncodeError) throw new Error(`Couldn't prepare "${file.name}".`);
    throw err;
  }
}

/**
 * The long edge of a thumbnail: twice a ~300 px recipe tile at a desk, so the
 * tile is sharp on a 2x screen from the thumbnail alone instead of fetching
 * the full photo. The server accepts up to MAX_THUMB_EDGE (also 640).
 * Thumbnails made before this was raised from 320 stay as they are.
 */
export const THUMB_MAX_EDGE = 640;
const THUMB_QUALITY = 0.8;

/**
 * The small copy of a photo, for tiles, strips and the plan grid: about
 * 320 px on its long edge, a JPEG of a few tens of kilobytes. Made from the
 * prepared photo (or a stored one, fetched back) the same way it was.
 */
export async function makeThumbnail(source: Blob): Promise<Blob> {
  return (await shrinkImage(source, THUMB_MAX_EDGE, THUMB_QUALITY)).blob;
}

/**
 * Makes a photo's thumbnail and stores it. Best-effort by design: true if it
 * landed, false otherwise, and never throws. A photo with no thumbnail still
 * shows everywhere (the URL falls back to the full image), so failing here
 * must never fail the save that called it.
 */
export async function uploadPhotoThumb(recipeId: string, photoId: string, source: Blob): Promise<boolean> {
  try {
    const thumb = await makeThumbnail(source);
    const res = await fetch(`${recipePhotoUrl(recipeId, photoId)}/thumb`, {
      method: "PUT",
      headers: { "Content-Type": thumb.type || "image/jpeg" },
      body: thumb,
    });
    return res.ok;
  } catch {
    return false;
  }
}

class DecodeError extends Error {}
class EncodeError extends Error {}

/** Decodes an image, fits it inside `maxEdge` and re-encodes it as a JPEG. */
async function shrinkImage(source: Blob, maxEdge: number, quality: number): Promise<PreparedPhoto> {
  const url = URL.createObjectURL(source);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new DecodeError();
    }

    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser can't prepare photos.");
    // JPEG has no transparency; without a background a transparent PNG's
    // clear areas would come out black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new EncodeError();
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Where a stored photo is served from, for an <img>. `thumb` asks for the
 * small copy (about 320 px) made when it was added; a photo from before
 * thumbnails existed is served full size instead, so the URL always works.
 */
export function recipePhotoUrl(recipeId: string, photoId: string, opts: { thumb?: boolean } = {}): string {
  const base = `/api/recipes/${encodeURIComponent(recipeId)}/images/${encodeURIComponent(photoId)}`;
  return opts.thumb ? `${base}?size=thumb` : base;
}
