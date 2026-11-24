// @vitest-environment node
/**
 * Exercises the REAL groq-sdk code path (request building, auth header, retries,
 * response parsing) against a local HTTP server that imitates the Groq API.
 * No network access and no API key are needed, yet it proves the integration
 * speaks the protocol correctly end to end.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { generatePlan } from "./planner";
import { getAiStatus, resetStatusCache } from "./status";
import type { AiDatasetProfile } from "@/schemas/ai-plan";

interface Recorded {
  method: string;
  url: string;
  headers: http.IncomingHttpHeaders;
  body: Record<string, unknown> | null;
}

interface Reply {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

let server: http.Server;
let baseUrl = "";
let recorded: Recorded[] = [];
let replies: Reply[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      recorded.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers,
        body: raw ? (JSON.parse(raw) as Record<string, unknown>) : null,
      });
      // Like the real API: a percent-encoded slash in a model id is not routable.
      const reply = /%2f/i.test(req.url ?? "")
        ? { status: 404, body: { error: { message: "route not found" } } }
        : (replies.shift() ?? { status: 500, body: { error: { message: "no scripted reply" } } });
      res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
      res.end(JSON.stringify(reply.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  recorded = [];
  replies = [];
  resetStatusCache();
  vi.stubEnv("GROQ_API_KEY", "test-key-123");
  vi.stubEnv("GROQ_BASE_URL", baseUrl);
  vi.stubEnv("GROQ_MODEL", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const profile: AiDatasetProfile = {
  datasetId: "ds_1",
  name: "clientes.csv",
  rowCount: 10,
  columnCount: 1,
  columns: [{ columnId: "col_nome_0", name: "Nome", inferredType: "string", nonEmpty: 10, empty: 0, unique: 10 }],
};

const plan = {
  version: 1,
  summary: "Remove espaços.",
  operations: [{ type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] }],
  warnings: [],
};

const completion = (content: string, finish_reason = "stop"): Reply => ({
  status: 200,
  body: {
    id: "chatcmpl-1",
    object: "chat.completion",
    created: 1,
    model: "m",
    choices: [{ index: 0, finish_reason, message: { role: "assistant", content } }],
  },
});

const fast = { "retry-after-ms": "1" };

describe("generatePlan over the real SDK", () => {
  it("authenticates, sends the documented request shape and parses the reply", async () => {
    replies.push(completion("```json\n" + JSON.stringify(plan) + "\n```"));

    const result = await generatePlan("remova espaços do nome", [profile]);

    expect(result.ok).toBe(true);
    expect(recorded).toHaveLength(1);
    const [request] = recorded;
    expect(request.method).toBe("POST");
    expect(request.url).toBe("/openai/v1/chat/completions");
    expect(request.headers.authorization).toBe("Bearer test-key-123");
    expect(request.body).toMatchObject({
      model: "openai/gpt-oss-120b",
      temperature: 0.1,
      max_completion_tokens: 4096,
      response_format: { type: "json_object" },
      reasoning_effort: "low",
    });
    const messages = request.body?.messages as Array<{ role: string; content: string }>;
    expect(messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(messages[1].content).toContain("remova espaços do nome");
  });

  it("uses GROQ_MODEL and only sends reasoning_effort to models that support it", async () => {
    vi.stubEnv("GROQ_MODEL", "llama-3.3-70b-versatile");
    replies.push(completion(JSON.stringify(plan)));

    await generatePlan("x", [profile]);

    expect(recorded[0].body?.model).toBe("llama-3.3-70b-versatile");
    expect(recorded[0].body).not.toHaveProperty("reasoning_effort");
  });

  it("asks the model to repair an unusable reply, over the wire", async () => {
    replies.push(completion("não sou json"), completion(JSON.stringify(plan)));

    const result = await generatePlan("x", [profile]);

    expect(result.ok).toBe(true);
    expect(recorded).toHaveLength(2);
    const second = recorded[1].body?.messages as Array<{ role: string }>;
    expect(second.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
  });

  it("retries once on a transient server error and recovers", async () => {
    replies.push({ status: 503, body: { error: { message: "overloaded" } }, headers: fast }, completion(JSON.stringify(plan)));

    const result = await generatePlan("x", [profile]);

    expect(result.ok).toBe(true);
    expect(recorded).toHaveLength(2);
  });

  it("reports rate limiting after the retry is spent", async () => {
    const limited: Reply = { status: 429, body: { error: { message: "slow down" } }, headers: fast };
    replies.push(limited, limited);

    const result = await generatePlan("x", [profile]);

    expect(result).toMatchObject({ ok: false, status: 429 });
    expect(recorded).toHaveLength(2);
  });

  it("does not retry a rejected key, and never leaks the provider's text", async () => {
    replies.push({ status: 401, body: { error: { message: "Invalid API Key sk-secret-detail" } } });

    const result = await generatePlan("x", [profile]);

    expect(recorded).toHaveLength(1);
    expect(result).toMatchObject({ ok: false, status: 502 });
    expect(!result.ok && result.error).toContain("GROQ_API_KEY");
    expect(JSON.stringify(result)).not.toContain("sk-secret-detail");
  });

  it("explains an unknown model", async () => {
    replies.push({ status: 404, body: { error: { message: "The model `x` does not exist" } } });
    const result = await generatePlan("x", [profile]);
    expect(!result.ok && result.error).toContain("GROQ_MODEL");
  });

  it("reports a truncated completion without retrying", async () => {
    replies.push(completion('{"version":1,', "length"));
    const result = await generatePlan("x", [profile]);
    expect(recorded).toHaveLength(1);
    expect(!result.ok && result.error).toContain("cortada");
  });
});

describe("getAiStatus over the real SDK", () => {
  const modelList = (...ids: string[]): Reply => ({
    status: 200,
    body: { object: "list", data: ids.map((id) => ({ id, object: "model", created: 1, owned_by: "x" })) },
  });

  it("verifies key and model by listing the available models", async () => {
    replies.push(modelList("qwen/qwen3.8-27b", "openai/gpt-oss-120b"));

    const status = await getAiStatus({ probe: true });

    expect(status).toEqual({ configured: true, model: "openai/gpt-oss-120b", reachable: true });
    expect(recorded[0].method).toBe("GET");
    expect(recorded[0].url).toBe("/openai/v1/models");
    expect(recorded[0].headers.authorization).toBe("Bearer test-key-123");
  });

  it("works for model ids containing a slash (regression: retrieve() sent %2F and got 404)", async () => {
    replies.push(modelList("openai/gpt-oss-120b"));
    const status = await getAiStatus({ probe: true });
    expect(status.reachable).toBe(true);
    expect(recorded.every((request) => !/%2f/i.test(request.url))).toBe(true);
  });

  it("reports a rejected key", async () => {
    replies.push({ status: 401, body: { error: { message: "Invalid API Key" } } });
    const status = await getAiStatus({ probe: true });
    expect(status).toMatchObject({ configured: true, reachable: false });
    expect(status.message).toContain("GROQ_API_KEY");
  });

  it("reports a model the key cannot use", async () => {
    vi.stubEnv("GROQ_MODEL", "modelo/inexistente");
    replies.push(modelList("openai/gpt-oss-120b"));
    const status = await getAiStatus({ probe: true });
    expect(status.reachable).toBe(false);
    expect(status.message).toContain("modelo/inexistente");
  });
});
