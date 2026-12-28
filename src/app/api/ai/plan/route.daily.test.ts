// @vitest-environment node
/**
 * The daily budgets that bound the bill of a public deployment. Limits come
 * from the environment when the route module loads, so every test sets small
 * ones and imports a fresh copy of the route (fresh counters).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("@/lib/ai/planner", () => {
  class AiNotConfiguredError extends Error {}
  return { generatePlan: vi.fn(), AiNotConfiguredError };
});

const plan = { version: 1 as const, summary: "ok", operations: [], warnings: [] };
const validBody = {
  prompt: "remova duplicados",
  datasets: [
    {
      datasetId: "ds_1",
      name: "clientes.csv",
      rowCount: 3,
      columnCount: 1,
      columns: [{ columnId: "col_nome_0", name: "Nome", inferredType: "string", nonEmpty: 3, empty: 0, unique: 3 }],
    },
  ],
};

function post(client: string, body: unknown = validBody) {
  return new Request("http://localhost:3000/api/ai/plan", {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3000", "x-forwarded-for": client },
    body: JSON.stringify(body),
  });
}

async function loadRoute(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.stubEnv("AI_DAILY_CLIENT_LIMIT", "3");
  vi.stubEnv("AI_DAILY_GLOBAL_LIMIT", "5");
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const planner = await import("@/lib/ai/planner");
  const generatePlan = vi.mocked(planner.generatePlan);
  generatePlan.mockReset();
  generatePlan.mockResolvedValue({ ok: true, plan });
  const { POST } = await import("./route");
  return { POST, generatePlan, AiNotConfiguredError: planner.AiNotConfiguredError };
}

beforeEach(() => {
  vi.unstubAllEnvs();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("POST /api/ai/plan daily budgets", () => {
  it("lets one client spend its daily allowance, then refuses with a code and a retry hint", async () => {
    const { POST, generatePlan } = await loadRoute();
    for (let i = 0; i < 3; i++) expect((await POST(post("10.1.0.1"))).status).toBe(200);

    const refused = await POST(post("10.1.0.1"));
    const body = await refused.json();

    expect(refused.status).toBe(429);
    expect(body.code).toBe("daily_limit");
    expect(body.error).toMatch(/assistente local/);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(60);
    // Nothing reached the provider for the refused request.
    expect(generatePlan).toHaveBeenCalledTimes(3);
  });

  it("another client is not affected by one that used its allowance", async () => {
    const { POST } = await loadRoute();
    for (let i = 0; i < 4; i++) await POST(post("10.1.0.2"));
    expect((await POST(post("10.1.0.3"))).status).toBe(200);
  });

  it("stops everybody once the global daily budget is spent", async () => {
    const { POST, generatePlan } = await loadRoute();
    // 3 + 2 = the global budget of 5.
    for (let i = 0; i < 3; i++) expect((await POST(post("10.1.0.4"))).status).toBe(200);
    for (let i = 0; i < 2; i++) expect((await POST(post("10.1.0.5"))).status).toBe(200);

    const stranger = await POST(post("10.1.0.6"));
    expect(stranger.status).toBe(429);
    expect((await stranger.json()).code).toBe("daily_limit");
    expect(generatePlan).toHaveBeenCalledTimes(5);
  });

  it("a refused request does not spend the other budgets", async () => {
    const { POST } = await loadRoute();
    for (let i = 0; i < 3; i++) await POST(post("10.1.0.7"));
    // Five refusals of a client that is already over its own allowance...
    for (let i = 0; i < 5; i++) expect((await POST(post("10.1.0.7"))).status).toBe(429);
    // ...must not have used the global budget: 2 are still left for others.
    expect((await POST(post("10.1.0.8"))).status).toBe(200);
    expect((await POST(post("10.1.0.9"))).status).toBe(200);
    expect((await POST(post("10.1.0.10"))).status).toBe(429);
  });

  it("junk that never reaches the provider does not use the budgets", async () => {
    const { POST } = await loadRoute();
    for (let i = 0; i < 8; i++) expect((await POST(post("10.1.0.11", { prompt: 1 }))).status).toBe(400);
    // The per-minute limit counted the junk (10 per minute), the daily budgets did not.
    expect((await POST(post("10.1.0.12"))).status).toBe(200);
    for (let i = 0; i < 2; i++) expect((await POST(post("10.1.0.11"))).status).toBe(200);
  });

  it("reads the limits from the environment and ignores nonsense values", async () => {
    const { resolveDailyClientLimit, resolveDailyGlobalLimit } = await import("@/config/ai");
    vi.stubEnv("AI_DAILY_CLIENT_LIMIT", "7");
    vi.stubEnv("AI_DAILY_GLOBAL_LIMIT", "250");
    expect([resolveDailyClientLimit(), resolveDailyGlobalLimit()]).toEqual([7, 250]);
    for (const bad of ["", "0", "-5", "abc", "1.5", "999999999", " "]) {
      vi.stubEnv("AI_DAILY_CLIENT_LIMIT", bad);
      vi.stubEnv("AI_DAILY_GLOBAL_LIMIT", bad);
      expect([resolveDailyClientLimit(), resolveDailyGlobalLimit()], `value ${JSON.stringify(bad)}`).toEqual([30, 500]);
    }
  });

  it("tags the per-minute refusal and the not-configured answer with codes", async () => {
    const { POST, generatePlan, AiNotConfiguredError } = await loadRoute({ AI_DAILY_CLIENT_LIMIT: "1000", AI_DAILY_GLOBAL_LIMIT: "100000" });
    for (let i = 0; i < 10; i++) await POST(post("10.1.0.13"));
    const limited = await POST(post("10.1.0.13"));
    expect(limited.status).toBe(429);
    expect((await limited.json()).code).toBe("rate_limited");

    generatePlan.mockRejectedValue(new AiNotConfiguredError());
    const off = await POST(post("10.1.0.14"));
    expect(off.status).toBe(503);
    const offBody = await off.json();
    expect(offBody.code).toBe("unavailable");
    expect(JSON.stringify(offBody)).not.toContain("GROQ_API_KEY");
  });
});
