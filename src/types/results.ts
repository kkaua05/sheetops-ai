/**
 * Result types returned by the transformation engine and export pipeline.
 */

/** A single cell change recorded during a transformation. */
export interface CellChange {
  rowIndex: number;
  columnId: string;
  columnName: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

/** A warning emitted during processing. */
export interface ProcessingWarning {
  code: string;
  message: string;
  rowIndex?: number;
  columnId?: string;
}

/** The result of applying an operation plan to a dataset. */
export interface ProcessingResult {
  /** The transformed dataset. */
  dataset: import("./dataset").Dataset;
  /** Number of cells changed. */
  cellsChanged: number;
  /** Number of rows removed. */
  rowsRemoved: number;
  /** Number of rows added (e.g. merge). */
  rowsAdded: number;
  /** Columns created (e.g. by splitting one into several). Absent means none. */
  columnsAdded?: number;
  /** Columns deleted. Absent means none. */
  columnsRemoved?: number;
  /** Warnings emitted during processing. */
  warnings: ProcessingWarning[];
  /** Detailed cell changes (bounded for memory safety). */
  changes: CellChange[];
  /**
   * True when every `changes[].rowIndex` is a position in `dataset.rows`, so a
   * changed cell can be located in the final table. It is false once an
   * operation removed or reordered rows after cells had already changed (the
   * earlier indices then describe a layout that no longer exists). Absent means
   * unknown: do not point at cells.
   */
  cellsAligned?: boolean;
  /**
   * Where the change came from. A hand edit in the table is "manual": it is
   * undoable and its cell is highlighted like any other, but it does not get the
   * "Operações aplicadas" summary card. Absent means a plan.
   */
  origin?: "plan" | "manual";
  /** Original row count before processing. */
  originalRowCount: number;
  /** Final row count after processing. */
  finalRowCount: number;
}

/** The result of a comparison between two datasets. */
export interface ComparisonResult {
  onlyInA: number;
  onlyInB: number;
  changed: number;
  identical: number;
  /** How many changed rows differ in each column (by display name). */
  changedByColumn: Record<string, number>;
  /** Detailed row-level differences (bounded). */
  differences: Array<{
    key: string;
    status: "only_in_a" | "only_in_b" | "changed";
    a?: Record<string, string | number | boolean | null>;
    b?: Record<string, string | number | boolean | null>;
    /** For `changed` rows: exactly which fields differ and how. */
    fields?: Array<{
      column: string;
      a: string | number | boolean | null;
      b: string | number | boolean | null;
    }>;
  }>;
}

/** The result of a reconciliation between two datasets. */
export interface ReconciliationResult {
  matched: number;
  onlyInA: number;
  onlyInB: number;
  withinTolerance: number;
  outsideTolerance: number;
  /**
   * Keys that appear more than once in a file AND exist in both: the pairing
   * is ambiguous, so they are neither matched nor counted as missing. One per key.
   */
  ambiguous: number;
  /** Total difference in cents across all matched rows. */
  totalDifferenceCents: number;
  /** Detailed row-level reconciliation (bounded). */
  rows: Array<{
    key: string;
    status: "matched" | "only_in_a" | "only_in_b" | "difference" | "ambiguous";
    /** For "ambiguous": how many rows share the key in each file. */
    countA?: number;
    countB?: number;
    valueA?: number;
    valueB?: number;
    differenceCents?: number;
  }>;
}

/** The result of an export operation. */
export interface ExportResult {
  fileName: string;
  mimeType: string;
  /** Blob URL for download (client-side only). */
  url: string;
  /** Number of rows exported. */
  rowCount: number;
}