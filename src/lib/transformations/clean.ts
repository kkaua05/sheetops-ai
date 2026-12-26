/**
 * Single-column cleaning operations.
 *
 * Handles the deterministic, column-scoped operations: trim, multiple-space
 * collapse, case normalization, document normalization, email/CPF/CNPJ
 * validation, rename, drop-empty-rows, filter, sort, and split.
 */

import type { CellValue, Dataset, DataRow } from "@/types/dataset";
import type {
  Operation,
  TrimWhitespaceOperation,
  NormalizeMultipleSpacesOperation,
  NormalizeCaseOperation,
  NormalizeDocumentOperation,
  ValidateEmailOperation,
  ValidateCpfOperation,
  ValidateCnpjOperation,
  RenameColumnOperation,
  FilterRowsOperation,
  SortRowsOperation,
  SplitByValueOperation,
} from "@/types/operations";
import type { CellChange } from "@/types/results";
import { isEmptyValue, cellToKey, toText } from "@/lib/utils";
import { normalizeCpf } from "@/lib/validation/cpf";
import { normalizeCnpj } from "@/lib/validation/cnpj";
import { isValidEmail } from "@/lib/validation/email";
import { parseDate, splitTime } from "@/lib/validation/dates";
import { assertRenamedColumnsAreUnique } from "./unique-names";
import { restoreNumericDocument } from "@/lib/validation/document";
import { parseNumber } from "@/lib/validation/number";

/** Build a new dataset with the same identity but new rows/columns. */
function withRows(dataset: Dataset, rows: DataRow[]): Dataset {
  return { ...dataset, rows };
}

function withColumns(dataset: Dataset, columns: Dataset["columns"]): Dataset {
  return { ...dataset, columns };
}

