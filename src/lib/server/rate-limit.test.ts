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

  it("evicts the client that has been quiet the longest, not the one that just spoke", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    limiter.check("a", 0);
    limiter.check("b", 1);
    limiter.check("c", 2);
    // "a" is limited, so it is refused; refusing does not make it recent.
    expect(limiter.check("a", 3).allowed).toBe(false);
    // A new client arrives and the table is full: the quietest ("a") goes.
    limiter.check("d", 4);
    expect(limiter.check("b", 5).allowed).toBe(false);
    expect(limiter.check("c", 6).allowed).toBe(false);
    expect(limiter.check("d", 7).allowed).toBe(false);
    expect(limiter.check("a", 8).allowed).toBe(true); // forgotten
  });

  it("drops expired clients without needing the table to be full", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, maxKeys: 2 });
    limiter.check("a", 0);
    limiter.check("b", 10);
    // Both expired: two new clients fit, and neither evicts a live one.
    expect(limiter.check("c", 2_000).allowed).toBe(true);
    expect(limiter.check("d", 2_001).allowed).toBe(true);
    expect(limiter.check("c", 2_002).allowed).toBe(false);
    expect(limiter.check("d", 2_003).allowed).toBe(false);
  });

  it("a client that keeps being limited still recovers when its oldest hit expires", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1_000 });
    limiter.check("a", 0);
    limiter.check("a", 400);
    for (let t = 500; t < 1_000; t += 100) expect(limiter.check("a", t).allowed).toBe(false);
    expect(limiter.check("a", 1_000).allowed).toBe(true); // the hit at 0 expired, 400 still counts
    expect(limiter.check("a", 1_001).allowed).toBe(false);
  });

  it("stays fast when a caller rotates identifiers against a full table", () => {
    // Previously every request from a new identifier scanned the whole table
    // (~5,000 entries): ~400 us each, so these 50,000 took ~20 s. Now each one
    // is a few microseconds; the generous bound only separates the two.
    const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });
    const start = performance.now();
    for (let i = 0; i < 50_000; i++) limiter.check(`ip-${i}`, 1_000);
    expect(performance.now() - start).toBeLessThan(5_000);
    // Still correct afterwards: the most recent identifiers are tracked.
    for (let i = 0; i < 9; i++) limiter.check("ip-49999", 1_001);
    expect(limiter.check("ip-49999", 1_002).allowed).toBe(false);
  });
});

describe("createRateLimiter.peek", () => {
  it("gives the verdict of check without counting anything", () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1_000 });
    // Peeking any number of times never uses up the quota...
    for (let i = 0; i < 5; i++) expect(limiter.peek("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 0).allowed).toBe(true);
    expect(limiter.check("a", 0).allowed).toBe(true);
    // ...and agrees with check once the limit is reached.
    const peeked = limiter.peek("a", 100);
    expect(peeked.allowed).toBe(false);
    expect(peeked.retryAfterSeconds).toBe(limiter.check("a", 100).retryAfterSeconds);
  });

  it("does not create or refresh a client entry, and recovers with the window", () => {
    const limiter = createRateLimiter({ limit: 1, windowMs: 1_000, maxKeys: 1 });
    expect(limiter.peek("ghost", 0).allowed).toBe(true);
    limiter.check("real", 0);
    // "ghost" never took the single slot, so "real" is still tracked.
    expect(limiter.peek("real", 10).allowed).toBe(false);
    expect(limiter.peek("real", 1_001).allowed).toBe(true);
  });

  it("lets a route charge several limits only when all of them allow the request", () => {
    const perClient = createRateLimiter({ limit: 5, windowMs: 1_000 });
    const global = createRateLimiter({ limit: 1, windowMs: 1_000 });
    const charge = (now: number) => {
      if (!perClient.peek("c", now).allowed || !global.peek("all", now).allowed) return false;
      perClient.check("c", now);
      global.check("all", now);
      return true;
    };
    expect(charge(0)).toBe(true);
    // Refused by the global limit: the client's own quota must stay untouched.
    for (let i = 0; i < 10; i++) expect(charge(10)).toBe(false);
    expect(perClient.peek("c", 10).allowed).toBe(true);
    let used = 0;
    while (perClient.peek("c", 10).allowed) {
      perClient.check("c", 10);
      used += 1;
    }
    expect(used).toBe(4); // 5 allowed - 1 charged by the first request
  });
});
