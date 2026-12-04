/**
 * Checks an uploaded photo and strips what it should not carry.
 *
 * Pickl does not decode or re-encode images on the server: that needs a native
 * image library, and the browser has already done that work (the recipe form
 * shrinks and re-encodes every photo before uploading it). What the server
 * cannot do is trust that it did, so every photo, from the form, an import or
 * the scraper, passes through here first:
 *
 *   - It must be a JPEG, PNG or WebP, decided by its bytes and not by what the
 *     request claimed. Anything else, SVG included, is refused, so nothing
 *     served back from the photo route can be a script or a page.
 *   - Its dimensions are read from its own header and must be sensible, so a
 *     small file cannot claim to be a 60,000 pixel square and stall every
 *     phone that opens the recipe.
 *   - Metadata is removed: EXIF (which on a phone photo includes where it was
 *     taken), XMP, IPTC, comments and text chunks. The one piece of EXIF
 *     worth keeping, the orientation, is kept, so a photo does not turn
 *     sideways when its metadata goes.
 *
 * Pure functions over a Buffer, with no dependencies, so the recipe scraper
 * keeps a copy of this file for its database import (see its src/imageFile.ts).
 * Change both together.
 */

export type ImageType = "image/jpeg" | "image/png" | "image/webp";

/** The largest photo, in bytes, after metadata is removed. */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
/** The longest edge, in pixels. The form shrinks photos to 1600 before uploading. */
export const MAX_IMAGE_EDGE = 4096;

export type InspectResult =
  | { ok: true; type: ImageType; width: number; height: number; data: Buffer }
  | { ok: false; error: string };

export function inspectImage(input: Buffer): InspectResult {
  if (input.length === 0) return { ok: false, error: "That file is empty." };
  if (input.length > MAX_IMAGE_BYTES) {
    return { ok: false, error: `Photos are limited to ${MAX_IMAGE_BYTES / 1024 / 1024} MB.` };
  }

  let parsed: { type: ImageType; width: number; height: number; data: Buffer } | null;
  try {
    if (isJpeg(input)) parsed = { type: "image/jpeg", ...cleanJpeg(input) };
    else if (isPng(input)) parsed = { type: "image/png", ...cleanPng(input) };
    else if (isWebp(input)) parsed = { type: "image/webp", ...cleanWebp(input) };
    else return { ok: false, error: "Photos must be JPEG, PNG or WebP images." };
  } catch (err) {
    return { ok: false, error: err instanceof ImageError ? err.message : "That image file is damaged." };
  }

  const { width, height } = parsed;
  if (!width || !height) return { ok: false, error: "That image has no size." };
  if (width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE) {
    return {
      ok: false,
      error: `Photos are limited to ${MAX_IMAGE_EDGE} pixels on a side; this one is ${width}×${height}.`,
    };
  }
  return { ok: true, ...parsed };
}

/** The file extension for a stored type, for download names. */
export function extensionFor(type: string): string {
  return type === "image/png" ? "png" : type === "image/webp" ? "webp" : "jpg";
}

class ImageError extends Error {}

function fail(message = "That image file is damaged."): never {
  throw new ImageError(message);
}

function need(buf: Buffer, end: number): void {
  if (end > buf.length) fail();
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

/**
 * Segments kept: APP0 (JFIF), APP2 (the ICC colour profile, which says how to
 * show the colours and nothing about the photo), APP14 (Adobe, which CMYK
 * JPEGs need to decode correctly), and everything that is not an APPn or a
 * comment. Dropped: APP1 (EXIF and XMP), APP13 (IPTC), the other APPn
 * segments cameras and editors fill with their own data, and COM.
 */
const KEEP_APP = new Set([0xe0, 0xe2, 0xee]);
const SOF_MARKERS = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function cleanJpeg(buf: Buffer): { width: number; height: number; data: Buffer } {
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let pos = 2;
  let width = 0;
  let height = 0;
  let orientation = 1;

  while (pos < buf.length) {
    need(buf, pos + 2);
    if (buf[pos] !== 0xff) fail();
    const marker = buf.readUInt8(pos + 1);

    // Fill bytes before a marker.
    if (marker === 0xff) {
      pos += 1;
      continue;
    }
    // Markers with no length.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(buf.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    if (marker === 0xd9) {
      parts.push(buf.subarray(pos, pos + 2));
      pos += 2;
      break;
    }

    need(buf, pos + 4);
    const length = buf.readUInt16BE(pos + 2);
    if (length < 2) fail();
    const end = pos + 2 + length;
    need(buf, end);

    if (SOF_MARKERS.has(marker)) {
      need(buf, pos + 9);
      height = buf.readUInt16BE(pos + 5);
      width = buf.readUInt16BE(pos + 7);
    }

    if (marker === 0xda) {
      // Start of scan: everything from here to the end is entropy-coded image
      // data (with any later markers inside it), kept exactly as it is.
      parts.push(buf.subarray(pos));
      pos = buf.length;
      break;
    }

    const isApp = marker >= 0xe0 && marker <= 0xef;
    if (marker === 0xe1) {
      orientation = readExifOrientation(buf.subarray(pos + 4, end)) ?? orientation;
    }
    if ((isApp && !KEEP_APP.has(marker)) || marker === 0xfe) {
      pos = end;
      continue;
    }
    parts.push(buf.subarray(pos, end));
    pos = end;
  }

  if (!width || !height) fail();

  // Put the orientation back as the only EXIF there is, straight after SOI and
  // any JFIF segment, so the photo still displays the right way up.
  if (orientation !== 1) {
    const exif = orientationOnlyExif(orientation);
    const insertAt = parts.length > 1 && parts[1]?.[1] === 0xe0 ? 2 : 1;
    parts.splice(insertAt, 0, exif);
  }

  // A rotated photo shows with its sides swapped.
  const swapped = orientation >= 5 && orientation <= 8;
  return {
    width: swapped ? height : width,
    height: swapped ? width : height,
    data: Buffer.concat(parts),
  };
}

