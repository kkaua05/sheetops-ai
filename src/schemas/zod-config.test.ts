import { describe, expect, it, vi } from "vitest";

/** Counts `Function("")` calls: the probe Zod makes to learn whether eval is allowed. */
function watchEvalProbe() {
  const original = globalThis.Function;
  const state = { probes: 0 };
  globalThis.Function = new Proxy(original, {
    apply(target, thisArg, args) {
      if (args[0] === "") state.probes += 1;
      return Reflect.apply(target, thisArg, args);
    },
    construct(target, args, newTarget) {
      if (args[0] === "") state.probes += 1;
      return Reflect.construct(target, args, newTarget);
    },
  });
  return { state, restore: () => void (globalThis.Function = original) };
}

describe("zod in the browser", () => {
  it("never probes eval, so a strict CSP produces no console error", async () => {
    vi.resetModules();
    const watch = watchEvalProbe();
    try {
      // Fresh copies of everything that builds schemas on the client.
      await import("@/schemas/operations");
      await import("@/schemas/ai-plan");
      await import("@/lib/recipes/recipes");
      expect(watch.state.probes).toBe(0);
    } finally {
      watch.restore();
    }
  });

  it("still validates (the non-JIT path is the same contract)", async () => {
    vi.resetModules();
    const { operationSchema } = await import("@/schemas/operations");
    expect(operationSchema.safeParse({ type: "DROP_FULLY_EMPTY_ROWS" }).success).toBe(true);
    expect(operationSchema.safeParse({ type: "NOT_AN_OPERATION" }).success).toBe(false);
    expect(operationSchema.safeParse({ type: "TRIM_WHITESPACE", columns: [] }).success).toBe(false);
  });
});
