import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, it } from "node:test";
import { qrModules, qrPath } from "@/lib/qr";

const LINK =
  "otpauth://totp/Pickl:alex%40example.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Pickl&algorithm=SHA1&digits=6&period=30";

/**
 * Codes that a real scanner (macOS's) read back as the text beside them. A
 * change to the encoder that alters one has to be scanned again before the
 * hash here is replaced.
 */
const SCANNED: [text: string, size: number, hash: string][] = [
  ["Hi", 21, "da359caea8895b42"],
  ["HELLO WORLD", 21, "2d21897bf5a7ac60"],
  [LINK, 49, "7b37811b960bfacc"],
  ["Grüße, 漢字", 25, "02a3f99c00288f59"],
  [LINK.replace("alex", "a".repeat(200)), 69, "339c3d88607b4f6a"],
];

const hashOf = (modules: boolean[][]) =>
  createHash("sha256")
    .update(modules.map((row) => row.map(Number).join("")).join("\n"))
    .digest("hex")
    .slice(0, 16);

describe("qrModules", () => {
  for (const [text, size, hash] of SCANNED) {
    it(`draws the code that scans as ${JSON.stringify(text.slice(0, 24))}, ${size} modules wide`, () => {
      const modules = qrModules(text);
      assert.equal(modules.length, size);
      assert.ok(modules.every((row) => row.length === size));
      assert.equal(hashOf(modules), hash);
    });
  }

  it("refuses text too long for any size it can draw", () => {
    assert.throws(() => qrModules("a".repeat(5000)));
  });
});

it("draws a path covering exactly the dark modules", () => {
  assert.equal(
    [...qrPath(qrModules("Hi")).matchAll(/h(\d+)v1/g)].reduce((sum, m) => sum + Number(m[1]), 0),
    qrModules("Hi").flat().filter(Boolean).length
  );
});
