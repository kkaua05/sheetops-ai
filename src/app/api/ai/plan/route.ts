/**
 * POST /api/ai/plan
 *
 * Generates an operation plan from a user prompt and a sanitized profile of the
 * active dataset using Groq. This route is server-only: the `GROQ_API_KEY` is
 * read from the environment and never exposed to the client.
 *
 * Guards, in order: same-origin check, per-client rate limit, body size cap,
 * request schema validation, then the budgets that protect the bill (global
 * per-minute ceiling and the daily limits). The Groq response is validated with
 * `operationPlanSchema` and checked against the dataset's real columns before
 * being returned.
 */

import { NextResponse } from "next/server";
import { aiPlanRequestSchema } from "@/schemas/ai-plan";
import { generatePlan, AiNotConfiguredError } from "@/lib/ai/planner";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { clientKey, hasJsonContentType, isCrossOrigin } from "@/lib/server/request-guards";
import { describeError } from "@/lib/server/safe-log";
import {
  AI_DAILY_WINDOW_MS,
  AI_GLOBAL_RATE_LIMIT_MAX_REQUESTS,
  AI_MAX_REQUEST_BYTES,
  AI_RATE_LIMIT_MAX_REQUESTS,
  AI_RATE_LIMIT_WINDOW_MS,
  resolveDailyClientLimit,
  resolveDailyGlobalLimit,
} from "@/config/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rateLimiter = createRateLimiter({
  limit: AI_RATE_LIMIT_MAX_REQUESTS,
  windowMs: AI_RATE_LIMIT_WINDOW_MS,
});

const globalLimiter = createRateLimiter({
  limit: AI_GLOBAL_RATE_LIMIT_MAX_REQUESTS,
  windowMs: AI_RATE_LIMIT_WINDOW_MS,
});

// Daily budgets: what one visitor may spend, and what everybody together may.
// Charged only by requests that would reach the paid provider.
const dailyClientLimiter = createRateLimiter({ limit: resolveDailyClientLimit(), windowMs: AI_DAILY_WINDOW_MS });
const dailyGlobalLimiter = createRateLimiter({ limit: resolveDailyGlobalLimit(), windowMs: AI_DAILY_WINDOW_MS });

/** Responses are per-user and may reflect private column names: never cache. */
const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/**
 * Read the body as text, refusing anything over the configured size cap. The
 * stream is cut as soon as the cap is crossed, so a chunked body without a
 * `content-length` cannot make the server buffer an arbitrarily large payload.
 */
async function readLimitedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > AI_MAX_REQUEST_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > AI_MAX_REQUEST_BYTES) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function POST(request: Request) {
  if (isCrossOrigin(request)) {
    return json({ error: "Origem não permitida." }, 403);
  }

  const client = clientKey(request);
  const limit = rateLimiter.check(client);
  if (!limit.allowed) {
    return json(
      { error: "Muitas solicitações. Aguarde um instante e tente novamente.", code: "rate_limited" },
      429,
      { "Retry-After": String(limit.retryAfterSeconds) },
    );
  }

  if (!hasJsonContentType(request)) {
    return json({ error: "Envie a requisição como application/json." }, 415);
  }

  const raw = await readLimitedBody(request);
  if (raw === null) {
    return json({ error: "A requisição é grande demais." }, 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Corpo da requisição inválido." }, 400);
  }

  const parsed = aiPlanRequestSchema.safeParse(body);
  if (!parsed.success) {
    // No schema details: they would only help someone probing the endpoint.
    return json({ error: "Requisição inválida." }, 400);
  }

  // The budgets are charged only by requests that would reach the paid
  // provider, so malformed junk cannot use them up and lock real users out.
  // All of them are consulted BEFORE any is charged: a request refused by one
  // budget must not spend the quota of the others.
  const dailyClient = dailyClientLimiter.peek(client);
  const dailyGlobal = dailyGlobalLimiter.peek("all");
  if (!dailyClient.allowed || !dailyGlobal.allowed) {
    const wait = Math.max(dailyClient.retryAfterSeconds, dailyGlobal.retryAfterSeconds);
    return json(
      {
        error: "O limite diário de uso da IA foi atingido. Use o assistente local, que funciona sem IA, ou tente novamente mais tarde.",
        code: "daily_limit",
      },
      429,
      { "Retry-After": String(wait) },
    );
  }
  const overall = globalLimiter.peek("all");
  if (!overall.allowed) {
    return json(
      { error: "Muitas solicitações. Aguarde um instante e tente novamente.", code: "rate_limited" },
      429,
      { "Retry-After": String(overall.retryAfterSeconds) },
    );
  }
  globalLimiter.check("all");
  dailyClientLimiter.check(client);
  dailyGlobalLimiter.check("all");

  try {
    const result = await generatePlan(parsed.data.prompt, parsed.data.datasets);
    if (!result.ok) {
      return json({ error: result.error }, result.status);
    }
    return json({ plan: result.plan }, 200);
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return json({ error: "O planejamento por IA não está configurado neste ambiente.", code: "unavailable" }, 503);
    }
    console.error("[ai/plan] unexpected error:", describeError(error));
    return json({ error: "Erro interno do servidor." }, 500);
  }
}
