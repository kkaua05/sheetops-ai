// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/ai/planner", () => {
  class AiNotConfiguredError extends Error {}
  return { generatePlan: vi.fn(), AiNotConfiguredError };
});

import { POST } from "./route";
import { generatePlan, AiNotConfiguredError } from "@/lib/ai/planner";
import { AI_MAX_REQUEST_BYTES, AI_RATE_LIMIT_MAX_REQUESTS } from "@/config/ai";

const generatePlanMock = vi.mocked(generatePlan);

const validBody = {
  prompt: "remova duplicados",
  datasets: [
    {
      datasetId: "ds_1",
      name: "clientes.csv",
      rowCount: 3,
      columnCount: 1,
      columns: [
        { columnId: "col_nome_0", name: "Nome", inferredType: "string", nonEmpty: 3, empty: 0, unique: 3 },
      ],
    },
  ],
};

const plan = { version: 1 as const, summary: "ok", operations: [], warnings: [] };

// Each test uses its own client address: the limiter is module-level state.
let counter = 0;
function request(body: unknown, headers: Record<string, string> = {}, raw = false) {
  counter += 1;
  return new Request("http://localhost:3000/api/ai/plan", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: "localhost:3000",
      "x-forwarded-for": `10.0.0.${counter}`,
      ...headers,
    },
    body: raw ? (body as string) : JSON.stringify(body),
  });
}

beforeEach(() => {
  generatePlanMock.mockReset();
});

describe("POST /api/ai/plan", () => {
  it("returns the plan and forbids caching", async () => {
    generatePlanMock.mockResolvedValue({ ok: true, plan });

    const response = await POST(request(validBody, { origin: "http://localhost:3000" }));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ plan });
  });

  it("rejects requests from another origin before doing any work", async () => {
    const response = await POST(request(validBody, { origin: "https://evil.example" }));

    expect(response.status).toBe(403);
    expect(generatePlanMock).not.toHaveBeenCalled();
  });

  it("accepts the forwarded host behind a proxy", async () => {
    generatePlanMock.mockResolvedValue({ ok: true, plan });
    const response = await POST(
      request(validBody, { origin: "https://app.example.com", host: "internal:3000", "x-forwarded-host": "app.example.com" }),
    );
    expect(response.status).toBe(200);
  });

  it("rejects bodies over the size cap, declared or actual", async () => {
    const declared = await POST(request(validBody, { "content-length": String(AI_MAX_REQUEST_BYTES + 1) }));
    expect(declared.status).toBe(413);

    const huge = JSON.stringify({ ...validBody, prompt: "x".repeat(AI_MAX_REQUEST_BYTES) });
    const actual = await POST(request(huge, {}, true));
    expect(actual.status).toBe(413);
    expect(generatePlanMock).not.toHaveBeenCalled();
  });

  it("rejects malformed JSON and invalid payloads with 400", async () => {
    expect((await POST(request("{nope", {}, true))).status).toBe(400);
    expect((await POST(request({ prompt: "", datasets: [] }))).status).toBe(400);
  });

  it("rejects browser requests marked as cross-site, even without an Origin header", async () => {
    const response = await POST(request(validBody, { "sec-fetch-site": "cross-site" }));
    expect(response.status).toBe(403);
    expect(generatePlanMock).not.toHaveBeenCalled();
  });

  it("requires a JSON content type, which keeps HTML forms and text/plain posts out", async () => {
    for (const type of ["text/plain", "application/x-www-form-urlencoded", ""]) {
      const response = await POST(request(validBody, { "content-type": type }));
      expect(response.status).toBe(415);
    }
    expect(generatePlanMock).not.toHaveBeenCalled();

    generatePlanMock.mockResolvedValue({ ok: true, plan });
    const withCharset = await POST(request(validBody, { "content-type": "application/json; charset=utf-8" }));
    expect(withCharset.status).toBe(200);
  });

  it("does not echo schema details back on an invalid payload", async () => {
    const response = await POST(request({ prompt: "", datasets: [] }));
    expect(await response.json()).toEqual({ error: "Requisição inválida." });
  });

  it("rejects oversized strings the schema bounds", async () => {
    const longName = { ...validBody, datasets: [{ ...validBody.datasets[0], columns: [{ ...validBody.datasets[0].columns[0], name: "x".repeat(5_000) }] }] };
    expect((await POST(request(longName))).status).toBe(400);
    expect(generatePlanMock).not.toHaveBeenCalled();
  });

  it("rate-limits a client that sends too many requests", async () => {
    generatePlanMock.mockResolvedValue({ ok: true, plan });
    const headers = { "x-forwarded-for": "203.0.113.9" };

    for (let i = 0; i < AI_RATE_LIMIT_MAX_REQUESTS; i++) {
      expect((await POST(request(validBody, headers))).status).toBe(200);
    }
    const limited = await POST(request(validBody, headers));

    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("passes the planner's safe status and message through", async () => {
    generatePlanMock.mockResolvedValue({ ok: false, status: 504, error: "A IA demorou demais para responder." });

    const response = await POST(request(validBody));

    expect(response.status).toBe(504);
    expect(await response.json()).toEqual({ error: "A IA demorou demais para responder." });
  });

  it("answers 503 when AI is not configured, without leaking env details", async () => {
    generatePlanMock.mockRejectedValue(new AiNotConfiguredError());

    const response = await POST(request(validBody));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(JSON.stringify(body)).not.toContain("GROQ_API_KEY");
  });

  it("hides unexpected error details behind a generic 500", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    generatePlanMock.mockRejectedValue(new Error("secret internal detail"));

    const response = await POST(request(validBody));
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(JSON.stringify(body)).not.toContain("secret");
  });
});
