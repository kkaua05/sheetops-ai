/**
 * Centralized, configurable safety and performance limits for SheetOps AI.
 *
 * These values are intentionally kept in a single module so that no magic
 * numbers are scattered across the codebase. They are used both on the client
 * (file parsing) and the server (AI request validation).
 */

export const LIMITS = {
  /** Maximum accepted file size, in megabytes. */
  MAX_FILE_SIZE_MB: 15,

  /**
   * Maximum total size an XLSX may have once unzipped. The 15 MB file limit
   * says nothing about this: a tiny archive can expand to gigabytes.
   *
   * Measured with ExcelJS (50k rows, 10-100 columns): spreadsheet XML
   * compresses about 6-7x, so a file at the 15 MB upload limit unzips to
   * ~100 MB, and opening it costs roughly 7-9x its unzipped size in memory
   * (95 MB -> ~0.7 GB, 176 MB -> ~1.6 GB). 150 MB leaves ~1.4x headroom over
   * the largest realistic file while keeping the worst case near 1.3 GB, which
   * a browser tab can survive; the previous 250 MB meant ~2 GB.
   */
  MAX_XLSX_UNCOMPRESSED_MB: 150,

  /** Maximum number of entries inside an XLSX archive (a real one has dozens). */
  MAX_XLSX_ENTRIES: 2_000,

  /** Maximum number of data rows accepted per file. */
  MAX_ROWS: 50_000,

  /**
   * Longest text a cleaning operation may write into one cell (the Excel cell
   * limit). Without it a 1-character match replaced by 1,000 characters could
   * multiply a big file's size.
   */
  MAX_CELL_TEXT_LENGTH: 32_767,

  /**
   * Most characters one text-editing operation may create across the whole
   * file (a file is at most 15 MB, so legitimate edits stay far below this).
   * The per-cell limit alone is not enough: 5 million cells of "a" with a
   * 1,000-character replacement would still allocate billions of characters
   * and freeze the tab. This matters because plans come from the AI and
   * recipes come from files other people wrote.
   */
  MAX_TEXT_EDIT_OUTPUT_CHARS: 64_000_000,

  /** Most columns one "split into columns" operation may create. */
  MAX_SPLIT_PARTS: 10,

  /** Maximum number of columns accepted per file. */
  MAX_COLUMNS: 100,

  /**
   * Longest column name kept on import (longer headers are cut). Bounds ids,
   * schemas and what is sent to the AI.
   */
  MAX_COLUMN_NAME_LENGTH: 200,

  /** Maximum number of files accepted per multi-file operation (merge). */
  MAX_FILES_PER_OPERATION: 10,

  /** Maximum number of operations allowed in a single AI operation plan. */
  MAX_OPERATIONS_PER_PLAN: 20,

  /** Maximum length (in characters) of a user's natural-language prompt. */
  MAX_PROMPT_LENGTH: 2_000,

  /** Maximum number of datasets sent to the AI planner in one request. */
  MAX_AI_DATASETS: 10,

  /** Maximum number of columns sent to the AI planner per dataset. */
  MAX_AI_COLUMNS: 100,

  /**
   * Rows scanned to compute the aggregate statistics sent to the AI planner
   * (evenly spaced sample). No row values are ever sent, only counts.
   */
  MAX_AI_STATS_ROWS: 5_000,

  /** Maximum number of rows rendered in the data preview table at once. */
  PREVIEW_PAGE_SIZE: 50,

  /** Longest text accepted when a cell is edited by hand in the table. */
  MAX_EDITED_CELL_LENGTH: 5_000,

  /** Maximum number of undo steps retained in the session history. */
  MAX_UNDO_HISTORY: 20,

  /**
   * Maximum number of cell-level changes kept for the change preview and the
   * audit report. Counters stay exact; only the detail list is capped. The
   * undo history keeps one result per step, so this also bounds its memory.
   */
  MAX_RECORDED_CHANGES: 20_000,

  /**
   * Maximum number of row-level differences kept from a comparison or
   * reconciliation (they reference existing rows, so they are cheap). Large
   * enough for a full report on the biggest accepted file.
   */
  MAX_RECORDED_DIFFERENCES: 100_000,
} as const;

/** Maximum accepted file size, in bytes. */
export const MAX_FILE_SIZE_BYTES = LIMITS.MAX_FILE_SIZE_MB * 1024 * 1024;

/** Supported file extensions for V1. */
export const SUPPORTED_EXTENSIONS = [".xlsx", ".csv"] as const;

export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

/** Rejected file extensions that should produce a clear, specific message. */
export const REJECTED_EXTENSIONS = [
  ".xls",
  ".xlsm",
  ".xlsb",
  ".ods",
  ".exe",
  ".zip",
] as const;