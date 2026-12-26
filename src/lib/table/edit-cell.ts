/**
 * Editing one cell by hand.
 *
 * Pure: it returns the new dataset wrapped as a `ProcessingResult`, so the
 * workspace handles it like any other change (undo, redo, and the table marking
 * the cell with its previous value) without a second code path.
 */

import { LIMITS } from "@/config/limits";
import type { CellValue, Dataset } from "@/types/dataset";
import type { ProcessingResult } from "@/types/results";

export type EditCellOutcome =
  | { kind: "unchanged" }
  | { kind: "error"; message: string }
  | { kind: "changed"; result: ProcessingResult };

const PLAIN_NUMBER = /^-?\d+(?:[.,]\d+)?$/;

/**
 * What the typed text means for this cell. Text is kept exactly as written
 * (like import does); only an empty text means "empty cell", and a number typed
 * into a cell that held a number stays a number so sorting and totals keep working.
 */
export function parseEditedValue(text: string, previous: CellValue | undefined): CellValue {
  if (text.trim().length === 0) return null;
  if (typeof previous === "number") {
    const trimmed = text.trim();
    if (PLAIN_NUMBER.test(trimmed)) {
      const parsed = Number(trimmed.replace(",", "."));
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return text;
}

export function editCell(dataset: Dataset, rowIndex: number, columnId: string, text: string): EditCellOutcome {
  const row = dataset.rows[rowIndex];
  const column = dataset.columns.find((candidate) => candidate.id === columnId);
  if (!row || !column) return { kind: "error", message: "Essa célula não existe mais." };
  if (text.length > LIMITS.MAX_EDITED_CELL_LENGTH) {
    return {
      kind: "error",
      message: `O texto passa de ${LIMITS.MAX_EDITED_CELL_LENGTH.toLocaleString("pt-BR")} caracteres.`,
    };
  }

  const before = row[columnId] ?? null;
  const after = parseEditedValue(text, before);
  if (after === before) return { kind: "unchanged" };

  const rows = dataset.rows.slice();
  rows[rowIndex] = { ...row, [columnId]: after };
  const edited: Dataset = { ...dataset, rows };

  return {
    kind: "changed",
    result: {
      dataset: edited,
      cellsChanged: 1,
      rowsRemoved: 0,
      rowsAdded: 0,
      warnings: [],
      changes: [{ rowIndex, columnId, columnName: column.name, before, after }],
      originalRowCount: dataset.rows.length,
      finalRowCount: edited.rows.length,
      cellsAligned: true,
      origin: "manual",
    },
  };
}
