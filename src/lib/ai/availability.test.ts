import { describe, expect, it } from "vitest";
import { AI_OFF_MESSAGE, availabilityFromStatus } from "./availability";

describe("availabilityFromStatus", () => {
  it("is ready with the model when the probe passed", () => {
    expect(availabilityFromStatus({ configured: true, model: "m", reachable: true })).toEqual({ state: "ready", model: "m" });
  });

  it("is ready when nothing was probed", () => {
    expect(availabilityFromStatus({ configured: true, model: "m" })).toEqual({ state: "ready", model: "m" });
  });

  it("is unavailable, in visitor words, when the AI is off", () => {
    for (const reason of ["not_configured", "disabled"] as const) {
      const result = availabilityFromStatus({ configured: false, reason });
      expect(result).toMatchObject({ state: "unavailable", message: AI_OFF_MESSAGE });
    }
    expect(availabilityFromStatus({ configured: false })).toMatchObject({ state: "unavailable" });
  });

  it("is degraded, with a message per reason, when the probe failed", () => {
    const messages = new Set<string>();
    for (const reason of ["rate_limited", "key_rejected", "model_unavailable", "unreachable"] as const) {
      const result = availabilityFromStatus({ configured: true, reachable: false, reason });
      expect(result.state).toBe("degraded");
      if (result.state === "degraded") messages.add(result.message);
    }
    expect(messages.size).toBeGreaterThanOrEqual(3);
  });

  it("falls back to a generic warning for a missing or unknown reason", () => {
    expect(availabilityFromStatus({ configured: true, reachable: false })).toMatchObject({ state: "degraded" });
    const odd = availabilityFromStatus({ configured: true, reachable: false, reason: "something_new" as never });
    expect(odd).toMatchObject({ state: "degraded" });
    if (odd.state === "degraded") expect(odd.message).toMatch(/Não foi possível verificar/);
  });

  it("never puts technical words in what visitors read", () => {
    const states = [
      availabilityFromStatus({ configured: false, reason: "not_configured" }),
      ...(["rate_limited", "key_rejected", "model_unavailable", "unreachable"] as const).map((reason) =>
        availabilityFromStatus({ configured: true, reachable: false, reason }),
      ),
    ];
    for (const state of states) {
      if (state.state === "unavailable" || state.state === "degraded") expect(state.message).not.toMatch(/GROQ|\.env|chave|API key|variável/i);
    }
  });

  it("keeps the server's technical message only as a hint", () => {
    const result = availabilityFromStatus({ configured: false, reason: "not_configured", message: "Defina GROQ_API_KEY" });
    expect(result).toMatchObject({ state: "unavailable", hint: "Defina GROQ_API_KEY" });
    if (result.state === "unavailable") expect(result.message).not.toContain("GROQ");
  });
});
