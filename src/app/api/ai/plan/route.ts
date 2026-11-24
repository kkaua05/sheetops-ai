/**
 * POST /api/ai/plan
 *
 * Generates an operation plan from a user prompt and a sanitized profile of the
 * active dataset using Groq. This route is server-only: the `GROQ_API_KEY` is
 * read from the environment and never exposed to the client.
 *
 * Guards, in order: same-origin check, per-client rate limit, body size cap,
 * request schema validation. The Groq response is validated with
 * `operationPlanSchema` and checked against the dataset's real columns before
 * being returned.
 */

import { NextResponse } from "next/server";
import { aiPlanRequestSchema } from "@/schemas/ai-plan";
import { generatePlan, AiNotConfiguredError } from "@/lib/ai/planner";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { clientKey, isCrossOrigin } from "@/lib/server/request-guards";
import {
  AI_MAX_REQUEST_BYTES,
  AI_RATE_LIMIT_MAX_REQUESTS,
  AI_RATE_LIMIT_WINDOW_MS,
} from "@/config/ai";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rateLimiter = createRateLimiter({
  limit: AI_RATE_LIMIT_MAX_REQUESTS,
  windowMs: AI_RATE_LIMIT_WINDOW_MS,
});

/** Responses are per-user and may reflect private column names: never cache. */
const NO_STORE = { "Cache-Control": "no-store" } as const;

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** Read the body as text, refusing anything over the configured size cap. */
async function readLimitedBody(request: Request): Promise<string | null> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > AI_MAX_REQUEST_BYTES) return null;

  const text = await request.text();
  // `content-length` can be absent or wrong (chunked bodies): check again.
  return new TextEncoder().encode(text).length > AI_MAX_REQUEST_BYTES ? null : text;
}

export async function POST(request: Request) {
  if (isCrossOrigin(request)) {
    return json({ error: "Origem não permitida." }, 403);
  }

  const limit = rateLimiter.check(clientKey(request));
  if (!limit.allowed) {
    return json(
      { error: "Muitas solicitações. Aguarde um instante e tente novamente." },
      429,
      { "Retry-After": String(limit.retryAfterSeconds) },
    );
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
    return json({ error: "Requisição inválida.", details: parsed.error.flatten() }, 400);
  }

  try {
    const result = await generatePlan(parsed.data.prompt, parsed.data.datasets);
    if (!result.ok) {
      return json({ error: result.error }, result.status);
    }
    return json({ plan: result.plan }, 200);
  } catch (error) {
    if (error instanceof AiNotConfiguredError) {
      return json({ error: "O planejamento por IA não está configurado neste ambiente." }, 503);
    }
    console.error("[ai/plan] unexpected error:", error);
    return json({ error: "Erro interno do servidor." }, 500);
  }
}
