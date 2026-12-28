/**
 * Connectivity diagnostics for the Groq integration.
 *
 * `configured` only says a key exists. `probe` goes further and lists the
 * models available to the key (free, no tokens spent), which verifies in one
 * call that the key is accepted, the configured model exists and the network
 * path works. (`models.retrieve` is deliberately not used: ids such as
 * "openai/gpt-oss-120b" contain a slash that the SDK percent-encodes, and the
 * API answers 404 for that form even though the model exists.) Results are cached so opening the planning panel repeatedly does not
 * hammer the provider.
 *
 * Nothing secret is ever returned: no key, no key length, no raw provider text.
 *
 * The status is read by every visitor of a public deployment, so it carries a
 * stable `reason` code (the interface words it for visitors) and the technical
 * `message`, which names environment variables, only outside production.
 */

import Groq, { APIConnectionError, APIError, NotFoundError, RateLimitError } from "groq-sdk";
import { describeError } from "@/lib/server/safe-log";
import {
  GROQ_PROBE_TIMEOUT_MS,
  GROQ_PROBE_TTL_FAIL_MS,
  GROQ_PROBE_TTL_OK_MS,
  isAiDisabled,
  isGroqConfigured,
  resolveGroqModel,
} from "@/config/ai";

/** Why the AI cannot be used (or may not work) right now. */
export type AiStatusReason =
  | "not_configured"
  | "disabled"
  | "model_unavailable"
  | "key_rejected"
  | "rate_limited"
  | "unreachable";

export interface AiStatus {
  /** The AI is available to use: a key exists and the owner has not switched it off. */
  configured: boolean;
  /** Model that planning will use. */
  model?: string;
  /** Only present when a live probe ran: Groq accepted the key and model. */
  reachable?: boolean;
  /** Stable code for what needs attention; the client words it for visitors. */
  reason?: AiStatusReason;
  /**
   * Technical explanation (pt-BR) for whoever runs the server. It mentions
   * environment variables, so it is left out of production responses.
   */
  message?: string;
}

/** Keep the technical text out of what visitors of a production site can read. */
function withMessage<T extends AiStatus>(status: T, message: string): T {
  return process.env.NODE_ENV === "production" ? status : { ...status, message };
}

/** Lists the ids of the models the key can use. */
export type ListModelsFn = (signal: AbortSignal) => Promise<string[]>;

interface CacheEntry {
  model: string;
  expiresAt: number;
  status: AiStatus;
}

let cache: CacheEntry | null = null;

/** Forget the cached probe (tests, or after configuration changes). */
export function resetStatusCache(): void {
  cache = null;
}

function defaultListModels(): ListModelsFn {
  const client = new Groq({
    apiKey: process.env.GROQ_API_KEY,
    timeout: GROQ_PROBE_TIMEOUT_MS,
    maxRetries: 0,
  });
  return async (signal) => {
    const response = await client.models.list({ signal });
    return response.data.map((entry) => entry.id);
  };
}

/** Translate a probe failure into a status the user can act on. */
function describeProbeFailure(error: unknown, model: string): AiStatus {
  const base = { configured: true, model };

  if (error instanceof RateLimitError) {
    // A 429 means the key was accepted; the quota is just exhausted for now.
    return withMessage(
      { ...base, reachable: true, reason: "rate_limited" },
      "A chave é válida, mas o limite de uso da Groq foi atingido no momento.",
    );
  }
  if (error instanceof NotFoundError) {
    return withMessage(
      { ...base, reachable: false, reason: "model_unavailable" },
      `O modelo "${model}" não foi encontrado na Groq. Verifique a variável GROQ_MODEL.`,
    );
  }
  if (error instanceof APIError && (error.status === 401 || error.status === 403)) {
    return withMessage(
      { ...base, reachable: false, reason: "key_rejected" },
      "A Groq recusou a chave de API. Verifique a variável GROQ_API_KEY.",
    );
  }
  if (error instanceof APIConnectionError || (error instanceof DOMException && error.name === "TimeoutError")) {
    return withMessage(
      { ...base, reachable: false, reason: "unreachable" },
      "Não foi possível conectar à Groq. Verifique a conexão com a internet.",
    );
  }
  return withMessage(
    { ...base, reachable: false, reason: "unreachable" },
    "Não foi possível validar a conexão com a Groq no momento.",
  );
}

/**
 * Report the AI integration status.
 * @param probe when true, verify key + model with a live (cached) call.
 */
export async function getAiStatus(
  options: { probe?: boolean; listModels?: ListModelsFn; now?: number } = {},
): Promise<AiStatus> {
  const { probe = false, listModels, now = Date.now() } = options;

  if (!listModels && isAiDisabled()) {
    return withMessage(
      { configured: false, reason: "disabled" },
      "A IA foi desligada pela variável AI_DISABLED. O assistente local continua disponível.",
    );
  }
  if (!listModels && !isGroqConfigured()) {
    return withMessage(
      { configured: false, reason: "not_configured" },
      "Defina GROQ_API_KEY no arquivo .env.local e reinicie o servidor para ativar o planejamento por IA.",
    );
  }

  const model = resolveGroqModel();
  if (!probe) return { configured: true, model };

  if (cache && cache.model === model && cache.expiresAt > now) return cache.status;

  let status: AiStatus;
  let ttl: number;
  try {
    const list = listModels ?? defaultListModels();
    const available = await list(AbortSignal.timeout(GROQ_PROBE_TIMEOUT_MS));
    if (available.includes(model)) {
      status = { configured: true, model, reachable: true };
    } else {
      // The key works, but this model is not offered to it.
      status = withMessage(
        { configured: true, model, reachable: false, reason: "model_unavailable" },
        `O modelo "${model}" não está disponível para esta chave. Verifique a variável GROQ_MODEL.`,
      );
    }
    ttl = status.reachable ? GROQ_PROBE_TTL_OK_MS : GROQ_PROBE_TTL_FAIL_MS;
  } catch (error) {
    console.warn("[ai/status] probe failed:", describeError(error));
    status = describeProbeFailure(error, model);
    // A rate-limited key is healthy; any other failure should be retried soon.
    ttl = status.reachable ? GROQ_PROBE_TTL_OK_MS : GROQ_PROBE_TTL_FAIL_MS;
  }

  cache = { model, expiresAt: now + ttl, status };
  return status;
}
