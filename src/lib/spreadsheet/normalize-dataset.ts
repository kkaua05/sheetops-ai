/**
 * Normalize raw parsed rows into the canonical Dataset representation.
 *
 * This module is the single point where raw cell values (from ExcelJS or
 * PapaParse) are converted into `CellValue` and where columns are assigned
 * stable ids. It also enforces the configured row/column limits.
 */

import { LIMITS } from "@/config/limits";
import type {
  CellValue,
  DataRow,
  Dataset,
  DatasetColumn,
  DatasetMetadata,
  SourceType,
} from "@/types/dataset";
import { generateId } from "@/lib/utils";
import { SpreadsheetError } from "./errors";

/** A raw row as produced by the parsers (values keyed by header or index). */
export type RawRow = Record<string, unknown>;

export interface NormalizeOptions {
  fileName: string;
  fileSizeBytes: number;
  sourceType: SourceType;
  sheetName?: string;
  hasHeader: boolean;
}

/** Coerce an arbitrary raw value into a `CellValue`. */
export function coerceCellValue(value: unknown): CellValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    // Keep the text exactly as written. Stripping spaces on import would hide
    // the very problems the cleaning tools exist to find (and make
    // TRIM_WHITESPACE a no-op on every imported file). Cells holding only
    // whitespace count as empty.
    return value.trim().length === 0 ? null : value;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "boolean") return value;
  // Dates and other objects are stringified deterministically.
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/**
 * Header names that are special on plain objects. A column called `__proto__`
 * would be silently swallowed (or worse, rewrite the row's prototype) when
 * rows are keyed by header, so those names get a visible suffix instead.
 */
const RESERVED_HEADERS = new Set(["__proto__", "constructor", "prototype"]);

export function safeHeaderName(header: string): string {
  return RESERVED_HEADERS.has(header.trim().toLowerCase()) ? `${header}_` : header;
}

/** Build a stable column id from a header name and index. */
export function buildColumnId(name: string, index: number): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
  return slug.length > 0 ? `col_${slug}_${index}` : `col_${index}`;
}

/**
 * Normalize raw rows into a Dataset, enforcing limits and deduplicating
 * column ids when headers collide.
 */
export function normalizeDataset(
  rawRows: RawRow[],
  headers: string[],
  options: NormalizeOptions,
): Dataset {
  if (rawRows.length > LIMITS.MAX_ROWS) {
    throw new SpreadsheetError(
      "TOO_MANY_ROWS",
      `O arquivo excede o limite de ${LIMITS.MAX_ROWS.toLocaleString("pt-BR")} linhas.`,
    );
  }
  if (headers.length > LIMITS.MAX_COLUMNS) {
    throw new SpreadsheetError(
      "TOO_MANY_COLUMNS",
      `O arquivo excede o limite de ${LIMITS.MAX_COLUMNS} colunas.`,
    );
  }
  if (rawRows.length === 0) {
    throw new SpreadsheetError(
      "EMPTY_FILE",
      "O arquivo não contém linhas de dados.",
    );
  }

  const usedIds = new Set<string>();
  const columns: DatasetColumn[] = headers.map((name, index) => {
    let id = buildColumnId(name.slice(0, LIMITS.MAX_COLUMN_NAME_LENGTH), index);
    // Guarantee uniqueness even when headers are duplicated.
    while (usedIds.has(id)) {
      id = `${id}_${index}`;
    }
    usedIds.add(id);
    return {
      id,
      // Very long headers are cut: they bound ids, schemas and the AI payload.
      name: name.length > 0 ? name.slice(0, LIMITS.MAX_COLUMN_NAME_LENGTH) : `Coluna ${index + 1}`,
      index,
      inferredType: "unknown",
    };
  });

  const rows: DataRow[] = rawRows.map((raw) => {
    const row: DataRow = {};
    for (const column of columns) {
      // Look up by the original header: the display name may have been
      // replaced (blank header) and would no longer match the raw key.
      const key = headers[column.index];
      const rawValue = Object.hasOwn(raw, key) ? raw[key] : raw[String(column.index)];
      row[column.id] = coerceCellValue(rawValue);
    }
    return row;
  });

  const metadata: DatasetMetadata = {
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    sourceType: options.sourceType,
    sheetName: options.sheetName,
    importedAt: new Date().toISOString(),
    hasHeader: options.hasHeader,
  };

  return {
    id: generateId("ds"),
    name: options.fileName,
    sourceType: options.sourceType,
    sheetName: options.sheetName,
    columns,
    rows,
    metadata,
  };
}

/** Create an empty dataset (used for edge cases and tests). */
export function createEmptyDataset(
  name: string,
  sourceType: SourceType,
): Dataset {
  return {
    id: generateId("ds"),
    name,
    sourceType,
    columns: [],
    rows: [],
    metadata: {
      fileName: name,
      fileSizeBytes: 0,
      sourceType,
      importedAt: new Date().toISOString(),
      hasHeader: true,
    },
  };
}