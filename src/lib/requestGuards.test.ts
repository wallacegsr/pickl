import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { clientIp, limiterAddress } from "@/lib/rateLimit";
import { isForeignWrite, pagePolicy } from "@/lib/requestGuards";

const headers = (init: Record<string, string>) => new Headers(init);

describe("isForeignWrite", () => {
  beforeEach(() => {
    process.env.APP_BASE_URL = "https://pickl.example.test";
  });

  it("never blocks reads", () => {
    for (const method of ["GET", "head", "OPTIONS"]) {
      assert.equal(isForeignWrite(method, headers({ "sec-fetch-site": "cross-site" })), false);
    }
  });

  it("goes by Sec-Fetch-Site when the browser sends it", () => {
    const from = (site: string) => isForeignWrite("POST", headers({ "sec-fetch-site": site }));
    assert.equal(from("same-origin"), false);
    assert.equal(from("none"), false);
    // Another app on the same home server is the same site, but not Pickl.
    assert.equal(from("same-site"), true);
    assert.equal(from("cross-site"), true);
  });

  it("otherwise compares Origin with the address Pickl was reached at", () => {
    const from = (origin: string, more: Record<string, string> = {}) =>
      isForeignWrite("DELETE", headers({ host: "192.168.1.5:3000", origin, ...more }));
    assert.equal(from("http://192.168.1.5:3000"), false);
    assert.equal(from("http://192.168.1.5:8080"), true);
    assert.equal(from("null"), true);
    // Behind a proxy that rewrites Host.
    assert.equal(from("https://pickl.example.test"), false);
    assert.equal(from("https://food.example.test", { "x-forwarded-host": "food.example.test" }), false);
  });

  it("lets through a client that isn't a browser", () => {
    assert.equal(isForeignWrite("POST", headers({ host: "192.168.1.5:3000" })), false);
  });
});

describe("pagePolicy", () => {
  it("allows scripts by nonce only, and eval only in development", () => {
    const script = (policy: string) => policy.split("; ").find((part) => part.startsWith("script-src"))!;
    assert.match(script(pagePolicy("abc")), /'nonce-abc'/);
    assert.doesNotMatch(script(pagePolicy("abc")), /unsafe/);
    assert.match(script(pagePolicy("abc", { dev: true })), /'unsafe-eval'/);
  });
});

describe("limiterAddress", () => {
  const cases: [string, string][] = [
    ["203.0.113.7", "203.0.113.7"],
    ["::ffff:203.0.113.7", "203.0.113.7"],
    ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"],
    ["2001:db8:1:2:ffff::1", "2001:db8:1:2::/64"],
    ["2001:0db8:0001:0002::9", "2001:db8:1:2::/64"],
    ["[2001:db8:1:2::9]:443", "2001:db8:1:2::/64"],
    ["fe80::1%en0", "fe80:0:0:0::/64"],
    ["::1", "0:0:0:0::/64"],
    ["unknown", "unknown"],
  ];
  for (const [address, expected] of cases) {
    it(`${address} → ${expected}`, () => assert.equal(limiterAddress(address), expected));
  }
});

describe("clientIp", () => {
  it("believes only what its own proxy wrote", () => {
    const spoofed = headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.9" });
    assert.equal(clientIp(spoofed), "198.51.100.9");
  });
});
