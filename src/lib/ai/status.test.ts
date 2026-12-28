// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { APIConnectionTimeoutError, APIError } from "groq-sdk";
import { getAiStatus, resetStatusCache } from "./status";
import { GROQ_PROBE_TTL_FAIL_MS, GROQ_PROBE_TTL_OK_MS } from "@/config/ai";

const apiError = (status: number) => APIError.generate(status, { error: { message: "raw provider text" } }, "raw provider text", new Headers());

beforeEach(() => {
  resetStatusCache();
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("getAiStatus", () => {
  it("explains how to enable the AI when no key is configured", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const status = await getAiStatus({ probe: true });
    expect(status.configured).toBe(false);
    expect(status.message).toContain("GROQ_API_KEY");
    expect(status.reachable).toBeUndefined();
  });

  it("reports the model without calling Groq when not probing", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubEnv("GROQ_MODEL", "meu/modelo");
    const listModels = vi.fn();
    expect(await getAiStatus({ listModels })).toEqual({ configured: true, model: "meu/modelo" });
    expect(listModels).not.toHaveBeenCalled();
  });

  it("confirms reachability and caches a healthy probe", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-120b");
    const listModels = vi.fn().mockResolvedValue(["outro/modelo", "openai/gpt-oss-120b"]);

    const first = await getAiStatus({ probe: true, listModels, now: 0 });
    const second = await getAiStatus({ probe: true, listModels, now: GROQ_PROBE_TTL_OK_MS - 1 });

    expect(first).toMatchObject({ configured: true, reachable: true });
    expect(second).toBe(first);
    expect(listModels).toHaveBeenCalledTimes(1);

    await getAiStatus({ probe: true, listModels, now: GROQ_PROBE_TTL_OK_MS + 1 });
    expect(listModels).toHaveBeenCalledTimes(2);
  });

  it("flags a rejected key and retries soon", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const listModels = vi.fn().mockRejectedValue(apiError(401));

    const status = await getAiStatus({ probe: true, listModels, now: 0 });
    expect(status).toMatchObject({ configured: true, reachable: false });
    expect(status.message).toContain("GROQ_API_KEY");

    await getAiStatus({ probe: true, listModels, now: GROQ_PROBE_TTL_FAIL_MS + 1 });
    expect(listModels).toHaveBeenCalledTimes(2);
  });

  it("flags a model that the key cannot use, even though the key is valid", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.stubEnv("GROQ_MODEL", "nao/existe");
    const status = await getAiStatus({ probe: true, listModels: vi.fn().mockResolvedValue(["openai/gpt-oss-120b"]) });
    expect(status.reachable).toBe(false);
    expect(status.message).toContain("nao/existe");
  });

  it("treats rate limiting as a healthy key", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const status = await getAiStatus({ probe: true, listModels: vi.fn().mockRejectedValue(apiError(429)) });
    expect(status.reachable).toBe(true);
    expect(status.message).toContain("limite");
  });

  it("reports connectivity problems", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const status = await getAiStatus({
      probe: true,
      listModels: vi.fn().mockRejectedValue(new APIConnectionTimeoutError()),
    });
    expect(status).toMatchObject({ reachable: false });
    expect(status.message).toContain("conectar");
  });

  it("never leaks provider text or the key", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_super_secret_value");
    for (const error of [apiError(401), apiError(500), new Error("raw provider text")]) {
      resetStatusCache();
      const status = await getAiStatus({ probe: true, listModels: vi.fn().mockRejectedValue(error) });
      expect(JSON.stringify(status)).not.toContain("raw provider text");
      expect(JSON.stringify(status)).not.toContain("gsk_super_secret_value");
    }
  });
});

describe("getAiStatus reasons and production wording", () => {
  const probeWith = (error: unknown) => getAiStatus({ probe: true, listModels: vi.fn().mockRejectedValue(error) });

  it("gives every problem a stable reason code", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    expect((await getAiStatus()).reason).toBe("not_configured");

    vi.stubEnv("GROQ_API_KEY", "test-key");
    expect((await probeWith(apiError(401))).reason).toBe("key_rejected");
    resetStatusCache();
    expect((await probeWith(apiError(404))).reason).toBe("model_unavailable");
    resetStatusCache();
    expect((await probeWith(apiError(429))).reason).toBe("rate_limited");
    resetStatusCache();
    expect((await probeWith(new APIConnectionTimeoutError())).reason).toBe("unreachable");
    resetStatusCache();
    expect((await probeWith(new Error("???"))).reason).toBe("unreachable");
    resetStatusCache();

    vi.stubEnv("GROQ_MODEL", "falta/modelo");
    const missing = await getAiStatus({ probe: true, listModels: vi.fn().mockResolvedValue(["outro/modelo"]) });
    expect(missing).toMatchObject({ reachable: false, reason: "model_unavailable" });
  });

  it("a healthy status carries no reason", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    const status = await getAiStatus({ probe: true, listModels: vi.fn().mockResolvedValue(["openai/gpt-oss-120b"]) });
    expect(status.reason).toBeUndefined();
  });

  it("AI_DISABLED switches the AI off even with a valid key, and says why", async () => {
    vi.stubEnv("GROQ_API_KEY", "test-key");
    for (const on of ["1", "true", "TRUE", "yes", "on", " 1 "]) {
      vi.stubEnv("AI_DISABLED", on);
      const status = await getAiStatus({ probe: true });
      expect(status, on).toMatchObject({ configured: false, reason: "disabled" });
    }
    for (const off of ["", "0", "false", "no", "off", "maybe"]) {
      vi.stubEnv("AI_DISABLED", off);
      expect((await getAiStatus()).configured, off).toBe(true);
    }
  });

  it("visitors of a production site get the reason but no text that names environment variables", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("GROQ_API_KEY", "");
    const none = await getAiStatus({ probe: true });
    expect(none).toEqual({ configured: false, reason: "not_configured" });

    vi.stubEnv("GROQ_API_KEY", "gsk_secret");
    for (const error of [apiError(401), apiError(404), apiError(429), apiError(500), new APIConnectionTimeoutError()]) {
      resetStatusCache();
      const status = await probeWith(error);
      expect(status.message, `status ${JSON.stringify(status)}`).toBeUndefined();
      expect(status.reason).toBeDefined();
      expect(JSON.stringify(status)).not.toMatch(/GROQ|\.env|gsk_/);
    }

    vi.stubEnv("AI_DISABLED", "1");
    expect(await getAiStatus()).toEqual({ configured: false, reason: "disabled" });
  });

  it("outside production the technical message is still there for whoever runs the server", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("GROQ_API_KEY", "");
    expect((await getAiStatus()).message).toContain("GROQ_API_KEY");
  });
});
