"use client";

/**
 * Keyboard and mouse editing of table cells, kept apart from the table markup.
 *
 * - One cell is the table's single tab stop (roving tabindex), so Tab still
 *   leaves the table instead of crossing hundreds of cells. Arrow keys, Home and
 *   End move between the cells that are on screen.
 * - Enter / F2 / double click open an editor; Enter saves, Escape cancels,
 *   clicking away saves.
 * - A refused edit (e.g. text too long) keeps the editor open when it was
 *   confirmed with Enter, so the text is not lost, and is only reported when the
 *   editor was left by clicking away.
 *
 * It never changes data itself: the owner decides what an edit means
 * (`onEditCell`) and answers whether it was accepted.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";

export interface CellEdit {
  rowIndex: number;
  columnId: string;
  text: string;
}

export type CellEditOutcome = { ok: true } | { ok: false; message: string };

interface CellPosition {
  rowIndex: number;
  columnId: string;
}

interface EditingState extends CellPosition {
  draft: string;
  /** The dataset the editor was opened on; an editor never outlives it. */
  dataset: Dataset;
}

const keyOf = (position: CellPosition): string => `${position.rowIndex}\u0000${position.columnId}`;

export function useCellEditing({
  dataset,
  rowOrder,
  onEditCell,
}: {
  dataset: Dataset;
  /** Row indices on screen, in display order. */
  rowOrder: number[];
  onEditCell?: (edit: CellEdit) => CellEditOutcome;
}) {
  const editable = onEditCell !== undefined;
  const cells = React.useRef(new Map<string, HTMLElement>());
  const inputRef = React.useRef<HTMLInputElement>(null);
  // Set when an editor is closed on purpose, so the blur caused by unmounting it
  // is not taken for "clicked away" and saved a second time.
  const finished = React.useRef(false);
  const pendingFocus = React.useRef<CellPosition | null>(null);

  const [active, setActive] = React.useState<CellPosition | null>(null);
  const [editingState, setEditingState] = React.useState<EditingState | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const editing = editingState && editingState.dataset === dataset ? editingState : null;
  const editingKey = editing ? keyOf(editing) : null;

  const columnIds = React.useMemo(() => dataset.columns.map((column) => column.id), [dataset.columns]);
  const activeUsable =
    active !== null && columnIds.includes(active.columnId) && rowOrder.includes(active.rowIndex);
  const firstRow = rowOrder[0];
  const tabStop: CellPosition | null = activeUsable
    ? active
    : firstRow !== undefined && columnIds[0] !== undefined
      ? { rowIndex: firstRow, columnId: columnIds[0] }
      : null;

  // Return the focus to a cell once the editor that had it is gone.
  React.useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    cells.current.get(keyOf(target))?.focus();
  });

  // A freshly opened editor takes the focus with its text selected.
  React.useEffect(() => {
    if (editingKey === null) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editingKey]);

  const focusCell = (position: CellPosition) => {
    setActive(position);
    cells.current.get(keyOf(position))?.focus();
  };

  const startEdit = (position: CellPosition) => {
    const value = dataset.rows[position.rowIndex]?.[position.columnId];
    finished.current = false;
    setError(null);
    setActive(position);
    setEditingState({ ...position, draft: value === null || value === undefined ? "" : String(value), dataset });
  };

  const close = (refocus: boolean) => {
    finished.current = true;
    if (refocus && editing) pendingFocus.current = { rowIndex: editing.rowIndex, columnId: editing.columnId };
    setEditingState(null);
  };

  const commit = (stayOnError: boolean, refocus: boolean) => {
    if (!editing || !onEditCell || finished.current) return;
    const outcome = onEditCell({ rowIndex: editing.rowIndex, columnId: editing.columnId, text: editing.draft });
    if (!outcome.ok) {
      setError(outcome.message);
      if (!stayOnError) close(false);
      return;
    }
    setError(null);
    close(refocus);
  };

  const onCellKeyDown = (event: React.KeyboardEvent<HTMLElement>, position: CellPosition) => {
    // Keys typed inside the editor bubble up to its cell.
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    const rowAt = rowOrder.indexOf(position.rowIndex);
    const columnAt = columnIds.indexOf(position.columnId);
    const moveTo = (rowIndex: number | undefined, columnId: string | undefined) => {
      event.preventDefault();
      if (rowIndex !== undefined && columnId !== undefined) focusCell({ rowIndex, columnId });
    };

    switch (event.key) {
      case "Enter":
      case "F2":
        event.preventDefault();
        startEdit(position);
        break;
      case "ArrowDown":
        moveTo(rowOrder[rowAt + 1], position.columnId);
        break;
      case "ArrowUp":
        moveTo(rowAt > 0 ? rowOrder[rowAt - 1] : undefined, position.columnId);
        break;
      case "ArrowRight":
        moveTo(position.rowIndex, columnIds[columnAt + 1]);
        break;
      case "ArrowLeft":
        moveTo(position.rowIndex, columnAt > 0 ? columnIds[columnAt - 1] : undefined);
        break;
      case "Home":
        moveTo(position.rowIndex, columnIds[0]);
        break;
      case "End":
        moveTo(position.rowIndex, columnIds[columnIds.length - 1]);
        break;
    }
  };

  /** Props for a cell's `<td>`. Empty when editing is not offered. */
  const cellProps = (position: CellPosition) => {
    if (!editable) return {};
    return {
      ref: (element: HTMLElement | null) => {
        if (element) cells.current.set(keyOf(position), element);
        else cells.current.delete(keyOf(position));
      },
      tabIndex: tabStop !== null && keyOf(tabStop) === keyOf(position) ? 0 : -1,
      onFocus: () => setActive(position),
      onDoubleClick: () => startEdit(position),
      onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => onCellKeyDown(event, position),
    };
  };

  /** Props for the editor `<input>` of the cell being edited. */
  const inputProps = (columnName: string) => ({
    ref: inputRef,
    value: editing?.draft ?? "",
    "aria-label": `Editar ${columnName}, linha ${(editing?.rowIndex ?? 0) + 1}`,
    "aria-invalid": error !== null,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
      const draft = event.target.value;
      setEditingState((current) => (current ? { ...current, draft } : current));
    },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commit(true, true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setError(null);
        close(true);
      }
    },
    onBlur: () => commit(false, false),
  });

  return {
    editable,
    /** The cell whose editor is open, if any. */
    editing: editing ? { rowIndex: editing.rowIndex, columnId: editing.columnId } : null,
    error,
    cellProps,
    inputProps,
  };
}
