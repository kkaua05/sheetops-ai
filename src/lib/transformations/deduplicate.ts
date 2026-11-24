/**
 * Duplicate row removal.
 *
 * Removes rows that share the same key-column values, keeping either the
 * first or last occurrence per the configured strategy.
 *
 * Rows whose key columns are ALL empty are never treated as duplicates of each
 * other: an empty key means "unknown", not "same", so those rows are always
 * kept (otherwise every record without a CPF, for example, would be collapsed
 * into a single row).
 */

import type { Dataset } from "@/types/dataset";
import type { RemoveDuplicatesOperation } from "@/types/operations";
import type { CellChange } from "@/types/results";
import { cellToKey, isEmptyValue } from "@/lib/utils";

type Row = Dataset["rows"][number];

/**
 * Apply duplicate removal to a dataset.
 */
export function applyDeduplicate(
  dataset: Dataset,
  operation: RemoveDuplicatesOperation,
): { dataset: Dataset; changes: CellChange[] } {
  const keyIds = operation.keyColumns.map((c) => c.columnId);

  const buildKey = (row: Row): string =>
    keyIds.map((id) => cellToKey(row[id]).trim()).join("\u0000");

  const hasBlankKey = (row: Row): boolean =>
    keyIds.every((id) => isEmptyValue(row[id]));

  const seen = new Set<string>();
  const kept: Row[] = [];

  // KEEP_LAST scans backwards so the last occurrence wins, then restores order.
  const keepLast = operation.strategy === "KEEP_LAST";
  const total = dataset.rows.length;

  for (let step = 0; step < total; step++) {
    const row = dataset.rows[keepLast ? total - 1 - step : step];
    if (hasBlankKey(row)) {
      kept.push(row);
      continue;
    }
    const key = buildKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    kept.push(row);
  }

  if (keepLast) kept.reverse();

  return { dataset: { ...dataset, rows: kept }, changes: [] };
}
