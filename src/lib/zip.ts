/**
 * Reads zip files, in the browser, without loading them.
 *
 * A recipe app's export with photos can be hundreds of megabytes. A zip's
 * index is at its end and says where everything is, so this reads that and
 * then only the entry it is asked for, one slice of the file at a time. The
 * browser does the decompressing itself (DecompressionStream, which works on
 * plain http pages too).
 *
 * Read-only, and only what exports use: stored or deflated entries, with the
 * 64-bit extension that very large ones need.
 */

export class ZipError extends Error {}

export interface ZipEntry {
  /** The path inside the zip, with forward slashes. */
  name: string;
  /** The entry's bytes, unpacked. Refuses to unpack more than `maxBytes`. */
  read(maxBytes: number): Promise<Uint8Array>;
}

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_RECORD = 0x06054b50;
const END_RECORD_64 = 0x06064b50;
const END_LOCATOR_64 = 0x07064b50;

const END_RECORD_SIZE = 22;
const MAX_COMMENT = 0xffff;
/** A field this full means "see the 64-bit copy". */
const FULL_32 = 0xffffffff;
const FULL_16 = 0xffff;

const DAMAGED = "That file is damaged or only partly downloaded.";

async function view(file: Blob, start: number, length: number): Promise<DataView> {
  if (start < 0 || length < 0 || start + length > file.size) throw new ZipError(DAMAGED);
  return new DataView(await file.slice(start, start + length).arrayBuffer());
}

/** Whether a file begins the way a zip does. */
export async function looksLikeZip(file: Blob): Promise<boolean> {
  if (file.size < END_RECORD_SIZE) return false;
  const signature = (await view(file, 0, 4)).getUint32(0, true);
  return signature === LOCAL_HEADER || signature === END_RECORD;
}

/** Whether a file begins the way a gzipped one does. */
export async function looksLikeGzip(file: Blob): Promise<boolean> {
  return file.size > 18 && (await view(file, 0, 2)).getUint16(0) === 0x1f8b;
}

/** Everything in a zip except its folders, in the order its index has them. */
export async function readZip(file: Blob): Promise<ZipEntry[]> {
  const { offset, size, count } = await findIndex(file);
  const index = await view(file, offset, size);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > size || index.getUint32(at, true) !== CENTRAL_HEADER) throw new ZipError(DAMAGED);
    const flags = index.getUint16(at + 8, true);
    const method = index.getUint16(at + 10, true);
    let packed = index.getUint32(at + 20, true);
    const unpacked = index.getUint32(at + 24, true);
    const nameLength = index.getUint16(at + 28, true);
    const extraLength = index.getUint16(at + 30, true);
    const commentLength = index.getUint16(at + 32, true);
    let header = index.getUint32(at + 42, true);
    const nameAt = at + 46;
    const extraAt = nameAt + nameLength;
    if (extraAt + extraLength > size) throw new ZipError(DAMAGED);

    // The 64-bit copies, in this order, of only the fields that are full.
    if (packed === FULL_32 || unpacked === FULL_32 || header === FULL_32) {
      for (let e = extraAt; e + 4 <= extraAt + extraLength; ) {
        const id = index.getUint16(e, true);
        const end = e + 4 + index.getUint16(e + 2, true);
        if (id === 1 && end <= extraAt + extraLength) {
          let field = e + 4;
          const next = (value: number) => {
            if (value !== FULL_32 || field + 8 > end) return value;
            field += 8;
            return Number(index.getBigUint64(field - 8, true));
          };
          next(unpacked);
          packed = next(packed);
          header = next(header);
        }
        e = end;
      }
    }

    const name = new TextDecoder().decode(new Uint8Array(index.buffer, nameAt, nameLength)).replaceAll("\\", "/");
    if (!name.endsWith("/")) {
      entries.push({ name, read: (maxBytes) => readEntry(file, { flags, method, packed, header }, maxBytes) });
    }
    at = extraAt + extraLength + commentLength;
  }
  return entries;
}

async function findIndex(file: Blob): Promise<{ offset: number; size: number; count: number }> {
  // The end record is last, but for a comment of any length after it.
  const tailSize = Math.min(file.size, END_RECORD_SIZE + MAX_COMMENT);
  const tailAt = file.size - tailSize;
  const tail = await view(file, tailAt, tailSize);
  let end = tailSize - END_RECORD_SIZE;
  while (end >= 0 && tail.getUint32(end, true) !== END_RECORD) end--;
  if (end < 0) throw new ZipError(DAMAGED);

  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const offset = tail.getUint32(end + 16, true);
  if (count !== FULL_16 && size !== FULL_32 && offset !== FULL_32) return { offset, size, count };

  // Full, or exactly that big: the locator before it says whether there is a 64-bit one.
  if (tailAt + end < 20) return { offset, size, count };
  const locator = await view(file, tailAt + end - 20, 20);
  if (locator.getUint32(0, true) !== END_LOCATOR_64) return { offset, size, count };
  const big = await view(file, Number(locator.getBigUint64(8, true)), 56);
  if (big.getUint32(0, true) !== END_RECORD_64) throw new ZipError(DAMAGED);
  return {
    count: Number(big.getBigUint64(32, true)),
    size: Number(big.getBigUint64(40, true)),
    offset: Number(big.getBigUint64(48, true)),
  };
}

async function readEntry(
  file: Blob,
  entry: { flags: number; method: number; packed: number; header: number },
  maxBytes: number
): Promise<Uint8Array> {
  if (entry.flags & 1) throw new ZipError("It is protected with a password.");
  if (entry.method !== 0 && entry.method !== 8) throw new ZipError("It is packed in a way Pickl can't read.");
  const local = await view(file, entry.header, 30);
  if (local.getUint32(0, true) !== LOCAL_HEADER) throw new ZipError(DAMAGED);
  // The name and extra field are repeated here, and may differ in length.
  const start = entry.header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  if (start + entry.packed > file.size) throw new ZipError(DAMAGED);
  const packed = file.slice(start, start + entry.packed);
  return entry.method === 0 ? collect(packed.stream(), maxBytes) : unpack(packed, "deflate-raw", maxBytes);
}

/** Unpacks gzip or deflate data, giving up past `maxBytes`. */
export async function unpack(data: Blob, format: "gzip" | "deflate-raw", maxBytes: number): Promise<Uint8Array> {
  return collect(data.stream().pipeThrough(new DecompressionStream(format)), maxBytes);
}

/** A few kilobytes can unpack to gigabytes, so it is counted as it arrives. */
async function collect(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    let next: ReadableStreamReadResult<Uint8Array>;
    try {
      next = await reader.read();
    } catch {
      throw new ZipError(DAMAGED);
    }
    if (next.done) break;
    size += next.value.length;
    if (size > maxBytes) {
      void reader.cancel().catch(() => {});
      throw new ZipError("It is too big to read.");
    }
    chunks.push(next.value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
