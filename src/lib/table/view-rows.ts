/**
 * Read-only view over a dataset's rows: free-text search and column sorting.
 *
 * This only decides WHICH rows are shown and in WHAT order; it never changes
 * the dataset (undo history, exports and operations are unaffected). It
 * returns indices into `dataset.rows`, so the screen can keep showing the
 * row's real position in the file even while filtered or sorted.
 */

import type { CellValue, Dataset } from "@/types/dataset";

export type SortDirection = "asc" | "desc";

export interface SortSpec {
  columnId: string;
  direction: SortDirection;
}

/** Lower-case and strip accents, so "joao" finds "João". */
export function foldText(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const isEmpty = (value: CellValue | undefined): boolean =>
  value === null || value === undefined || (typeof value === "string" && value.trim() === "");

// One folded search line per row, built lazily and kept for as long as the
// (immutable) dataset object lives: typing in the search box must not rescan
// every cell on each keystroke.
const searchIndexCache = new WeakMap<Dataset, string[]>();

function searchIndex(dataset: Dataset): string[] {
  const cached = searchIndexCache.get(dataset);
  if (cached) return cached;
  const index = dataset.rows.map((row) => {
    const parts: string[] = [];
    for (const column of dataset.columns) {
      const value = row[column.id];
      if (!isEmpty(value)) parts.push(foldText(String(value)));
    }
    return parts.join("\u0001");
  });
  searchIndexCache.set(dataset, index);
  return index;
}

const collator = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });

/** A plain number written the way people write them (1234, -5, 12.5, 1,5). */
function asNumber(value: CellValue | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^-?\d+(?:[.,]\d+)?$/.test(text)) return null;
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

function compareValues(a: CellValue | undefined, b: CellValue | undefined): number {
  const na = asNumber(a);
  const nb = asNumber(b);
  if (na !== null && nb !== null) return na - nb;
  return collator.compare(String(a), String(b));
}

/**
 * Indices of the rows to show, in display order.
 * Empty cells always go last, whatever the direction: they are never "smaller".
 */
export function viewRows(
  dataset: Dataset,
  options: { query?: string; sort?: SortSpec | null },
): number[] {
  const terms = foldText(options.query ?? "")
    .split(/\s+/)
    .filter(Boolean);

  let indices: number[];
  if (terms.length === 0) {
    indices = Array.from({ length: dataset.rows.length }, (_, i) => i);
  } else {
    const index = searchIndex(dataset);
    indices = [];
    for (let i = 0; i < index.length; i++) {
      const line = index[i];
      if (terms.every((term) => line.includes(term))) indices.push(i);
    }
  }

  const sort = options.sort;
  if (sort && dataset.columns.some((column) => column.id === sort.columnId)) {
    const sign = sort.direction === "asc" ? 1 : -1;
    const rows = dataset.rows;
    // Array.prototype.sort is stable: equal values keep their file order.
    indices.sort((x, y) => {
      const a = rows[x]?.[sort.columnId];
      const b = rows[y]?.[sort.columnId];
      const emptyA = isEmpty(a);
      const emptyB = isEmpty(b);
      if (emptyA || emptyB) return emptyA === emptyB ? 0 : emptyA ? 1 : -1;
      return sign * compareValues(a, b);
    });
  }
  return indices;
}

/** none → ascending → descending → none, the usual header-click cycle. */
export function nextSort(current: SortSpec | null, columnId: string): SortSpec | null {
  if (!current || current.columnId !== columnId) return { columnId, direction: "asc" };
  return current.direction === "asc" ? { columnId, direction: "desc" } : null;
}
