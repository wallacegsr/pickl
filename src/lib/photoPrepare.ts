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
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new Error(`Couldn't read "${file.name}". Try a JPEG or PNG photo.`);
    }

    const scale = Math.min(1, PHOTO_MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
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

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY)
    );
    if (!blob) throw new Error(`Couldn't prepare "${file.name}".`);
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
