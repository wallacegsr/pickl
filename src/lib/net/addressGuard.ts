import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * Which network addresses the server may connect to on a user's behalf.
 *
 * Shared by every feature that fetches a URL a person typed — CalDAV
 * (./calendar/caldavUrl) and recipe import (./safeFetch). Extracted from the
 * CalDAV guard when the second caller arrived, so the two cannot drift apart
 * about what "private" means: an SSRF rule fixed in one place and forgotten in
 * the other is exactly the bug this file exists to prevent.
 *
 * The rule is **public destinations only.** Every address a hostname resolves
 * to must be global unicast. Loopback, link-local (including 169.254.0.0/16,
 * where cloud instance metadata lives, and fe80::/10), RFC1918, CGNAT, IPv6
 * ULA, multicast, and IPv4-mapped/translated/6to4/NAT64 IPv6 forms of all of
 * those are refused.
 *
 * What is NOT here is anything protocol-specific — https-only, credentials in
 * the URL, a development loopback exception. Those are each caller's own
 * policy (CalDAV insists on https because it sends a password; a recipe page
 * may be plain http) and stay with the caller.
 */

/** Why a destination was refused. Callers word their own message from this. */
export type UnsafeHostReason =
  | "private-literal"
  | "unresolvable"
  | "no-addresses"
  | "private-resolved";

export class UnsafeHostError extends Error {
  readonly reason: UnsafeHostReason;
  readonly hostname: string;
  constructor(reason: UnsafeHostReason, hostname: string) {
    super(
      reason === "private-literal"
        ? "That address is on a private or internal network, which Pickl won't connect to."
        : reason === "unresolvable" || reason === "no-addresses"
          ? `Could not resolve "${hostname}".`
          : `"${hostname}" resolves to a private or internal address, which Pickl won't connect to.`
    );
    this.name = "UnsafeHostError";
    this.reason = reason;
    this.hostname = hostname;
  }
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

function parseIpv4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets = parts.map((p) => Number(p));
  if (octets.some((o) => !Number.isInteger(o) || o < 0 || o > 255)) return null;
  return octets;
}

function isPrivateIpv4(address: string): boolean {
  const octets = parseIpv4(address);
  if (!octets) return true; // Unparseable: refuse rather than guess.
  const [a, b] = octets;
  if (a === 0) return true; // "this network"
  if (a === 10) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local incl. cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT (RFC6598)
  if (a === 192 && b === 0) return true; // IETF protocol assignments
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

/**
 * The eight 16-bit groups of an IPv6 address, or null if it isn't one.
 * Handles `::` and a trailing dotted IPv4 part (`::ffff:10.0.0.1`).
 */
function parseIpv6(address: string): number[] | null {
  let addr = address.toLowerCase().split("%")[0]; // drop any zone id
  const v4 = addr.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const o = parseIpv4(v4[2]);
    if (!o) return null;
    addr = `${v4[1]}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = addr.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16));
}

/** Two 16-bit groups as a dotted IPv4 address. */
function ipv4From(hi: number, lo: number): string {
  return `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;
}

/**
 * Parsed rather than pattern-matched: URL and DNS both hand back IPv6 in
 * compressed hex, so `[::ffff:169.254.169.254]` arrives as `::ffff:a9fe:a9fe`,
 * which a dotted-quad pattern never sees. Any form that carries an IPv4
 * address inside it is judged by that IPv4 address.
 */
function isPrivateIpv6(address: string): boolean {
  const g = parseIpv6(address);
  if (!g) return true; // Unparseable: refuse rather than guess.

  const zeroUntil = (n: number) => g.slice(0, n).every((x) => x === 0);
  // ::ffff:a.b.c.d (mapped) and ::a.b.c.d (compatible, deprecated). This also
  // covers :: and ::1, whose "embedded" addresses are 0.0.0.0 and 0.0.0.1.
  if (zeroUntil(5) && (g[5] === 0xffff || g[5] === 0)) return isPrivateIpv4(ipv4From(g[6], g[7]));
  // ::ffff:0:a.b.c.d (IPv4-translated, RFC 2765).
  if (zeroUntil(4) && g[4] === 0xffff && g[5] === 0) return isPrivateIpv4(ipv4From(g[6], g[7]));
  // NAT64, well-known (64:ff9b::/96) and local-use (64:ff9b:1::/48) prefixes.
  if (g[0] === 0x64 && g[1] === 0xff9b) return g[2] !== 0 || isPrivateIpv4(ipv4From(g[6], g[7]));
  // 6to4 (2002::/16) carries the IPv4 address in the next 32 bits.
  if (g[0] === 0x2002) return isPrivateIpv4(ipv4From(g[1], g[2]));
  // Teredo (2001::/32) hides an obfuscated IPv4 address; nothing Pickl talks
  // to needs it, so it is refused rather than decoded.
  if (g[0] === 0x2001 && g[1] === 0) return true;
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard-only 100::/64
  if ((g[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10 (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

export function isPrivateAddress(address: string, family: number): boolean {
  return family === 4 ? isPrivateIpv4(address) : isPrivateIpv6(address);
}

/** A URL's hostname without the brackets URL keeps around an IPv6 literal. */
export function bareHostname(url: URL): string {
  return url.hostname.replace(/^\[|\]$/g, "");
}

/**
 * Resolves a hostname and returns its addresses, refusing (with
 * `UnsafeHostError`) unless every one is public.
 *
 * Every answer must be public — one private address is enough to refuse —
 * because a caller that lets the platform pick among them cannot control
 * which one it gets. A caller that pins the connection (see ./safeFetch) uses
 * the returned list directly, so what was checked is what is dialled.
 *
 * `resolver` exists for tests, which must not depend on real DNS.
 */
export async function resolvePublicAddresses(
  hostname: string,
  resolver: (host: string) => Promise<Array<{ address: string; family: number }>> = (host) =>
    lookup(host, { all: true })
): Promise<ResolvedAddress[]> {
  const host = hostname.replace(/^\[|\]$/g, "");

  const literalFamily = isIP(host);
  if (literalFamily) {
    if (isPrivateAddress(host, literalFamily)) throw new UnsafeHostError("private-literal", host);
    return [{ address: host, family: literalFamily as 4 | 6 }];
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await resolver(host);
  } catch {
    throw new UnsafeHostError("unresolvable", host);
  }
  if (addresses.length === 0) throw new UnsafeHostError("no-addresses", host);
  for (const { address, family } of addresses) {
    if (isPrivateAddress(address, family)) throw new UnsafeHostError("private-resolved", host);
  }
  return addresses.map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));
}
