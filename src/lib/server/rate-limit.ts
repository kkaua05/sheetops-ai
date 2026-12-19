/**
 * Minimal in-memory sliding-window rate limiter.
 *
 * Best-effort protection for the paid AI endpoint: state lives in the memory
 * of a single server instance, so on serverless platforms each warm instance
 * enforces its own budget. It stops casual abuse and runaway loops; use a
 * shared store (Redis/KV) if a hard global limit is ever required.
 */

export interface RateLimitResult {
  allowed: boolean;
  /** Seconds until the client may retry (0 when allowed). */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  check: (key: string, now?: number) => RateLimitResult;
}

/** Upper bound on tracked clients, so the map cannot grow without limit. */
export const MAX_TRACKED_KEYS = 5_000;

export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  /** Override of `MAX_TRACKED_KEYS` (tests). */
  maxKeys?: number;
}): RateLimiter {
  const { limit, windowMs, maxKeys = MAX_TRACKED_KEYS } = options;
  const hits = new Map<string, number[]>();

  function prune(now: number) {
    for (const [key, timestamps] of hits) {
      const recent = timestamps.filter((t) => now - t < windowMs);
      if (recent.length === 0) hits.delete(key);
      else hits.set(key, recent);
    }
  }

  /**
   * Make room for one more client. Expired entries go first; if every tracked
   * client is still inside its window (an attacker rotating identifiers), the
   * least recently inserted ones are evicted, so memory stays bounded.
   */
  function makeRoom(now: number) {
    prune(now);
    for (const key of hits.keys()) {
      if (hits.size < maxKeys) break;
      hits.delete(key);
    }
  }

  return {
    check(key, now = Date.now()) {
      if (!hits.has(key) && hits.size >= maxKeys) makeRoom(now);

      const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        const retryAfterMs = windowMs - (now - recent[0]);
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }

      recent.push(now);
      hits.set(key, recent);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}
