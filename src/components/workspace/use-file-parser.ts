"use client";

/**
 * Client-side file parsing hook.
 *
 * Parses XLSX/CSV files entirely in the browser, in a Web Worker (ExcelJS/PapaParse
 * are dynamically imported so they never reach the server bundle). Enforces the
 * configured limits and maps failures to user-facing error codes.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import { SpreadsheetError } from "@/lib/spreadsheet/errors";
import {
  LIMITS,
  MAX_FILE_SIZE_BYTES,
  SUPPORTED_EXTENSIONS,
  REJECTED_EXTENSIONS,
} from "@/config/limits";

export type FileErrorCode =
  | "UNSUPPORTED_FILE"
  | "FILE_TOO_LARGE"
  | "TOO_MANY_ROWS"
  | "TOO_MANY_COLUMNS"
  | "INVALID_CSV"
  | "INVALID_XLSX"
  | "EMPTY_FILE"
  | "NO_HEADER"
  | "FILE_TOO_COMPLEX"
  | "PARSING_ERROR";

export interface FileError {
  code: FileErrorCode;
  message: string;
}

export type ParseStatus = "idle" | "reading" | "parsing" | "done" | "error";

export interface ParseFileOptions {
  /** Whether the first row holds the column names (default true). */
  hasHeader?: boolean;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot).toLowerCase();
}

function toFileError(error: unknown): FileError {
  if (error instanceof SpreadsheetError) {
    return { code: error.code, message: error.message };
  }
  const message = error instanceof Error ? error.message : "Erro desconhecido.";
  return { code: "PARSING_ERROR", message };
}

export function validateFile(file: File): FileError | null {
  const ext = extensionOf(file.name);

  if ((REJECTED_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      code: "UNSUPPORTED_FILE",
      message: `O formato "${ext}" não é suportado. Use .xlsx ou .csv.`,
    };
  }
  if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      code: "UNSUPPORTED_FILE",
      message: "Formato não suportado. Use .xlsx ou .csv.",
    };
  }
  if (file.size === 0) {
    return { code: "EMPTY_FILE", message: "O arquivo está vazio." };
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return {
      code: "FILE_TOO_LARGE",
      message: `O arquivo excede o limite de ${LIMITS.MAX_FILE_SIZE_MB} MB.`,
    };
  }
  return null;
}

export function useFileParser() {
  const [status, setStatus] = React.useState<ParseStatus>("idle");
  const [error, setError] = React.useState<FileError | null>(null);

  const parseFile = React.useCallback(async (file: File, options: ParseFileOptions = {}): Promise<Dataset | null> => {
    const validationError = validateFile(file);
    if (validationError) {
      setError(validationError);
      setStatus("error");
      return null;
    }

    setError(null);
    setStatus("reading");

    try {
      const kind = extensionOf(file.name) === ".csv" ? "csv" : "xlsx";
      const buffer = await file.arrayBuffer();
      setStatus("parsing");
      // Parsing runs in a Web Worker (main-thread fallback inside), so a big
      // file does not freeze the page.
      const { parseInWorker } = await import("@/lib/spreadsheet/parse-in-worker");
      const response = await parseInWorker({
        buffer,
        fileName: file.name,
        fileSizeBytes: file.size,
        kind,
        hasHeader: options.hasHeader ?? true,
      });
      if (!response.ok) {
        setError(response.error);
        setStatus("error");
        return null;
      }
      setStatus("done");
      return response.dataset;
    } catch (err) {
      const fileError = toFileError(err);
      setError(fileError);
      setStatus("error");
      return null;
    }
  }, []);

  const reset = React.useCallback(() => {
    setStatus("idle");
    setError(null);
  }, []);

  return { status, error, parseFile, reset };
}