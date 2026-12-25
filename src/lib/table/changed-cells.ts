/**
 * Which cells of a table were changed by the last applied plan, so the table
 * can paint them and show the value they had before.
 *
 * This is a view over `ProcessingResult.changes`; it never touches the dataset.
 * It is deliberately conservative: pointing at the wrong cell is worse than not
 * pointing at all, so every case where the recorded positions cannot be trusted
 * ends in "nothing to highlight".
 */

import type { CellValue, Dataset } from "@/types/dataset";
import type { ProcessingResult } from "@/types/results";

export interface ChangedCells {
  kind: "ready";
  /** Row index -> (column id -> value the cell had before the plan ran). */
  byRow: Map<number, Map<string, CellValue>>;
  /** Cells whose final value differs from the original (a cell edited twice counts once). */
  cellCount: number;
  /** Rows containing at least one of those cells. */
  rowCount: number;
  /**
   * The recorded detail is capped (`LIMITS.MAX_RECORDED_CHANGES`), so some
   * changed cells may not be marked.
   */
  partial: boolean;
}

export type ChangedCellsView =
  /** No result for this dataset (anything else was edited since), or nothing changed. */
  | { kind: "none" }
  /** Cells changed, but rows were removed or reordered afterwards: positions are unreliable. */
  | { kind: "unaligned" }
  | ChangedCells;

const NONE: ChangedCellsView = { kind: "none" };

export function describeChangedCells(
  result: ProcessingResult | null | undefined,
  dataset: Dataset,
): ChangedCellsView {
  // Datasets are immutable: the same object means the table shows exactly what
  // the result produced. Undo, another edit or another file make this false.
  if (!result || result.dataset !== dataset || result.cellsChanged === 0) return NONE;
  if (result.cellsAligned !== true) return { kind: "unaligned" };

  const columnIds = new Set(dataset.columns.map((column) => column.id));
  const byRow = new Map<number, Map<string, CellValue>>();

  for (const change of result.changes) {
    if (change.rowIndex < 0 || change.rowIndex >= dataset.rows.length) continue;
    if (!columnIds.has(change.columnId)) continue;
    let cells = byRow.get(change.rowIndex);
    if (!cells) {
      cells = new Map();
      byRow.set(change.rowIndex, cells);
    }
    // The first recorded value is the original one: later steps (trim, then
    // change case) edit the same cell again.
    if (!cells.has(change.columnId)) cells.set(change.columnId, change.before);
  }

  // The "after" is read from the dataset itself, which is always the final
  // value, even when the capped change list lost the last step of a cell. A cell
  // that ended up as it started (A -> B -> A) is not a change.
  let cellCount = 0;
  for (const [rowIndex, cells] of byRow) {
    const row = dataset.rows[rowIndex];
    for (const [columnId, before] of cells) {
      if ((row?.[columnId] ?? null) === (before ?? null)) cells.delete(columnId);
      else cellCount += 1;
    }
    if (cells.size === 0) byRow.delete(rowIndex);
  }

  if (cellCount === 0) return NONE;
  return {
    kind: "ready",
    byRow,
    cellCount,
    rowCount: byRow.size,
    partial: result.cellsChanged > result.changes.length,
  };
}
