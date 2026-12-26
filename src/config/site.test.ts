import { describe, expect, it } from "vitest";
import { getSiteUrl } from "./site";

describe("getSiteUrl", () => {
  it("uses the configured origin", () => {
    expect(getSiteUrl("https://sheetops.example.com").href).toBe("https://sheetops.example.com/");
  });

  it("keeps only the origin, never a path or query", () => {
    expect(getSiteUrl("https://sheetops.example.com/app?x=1#y").href).toBe("https://sheetops.example.com/");
    expect(getSiteUrl("  https://sheetops.example.com  ").href).toBe("https://sheetops.example.com/");
  });

  it("falls back to localhost when missing or unusable", () => {
    for (const bad of [undefined, "", "   ", "not a url", "javascript:alert(1)", "ftp://x.example"]) {
      expect(getSiteUrl(bad).href).toBe("http://localhost:3000/");
    }
  });
});
