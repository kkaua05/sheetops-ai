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

/**
 * Every operation is O(1) amortized, however many clients are tracked.
 *
 * `hits` is kept in order of each client's LAST counted request (a counted
 * request moves its client to the end), so:
 * - expired clients are always at the front and are dropped from there, one
 *   by one, without scanning the rest;
 * - when the table is full, the front entry (the client that has been quiet
 *   the longest, or already expired) is the one evicted.
 * The previous version pruned the whole table on every request from a new
 * client once it was full, so a caller rotating identifiers could make each
 * request cost thousands of operations.
 */
export function createRateLimiter(options: {
  limit: number;
  windowMs: number;
  /** Override of `MAX_TRACKED_KEYS` (tests). */
  maxKeys?: number;
}): RateLimiter {
  const { limit, windowMs, maxKeys = MAX_TRACKED_KEYS } = options;
  /** Timestamps of the counted requests of each client, oldest first. */
  const hits = new Map<string, number[]>();

  /** Forget clients whose most recent request is already outside the window. */
  function dropExpired(now: number) {
    for (const [key, timestamps] of hits) {
      if (now - timestamps[timestamps.length - 1] < windowMs) break;
      hits.delete(key);
    }
  }

  return {
    check(key, now = Date.now()) {
      dropExpired(now);

      const existing = hits.get(key);
      const recent = existing ? existing.filter((t) => now - t < windowMs) : [];

      if (recent.length >= limit) {
        // Refused attempts are not counted and do not refresh the client's
        // position: the client recovers exactly when its oldest hit expires.
        if (existing && recent.length !== existing.length) hits.set(key, recent);
        const retryAfterMs = windowMs - (now - (recent[0] ?? now));
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }

      if (!existing && hits.size >= maxKeys) {
        // Full of clients that are all still inside their window (an attacker
        // rotating identifiers): make room by evicting the quietest one.
        const quietest = hits.keys().next();
        if (!quietest.done) hits.delete(quietest.value);
      }

      recent.push(now);
      // Delete + set moves the client to the end of the iteration order.
      hits.delete(key);
      hits.set(key, recent);
      return { allowed: true, retryAfterSeconds: 0 };
    },
  };
}
