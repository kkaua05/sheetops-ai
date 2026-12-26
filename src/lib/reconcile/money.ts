/**
 * Monetary utilities for safe financial comparison.
 *
 * Floating-point equality is never used for money. Values are converted to
 * integer cents so comparisons and arithmetic are exact.
 */

/** Currency markers ignored when parsing text ("R$ 1.234,56", "$10.00"). */
const CURRENCY_SYMBOLS = /R\$|US\$|\$|€|£/gi;

/**
 * Parse the digits-and-separators part of a monetary string into a plain
 * `"123.45"` decimal string, or `null` when it is not a well-formed amount.
 *
 * The decimal separator is inferred, supporting both pt-BR ("1.234,56") and
 * international ("1,234.56", "149.90") notation:
 * - both `.` and `,` present → the last one is the decimal separator;
 * - only `,` → decimal separator when single ("149,90"), thousands otherwise;
 * - only `.` → thousands when it is a well-formed group ("1.234", "1.234.567"),
 *   decimal otherwise ("149.90", "0.5").
 */
function toPlainDecimal(text: string): string | null {
  if (!/^[\d.,]+$/.test(text)) return null;

  const lastDot = text.lastIndexOf(".");
  const lastComma = text.lastIndexOf(",");
  let decimalSeparator: "." | "," | null;
  let thousandsSeparator: "." | "," | null;

  if (lastDot !== -1 && lastComma !== -1) {
    decimalSeparator = lastDot > lastComma ? "." : ",";
    thousandsSeparator = decimalSeparator === "." ? "," : ".";
  } else if (lastComma !== -1) {
    const single = text.indexOf(",") === lastComma;
    decimalSeparator = single ? "," : null;
    thousandsSeparator = single ? null : ",";
  } else if (lastDot !== -1) {
    const single = text.indexOf(".") === lastDot;
    const looksLikeThousands = /^[1-9]\d{0,2}\.\d{3}$/.test(text);
    if (single && !looksLikeThousands) {
      decimalSeparator = ".";
      thousandsSeparator = null;
    } else {
      decimalSeparator = null;
      thousandsSeparator = ".";
    }
  } else {
    decimalSeparator = null;
    thousandsSeparator = null;
  }

  let integerPart = text;
  let fractionPart = "";
  if (decimalSeparator) {
    const index = text.lastIndexOf(decimalSeparator);
    integerPart = text.slice(0, index);
    fractionPart = text.slice(index + 1);
  }

  if (thousandsSeparator) {
    const groups = integerPart.split(thousandsSeparator);
    const wellFormed =
      /^\d{1,3}$/.test(groups[0]) && groups.slice(1).every((g) => /^\d{3}$/.test(g));
    if (!wellFormed) return null;
    integerPart = groups.join("");
  }

  if (!/^\d+$/.test(integerPart)) return null;
  if (fractionPart && !/^\d+$/.test(fractionPart)) return null;
  return fractionPart ? `${integerPart}.${fractionPart}` : integerPart;
}

/**
 * Cents of a well-formed plain decimal ("123.45"), rounding half up on the
 * third decimal digit with string arithmetic (no float involved).
 */
function centsFromPlain(plain: string, negative: boolean): number | null {
  const [whole, fraction = ""] = plain.split(".");
  let cents = Number.parseInt(whole, 10) * 100 + Number.parseInt((fraction + "00").slice(0, 2), 10);
  if (fraction.length > 2 && fraction.charCodeAt(2) >= 53) cents += 1;
  if (!Number.isSafeInteger(cents)) return null;
  return negative ? -cents : cents;
}

/**
 * Convert a monetary value to integer cents.
 *
 * Accepts numbers or numeric strings in pt-BR or international notation
 * (e.g. "149,90", "1.234,56", "149.90", "R$ 1.234,56", "(10,00)", "-12,34").
 * Strings are rounded half away from zero on the third decimal digit using
 * string arithmetic, so there is no floating-point drift. Returns `null` when
 * the value cannot be interpreted as a monetary amount.
 */
export function toCents(value: string | number | boolean | null | undefined): number | null {
  if (value === null || value === undefined || typeof value === "boolean") return null;

  // A JS number is the decimal the user typed (1.005 means 1,005) and its
  // shortest round-trip text is exactly that. Reading the TEXT instead of
  // multiplying by 100 avoids float error: 1.005 * 100 is 100.49999999999999.
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    const text = String(Math.abs(value));
    // Exponent notation (1e21, 1e-7) is beyond cent precision: fall back to math.
    if (/e/i.test(text)) {
      const cents = Math.round(value * 100);
      return Number.isSafeInteger(cents) ? cents : null;
    }
    return centsFromPlain(text, value < 0);
  }

  const amount = parseAmount(value);
  if (amount === null) return null;
  return centsFromPlain(amount.plain, amount.negative);
}

/**
 * Read an amount written as text: optional currency symbol, sign or accounting
 * parentheses, and pt-BR or international separators ("R$ 1.234,56", "(10,00)",
 * "-12,34", "1,234.56"). Returns the plain decimal ("1234.56") and its sign, or
 * `null` when the text is not a well-formed amount.
 */
export function parseAmount(value: string): { plain: string; negative: boolean } | null {
  let text = value.replace(CURRENCY_SYMBOLS, "").replace(/[\s ]/g, "");
  if (text.length === 0) return null;

  let negative = false;
  // Accounting notation: (10,00) is -10,00.
  if (text.startsWith("(") && text.endsWith(")")) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-")) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith("+")) {
    text = text.slice(1);
  }

  const plain = toPlainDecimal(text);
  return plain === null ? null : { plain, negative };
}

/**
 * Convert integer cents back to a display string (pt-BR format).
 */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const absolute = Math.abs(cents);
  const whole = Math.floor(absolute / 100);
  const fraction = (absolute % 100).toString().padStart(2, "0");
  return `${sign}${whole.toLocaleString("pt-BR")},${fraction}`;
}

/**
 * Compute the absolute difference in cents between two monetary values.
 * Returns `null` when either value is not monetary.
 */
export function differenceCents(
  a: string | number | boolean | null | undefined,
  b: string | number | boolean | null | undefined,
): number | null {
  const centsA = toCents(a);
  const centsB = toCents(b);
  if (centsA === null || centsB === null) return null;
  return centsA - centsB;
}
