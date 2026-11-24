// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ai/status", () => ({ getAiStatus: vi.fn() }));

import { GET } from "./route";
import { getAiStatus } from "@/lib/ai/status";

const statusMock = vi.mocked(getAiStatus);

let counter = 0;
function request(path = "/api/ai/status", headers: Record<string, string> = {}) {
  counter += 1;
  return new Request(`http://localhost:3000${path}`, {
    headers: { host: "localhost:3000", "x-forwarded-for": `10.1.0.${counter}`, ...headers },
  });
}

beforeEach(() => statusMock.mockReset());

describe("GET /api/ai/status", () => {
  it("returns the status without probing by default", async () => {
    statusMock.mockResolvedValue({ configured: true, model: "m" });

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ configured: true, model: "m" });
    expect(statusMock).toHaveBeenCalledWith({ probe: false });
  });

  it("probes only when asked", async () => {
    statusMock.mockResolvedValue({ configured: true, model: "m", reachable: true });
    await GET(request("/api/ai/status?probe=1"));
    expect(statusMock).toHaveBeenCalledWith({ probe: true });
  });

  it("rejects other origins", async () => {
    const response = await GET(request("/api/ai/status", { origin: "https://evil.example" }));
    expect(response.status).toBe(403);
    expect(statusMock).not.toHaveBeenCalled();
  });

  it("rate-limits a noisy client", async () => {
    statusMock.mockResolvedValue({ configured: false });
    const headers = { "x-forwarded-for": "198.51.100.7" };
    for (let i = 0; i < 30; i++) expect((await GET(request("/api/ai/status", headers))).status).toBe(200);

    const limited = await GET(request("/api/ai/status", headers));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
