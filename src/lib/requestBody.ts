import type { NextRequest } from "next/server";

/**
 * Reads a request body as bytes, refusing it as soon as it passes `limit`.
 *
 * `req.arrayBuffer()` would read whatever arrives before anything could look
 * at its size, and Content-Length is only the client's word for it. This stops
 * reading at the limit whatever the header said.
 */
export async function readBodyCapped(
  req: NextRequest,
  limit: number
): Promise<{ ok: true; data: Buffer } | { ok: false }> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { ok: false };
  if (!req.body) return { ok: true, data: Buffer.alloc(0) };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return { ok: false };
    }
    chunks.push(value);
  }
  return { ok: true, data: Buffer.concat(chunks) };
}
