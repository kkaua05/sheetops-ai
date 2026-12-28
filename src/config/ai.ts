/**
 * Centralized AI configuration for SheetOps.
 *
 * The Groq model is never hard-coded across the codebase. It is read from the
 * `GROQ_MODEL` environment variable (server-side only) with a configurable
 * fallback. The API key is read exclusively from `GROQ_API_KEY` and is never
 * exposed to the browser.
 */

/** Fallback model used when `GROQ_MODEL` is not configured. */
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

/** Timeout (ms) for a single Groq request. */
export const GROQ_TIMEOUT_MS = 30_000;

/**
 * Maximum number of completion tokens requested from Groq. Reasoning models
 * spend part of this budget on hidden reasoning, so it must leave room for a
 * plan of up to 20 operations on top of it (a too-small cap yields truncated,
 * unparseable JSON).
 */
export const GROQ_MAX_TOKENS = 4_096;

/**
 * Hard deadline for one planning request, covering retries and the repair
 * round. Must stay below the browser-side timeout in the planning panel.
 */
export const GROQ_TOTAL_DEADLINE_MS = 55_000;

/**
 * How many times the model is asked to fix a reply that failed validation
 * (malformed JSON, wrong field names, ...), feeding the errors back to it.
 */
export const GROQ_MAX_REPAIR_ATTEMPTS = 1;

/** Timeout of the lightweight connectivity probe against Groq. */
export const GROQ_PROBE_TIMEOUT_MS = 8_000;

/** How long a successful / failed connectivity probe is cached. */
export const GROQ_PROBE_TTL_OK_MS = 5 * 60_000;
export const GROQ_PROBE_TTL_FAIL_MS = 30_000;

/** Maximum accepted size of a `/api/ai/plan` request body, in bytes. */
export const AI_MAX_REQUEST_BYTES = 512 * 1024;

/** Requests allowed per client within `AI_RATE_LIMIT_WINDOW_MS`. */
export const AI_RATE_LIMIT_MAX_REQUESTS = 10;

/**
 * Ceiling for ALL clients together on one server instance. Per-client limits
 * can be dodged by a caller that forges its address when no proxy sits in
 * front, so the paid endpoint also has an absolute budget.
 */
export const AI_GLOBAL_RATE_LIMIT_MAX_REQUESTS = 60;

/** Length of the rate-limit window, in milliseconds. */
export const AI_RATE_LIMIT_WINDOW_MS = 60_000;

/** Length of the daily budget window (a sliding 24 hours). */
export const AI_DAILY_WINDOW_MS = 24 * 60 * 60_000;

/** Requests one client may spend on the AI per day, unless `AI_DAILY_CLIENT_LIMIT` says otherwise. */
export const AI_DAILY_CLIENT_LIMIT_DEFAULT = 30;

/**
 * Requests ALL visitors together may spend per day on one server instance,
 * unless `AI_DAILY_GLOBAL_LIMIT` says otherwise. This is what bounds the bill
 * of a public deployment: a caller who forges addresses dodges the per-client
 * limits but not this one. (State lives in memory, so a restart or another
 * serverless instance starts a new count: the spending cap set in the Groq
 * console remains the hard limit.)
 */
export const AI_DAILY_GLOBAL_LIMIT_DEFAULT = 500;

/** Largest daily limit an environment variable may set (a typo cannot mean "unbounded"). */
const MAX_DAILY_LIMIT = 100_000;

function positiveIntFromEnv(raw: string | undefined, fallback: number): number {
  const text = raw?.trim();
  if (!text || !/^\d+$/.test(text)) return fallback;
  const value = Number(text);
  return value >= 1 && value <= MAX_DAILY_LIMIT ? value : fallback;
}

export function resolveDailyClientLimit(): number {
  return positiveIntFromEnv(process.env.AI_DAILY_CLIENT_LIMIT, AI_DAILY_CLIENT_LIMIT_DEFAULT);
}

export function resolveDailyGlobalLimit(): number {
  return positiveIntFromEnv(process.env.AI_DAILY_GLOBAL_LIMIT, AI_DAILY_GLOBAL_LIMIT_DEFAULT);
}

/** Most proxies in front of the app that `TRUSTED_PROXY_HOPS` may declare. */
const MAX_TRUSTED_PROXY_HOPS = 10;

/**
 * How many reverse proxies between the internet and this app each append to
 * `X-Forwarded-For` (env `TRUSTED_PROXY_HOPS`, default 1). The client address
 * is the entry that many places from the END of the list: with a CDN and a
 * load balancer in front, set it to 2, otherwise every visitor would be
 * identified as the CDN and share one rate-limit bucket. Invalid values fall
 * back to 1, the safe choice for a single proxy. Server-side only.
 */
export function resolveTrustedProxyHops(): number {
  const raw = process.env.TRUSTED_PROXY_HOPS?.trim();
  if (!raw || !/^\d+$/.test(raw)) return 1;
  const hops = Number(raw);
  return hops >= 1 && hops <= MAX_TRUSTED_PROXY_HOPS ? hops : 1;
}

/**
 * Reasoning effort for `openai/gpt-oss-*` models. Planning is a structured
 * extraction task; low effort is faster, cheaper and avoids burning the token
 * budget on reasoning. Not sent for other models, which may reject the field.
 */
export function reasoningEffortFor(model: string): { reasoning_effort: "low" } | Record<string, never> {
  return model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {};
}

/** Temperature used for planning requests (low for deterministic output). */
export const GROQ_TEMPERATURE = 0.1;

/**
 * Resolve the Groq model name from the environment with a safe fallback.
 * This function is only ever called on the server.
 */
export function resolveGroqModel(): string {
  const configured = process.env.GROQ_MODEL?.trim();
  return configured && configured.length > 0 ? configured : DEFAULT_GROQ_MODEL;
}

/**
 * Whether the Groq API key is configured. When false, the AI module is
 * disabled and the manual tools remain fully functional.
 */
export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

/**
 * Kill switch (`AI_DISABLED=1`): turns the AI off WITHOUT removing the key, so
 * the owner can stop spending at once (an abuse spike, a leaked link) and turn
 * it back on later. The local assistant keeps working either way.
 */
export function isAiDisabled(): boolean {
  return /^(1|true|yes|on)$/i.test(process.env.AI_DISABLED?.trim() ?? "");
}

/** The AI can be used: a key exists and the owner did not switch it off. */
export function isAiEnabled(): boolean {
  return isGroqConfigured() && !isAiDisabled();
}