/**
 * What the planning panel tells a visitor about the AI, derived from
 * `GET /api/ai/status`.
 *
 * The server sends a stable `reason` code; the words live here so a production
 * visitor never reads about environment variables or API keys. The technical
 * `message` the server adds outside production is passed along only as a hint
 * for whoever runs the app.
 */

import type { AiStatusReason } from "@/lib/ai/status";

export interface AiStatusResponse {
  configured: boolean;
  model?: string;
  reachable?: boolean;
  reason?: AiStatusReason;
  message?: string;
}

export type Availability =
  | { state: "checking" }
  | { state: "ready"; model: string }
  /** The AI is off (no key, or switched off): only the local assistant works. */
  | { state: "unavailable"; message: string; hint?: string }
  /** The AI may fail: warn, but let the visitor try it. */
  | { state: "degraded"; message: string; hint?: string }
  /** Could not even ask: stay out of the way. */
  | { state: "unknown" };

export const AI_OFF_MESSAGE =
  "A IA não está ativada nesta versão. Use o assistente local: ele funciona sem IA, direto no seu navegador.";

const DEGRADED_MESSAGES: Record<AiStatusReason, string> = {
  not_configured: AI_OFF_MESSAGE,
  disabled: AI_OFF_MESSAGE,
  rate_limited: "A IA está com muitas solicitações agora. Se a geração falhar, use o assistente local.",
  key_rejected: "A IA está indisponível no momento. Se a geração falhar, use o assistente local.",
  model_unavailable: "A IA está indisponível no momento. Se a geração falhar, use o assistente local.",
  unreachable: "Não foi possível verificar a conexão com a IA. Você pode tentar ou usar o assistente local.",
};

export function availabilityFromStatus(status: AiStatusResponse): Availability {
  const hint = status.message;
  if (!status.configured) return { state: "unavailable", message: AI_OFF_MESSAGE, hint };
  if (status.reachable === false) {
    return { state: "degraded", message: DEGRADED_MESSAGES[status.reason ?? "unreachable"] ?? DEGRADED_MESSAGES.unreachable, hint };
  }
  return { state: "ready", model: status.model ?? "" };
}
