import { describe, it, expect } from "vitest";
import { API_CSP, buildCsp, generateNonce } from "./csp";

const directive = (csp: string, name: string) =>
  csp.split("; ").find((part) => part.startsWith(`${name} `)) ?? "";

describe("buildCsp", () => {
  const csp = buildCsp({ nonce: "abc123" });

  it("only runs scripts that carry the request nonce, with no inline or eval allowance", () => {
    const script = directive(csp, "script-src");
    expect(script).toContain("'nonce-abc123'");
    expect(script).toContain("'strict-dynamic'");
    expect(script).not.toContain("'unsafe-inline'");
    expect(script).not.toContain("'unsafe-eval'");
  });

  it("locks every other source to the same origin and forbids plugins, framing and base hijacking", () => {
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(directive(csp, "connect-src")).toBe("connect-src 'self'");
  });

  it("allows eval and websockets only in development", () => {
    const dev = buildCsp({ nonce: "n", isDev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws:");
    expect(csp).not.toContain("ws:");
  });
});

describe("generateNonce", () => {
  it("is unique and long enough to be unguessable", () => {
    const nonces = new Set(Array.from({ length: 50 }, generateNonce));
    expect(nonces.size).toBe(50);
    expect([...nonces][0].length).toBeGreaterThanOrEqual(22);
  });
});

describe("API_CSP", () => {
  it("permits nothing", () => {
    expect(API_CSP).toContain("default-src 'none'");
  });
});
