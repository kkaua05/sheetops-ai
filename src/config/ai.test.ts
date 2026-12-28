import { afterEach, describe, expect, it, vi } from "vitest";
import { isAiDisabled, isAiEnabled, resolveTrustedProxyHops } from "./ai";

afterEach(() => vi.unstubAllEnvs());

describe("resolveTrustedProxyHops", () => {
  const hopsFor = (value: string | undefined) => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", value as string);
    return resolveTrustedProxyHops();
  };

  it("defaults to a single proxy", () => {
    expect(hopsFor(undefined)).toBe(1);
    expect(hopsFor("")).toBe(1);
  });

  it("reads a valid number of proxies", () => {
    expect(hopsFor("1")).toBe(1);
    expect(hopsFor("2")).toBe(2);
    expect(hopsFor(" 3 ")).toBe(3);
    expect(hopsFor("10")).toBe(10);
  });

  it("falls back to 1 for anything that is not a sane count", () => {
    for (const bad of ["0", "-1", "11", "2.5", "two", "1e2", "0x2", "99999999999"]) {
      expect(hopsFor(bad), bad).toBe(1);
    }
  });
});

describe("isAiEnabled", () => {
  it("needs a key and no kill switch", () => {
    vi.stubEnv("GROQ_API_KEY", "k");
    vi.stubEnv("AI_DISABLED", "");
    expect(isAiEnabled()).toBe(true);
    vi.stubEnv("AI_DISABLED", "1");
    expect([isAiDisabled(), isAiEnabled()]).toEqual([true, false]);
    vi.stubEnv("AI_DISABLED", "");
    vi.stubEnv("GROQ_API_KEY", "   ");
    expect(isAiEnabled()).toBe(false);
  });
});
