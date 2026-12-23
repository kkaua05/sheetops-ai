import { describe, it, expect, vi } from "vitest";
import { clientKey, hasJsonContentType, isCrossOrigin } from "./request-guards";

const req = (headers: Record<string, string>) => new Request("http://app.test/api", { headers });

describe("clientKey", () => {
  it("uses the address added by the nearest proxy, not the one the caller wrote", () => {
    // The caller sends "1.1.1.1"; the proxy appends the real peer address.
    expect(clientKey(req({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" }))).toBe("203.0.113.9");
  });

  it("cannot be dodged by rotating a forged first entry", () => {
    const keys = [1, 2, 3].map((i) => clientKey(req({ "x-forwarded-for": `9.9.9.${i}, 203.0.113.9` })));
    expect(new Set(keys).size).toBe(1);
  });

  it("prefers headers the platform sets itself", () => {
    expect(
      clientKey(req({ "x-vercel-forwarded-for": "198.51.100.4", "x-forwarded-for": "1.1.1.1, 2.2.2.2" })),
    ).toBe("198.51.100.4");
    expect(clientKey(req({ "cf-connecting-ip": "198.51.100.5" }))).toBe("198.51.100.5");
  });

  it("falls back to x-real-ip and then to a shared bucket", () => {
    expect(clientKey(req({ "x-real-ip": "198.51.100.6" }))).toBe("198.51.100.6");
    expect(clientKey(req({}))).toBe("anonymous");
  });

  describe("several proxies in a row (trusted hops)", () => {
    // client -> CDN -> load balancer -> app: each appends the address it saw.
    const chain = "6.6.6.6, 203.0.113.9, 10.0.0.7";

    it("defaults to one hop: the entry added by the nearest proxy", () => {
      expect(clientKey(req({ "x-forwarded-for": chain }), { trustedProxyHops: 1 })).toBe("10.0.0.7");
    });

    it("picks the client address when two proxies are declared", () => {
      expect(clientKey(req({ "x-forwarded-for": chain }), { trustedProxyHops: 2 })).toBe("203.0.113.9");
    });

    it("still ignores whatever the caller forged at the front", () => {
      const keys = [1, 2, 3].map((i) =>
        clientKey(req({ "x-forwarded-for": `9.9.9.${i}, 203.0.113.9, 10.0.0.7` }), { trustedProxyHops: 2 }),
      );
      expect(new Set(keys)).toEqual(new Set(["203.0.113.9"]));
    });

    it("uses the first entry when the request crossed fewer proxies than declared", () => {
      expect(clientKey(req({ "x-forwarded-for": "203.0.113.9" }), { trustedProxyHops: 3 })).toBe("203.0.113.9");
    });

    it("reads TRUSTED_PROXY_HOPS from the environment by default", () => {
      vi.stubEnv("TRUSTED_PROXY_HOPS", "2");
      try {
        expect(clientKey(req({ "x-forwarded-for": chain }))).toBe("203.0.113.9");
      } finally {
        vi.unstubAllEnvs();
      }
    });
  });

  describe("without any address", () => {
    it("separates visitors by browser fingerprint instead of lumping everybody together", () => {
      const a = clientKey(req({ "user-agent": "Firefox/130", "accept-language": "pt-BR" }));
      const b = clientKey(req({ "user-agent": "Chrome/131", "accept-language": "pt-BR" }));
      expect(a).toMatch(/^anon-[0-9a-z]+$/);
      expect(a).not.toBe(b);
    });

    it("is stable for the same visitor", () => {
      const headers = { "user-agent": "Firefox/130", "accept-language": "pt-BR" };
      expect(clientKey(req(headers))).toBe(clientKey(req(headers)));
    });

    it("keeps every identifier bounded", () => {
      expect(clientKey(req({ "user-agent": "x".repeat(50_000) })).length).toBeLessThanOrEqual(64);
    });
  });
});

describe("isCrossOrigin", () => {
  it("accepts same-origin and requests without Origin, rejects foreign ones", () => {
    expect(isCrossOrigin(req({ host: "app.test" }))).toBe(false);
    expect(isCrossOrigin(req({ origin: "http://app.test", host: "app.test" }))).toBe(false);
    expect(isCrossOrigin(req({ origin: "http://evil.test", host: "app.test" }))).toBe(true);
  });

  it("trusts Sec-Fetch-Site, which page scripts cannot forge", () => {
    expect(isCrossOrigin(req({ "sec-fetch-site": "cross-site" }))).toBe(true);
    expect(isCrossOrigin(req({ "sec-fetch-site": "same-site" }))).toBe(true);
    expect(isCrossOrigin(req({ "sec-fetch-site": "same-origin", host: "app.test" }))).toBe(false);
    expect(isCrossOrigin(req({ "sec-fetch-site": "none", host: "app.test" }))).toBe(false);
  });

  it("uses the first host of a forwarded chain, and compares case-insensitively", () => {
    expect(
      isCrossOrigin(req({ origin: "https://app.test", host: "internal:3000", "x-forwarded-host": "app.test, lb.internal" })),
    ).toBe(false);
    expect(isCrossOrigin(req({ origin: "https://App.Test", host: "app.test" }))).toBe(false);
    expect(
      isCrossOrigin(req({ origin: "https://evil.test", host: "internal:3000", "x-forwarded-host": "app.test, evil.test" })),
    ).toBe(true);
  });

  it("treats an unparseable Origin as foreign", () => {
    expect(isCrossOrigin(req({ origin: "null", host: "app.test" }))).toBe(true);
  });
});

describe("clientKey - bounded", () => {
  it("cuts absurdly long identifiers so they cannot bloat memory", () => {
    expect(clientKey(req({ "x-forwarded-for": "a".repeat(10_000) })).length).toBeLessThanOrEqual(64);
  });
});

describe("hasJsonContentType", () => {
  it("accepts JSON (with parameters) and nothing else", () => {
    expect(hasJsonContentType(req({ "content-type": "application/json" }))).toBe(true);
    expect(hasJsonContentType(req({ "content-type": "Application/JSON; charset=utf-8" }))).toBe(true);
    expect(hasJsonContentType(req({ "content-type": "text/plain" }))).toBe(false);
    expect(hasJsonContentType(req({ "content-type": "multipart/form-data; boundary=x" }))).toBe(false);
    expect(hasJsonContentType(req({}))).toBe(false);
  });
});
