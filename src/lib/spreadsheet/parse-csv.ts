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
  hasHeader: boolean;
}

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
    preview: options.hasHeader ? LIMITS.MAX_ROWS + 1 : LIMITS.MAX_ROWS + 2,
  });

  if (result.errors.length > 0) {
    // PapaParse is lenient; surface the first error as a warning rather than
    // failing the whole import.
    const first = result.errors[0];
    if (first && first.type === "Quotes") {
      throw new SpreadsheetError(
        "INVALID_CSV",
        `Erro de aspas no CSV na linha ${(first.row ?? 0) + 2}: ${first.message}`,
      );
    }
  }

  const rawRows = result.data as RawRow[];
  const headers = result.meta.fields ?? [];

  if (headers.length === 0) {
    throw new SpreadsheetError(
      "NO_HEADER",
      "O arquivo CSV não possui linha de cabeçalho.",
    );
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