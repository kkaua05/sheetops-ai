/**
 * Detecting a "header" row that is really data.
 *
 * Every import assumes the first line holds the column names. For a file that
 * starts straight with the records, that assumption turns the first customer's
 * name, e-mail or CPF into a column name. Column names are exactly what the AI
 * planner is sent (and what ids are built from), so this matters for privacy,
 * not only for looks. Two levels of certainty:
 *
 * - `isPersonalDataValue`: the text is an e-mail, a valid CPF/CNPJ or a valid
 *   Brazilian phone number. No sensible column is *named* that, so the text is
 *   a person's data. Used as a hard guard before anything is sent to the AI.
 * - `headerLooksLikeData`: softer, for asking the user at import time. Also
 *   counts dates and decimal numbers when most of the row looks like that.
 *
 * Plain names ("João Silva") cannot be told from a header automatically, which
 * is why the import also offers an explicit "first row is the header" option.
 */

import { isValidCnpj } from "@/lib/validation/cnpj";
import { isValidCpf } from "@/lib/validation/cpf";
import { parseDate } from "@/lib/validation/dates";
import { isValidEmail } from "@/lib/validation/email";
import { isValidPhoneBr } from "@/lib/validation/phone";

/** Digits and the separators documents and phones are written with. */
const NUMERIC_LOOKING = /^[\d\s.\-/()+]+$/;
/** A number with a decimal part ("149.90", "-1,5"): a measurement, not a label. */
const DECIMAL_NUMBER = /^-?\d+[.,]\d+$/;

/**
 * Whether the text is personal data: an e-mail address, a CPF, a CNPJ or a
 * Brazilian phone number. CPF/CNPJ must pass their check digits, so ordinary
 * numbers (years, codes, quantities) are not mistaken for documents.
 */
export function isPersonalDataValue(text: string): boolean {
  const value = text.trim();
  if (value.length === 0) return false;
  if (isValidEmail(value)) return true;
  if (!NUMERIC_LOOKING.test(value)) return false;
  return isValidCpf(value) || isValidCnpj(value) || isValidPhoneBr(value);
}

/** Whether the text is a full calendar date in one of the supported formats. */
function isDateValue(text: string): boolean {
  const value = text.trim();
  return (
    parseDate(value, "DD/MM/YYYY") !== null ||
    parseDate(value, "MM/DD/YYYY") !== null ||
    parseDate(value, "YYYY-MM-DD") !== null
  );
}

const isDataValue = (text: string): boolean =>
  isPersonalDataValue(text) || isDateValue(text) || DECIMAL_NUMBER.test(text.trim());

/** The names that are personal data (see `isPersonalDataValue`). */
export function personalDataNames(names: readonly string[]): string[] {
  return names.filter(isPersonalDataValue);
}

/**
 * Whether a header row looks like a data row: any of its cells is personal
 * data, or at least two cells (and more than half of the non-empty ones) are
 * dates or decimal numbers. Returns the offending cells for the message.
 */
export function headerLooksLikeData(names: readonly string[]): { suspicious: boolean; examples: string[] } {
  const filled = names.map((name) => name.trim()).filter((name) => name.length > 0);

  const personal = filled.filter(isPersonalDataValue);
  if (personal.length > 0) return { suspicious: true, examples: personal };

  const dataLike = filled.filter(isDataValue);
  if (dataLike.length >= 2 && dataLike.length * 2 > filled.length) {
    return { suspicious: true, examples: dataLike };
  }
  return { suspicious: false, examples: [] };
}
