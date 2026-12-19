/**
 * Shared request guards for the server routes that talk to a paid provider.
 */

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
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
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

/**
 * Best-effort client identifier for rate limiting.
 *
 * `X-Forwarded-For` is a list that every proxy APPENDS to: the first entry is
 * whatever the caller wrote (trivially forged, which would let a script dodge
 * the limit by rotating it), while the LAST entry is the one added by the
 * nearest proxy. So the platform headers win, then the last forwarded entry.
 * Without any proxy in front, a caller can still choose its own value; the
 * routes therefore also enforce a global per-instance ceiling.
 */
export function clientKey(request: Request): string {
  for (const name of PLATFORM_IP_HEADERS) {
    const value = request.headers.get(name)?.split(",")[0]?.trim();
    if (value) return value.slice(0, MAX_KEY_LENGTH);
  }
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const nearestProxy = forwarded?.[forwarded.length - 1];
  return (nearestProxy || request.headers.get("x-real-ip")?.trim() || "anonymous").slice(0, MAX_KEY_LENGTH);
}
