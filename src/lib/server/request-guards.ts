/**
 * Shared request guards for the server routes that talk to a paid provider.
 */

import { resolveTrustedProxyHops } from "@/config/ai";

/**
 * Rejects requests that come from another website.
 *
 * Browsers always send `Origin` on cross-site POSTs, and `Sec-Fetch-Site` on
 * every request (it cannot be set by page scripts). Either one is enough to
 * stop other websites from spending this deployment's Groq quota through a
 * visitor's browser. Requests that carry neither (curl, server-side callers)
 * are not a browser attack: they are handled by the rate limits.
 */
export function isCrossOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  // `same-site` is a sibling subdomain: still not this app.
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return true;

  const origin = request.headers.get("origin");
  if (!origin) return false;
  // Behind several proxies `X-Forwarded-Host` can be a list ("app.test, lb.internal"):
  // the first entry is the host the browser addressed.
  const forwarded = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = (forwarded || request.headers.get("host") || "").toLowerCase();
  try {
    return new URL(origin).host.toLowerCase() !== host;
  } catch {
    return true;
  }
}

/**
 * Whether the body is declared as JSON. Requiring it keeps this endpoint out
 * of reach of cross-site HTML forms and `text/plain` "simple requests", which
 * browsers send without a CORS preflight.
 */
export function hasJsonContentType(request: Request): boolean {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  return type === "application/json";
}

/** Longest client identifier kept as a rate-limit key (bounds memory use). */
const MAX_KEY_LENGTH = 64;

/** Headers the hosting platform sets itself (it overwrites what the client sent). */
const PLATFORM_IP_HEADERS = ["x-vercel-forwarded-for", "cf-connecting-ip"] as const;

/** 32-bit FNV-1a: a short, stable, non-cryptographic fingerprint of a string. */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export interface ClientKeyOptions {
  /** Reverse proxies that append to `X-Forwarded-For` (default: `TRUSTED_PROXY_HOPS`, else 1). */
  trustedProxyHops?: number;
}

/**
 * Best-effort client identifier for rate limiting.
 *
 * `X-Forwarded-For` is a list that every proxy APPENDS to: the first entry is
 * whatever the caller wrote (trivially forged, which would let a script dodge
 * the limit by rotating it), while the LAST entry is the one added by the
 * nearest proxy. With N trusted proxies in a row the client is the Nth entry
 * from the end (see `resolveTrustedProxyHops`); a shorter list means the
 * request did not cross all of them, so its first entry is used. Platform
 * headers win over all of this.
 *
 * With no address at all (no proxy, no platform) the app cannot tell visitors
 * apart by network. Rather than lump everybody into one bucket (a single
 * heavy user would then lock everyone else out), the key is a fingerprint of
 * `User-Agent` + `Accept-Language`: honest visitors mostly land in different
 * buckets, and a caller who varies those headers to dodge the per-client limit
 * still meets the global ceiling the routes enforce.
 */
export function clientKey(request: Request, options: ClientKeyOptions = {}): string {
  for (const name of PLATFORM_IP_HEADERS) {
    const value = request.headers.get(name)?.split(",")[0]?.trim();
    if (value) return value.slice(0, MAX_KEY_LENGTH);
  }

  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (forwarded && forwarded.length > 0) {
    const hops = options.trustedProxyHops ?? resolveTrustedProxyHops();
    return forwarded[Math.max(0, forwarded.length - hops)].slice(0, MAX_KEY_LENGTH);
  }

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, MAX_KEY_LENGTH);

  const agent = request.headers.get("user-agent") ?? "";
  const language = request.headers.get("accept-language") ?? "";
  return agent || language ? `anon-${fingerprint(`${agent}\n${language}`)}` : "anonymous";
}
