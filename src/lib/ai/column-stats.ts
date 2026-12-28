/**
 * Aggregate column statistics for the AI planner.
 *
 * The planner never sees cell values. To still make good decisions ("does this
 * column actually need trimming?", "which date format is used?") it receives
 * COUNTS describing what the data looks like. Every number here is an integer
 * tally over a bounded, evenly spaced sample of rows — nothing that could
 * identify a record leaves the browser.
 */

import type { CellValue, Dataset } from "@/types/dataset";
import { LIMITS } from "@/config/limits";
import { isEmptyValue } from "@/lib/utils";
import { isValidEmail } from "@/lib/validation/email";
import { isValidCpf } from "@/lib/validation/cpf";
import { isValidCnpj } from "@/lib/validation/cnpj";
import { isValidPhoneBr } from "@/lib/validation/phone";
import { parseDate } from "@/lib/validation/dates";
import { isNumberText } from "@/lib/validation/number";

export interface ColumnStats {
  /** Values with leading or trailing whitespace. */
  edgeWhitespace: number;
  /** Values containing two or more consecutive spaces. */
  multipleSpaces: number;
  /** Values whose letters are all upper case. */
  allUpper: number;
  /** Values whose letters are all lower case. */
  allLower: number;
  /** Values mixing upper and lower case (includes Title Case). */
  mixedCase: number;
  validEmail: number;
  validCpf: number;
  validCnpj: number;
  validPhone: number;
  /** Valid dates written day first (DD/MM/YYYY; "-" and "." separators count too). */
  dateBr: number;
  /** Valid dates written as YYYY-MM-DD. */
  dateIso: number;
  /** Dates only valid as MM/DD/YYYY (e.g. 12/31/2024). */
  dateUs: number;
  /** Values that look like numbers ("10", "-3,5"). */
  numeric: number;
}

export const EMPTY_STATS: ColumnStats = {
  edgeWhitespace: 0,
  multipleSpaces: 0,
  allUpper: 0,
  allLower: 0,
  mixedCase: 0,
  validEmail: 0,
  validCpf: 0,
  validCnpj: 0,
  validPhone: 0,
  dateBr: 0,
  dateIso: 0,
  dateUs: 0,
  numeric: 0,
};

const HAS_LETTER = /\p{L}/u;

/** Rows to inspect: an evenly spaced sample, so cost stays bounded on big files. */
export function sampleRows(dataset: Dataset): Dataset["rows"] {
  const total = dataset.rows.length;
  const limit = LIMITS.MAX_AI_STATS_ROWS;
  if (total <= limit) return dataset.rows;
  const step = total / limit;
  return Array.from({ length: limit }, (_, i) => dataset.rows[Math.floor(i * step)]);
}

function textOf(value: CellValue): string | null {
  if (isEmptyValue(value)) return null;
  return String(value);
}

/** Compute the aggregate stats of one column over the given rows. */
export function computeColumnStats(rows: Dataset["rows"], columnId: string): ColumnStats {
  const stats: ColumnStats = { ...EMPTY_STATS };

  for (const row of rows) {
    const text = textOf(row[columnId] ?? null);
    if (text === null) continue;
    const trimmed = text.trim();

    if (trimmed !== text) stats.edgeWhitespace += 1;
    if (/ {2,}/.test(trimmed)) stats.multipleSpaces += 1;

    if (HAS_LETTER.test(trimmed)) {
      if (trimmed === trimmed.toUpperCase()) stats.allUpper += 1;
      else if (trimmed === trimmed.toLowerCase()) stats.allLower += 1;
      else stats.mixedCase += 1;
    }

    if (isValidEmail(trimmed)) stats.validEmail += 1;
    if (isValidCpf(trimmed)) stats.validCpf += 1;
    if (isValidCnpj(trimmed)) stats.validCnpj += 1;
    if (isValidPhoneBr(trimmed)) stats.validPhone += 1;

    const br = parseDate(trimmed, "DD/MM/YYYY") !== null;
    if (br) stats.dateBr += 1;
    else if (parseDate(trimmed, "MM/DD/YYYY") !== null) stats.dateUs += 1;
    if (parseDate(trimmed, "YYYY-MM-DD") !== null) stats.dateIso += 1;

    if (isNumberText(trimmed)) stats.numeric += 1;
  }

  return stats;
}

/** Number of fully empty rows and of repeated rows (all columns equal). */
export function computeRowStats(rows: Dataset["rows"], columnIds: string[]): {
  emptyRows: number;
  duplicateRows: number;
} {
  let emptyRows = 0;
  let duplicateRows = 0;
  const seen = new Set<string>();

  for (const row of rows) {
    const cells = columnIds.map((id) => row[id] ?? null);
    if (cells.every((cell) => isEmptyValue(cell))) {
      emptyRows += 1;
      continue;
    }
    const key = cells.map((cell) => String(cell ?? "").trim()).join("\u0000");
    if (seen.has(key)) duplicateRows += 1;
    else seen.add(key);
  }

  return { emptyRows, duplicateRows };
}
