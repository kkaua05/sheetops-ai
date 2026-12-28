/**
 * Financial reconciliation.
 *
 * Matches rows between two datasets by key columns and compares monetary
 * value columns using exact integer-cent arithmetic. Never uses floating-point
 * equality for money.
 */

import type { Dataset, DataRow } from "@/types/dataset";
import type { ReconciliationResult } from "@/types/results";
import { LIMITS } from "@/config/limits";
import { cellToKey, normalizeForCompare } from "@/lib/utils";
import { toCents } from "./money";

export interface ReconcileOptions {
  keyColumns: string[];
  valueColumnA?: string;
  valueColumnB?: string;
  toleranceCents?: number;
}

/** Resolve a column reference (id or header name) to a column id. */
function resolveColumnId(dataset: Dataset, columnRef: string): string {
  if (dataset.columns.some((column) => column.id === columnRef)) return columnRef;
  return dataset.columns.find(
    (column) => column.name.trim().toLowerCase() === columnRef.trim().toLowerCase(),
  )?.id ?? columnRef;
}

/** True when every part of a composite key (as built by `buildKey`) is empty. */
function isBlankKey(key: string): boolean {
  return key.replace(/\u0000/g, "") === "";
}

function buildKey(dataset: Dataset, row: DataRow, keyColumns: string[]): string {
  return keyColumns
    // Trimmed: files exported from different systems often differ only by
    // stray spaces around the key, which must not split a match.
    .map((columnId) => cellToKey(row[resolveColumnId(dataset, columnId)]).trim())
    .join("\u0000");
}

/**
 * Extract a monetary value as integer cents, or `null` when the value is not
 * monetary. The reconciliation result stores values in cents (integers) so
 * that money is never represented as a float.
 */
function extractCents(dataset: Dataset, row: DataRow, columnId?: string): number | null {
  if (!columnId) return null;
  return toCents(row[resolveColumnId(dataset, columnId)]);
}

/**
 * Reconcile two datasets by key columns and monetary value columns.
 */
export function reconcileDatasets(
  datasetA: Dataset,
  datasetB: Dataset,
  options: ReconcileOptions,
): ReconciliationResult {
  const { keyColumns, valueColumnA, valueColumnB, toleranceCents = 0 } = options;

  const indexA = new Map<string, DataRow[]>();
  const indexB = new Map<string, DataRow[]>();

  // A row whose key is entirely empty is never paired (two unrelated rows that
  // both lack a key are not the same record): it only exists in its own file.
  const unkeyedA: DataRow[] = [];
  const unkeyedB: DataRow[] = [];

  for (const row of datasetA.rows) {
    const key = buildKey(datasetA, row, keyColumns);
    if (isBlankKey(key)) {
      unkeyedA.push(row);
      continue;
    }
    const bucket = indexA.get(key) ?? [];
    bucket.push(row);
    indexA.set(key, bucket);
  }
  for (const row of datasetB.rows) {
    const key = buildKey(datasetB, row, keyColumns);
    if (isBlankKey(key)) {
      unkeyedB.push(row);
      continue;
    }
    const bucket = indexB.get(key) ?? [];
    bucket.push(row);
    indexB.set(key, bucket);
  }

  let matched = 0;
  let onlyInA = 0;
  let onlyInB = 0;
  let withinTolerance = 0;
  let outsideTolerance = 0;
  let ambiguous = 0;
  let totalDifferenceCents = 0;
  const rows: ReconciliationResult["rows"] = [];
  // Counters stay exact; only the detail list is capped to bound memory.
  const record = (row: ReconciliationResult["rows"][number]) => {
    if (rows.length < LIMITS.MAX_RECORDED_DIFFERENCES) rows.push(row);
  };

  const allKeys = new Set([...indexA.keys(), ...indexB.keys()]);

  for (const row of unkeyedA) {
    onlyInA += 1;
    record({ key: "", status: "only_in_a", valueA: extractCents(datasetA, row, valueColumnA) ?? undefined });
  }
  for (const row of unkeyedB) {
    onlyInB += 1;
    record({ key: "", status: "only_in_b", valueB: extractCents(datasetB, row, valueColumnB) ?? undefined });
  }

  for (const key of allKeys) {
    const rowsA = indexA.get(key) ?? [];
    const rowsB = indexB.get(key) ?? [];

    if (rowsA.length === 0) {
      onlyInB += rowsB.length;
      for (const row of rowsB) {
        record({ key, status: "only_in_b", valueB: extractCents(datasetB, row, valueColumnB) ?? undefined });
      }
      continue;
    }
    if (rowsB.length === 0) {
      onlyInA += rowsA.length;
      for (const row of rowsA) {
        record({ key, status: "only_in_a", valueA: extractCents(datasetA, row, valueColumnA) ?? undefined });
      }
      continue;
    }

    // The key exists in both files but is repeated in at least one: there is no
    // way to know which row pairs with which. Reporting those rows as "only in A"
    // or "only in B" would be false (they exist on both sides), so the key gets
    // its own status and counter, once per key.
    if (rowsA.length > 1 || rowsB.length > 1) {
      ambiguous += 1;
      record({ key, status: "ambiguous", countA: rowsA.length, countB: rowsB.length });
      continue;
    }

    const a = rowsA[0];
    const b = rowsB[0];
    const centsA = extractCents(datasetA, a, valueColumnA);
    const centsB = extractCents(datasetB, b, valueColumnB);

    if (centsA === null || centsB === null) {
      // Non-monetary values: treat as matched if equal, else difference.
      const rawA = valueColumnA ? a[resolveColumnId(datasetA, valueColumnA)] : null;
      const rawB = valueColumnB ? b[resolveColumnId(datasetB, valueColumnB)] : null;
      if (normalizeForCompare(rawA) === normalizeForCompare(rawB)) {
        matched += 1;
        record({ key, status: "matched" });
      } else {
        outsideTolerance += 1;
        record({ key, status: "difference" });
      }
      continue;
    }

    const diff = centsA - centsB;
    const absoluteDiff = Math.abs(diff);
    totalDifferenceCents += absoluteDiff;

    if (absoluteDiff <= toleranceCents) {
      withinTolerance += 1;
      matched += 1;
      record({
        key,
        status: "matched",
        valueA: centsA,
        valueB: centsB,
        differenceCents: diff,
      });
    } else {
      outsideTolerance += 1;
      record({
        key,
        status: "difference",
        valueA: centsA,
        valueB: centsB,
        differenceCents: diff,
      });
    }
  }

  return {
    matched,
    onlyInA,
    onlyInB,
    withinTolerance,
    outsideTolerance,
    ambiguous,
    totalDifferenceCents,
    rows,
  };
}