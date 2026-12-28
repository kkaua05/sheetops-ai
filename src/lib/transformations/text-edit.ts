/**
 * Text-editing operations: find and replace, remove accents, fill empty cells.
 *
 * All three only rewrite cell values (never add, remove or reorder rows), so
 * they are listed in `CELL_ONLY_OPERATIONS` and keep the changed-cell highlight.
 * They are pure: they return a new dataset plus the `CellChange`s.
 */

import type { Dataset } from "@/types/dataset";
import type {
  ColumnTarget,
  FillEmptyOperation,
  FindReplaceOperation,
  RemoveAccentsOperation,
} from "@/types/operations";
import type { CellChange } from "@/types/results";
import { LIMITS } from "@/config/limits";
import { isEmptyValue } from "@/lib/utils";

interface EditResult {
  dataset: Dataset;
  changes: CellChange[];
}

/**
 * Rewrite the cells of `columns` with `edit`. `edit` returns the new value, or
 * `undefined` to leave the cell alone. Rows that do not change are shared with
 * the input (cheap on big files).
 */
function rewriteCells(
  dataset: Dataset,
  columns: ColumnTarget[],
  edit: (value: Dataset["rows"][number][string]) => string | null | undefined,
  /** True when every edit writes the very same string (no new allocation per cell). */
  sharedOutput = false,
): EditResult {
  const changes: CellChange[] = [];
  let tooLong = 0;
  // Characters of the strings this operation creates. With a shared output the
  // one string is counted once: it is not copied into each cell.
  let produced = 0;
  const rows = dataset.rows.map((row, rowIndex) => {
    let next: typeof row | null = null;
    for (const col of columns) {
      const value = row[col.columnId];
      const after = edit(value);
      if (after === undefined || after === value) continue;
      if (typeof after === "string" && after.length > LIMITS.MAX_CELL_TEXT_LENGTH) {
        tooLong += 1;
        continue;
      }
      if (typeof after === "string" && !(sharedOutput && produced > 0)) {
        produced += after.length;
        if (produced > LIMITS.MAX_TEXT_EDIT_OUTPUT_CHARS) {
          throw new Error(
            `Esta edição geraria texto demais (mais de ${LIMITS.MAX_TEXT_EDIT_OUTPUT_CHARS.toLocaleString("pt-BR")} caracteres) e travaria o navegador. ` +
              "Use um texto de substituição menor ou menos colunas.",
          );
        }
      }
      next ??= { ...row };
      next[col.columnId] = after;
      changes.push({
        rowIndex,
        columnId: col.columnId,
        columnName: col.columnName,
        before: value,
        after,
      });
    }
    return next ?? row;
  });
  if (tooLong > 0) {
    // Refusing the whole operation beats silently skipping some cells.
    throw new Error(
      `${tooLong} célula(s) ficariam com mais de ${LIMITS.MAX_CELL_TEXT_LENGTH} caracteres. Use um texto de substituição menor.`,
    );
  }
  return { dataset: { ...dataset, rows }, changes };
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function applyFindReplace(dataset: Dataset, op: FindReplaceOperation): EditResult {
  if (op.find.trim().length === 0) {
    throw new Error("Informe o texto a localizar (espaços sozinhos não valem).");
  }

  if (op.wholeCell) {
    const wanted = op.find.trim();
    const same = op.matchCase
      ? (text: string) => text === wanted
      : (text: string) => text.toLocaleLowerCase("pt-BR") === wanted.toLocaleLowerCase("pt-BR");
    return rewriteCells(dataset, op.columns, (value) => {
      if (typeof value !== "string" || !same(value.trim())) return undefined;
      return op.replaceWith.length === 0 ? null : op.replaceWith;
    });
  }

  // The text is escaped, so "(" or "." are literal characters, never a pattern;
  // the replacer is a function so "$&" in the replacement is literal too.
  const pattern = new RegExp(escapeRegExp(op.find), op.matchCase ? "gu" : "giu");
  return rewriteCells(dataset, op.columns, (value) => {
    if (typeof value !== "string") return undefined;
    const after = value.replace(pattern, () => op.replaceWith);
    if (after === value) return undefined;
    return after.length === 0 ? null : after;
  });
}

export function applyRemoveAccents(dataset: Dataset, op: RemoveAccentsOperation): EditResult {
  return rewriteCells(dataset, op.columns, (value) => {
    if (typeof value !== "string") return undefined;
    return value.normalize("NFD").replace(/\p{M}+/gu, "").normalize("NFC");
  });
}

export function applyFillEmpty(dataset: Dataset, op: FillEmptyOperation): EditResult {
  if (op.value.trim().length === 0) {
    throw new Error("Informe o valor para preencher as células vazias.");
  }
  return rewriteCells(dataset, op.columns, (value) => (isEmptyValue(value) ? op.value : undefined), true);
}
