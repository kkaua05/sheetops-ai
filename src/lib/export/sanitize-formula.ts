/**
 * CSV formula injection protection.
 *
 * Spreadsheet applications interpret cells starting with `=`, `+`, `-` or `@`
 * as formulas. When exporting user-controlled data to CSV we must neutralize
 * these prefixes so the exported file cannot execute arbitrary formulas.
 *
 * The sanitization is NOT silent: every protected cell is reported so the
 * export report can disclose exactly what was changed.
 */

/**
 * Characters that trigger formula interpretation in spreadsheet apps.
 * Tab and carriage return are on the OWASP list too: Excel strips them and
 * then evaluates what follows.
 */
const DANGEROUS_PREFIXES = ["=", "+", "-", "@", "\t", "\r"] as const;

/** A cell that was protected during export. */
export interface SanitizedCell {
  /** Zero-based data row, or -1 when the protected cell is a column header. */
  rowIndex: number;
  columnId: string;
  columnName: string;
  /** The original (dangerous) value. */
  original: string;
  /** The sanitized value written to the file. */
  sanitized: string;
}

/**
 * A signed number written the usual ways: `-50`, `-50.00`, `+10`, `-1.234,56`,
 * `-1,234.56`. Digits and (at most) one decimal and one thousands separator
 * style: no letters, operators, parentheses or references, so there is nothing
 * a spreadsheet could execute. Amounts such as "-149.90" are ordinary data and
 * must survive an export unchanged.
 */
const SIGNED_NUMBER = /^[+-](?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d+)?$/;

/**
 * An international phone number: a leading `+`, then only digits and the usual
 * separators (space, parentheses, dot, hyphen), with at least 8 digits. A
 * formatted "+55 (11) 99999-9999" is data, not a formula; short arithmetic such
 * as "+1+1" or "+1-1" does not qualify and stays protected.
 */
const INTERNATIONAL_PHONE = /^\+[\d\s().-]+$/;
const MIN_PHONE_DIGITS = 8;

/**
 * Whether a value that starts with `+` or `-` is just a number or a phone
 * number. Values starting with `=`, `@`, tab or CR are never literals: those
 * are always protected.
 */
function isNumericOrPhoneLiteral(value: string): boolean {
  if (SIGNED_NUMBER.test(value)) return true;
  return INTERNATIONAL_PHONE.test(value) && value.replace(/\D/g, "").length >= MIN_PHONE_DIGITS;
}

/**
 * Determine whether a string value requires formula-injection protection.
 *
 * Any value starting with `=`, `+`, `-`, `@`, tab or CR is a risk, except
 * plain signed numbers and phone numbers (see above): quoting those would
 * silently turn "-50.00" into the text "'-50.00" in the exported file.
 */
export function isFormulaInjectionRisk(value: string): boolean {
  if (value.length === 0) return false;
  if (!DANGEROUS_PREFIXES.some((prefix) => value.startsWith(prefix))) return false;
  return !isNumericOrPhoneLiteral(value);
}

/**
 * Neutralize a dangerous value by prefixing it with a single quote.
 *
 * A leading apostrophe is the standard, least-destructive mitigation: it is
 * not displayed by most spreadsheet apps but prevents formula evaluation.
 */
export function sanitizeFormulaValue(value: string): string {
  if (!isFormulaInjectionRisk(value)) return value;
  return `'${value}`;
}

/**
 * Sanitize a single cell value for CSV export.
 *
 * Returns the sanitized string and, when protection was applied, a record of
 * the change so it can be disclosed in the export report.
 */
export function sanitizeCell(
  value: string | number | boolean | null,
  rowIndex: number,
  columnId: string,
  columnName: string,
): { value: string; protectedCell?: SanitizedCell } {
  if (typeof value !== "string") {
    return { value: value === null ? "" : String(value) };
  }
  if (!isFormulaInjectionRisk(value)) {
    return { value };
  }
  const sanitized = sanitizeFormulaValue(value);
  return {
    value: sanitized,
    protectedCell: { rowIndex, columnId, columnName, original: value, sanitized },
  };
}