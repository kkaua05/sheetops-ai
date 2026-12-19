/**
 * Content Security Policy for the HTML pages.
 *
 * Scripts are the XSS vector that matters, so `script-src` is strict: only
 * code carrying this request's nonce runs, and `'strict-dynamic'` lets those
 * trusted scripts load their own chunks while ignoring any host allow-list.
 * Nothing is loaded from third-party origins (fonts are self-hosted by
 * `next/font`, the AI provider is only ever called from the server), so
 * everything else is locked to `'self'`.
 *
 * `style-src` keeps `'unsafe-inline'`: React renders `style=""` attributes
 * (progress bars, reveal delays) which a nonce cannot cover. Inline styles
 * cannot execute code, so this is the deliberate, low-risk exception.
 */

export interface CspOptions {
  /** Fresh, unguessable value for THIS request. */
  nonce: string;
  /** Development needs eval (React debugging) and a websocket (HMR). */
  isDev?: boolean;
}

export function buildCsp({ nonce, isDev = false }: CspOptions): string {
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(isDev ? ["ws:", "wss:"] : [])]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
    ["media-src", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/** A random, base64 nonce (128 bits), different for every request. */
export function generateNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Policy for JSON/API responses: they never render anything. */
export const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