/** The Orientation tag (0x0112) from an APP1 payload, or null if there is none. */
function readExifOrientation(payload: Buffer): number | null {
  if (payload.length < 14 || payload.toString("latin1", 0, 6) !== "Exif\0\0") return null;
  const tiff = payload.subarray(6);
  const little = tiff.toString("latin1", 0, 2) === "II";
  if (!little && tiff.toString("latin1", 0, 2) !== "MM") return null;
  const u16 = (o: number) => (little ? tiff.readUInt16LE(o) : tiff.readUInt16BE(o));
  const u32 = (o: number) => (little ? tiff.readUInt32LE(o) : tiff.readUInt32BE(o));
  try {
    const ifd = u32(4);
    if (ifd + 2 > tiff.length) return null;
    const count = u16(ifd);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > tiff.length) return null;
      if (u16(entry) === 0x0112) {
        const value = u16(entry + 8);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** An APP1 segment holding a TIFF header and one IFD entry: Orientation. */
function orientationOnlyExif(orientation: number): Buffer {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10); // Orientation
  tiff.writeUInt16BE(3, 12); // SHORT
  tiff.writeUInt32BE(1, 14); // count
  tiff.writeUInt16BE(orientation, 18);
  tiff.writeUInt32BE(0, 22); // no next IFD
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = 0xe1;
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isPng(buf: Buffer): boolean {
  return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
}

/**
 * Chunks kept: the critical ones, and the ancillary ones that change how the
 * image looks (transparency, colour, gamma, pixel size, background, and the
 * animation chunks of an APNG). Everything else, eXIf and the text chunks in
 * particular, is dropped. A list of what to keep rather than what to drop, so
 * a chunk type this has never heard of goes too.
 */
const KEEP_PNG = new Set([
  "IHDR", "PLTE", "IDAT", "IEND",
  "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB", "cICP", "mDCV", "cLLI", "bKGD", "pHYs",
  "acTL", "fcTL", "fdAT",
]);

function cleanPng(buf: Buffer): { width: number; height: number; data: Buffer } {
  const parts: Buffer[] = [PNG_SIGNATURE];
  let pos = 8;
  let width = 0;
  let height = 0;
  let sawEnd = false;

  while (pos < buf.length) {
    need(buf, pos + 8);
    const length = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const end = pos + 12 + length;
    need(buf, end);

    if (pos === 8) {
      if (type !== "IHDR" || length < 8) fail();
      width = buf.readUInt32BE(pos + 8);
      height = buf.readUInt32BE(pos + 12);
    }
    if (KEEP_PNG.has(type)) parts.push(buf.subarray(pos, end));
    pos = end;
    if (type === "IEND") {
      sawEnd = true;
      break;
    }
  }

  if (!sawEnd) fail();
  return { width, height, data: Buffer.concat(parts) };
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

function isWebp(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.toString("latin1", 0, 4) === "RIFF" &&
    buf.toString("latin1", 8, 12) === "WEBP"
  );
}

/**
 * Drops the EXIF and XMP chunks and clears their flags in the VP8X header,
 * which would otherwise promise chunks that are no longer there.
 */
function cleanWebp(buf: Buffer): { width: number; height: number; data: Buffer } {
  const chunks: Buffer[] = [];
  let pos = 12;
  let width = 0;
  let height = 0;

  const riffEnd = Math.min(buf.length, 8 + buf.readUInt32LE(4));
  while (pos + 8 <= riffEnd) {
    const type = buf.toString("latin1", pos, pos + 4);
    const size = buf.readUInt32LE(pos + 4);
    const padded = size + (size & 1);
    const end = pos + 8 + padded;
    need(buf, pos + 8 + size);
    const body = buf.subarray(pos + 8, pos + 8 + size);

    if (type === "VP8X") {
      if (size < 10) fail();
      width = 1 + body.readUIntLE(4, 3);
      height = 1 + body.readUIntLE(7, 3);
      const copy = Buffer.from(buf.subarray(pos, Math.min(end, buf.length)));
      copy.writeUInt8(copy.readUInt8(8) & ~(0x08 | 0x04), 8); // EXIF and XMP present
      chunks.push(copy);
    } else if (type === "VP8 ") {
      // Frame header: 3 bytes of tag, then the start code 9d 01 2a.
      if (size < 10 || body[3] !== 0x9d || body[4] !== 0x01 || body[5] !== 0x2a) fail();
      if (!width) {
        width = body.readUInt16LE(6) & 0x3fff;
        height = body.readUInt16LE(8) & 0x3fff;
      }
      chunks.push(buf.subarray(pos, Math.min(end, buf.length)));
    } else if (type === "VP8L") {
      if (size < 5 || body[0] !== 0x2f) fail();
      if (!width) {
        const bits = body.readUInt32LE(1);
        width = (bits & 0x3fff) + 1;
        height = ((bits >> 14) & 0x3fff) + 1;
      }
      chunks.push(buf.subarray(pos, Math.min(end, buf.length)));
    } else if (type !== "EXIF" && type !== "XMP ") {
      chunks.push(buf.subarray(pos, Math.min(end, buf.length)));
    }
    pos = end;
  }

  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.write("RIFF", 0, "latin1");
  header.writeUInt32LE(4 + body.length, 4);
  header.write("WEBP", 8, "latin1");
  return { width, height, data: Buffer.concat([header, body]) };
}
