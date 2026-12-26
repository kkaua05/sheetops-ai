/**
 * Column type inference for the data profiler.
 *
 * Inference is deterministic and conservative: a column is only assigned a
 * semantic type when a sufficient fraction of its non-empty values match.
 */

import type { CellValue, InferredType } from "@/types/dataset";
import { isValidEmail } from "@/lib/validation/email";
import { isValidCpf } from "@/lib/validation/cpf";
import { isValidCnpj } from "@/lib/validation/cnpj";
import { isValidPhoneBr } from "@/lib/validation/phone";
import { isValidDate } from "@/lib/validation/dates";
import { restoreNumericDocument } from "@/lib/validation/document";
import { isNumberText } from "@/lib/validation/number";

/** Minimum fraction of non-empty values that must match to infer a type. */
const MATCH_THRESHOLD = 0.8;

/** Minimum number of non-empty values required to infer a type. */
const MIN_SAMPLE = 3;

const BOOLEAN_VALUES = new Set(["true", "false", "sim", "não", "nao", "yes", "no", "0", "1"]);

function isNumeric(value: string): boolean {
  return isNumberText(value);
}

function isBoolean(value: string): boolean {
  return BOOLEAN_VALUES.has(value.trim().toLowerCase());
}

function isDocument(value: string): boolean {
  return isValidCpf(value) || isValidCnpj(value);
}

/**
 * Whether at least `need` of the `items` pass `test`.
 *
 * It stops as soon as the answer is known, in either direction: once `need`
 * items matched, or once so many failed that `need` can no longer be reached.
 * A text column is rejected by each format after ~20% of its values instead of
 * after all of them, which is what keeps 50,000 rows cheap to profile. The
 * result is exactly the one a full count would give.
 */
function reaches<T>(items: readonly T[], need: number, test: (item: T) => boolean): boolean {
  const allowedMisses = items.length - need;
  let hits = 0;
  let misses = 0;
  for (const item of items) {
    if (test(item)) {
      hits += 1;
      if (hits >= need) return true;
    } else {
      misses += 1;
      if (misses > allowedMisses) return false;
    }
  }
  return hits >= need;
}

/** Smallest match count whose share of `total` reaches the threshold. */
function matchesNeeded(total: number): number {
  let need = Math.ceil(total * MATCH_THRESHOLD);
  // Same float comparison the ratio form (`count / total >= threshold`) makes.
  while (need / total < MATCH_THRESHOLD) need += 1;
  while (need > 0 && (need - 1) / total >= MATCH_THRESHOLD) need -= 1;
  return need;
}

/**
 * Infer the semantic type of a column from its non-empty values.
 */
export function inferColumnType(values: CellValue[]): InferredType {
  const nonEmpty = values.filter(
    (v): v is string | number | boolean => v !== null && v !== undefined,
  );

  if (nonEmpty.length < MIN_SAMPLE) return "unknown";

  const need = matchesNeeded(nonEmpty.length);
  const text = (value: string | number | boolean): string => String(value);

  // Numeric cells may have lost the leading zero of a CPF/CNPJ.
  if (reaches(nonEmpty, need, (v) => isDocument(text(v)) || restoreNumericDocument(v) !== null)) return "document";
  if (reaches(nonEmpty, need, (v) => isValidEmail(text(v)))) return "email";
  if (reaches(nonEmpty, need, (v) => isValidPhoneBr(text(v)))) return "phone";
  if (
    reaches(nonEmpty, need, (v) => {
      const s = text(v);
      return isValidDate(s, "DD/MM/YYYY") || isValidDate(s, "YYYY-MM-DD");
    })
  ) {
    return "date";
  }
  if (reaches(nonEmpty, need, (v) => isBoolean(text(v)))) return "boolean";
  if (reaches(nonEmpty, need, (v) => isNumeric(text(v)))) return "number";

  return "string";
}