function applyTrim(dataset: Dataset, op: TrimWhitespaceOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed !== value) {
          next[col.columnId] = trimmed;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after: trimmed,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyMultipleSpaces(dataset: Dataset, op: NormalizeMultipleSpacesOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string") {
        const collapsed = value.replace(/\s+/g, " ").trim();
        if (collapsed !== value) {
          next[col.columnId] = collapsed;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after: collapsed,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

/**
 * Title-case a string with full Unicode awareness. `\w` is ASCII-only, so a
 * naive `\w\S*` regex turns "ÁLVARO" into "ÁLvaro" and "érica" into "éRica".
 */
function toTitleCase(value: string): string {
  return value
    .toLowerCase()
    .replace(
      /(^|[^\p{L}\p{N}'’])(\p{L}[\p{L}\p{M}]*)/gu,
      (_match, boundary: string, word: string, offset: number) => {
        // Portuguese name particles stay lower case ("Maria da Silva"), except
        // when they open the text.
        if (offset > 0 && LOWERCASE_PARTICLES.has(word)) return boundary + word;
        return boundary + word[0].toUpperCase() + word.slice(1);
      },
    );
}

/** Connectors that are not capitalized inside a Brazilian name. */
const LOWERCASE_PARTICLES: ReadonlySet<string> = new Set(["da", "das", "de", "do", "dos", "e"]);

function applyCase(dataset: Dataset, op: NormalizeCaseOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string") {
        let normalized: string;
        if (op.mode === "UPPER") normalized = value.toUpperCase();
        else if (op.mode === "LOWER") normalized = value.toLowerCase();
        else normalized = toTitleCase(value);
        if (normalized !== value) {
          next[col.columnId] = normalized;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after: normalized,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyDocument(dataset: Dataset, op: NormalizeDocumentOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      // Documents are often stored as numbers in spreadsheets, which drops
      // leading zeros (a CPF starting with 0 becomes 10 digits): restore them.
      const text = restoreNumericDocument(value) ?? toText(value);
      if (text === null) continue;
      const digits = text.replace(/\D/g, "");
      let normalized: string | null = null;
      if (digits.length === 11) normalized = normalizeCpf(text);
      else if (digits.length === 14) normalized = normalizeCnpj(text);
      if (normalized !== null && normalized !== value) {
        next[col.columnId] = normalized;
        changes.push({
          rowIndex,
          columnId: col.columnId,
          columnName: col.columnName,
          before: value,
          after: normalized,
        });
        changed = true;
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyValidateEmail(dataset: Dataset, op: ValidateEmailOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string" && !isEmptyValue(value)) {
        const valid = isValidEmail(value);
        const after = valid ? value : null;
        if (after !== value) {
          next[col.columnId] = after;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyValidateCpf(dataset: Dataset, op: ValidateCpfOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string" && !isEmptyValue(value)) {
        const normalized = normalizeCpf(value);
        const after = normalized === value ? value : normalized;
        if (after !== value) {
          next[col.columnId] = after;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyValidateCnpj(dataset: Dataset, op: ValidateCnpjOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    let changed = false;
    const next = { ...row };
    for (const col of op.columns) {
      const value = row[col.columnId];
      if (typeof value === "string" && !isEmptyValue(value)) {
        const normalized = normalizeCnpj(value);
        const after = normalized === value ? value : normalized;
        if (after !== value) {
          next[col.columnId] = after;
          changes.push({
            rowIndex,
            columnId: col.columnId,
            columnName: col.columnName,
            before: value,
            after,
          });
          changed = true;
        }
      }
    }
    return changed ? next : row;
  });
  return { dataset: withRows(dataset, rows), changes };
}

function applyRenameColumn(dataset: Dataset, op: RenameColumnOperation) {
  const columns = dataset.columns.map((col) =>
    col.id === op.columnId ? { ...col, name: op.to } : col,
  );
  assertRenamedColumnsAreUnique(columns, new Set([op.columnId]));
  return { dataset: withColumns(dataset, columns), changes: [] };
}

function applyDropFullyEmptyRows(dataset: Dataset) {
  const rows = dataset.rows.filter((row) =>
    dataset.columns.some((col) => !isEmptyValue(row[col.id])),
  );
  return { dataset: withRows(dataset, rows), changes: [] };
}

function applyFilterRows(dataset: Dataset, op: FilterRowsOperation) {
  // Surrounding spaces are ignored on both sides: " 420MB" is the plan "420MB".
  const wanted = op.equals.trim();
  const rows = dataset.rows.filter((row) => cellToKey(row[op.columnId]).trim() === wanted);
  return { dataset: withRows(dataset, rows), changes: [] };
}

/** One collator for the whole sort: building it per comparison is ~100x slower. */
const SORT_COLLATOR = new Intl.Collator("pt-BR", { numeric: true });


/**
 * Sort key of a cell. Empty cells come first, then numbers and dates (compared
 * by value, so "-10" < "-5" < "2,5" < "10" and 31/01/2024 < 01/02/2024),
 * then text (natural pt-BR order).
 */
type SortKey = { rank: 0; } | { rank: 1; value: number } | { rank: 2; text: string };

function sortKeyOf(value: CellValue): SortKey {
  if (isEmptyValue(value)) return { rank: 0 };
  if (typeof value === "number") return { rank: 1, value };
  const text = cellToKey(value).trim();
  const number = parseNumber(text);
  if (number !== null) return { rank: 1, value: number };
  const date = parseDate(text, "DD/MM/YYYY") ?? parseDate(text, "YYYY-MM-DD");
  if (date) {
    // Day first, then time of day (seconds since midnight, always < 100000).
    const { time } = splitTime(text);
    const [hours = 0, minutes = 0, seconds = 0] = (time ?? "").split(":").map(Number);
    const day = date.year * 10_000 + date.month * 100 + date.day;
    return { rank: 1, value: day * 100_000 + hours * 3600 + minutes * 60 + seconds };
  }
  return { rank: 2, text };
}

function compareKeys(a: SortKey, b: SortKey): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  if (a.rank === 1 && b.rank === 1) return a.value - b.value;
  if (a.rank === 2 && b.rank === 2) return SORT_COLLATOR.compare(a.text, b.text);
  return 0;
}

function applySortRows(dataset: Dataset, op: SortRowsOperation) {
  const direction = op.direction === "ASC" ? 1 : -1;
  // Keys are computed once per row (decorate-sort-undecorate), not per comparison.
  const decorated = dataset.rows.map((row) => ({ row, key: sortKeyOf(row[op.columnId]) }));
  decorated.sort((x, y) => direction * compareKeys(x.key, y.key));
  return { dataset: withRows(dataset, decorated.map((entry) => entry.row)), changes: [] };
}

function applySplitByValue(dataset: Dataset, op: SplitByValueOperation) {
  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    const value = row[op.columnId];
    if (typeof value !== "string" || !value.includes(op.delimiter)) return row;
    const parts = value.split(op.delimiter).map((p) => p.trim());
    const after = parts.join(", ");
    changes.push({
      rowIndex,
      columnId: op.columnId,
      columnName: op.columnName,
      before: value,
      after,
    });
    return { ...row, [op.columnId]: after };
  });
  return { dataset: withRows(dataset, rows), changes };
}

/**
 * Dispatch a single-column cleaning operation.
 */
export function applyClean(
  dataset: Dataset,
  operation: Operation,
): { dataset: Dataset; changes: CellChange[] } {
  switch (operation.type) {
    case "TRIM_WHITESPACE":
      return applyTrim(dataset, operation);
    case "NORMALIZE_MULTIPLE_SPACES":
      return applyMultipleSpaces(dataset, operation);
    case "NORMALIZE_CASE":
      return applyCase(dataset, operation);
    case "NORMALIZE_DOCUMENT":
      return applyDocument(dataset, operation);
    case "VALIDATE_EMAIL":
      return applyValidateEmail(dataset, operation);
    case "VALIDATE_CPF":
      return applyValidateCpf(dataset, operation);
    case "VALIDATE_CNPJ":
      return applyValidateCnpj(dataset, operation);
    case "RENAME_COLUMN":
      return applyRenameColumn(dataset, operation);
    case "DROP_FULLY_EMPTY_ROWS":
      return applyDropFullyEmptyRows(dataset);
    case "FILTER_ROWS":
      return applyFilterRows(dataset, operation);
    case "SORT_ROWS":
      return applySortRows(dataset, operation);
    case "SPLIT_BY_VALUE":
      return applySplitByValue(dataset, operation);
    default:
      return { dataset, changes: [] };
  }
}