/**
 * Deterministic dataset comparison.
 *
 * Compares two datasets by a set of key columns, classifying each row as
 * added, removed, modified, or unchanged. Optional normalization (trim,
 * case-insensitivity, document/phone normalization) is applied only when
 * explicitly requested, and each flag only affects what it names.
 *
 * Counters (`onlyInA`, `onlyInB`, `changed`, `identical`) are always exact and
 * count ROWS. When the same key appears several times, rows are paired by
 * position; unpaired extras are reported as present in only one file.
 *
 * A row whose key is entirely empty is never paired (two unrelated rows that
 * both lack a key are not "the same record"): it counts as present in only
 * its own file, like in the join.
 */

import type { CellValue, Dataset, DataRow } from "@/types/dataset";
import type { CompareDatasetsOperation } from "@/types/operations";
import type { ComparisonResult } from "@/types/results";
import { LIMITS } from "@/config/limits";
import { cellToKey, isEmptyValue } from "@/lib/utils";
import { normalizePhoneBr } from "@/lib/validation/phone";

export type Normalize = CompareDatasetsOperation["normalize"];

export interface CompareOptions {
  keyColumns: string[];
  normalize?: Normalize;
}

const columnNameKey = (name: string): string => name.trim().toLowerCase();

/** Resolve a key column reference (id or header name) to a column id. */
export function resolveColumnId(dataset: Dataset, reference: string): string {
  if (dataset.columns.some((column) => column.id === reference)) return reference;
  return (
    dataset.columns.find(
      (column) => columnNameKey(column.name) === columnNameKey(reference),
    )?.id ?? reference
  );
}

/** Normalize a single key fragment according to the requested flags. */
export function normalizeKeyText(raw: string, normalize?: Normalize): string {
  let text = raw;
  if (normalize?.trim) text = text.trim();
  if (normalize?.caseInsensitive) text = text.toLowerCase();
  if (normalize?.normalizeDocuments) {
    // Strip CPF/CNPJ punctuation by length, regardless of check digits, so
    // "123.456.789-09" and "12345678909" (or CNPJs) land on the same key.
    const digits = text.replace(/\D/g, "");
    if (digits.length === 11 || digits.length === 14) text = digits;
  }
  if (normalize?.normalizePhone) text = normalizePhoneBr(text);
  return text;
}

interface RowIndex {
  /** Rows grouped by normalized key. */
  index: Map<string, DataRow[]>;
  /** Rows whose key is entirely empty: they can never be paired. */
  unkeyed: DataRow[];
}

function indexRows(
  dataset: Dataset,
  keyColumns: string[],
  normalize?: Normalize,
): RowIndex {
  const keyIds = keyColumns.map((reference) => resolveColumnId(dataset, reference));
  const index = new Map<string, DataRow[]>();
  const unkeyed: DataRow[] = [];
  for (const row of dataset.rows) {
    if (keyIds.every((id) => isEmptyValue(row[id]))) {
      unkeyed.push(row);
      continue;
    }
    const key = keyIds
      .map((id) => normalizeKeyText(cellToKey(row[id]), normalize))
      .join("\u0000");
    const bucket = index.get(key);
    if (bucket) bucket.push(row);
    else index.set(key, [row]);
  }
  return { index, unkeyed };
}

/** Compare two cell values; each normalization flag acts independently. */
function valuesEqual(a: unknown, b: unknown, normalize?: Normalize): boolean {
  let left = cellToKey(a);
  let right = cellToKey(b);
  if (normalize?.trim) {
    left = left.trim();
    right = right.trim();
  }
  if (normalize?.caseInsensitive) {
    left = left.toLowerCase();
    right = right.toLowerCase();
  }
  return left === right;
}

/**
 * Compare two datasets by key columns.
 */
