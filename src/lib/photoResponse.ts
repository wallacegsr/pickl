import type { NextRequest } from "next/server";
import { extensionFor } from "@/lib/imageFile";

/**
 * The HTTP response for one stored photo, shared by the page route and the
 * API route so both serve it identically.
 *
 * A photo's id always names the same bytes (photos are added and removed,
 * never changed), so it is cached as immutable for a year, privately: it sits
 * in this person's browser and never in a shared cache between them and the
 * server. The ETag answers a revalidation with a 304 instead of the bytes.
 *
 * The one exception is a thumbnail URL answered with the full image because
 * the thumbnail has not been made yet (`fallback`). That is cached only until
 * revalidated: immutable would pin the big image to the thumbnail URL for a
 * year, and the thumbnail made later would never be seen. Its ETag is the full
 * image's, so revalidating costs a 304 until the thumbnail exists.
 *
 * The type comes from the stored row, which was decided from the file's own
 * bytes when it was uploaded, and nosniff stops a browser second-guessing
 * it. Both that header and the photo URLs' sandboxing CSP are set in
 * next.config.js: headers there replace any of the same name set here.
 */
export function photoResponse(
  req: NextRequest,
  file: { id: string; contentType: string; byteSize: number; sha256: string; data: Buffer; fallback?: boolean }
): Response {
  const etag = `"${file.sha256}"`;
  const headers = {
    "Content-Type": file.contentType,
    "Cache-Control": file.fallback ? "private, no-cache" : "private, max-age=31536000, immutable",
    ETag: etag,
    "Content-Disposition": `inline; filename="photo-${file.id.slice(0, 8)}.${extensionFor(file.contentType)}"`,
  };

  if (req.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(new Uint8Array(file.data), {
    headers: { ...headers, "Content-Length": String(file.byteSize) },
  });
}
