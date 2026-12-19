/**
 * CPF/CNPJ stored as spreadsheet NUMBERS.
 *
 * Excel turns "01234567890" into the number 1234567890, silently dropping the
 * leading zeros. About one CPF in ten starts with 0, so those cells would be
 * read as invalid 10-digit values. Only for real numeric cells (never text),
 * the zeros are put back — and only when the padded value passes the check
 * digits, so an unrelated number is not mistaken for a document.
 */

import { isValidCpf } from "./cpf";
import { isValidCnpj } from "./cnpj";

/** Leading zeros that may have been lost: CPF has 11 digits, CNPJ has 14. */
const MAX_LOST_ZEROS = 2;

/**
 * Digit string of the CPF/CNPJ a numeric cell stands for, or `null` when the
 * value is not a number or does not become a valid document once zero-padded.
 * Numbers that already have 11 or 14 digits are returned as they are.
 */
export function restoreNumericDocument(value: unknown): string | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  const digits = String(value);

  for (const size of [11, 14]) {
    if (digits.length > size || size - digits.length > MAX_LOST_ZEROS) continue;
    const padded = digits.padStart(size, "0");
    if (size === 11 ? isValidCpf(padded) : isValidCnpj(padded)) return padded;
  }
  return null;
}
