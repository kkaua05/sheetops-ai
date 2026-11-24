/**
 * Shared request guards for the server routes that talk to a paid provider.
 */

/**
 * Browsers always send `Origin` on cross-site POSTs. Rejecting a mismatching
 * origin stops other websites from spending this deployment's Groq quota
 * through a visitor's browser. Requests without `Origin` (curl, server-side)
 * are still subject to the rate limit.
 */
export function isCrossOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** Best-effort client identifier for rate limiting. */
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip") || "anonymous";
}
