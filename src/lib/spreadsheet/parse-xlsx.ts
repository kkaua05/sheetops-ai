/**
 * XLSX parsing using ExcelJS.
 *
 * This module is client-only and must be dynamically imported where used so
 * that it is never bundled into the server bundle.
 */

import ExcelJS from "exceljs";
import type { Dataset } from "@/types/dataset";
import { LIMITS } from "@/config/limits";
import { normalizeDataset, safeHeaderName, type RawRow } from "./normalize-dataset";
import { assertSafeXlsxArchive } from "./zip-guard";
import { SpreadsheetError } from "./errors";

export interface XlsxParseOptions {
  fileName: string;
  fileSizeBytes: number;
  /** Zero-based sheet index to parse (defaults to the first non-empty sheet). */
  sheetIndex?: number;
  /**
   * Whether the first non-empty row holds the column names (default true).
   * When false, every row is data and the columns are named "Coluna 1", ...
   */
  hasHeader?: boolean;
}

const pad = (value: number, size = 2): string => String(value).padStart(size, "0");

/**
 * Render an Excel date as `YYYY-MM-DD` (or `YYYY-MM-DD HH:mm:ss` when it has a
 * time of day). ExcelJS yields dates as UTC instants of the serial value, so
 * UTC getters give back exactly what the user sees in Excel. A bare date keeps
 * the normalizers and the profiler working: an ISO timestamp with `T…Z` would
 * match none of the supported date formats.
 */
function formatExcelDate(date: Date): string | null {
  if (Number.isNaN(date.getTime())) return null;
  const day = `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = date.getUTCSeconds();
  if (hours === 0 && minutes === 0 && seconds === 0) return day;
  return `${day} ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

/**
 * Reduce an ExcelJS cell value to a plain primitive.
 *
 * ExcelJS returns objects for formulas (`{ formula, result }`), rich text,
 * hyperlinks and errors. Passing those on would end up as "[object Object]",
 * so each is unwrapped to the value the user actually sees.
 */
function unwrapCellValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return formatExcelDate(value);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "object") {
    const cell = value as Record<string, unknown>;
    // Formula: use the cached result (error results have no usable value).
    if ("formula" in cell || "sharedFormula" in cell) return unwrapCellValue(cell.result);
    if (Array.isArray(cell.richText)) {
      return (cell.richText as Array<{ text?: unknown }>)
        .map((part) => (typeof part.text === "string" ? part.text : ""))
        .join("");
    }
    // Hyperlink: show the visible text, not the URL object.
    if ("text" in cell) return unwrapCellValue(cell.text);
    if ("error" in cell) return null;
  }
  return null;
}

const isBlank = (value: unknown): boolean =>
  value === null || (typeof value === "string" && value.trim().length === 0);

/** Make header names unique (case-insensitive) so no column overwrites another. */
function uniqueHeaders(rawHeaders: string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map(safeHeaderName).map((header) => {
    const key = header.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    return count === 1 ? header : `${header} (${count})`;
  });
}

/**
 * Parse an XLSX ArrayBuffer into a normalized Dataset.
 *
 * Only one worksheet is read: the requested one, or else the first visible
 * sheet that has data. The first non-empty row is the header row; trailing
 * empty columns (formatting only) are discarded.
 */
export async function parseXlsx(
  buffer: ArrayBuffer,
  options: XlsxParseOptions,
): Promise<Dataset> {
  // Before anything is inflated: a tiny archive can hold gigabytes.
  assertSafeXlsxArchive(buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new SpreadsheetError(
      "INVALID_XLSX",
      "Não foi possível ler o arquivo XLSX. Ele pode estar corrompido ou protegido por senha.",
    );
  }

  const worksheet =
    (options.sheetIndex !== undefined ? workbook.worksheets[options.sheetIndex] : undefined) ??
    workbook.worksheets.find((sheet) => sheet.state !== "hidden" && sheet.actualRowCount > 0) ??
    workbook.worksheets[0];

  if (!worksheet) {
    throw new SpreadsheetError(
      "EMPTY_FILE",
      "O arquivo XLSX não contém nenhuma planilha.",
    );
  }

  if (worksheet.actualRowCount > LIMITS.MAX_ROWS + 1) {
    throw new SpreadsheetError(
      "TOO_MANY_ROWS",
      `O arquivo excede o limite de ${LIMITS.MAX_ROWS.toLocaleString("pt-BR")} linhas.`,
    );
  }

  // Pass 1: read every non-empty row into an array of primitives.
  //
  // `row.values` is a sparse, 1-based array whose length is the position of the
  // LAST cell. A hostile (or just sloppy) sheet can put one cell in column XFD
  // (16,384) of every row: walking the index range would then allocate 16k
  // entries per row (gigabytes over 50k rows) before any column limit applied.
  // `forEach` only visits the cells that exist, and the column limit is checked
  // per cell, before anything is allocated for the row.
  const grid: Array<Array<string | number | boolean | null>> = [];
  let lastColumn = 0;

  worksheet.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as unknown[];
    const present: Array<string | number | boolean | null> = [];
    let rowLast = 0;
    values.forEach((raw, column) => {
      const cell = unwrapCellValue(raw);
      if (isBlank(cell)) return;
      if (column > LIMITS.MAX_COLUMNS) {
        throw new SpreadsheetError(
          "TOO_MANY_COLUMNS",
          `O arquivo excede o limite de ${LIMITS.MAX_COLUMNS} colunas.`,
        );
      }
      present[column - 1] = cell;
      if (column > rowLast) rowLast = column;
    });
    if (rowLast === 0) return;
    lastColumn = Math.max(lastColumn, rowLast);
    // Densify (at most MAX_COLUMNS entries): gaps become empty cells.
    grid.push(Array.from({ length: rowLast }, (_, index) => present[index] ?? null));
  });

  if (grid.length === 0) {
    throw new SpreadsheetError(
      "NO_HEADER",
      "O arquivo XLSX não possui linha de cabeçalho.",
    );
  }

  // Pass 2: header row + data rows, limited to the columns actually used.
  const hasHeader = options.hasHeader ?? true;
  const headerRow = hasHeader ? grid[0] : [];
  const dataRows = hasHeader ? grid.slice(1) : grid;
  const headers = uniqueHeaders(
    Array.from({ length: lastColumn }, (_, index) => {
      const cell = headerRow[index];
      const text = cell === null || cell === undefined ? "" : String(cell).trim();
      return text.length > 0 ? text : `Coluna ${index + 1}`;
    }),
  );

  const rawRows: RawRow[] = dataRows.map((cells) => {
    const raw: RawRow = Object.create(null) as RawRow;
    headers.forEach((header, index) => {
      raw[header] = cells[index] ?? null;
    });
    return raw;
  });

  return normalizeDataset(rawRows, headers, {
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    sourceType: "xlsx",
    sheetName: worksheet.name,
    hasHeader,
  });
}