export function compareDatasets(
  datasetA: Dataset,
  datasetB: Dataset,
  options: CompareOptions,
): ComparisonResult {
  const { keyColumns, normalize } = options;

  const { index: indexA, unkeyed: unkeyedA } = indexRows(datasetA, keyColumns, normalize);
  const { index: indexB, unkeyed: unkeyedB } = indexRows(datasetB, keyColumns, normalize);

  // Rows are GROUPED by the normalized key, but REPORTED with the key as it is
  // written in the data ("Ana", not "ana"): that is what people recognize.
  const keyIdsA = keyColumns.map((reference) => resolveColumnId(datasetA, reference));
  const keyIdsB = keyColumns.map((reference) => resolveColumnId(datasetB, reference));
  const shownKey = (keyIds: string[], row: DataRow): string =>
    keyIds.map((id) => cellToKey(row[id]).trim()).join(String.fromCharCode(0));

  // Columns are matched across files by header name (case/space-insensitive),
  // resolved once instead of once per compared row.
  const idsByNameA = new Map(datasetA.columns.map((c) => [columnNameKey(c.name), c.id]));
  const idsByNameB = new Map(datasetB.columns.map((c) => [columnNameKey(c.name), c.id]));
  // Key columns matched by definition (possibly through normalization, e.g.
  // "529.982.247-25" vs "52998224725"), so they are not compared as values:
  // their raw text may legitimately differ.
  const keyNames = new Set<string>();
  for (const reference of keyColumns) {
    for (const dataset of [datasetA, datasetB]) {
      const id = resolveColumnId(dataset, reference);
      const name = dataset.columns.find((column) => column.id === id)?.name;
      if (name !== undefined) keyNames.add(columnNameKey(name));
    }
  }

  // Display name of each column: as written in A, else as written in B.
  const displayNames = new Map<string, string>();
  for (const column of [...datasetB.columns, ...datasetA.columns]) {
    displayNames.set(columnNameKey(column.name), column.name);
  }

  const allNames = new Set([...idsByNameA.keys(), ...idsByNameB.keys()]);
  const columnPairs = [...allNames]
    .filter((name) => !keyNames.has(name))
    .map((name) => ({
      display: displayNames.get(name) ?? name,
      idA: idsByNameA.get(name),
      idB: idsByNameB.get(name),
    }));

  let onlyInA = 0;
  let onlyInB = 0;
  let changed = 0;
  let identical = 0;
  // Keyed by column names that come from the file: no prototype, so a column
  // called "__proto__" or "constructor" is counted like any other.
  const changedByColumn: Record<string, number> = Object.create(null);
  const differences: ComparisonResult["differences"] = [];

  const record = (difference: ComparisonResult["differences"][number]) => {
    if (differences.length < LIMITS.MAX_RECORDED_DIFFERENCES) differences.push(difference);
  };

  /** Every field that differs between two paired rows. */
  const diffRows = (a: DataRow, b: DataRow) => {
    const fields: Array<{ column: string; a: CellValue; b: CellValue }> = [];
    for (const { display, idA, idB } of columnPairs) {
      const left = idA ? (a[idA] ?? null) : null;
      const right = idB ? (b[idB] ?? null) : null;
      if (!valuesEqual(left, right, normalize)) fields.push({ column: display, a: left, b: right });
    }
    return fields;
  };

  const allKeys = new Set([...indexA.keys(), ...indexB.keys()]);

  for (const key of allKeys) {
    const rowsA = indexA.get(key) ?? [];
    const rowsB = indexB.get(key) ?? [];
    const paired = Math.min(rowsA.length, rowsB.length);

    for (let i = 0; i < paired; i++) {
      const fields = diffRows(rowsA[i], rowsB[i]);
      if (fields.length === 0) {
        identical += 1;
      } else {
        changed += 1;
        for (const field of fields) {
          changedByColumn[field.column] = (changedByColumn[field.column] ?? 0) + 1;
        }
        record({ key: shownKey(keyIdsA, rowsA[i]), status: "changed", a: rowsA[i], b: rowsB[i], fields });
      }
    }
    for (const row of rowsA.slice(paired)) {
      onlyInA += 1;
      record({ key: shownKey(keyIdsA, row), status: "only_in_a", a: row });
    }
    for (const row of rowsB.slice(paired)) {
      onlyInB += 1;
      record({ key: shownKey(keyIdsB, row), status: "only_in_b", b: row });
    }
  }

  for (const row of unkeyedA) {
    onlyInA += 1;
    record({ key: shownKey(keyIdsA, row), status: "only_in_a", a: row });
  }
  for (const row of unkeyedB) {
    onlyInB += 1;
    record({ key: shownKey(keyIdsB, row), status: "only_in_b", b: row });
  }

  return { onlyInA, onlyInB, changed, identical, changedByColumn, differences };
}
