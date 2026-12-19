/**
 * Log-safe description of an error.
 *
 * Provider SDK errors carry the whole request/response (headers, bodies). Logging
 * the object can put secrets or user-provided column names into server logs, so
 * only its kind, HTTP status and message are written.
 */
export function describeError(error: unknown): string {
  if (error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    const suffix = typeof status === "number" ? ` (status ${status})` : "";
    return `${error.name}: ${error.message.slice(0, 300)}${suffix}`;
  }
  return "Unknown error";
}
