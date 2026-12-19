import { describe, it, expect } from "vitest";
import { createRateLimiter } from "./rate-limit";

describe("createRateLimiter", () => {
  it("allows up to the limit and then blocks with a retry hint", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1_000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 100).allowed).toBe(true);

    const blocked = limiter.check("a", 200);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(1); // 800ms left, rounded up
  });

  it("frees capacity once the window slides past old hits", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 999).allowed).toBe(false);
    expect(limiter.check("a", 1_000).allowed).toBe(true);
  });

  it("tracks clients independently", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000 });
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("b", 0).allowed).toBe(true);
    expect(limiter.check("a", 1).allowed).toBe(false);
  });

  it("does not count blocked attempts against the client", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000 });
    limiter.check("a", 0);
    for (let t = 1; t < 900; t += 100) limiter.check("a", t);
    // Only the first hit counts, so the client recovers exactly at t = 1000.
    expect(limiter.check("a", 1_000).allowed).toBe(true);
  });

  it("keeps memory bounded even when every client is still inside its window", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    // A caller rotating identifiers: none of them has expired yet.
    for (let i = 0; i < 100; i++) limiter.check(`ip-${i}`, 0);

    // The oldest entries were evicted, the newest are still limited.
    expect(limiter.check("ip-99", 1).allowed).toBe(false);
    expect(limiter.check("ip-0", 1).allowed).toBe(true);
  });
});
