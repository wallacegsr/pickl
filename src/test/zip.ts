import { deflateRawSync, gzipSync } from "node:zlib";

/** Makes a zip for a test to read, with the quirks real ones have. */
export function makeZip(
  files: { name: string; data: Buffer; stored?: boolean }[],
  { zip64 = false, comment = "" } = {}
): Blob {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const { name, data, stored } of files) {
    const nameBytes = Buffer.from(name);
    const packed = stored ? data : deflateRawSync(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    // Sizes left at zero and said afterwards, as a zip written in one pass does.
    local.writeUInt16LE(8, 6);
    local.writeUInt16LE(stored ? 0 : 8, 8);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(5, 28); // an extra field the index doesn't have
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(stored ? 0 : 8, 10);
    central.writeUInt32LE(zip64 ? 0xffffffff : packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(zip64 ? 0xffffffff : at, 42);
    const extra = Buffer.alloc(zip64 ? 20 : 0);
    if (zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(16, 2);
      extra.writeBigUInt64LE(BigInt(packed.length), 4);
      extra.writeBigUInt64LE(BigInt(at), 12);
      central.writeUInt16LE(extra.length, 30);
    }
    index.push(central, nameBytes, extra);
    const whole = Buffer.concat([local, nameBytes, Buffer.alloc(5), packed]);
    parts.push(whole);
    at += whole.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : files.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : at, 16);
  end.writeUInt16LE(comment.length, 20);
  const big = Buffer.alloc(zip64 ? 76 : 0);
  if (zip64) {
    big.writeUInt32LE(0x06064b50, 0);
    big.writeBigUInt64LE(BigInt(files.length), 32);
    big.writeBigUInt64LE(BigInt(directory.length), 40);
    big.writeBigUInt64LE(BigInt(at), 48);
    big.writeUInt32LE(0x07064b50, 56);
    big.writeBigUInt64LE(BigInt(at + directory.length), 64);
  }
  return new Blob([Buffer.concat([...parts, directory, big, end, Buffer.from(comment)])]);
}

export function makePaprikaFile(recipes: Record<string, unknown>[]): Blob {
  return makeZip(
    recipes.map((r, n) => ({ name: `${String(r.name ?? n)}.paprikarecipe`, data: gzipSync(JSON.stringify(r)) }))
  );
}
