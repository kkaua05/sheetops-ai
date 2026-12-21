/**
 * Environment-independent file parsing.
 *
 * This is the one place that knows how to turn file bytes into a `Dataset`. It
 * runs inside the parsing Web Worker (so a large import never freezes the UI)
 * and, as a fallback, on the main thread. Failures come back as plain data
 * (`{ ok: false, error }`) because a `SpreadsheetError` instance does not
 * survive `postMessage`: the class and its prototype are lost on the way.
 *
 * Client-only: it dynamically imports ExcelJS/PapaParse.
 */

import type { Dataset } from "@/types/dataset";
import { SpreadsheetError, type SpreadsheetErrorCode } from "./errors";

export interface ParseRequest {
  buffer: ArrayBuffer;
  fileName: string;
  fileSizeBytes: number;
  kind: "csv" | "xlsx";
  /**
   * Whether the first row holds the column names (default true). When false
   * every row is data and the columns are named "Coluna 1", "Coluna 2", ...
   */
  hasHeader?: boolean;
}

export type ParseErrorCode = SpreadsheetErrorCode | "PARSING_ERROR";

export interface ParseFailure {
  code: ParseErrorCode;
  message: string;
}

export type ParseResponse =
  | { ok: true; dataset: Dataset }
  | { ok: false; error: ParseFailure };

/** Turn anything thrown into a structured-clone-safe failure. */
export function toParseFailure(error: unknown): ParseFailure {
  if (error instanceof SpreadsheetError) {
    return { code: error.code, message: error.message };
  }
  const message = error instanceof Error ? error.message : "Erro desconhecido.";
  return { code: "PARSING_ERROR", message };
}

/** Parse a file's bytes. Never throws. */
export async function handleParseRequest(request: ParseRequest): Promise<ParseResponse> {
  const hasHeader = request.hasHeader ?? true;
  try {
    if (request.kind === "csv") {
      const { parseCsv, decodeCsvBuffer } = await import("./parse-csv");
      const dataset = parseCsv(decodeCsvBuffer(request.buffer), {
        fileName: request.fileName,
        fileSizeBytes: request.fileSizeBytes,
        hasHeader,
      });
      return { ok: true, dataset };
    }
    const { parseXlsx } = await import("./parse-xlsx");
    const dataset = await parseXlsx(request.buffer, {
      fileName: request.fileName,
      fileSizeBytes: request.fileSizeBytes,
      hasHeader,
    });
    return { ok: true, dataset };
  } catch (error) {
    return { ok: false, error: toParseFailure(error) };
  }
}
