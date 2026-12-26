/**
 * Reading numbers the way they are written in Brazilian spreadsheets.
 *
 * `parseNumber` understands what `Number()` does not: "1.250,50", "R$ 1.250,50"
 * and "(10,00)". Plain numbers keep their long-standing meaning ("12.5" and
 * "12,5" are twelve and a half, "1.234" is one point two three four), so a
 * column that already worked is read exactly as before; only text that used to
 * be rejected is now accepted.
 *
 * Profiling, sorting and the AI's "numeric" tally all use this one function, so
 * they agree on what a number is.
 */

import { parseAmount } from "@/lib/reconcile/money";

/** A plain number: digits with at most one "." or "," decimal separator. */
const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;

/**
 * The numeric value of a cell, or `null` when it is not a number. Never throws.
 * Digit strings too long for a double lose precision, as `Number()` would.
 */
export function parseNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text.length === 0) return null;

  if (PLAIN_NUMBER.test(text)) {
    const plain = Number(text.replace(",", "."));
    return Number.isFinite(plain) ? plain : null;
  }

  const amount = parseAmount(text);
  if (amount === null) return null;
  const parsed = Number(amount.plain);
  if (!Number.isFinite(parsed)) return null;
  return amount.negative ? -parsed : parsed;
}

export function isNumberText(value: string): boolean {
  return parseNumber(value) !== null;
}
