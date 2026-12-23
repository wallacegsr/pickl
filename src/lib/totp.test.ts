import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { base32Decode, base32Encode, otpauthUri, stepAt, totpCode, verifyTotp } from "@/lib/totp";

// The SHA-1 secret and times from RFC 6238, appendix B. Its codes have eight
// digits; ours are the last six of them.
const SECRET = Buffer.from("12345678901234567890");
const VECTORS: [seconds: number, code: string][] = [
  [59, "287082"],
  [1111111109, "081804"],
  [1111111111, "050471"],
  [1234567890, "005924"],
  [2000000000, "279037"],
  [20000000000, "353130"],
];

describe("totpCode", () => {
  for (const [seconds, code] of VECTORS) {
    it(`matches RFC 6238 at ${seconds}`, () => assert.equal(totpCode(SECRET, stepAt(seconds * 1000)), code));
  }
});

describe("verifyTotp", () => {
  const now = 1_800_000_015_000;
  const step = stepAt(now);

  it("takes the current code and one step either side", () => {
    for (const s of [step - 1, step, step + 1]) assert.equal(verifyTotp(SECRET, totpCode(SECRET, s), { now }), s);
  });

  it("refuses codes further out", () => {
    for (const s of [step - 2, step + 2]) assert.equal(verifyTotp(SECRET, totpCode(SECRET, s), { now }), null);
  });

  it("takes each code once, and none older than the last one used", () => {
    assert.equal(verifyTotp(SECRET, totpCode(SECRET, step), { now, lastStep: step }), null);
    assert.equal(verifyTotp(SECRET, totpCode(SECRET, step - 1), { now, lastStep: step }), null);
    assert.equal(verifyTotp(SECRET, totpCode(SECRET, step + 1), { now, lastStep: step }), step + 1);
  });

  it("allows a space in the middle, and nothing that isn't six digits", () => {
    const code = totpCode(SECRET, step);
    assert.equal(verifyTotp(SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, { now }), step);
    for (const wrong of ["", code.slice(1), `${code}0`, "abcdef"]) assert.equal(verifyTotp(SECRET, wrong, { now }), null);
  });
});

describe("base32", () => {
  // RFC 4648, section 10, without the padding.
  const vectors = { f: "MY", fo: "MZXQ", foo: "MZXW6", foob: "MZXW6YQ", fooba: "MZXW6YTB", foobar: "MZXW6YTBOI" };
  for (const [text, encoded] of Object.entries(vectors)) {
    it(`${text} ↔ ${encoded}`, () => {
      assert.equal(base32Encode(Buffer.from(text)), encoded);
      assert.equal(base32Decode(encoded).toString(), text);
    });
  }

  it("reads a secret typed in groups and lower case, and refuses other characters", () => {
    assert.equal(base32Decode("mzxw 6ytb oi").toString(), "foobar");
    assert.throws(() => base32Decode("MZXW1"));
  });
});

describe("otpauthUri", () => {
  it("escapes the account name, so it can't add settings of its own", () => {
    const uri = otpauthUri("MZXW6", "a&secret=x?c@example.test");
    assert.ok(uri.startsWith("otpauth://totp/Pickl:a%26secret%3Dx%3Fc%40example.test?secret=MZXW6&issuer=Pickl"));
    assert.deepEqual(new URL(uri).searchParams.getAll("secret"), ["MZXW6"]);
  });
});
