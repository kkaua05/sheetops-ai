/**
 * GET /api/ai/status[?probe=1]
 *
 * Tells the client whether AI planning is available, so the UI can explain how
 * to enable it instead of failing after the user typed a prompt. With
 * `probe=1` it also verifies the key and model against Groq (cached, no tokens
 * spent). It never returns the key or raw provider errors.
 */

import { NextResponse } from "next/server";
import { getAiStatus } from "@/lib/ai/status";
import { createRateLimiter } from "@/lib/server/rate-limit";
import { clientKey, isCrossOrigin } from "@/lib/server/request-guards";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const rateLimiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
// Absolute ceiling for all callers together (forged client addresses cannot dodge it).
const globalLimiter = createRateLimiter({ limit: 300, windowMs: 60_000 });

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function GET(request: Request) {
  if (isCrossOrigin(request)) {
    return json({ error: "Origem não permitida." }, 403);
  }

  const limit = rateLimiter.check(clientKey(request));
  if (!limit.allowed) {
    return json({ error: "Muitas solicitações." }, 429, { "Retry-After": String(limit.retryAfterSeconds) });
  }

  if (!globalLimiter.check("all").allowed) {
    return json({ error: "Muitas solicitações." }, 429, { "Retry-After": "60" });
  }

  const probe = new URL(request.url).searchParams.get("probe") === "1";
  return json(await getAiStatus({ probe }), 200);
}
