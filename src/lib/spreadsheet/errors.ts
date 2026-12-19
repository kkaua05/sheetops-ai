/**
 * Typed errors raised while importing spreadsheets.
 *
 * Carrying a machine-readable `code` lets the UI pick the right message
 * instead of guessing from the English/Portuguese text of an exception.
 */

export type SpreadsheetErrorCode =
  | "FILE_TOO_LARGE"
  | "TOO_MANY_ROWS"
  | "TOO_MANY_COLUMNS"
  | "INVALID_CSV"
  | "INVALID_XLSX"
  | "EMPTY_FILE"
  | "NO_HEADER";

export class SpreadsheetError extends Error {
  readonly code: SpreadsheetErrorCode;

  constructor(code: SpreadsheetErrorCode, message: string) {
    super(message);
    this.name = "SpreadsheetError";
    this.code = code;
  }
}
