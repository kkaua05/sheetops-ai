/**
 * CSV parsing using PapaParse.
 *
 * This module is client-only and must be dynamically imported where used so
 * that it is never bundled into the server bundle.
 */

import Papa from "papaparse";
import type { Dataset } from "@/types/dataset";
import { LIMITS } from "@/config/limits";
import { normalizeDataset, safeHeaderName, type RawRow } from "./normalize-dataset";
import { SpreadsheetError } from "./errors";

export interface CsvParseOptions {
  fileName: string;
  fileSizeBytes: number;
  /** Explicit delimiter; when omitted, PapaParse auto-detects. */
  delimiter?: string;
  /**
   * Whether the first line holds the column names. When false, every line is
   * data and the columns are named "Coluna 1", "Coluna 2", ...
   */
  hasHeader: boolean;
}

/** Name given to a column that has no header of its own. */
export const genericColumnName = (index: number): string => `Coluna ${index + 1}`;

/**
 * Parse CSV text into a normalized Dataset.
 *
 * PapaParse handles quoted fields, embedded commas, embedded newlines and
 * UTF-8 (including BOM) transparently.
 */
export function parseCsv(text: string, options: CsvParseOptions): Dataset {
  const result = Papa.parse<Record<string, unknown>>(text, {
    header: options.hasHeader,
    skipEmptyLines: "greedy",
    delimiter: options.delimiter,
    transformHeader: (header) => safeHeaderName(header.trim()),
    // Stop reading once the row limit is clearly exceeded (one extra row is
    // enough for normalizeDataset to report it): no need to parse the rest.
    // (`preview` counts data rows only when a header line is present.)
    preview: options.hasHeader ? LIMITS.MAX_ROWS + 1 : LIMITS.MAX_ROWS + 2,
  });

  if (result.errors.length > 0) {
    // PapaParse is lenient; surface the first error as a warning rather than
    // failing the whole import.
    const first = result.errors[0];
    if (first && first.type === "Quotes") {
      // `row` is the data row index; with a header line the file line is one more.
      const line = (first.row ?? 0) + (options.hasHeader ? 2 : 1);
      throw new SpreadsheetError("INVALID_CSV", `Erro de aspas no CSV na linha ${line}: ${first.message}`);
    }
  }

  let rawRows: RawRow[];
  let headers: string[];

  if (options.hasHeader) {
    rawRows = result.data as RawRow[];
    headers = result.meta.fields ?? [];
  } else {
    // Without a header line PapaParse returns plain arrays: name the columns
    // after the widest line and key every row by those names.
    const lines = result.data as unknown as unknown[][];
    let width = 0;
    for (const line of lines) width = Math.max(width, line.length);
    if (width > LIMITS.MAX_COLUMNS) {
      throw new SpreadsheetError(
        "TOO_MANY_COLUMNS",
        `O arquivo excede o limite de ${LIMITS.MAX_COLUMNS} colunas.`,
      );
    }
    headers = Array.from({ length: width }, (_, index) => genericColumnName(index));
    rawRows = lines.map((line) => {
      const raw: RawRow = Object.create(null) as RawRow;
      headers.forEach((header, index) => {
        raw[header] = line[index] ?? null;
      });
      return raw;
    });
  }

  if (headers.length === 0) {
    throw options.hasHeader
      ? new SpreadsheetError("NO_HEADER", "O arquivo CSV não possui linha de cabeçalho.")
      : new SpreadsheetError("EMPTY_FILE", "O arquivo não contém linhas de dados.");
  }

  return normalizeDataset(rawRows, headers, {
    fileName: options.fileName,
    fileSizeBytes: options.fileSizeBytes,
    sourceType: "csv",
    hasHeader: options.hasHeader,
  });
}

/**
 * Decode raw CSV bytes into text.
 *
 * UTF-8 is tried first in strict mode. Brazilian spreadsheets are very often
 * exported as Windows-1252 (Excel's "CSV" default), which is not valid UTF-8;
 * reading those bytes as UTF-8 would turn every accent into "�". On a strict
 * UTF-8 failure the bytes are decoded as Windows-1252 instead. A UTF-8 BOM is
 * stripped.
 */
export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

/**
 * Detect the most likely delimiter from a CSV sample.
 * Returns "," or ";" based on which appears more frequently outside quotes.
 */
export function detectDelimiter(sample: string): string {
  const comma = (sample.match(/,/g) ?? []).length;
  const semicolon = (sample.match(/;/g) ?? []).length;
  return semicolon > comma ? ";" : ",";
}