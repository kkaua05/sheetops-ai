/**
 * Column-structure operations: delete columns, move a column, split one column
 * into several.
 *
 * They change which columns exist (and where), never the number or order of
 * rows, so recorded `CellChange.rowIndex` values stay valid and they are listed
 * in `CELL_ONLY_OPERATIONS`. Pure: a new `Dataset` is returned, nothing mutates.
 */

import type { Dataset, DatasetColumn, DataRow } from "@/types/dataset";
import type {
  DeleteColumnsOperation,
  MoveColumnOperation,
  SplitToColumnsOperation,
} from "@/types/operations";
import type { CellChange } from "@/types/results";
import { LIMITS } from "@/config/limits";
import { generateId } from "@/lib/utils";

interface ColumnOpResult {
  dataset: Dataset;
  changes: CellChange[];
}

/** `index` mirrors the position, so it stays meaningful after a structural change. */
function reindexed(columns: DatasetColumn[]): DatasetColumn[] {
  return columns.map((column, index) => (column.index === index ? column : { ...column, index }));
}

export function applyDeleteColumns(dataset: Dataset, op: DeleteColumnsOperation): ColumnOpResult {
  const doomed = new Set(op.columns.map((column) => column.columnId));
  const columns = dataset.columns.filter((column) => !doomed.has(column.id));
  if (columns.length === dataset.columns.length) return { dataset, changes: [] };
  if (columns.length === 0) {
    throw new Error("Não é possível excluir todas as colunas: o arquivo ficaria sem dados.");
  }
  const rows = dataset.rows.map((row) => {
    const next: DataRow = { ...row };
    for (const id of doomed) delete next[id];
    return next;
  });
  return { dataset: { ...dataset, columns: reindexed(columns), rows }, changes: [] };
}

export function applyMoveColumn(dataset: Dataset, op: MoveColumnOperation): ColumnOpResult {
  const total = dataset.columns.length;
  if (op.toPosition < 1 || op.toPosition > total) {
    throw new Error(`A posição deve ficar entre 1 e ${total}.`);
  }
  const from = dataset.columns.findIndex((column) => column.id === op.columnId);
  if (from === -1 || from === op.toPosition - 1) return { dataset, changes: [] };
  const columns = [...dataset.columns];
  const [moved] = columns.splice(from, 1);
  columns.splice(op.toPosition - 1, 0, moved);
  return { dataset: { ...dataset, columns: reindexed(columns) }, changes: [] };
}

/**
 * Split `text` at most `maxParts - 1` times: "a-b-c-d" with 3 parts is
 * ["a", "b", "c-d"], so no text is ever lost.
 */
function splitLimited(text: string, delimiter: string, maxParts: number): string[] {
  const parts: string[] = [];
  let start = 0;
  while (parts.length < maxParts - 1) {
    const at = text.indexOf(delimiter, start);
    if (at === -1) break;
    parts.push(text.slice(start, at));
    start = at + delimiter.length;
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

const nameKey = (name: string): string => name.trim().toLowerCase();

export function applySplitToColumns(dataset: Dataset, op: SplitToColumnsOperation): ColumnOpResult {
  const source = dataset.columns.find((column) => column.id === op.columnId);
  if (!source) throw new Error(`Coluna "${op.columnName}" não encontrada no arquivo.`);
  if (op.delimiter.length === 0) throw new Error("Informe o separador.");
  const maxParts = Math.min(Math.max(2, Math.trunc(op.maxParts)), LIMITS.MAX_SPLIT_PARTS);

  // Split every cell once: the number of new columns is how many parts the
  // widest value really has (never more than `maxParts`).
  const split: Array<string[] | null> = dataset.rows.map((row) => {
    const value = row[op.columnId];
    if (value === null || value === undefined) return null;
    const text = typeof value === "string" ? value : String(value);
    return text.trim().length === 0 ? null : splitLimited(text, op.delimiter, maxParts);
  });
  const width = split.reduce((widest, parts) => Math.max(widest, parts?.length ?? 0), 0);
  if (width < 2) {
    throw new Error(`Nenhum valor da coluna "${source.name}" contém "${op.delimiter}".`);
  }

  const finalCount = dataset.columns.length + width - (op.keepOriginal ? 0 : 1);
  if (finalCount > LIMITS.MAX_COLUMNS) {
    throw new Error(
      `A divisão deixaria o arquivo com ${finalCount} colunas e o limite é ${LIMITS.MAX_COLUMNS}.`,
    );
  }

  // "Nome 1", "Nome 2", ...; a name another column already uses gets a suffix,
  // because columns are found by name in recipes and comparisons.
  const taken = new Set(dataset.columns.map((column) => nameKey(column.name)));
  const created: DatasetColumn[] = [];
  for (let part = 1; part <= width; part += 1) {
    let name = `${source.name} ${part}`;
    for (let attempt = 2; taken.has(nameKey(name)); attempt += 1) {
      name = `${source.name} ${part} (${attempt})`;
    }
    taken.add(nameKey(name));
    created.push({ id: generateId("col"), name, index: 0, inferredType: "unknown" });
  }

  const changes: CellChange[] = [];
  const rows = dataset.rows.map((row, rowIndex) => {
    const next: DataRow = { ...row };
    const parts = split[rowIndex];
    created.forEach((column, position) => {
      const text = parts?.[position] ?? "";
      next[column.id] = text.length === 0 ? null : text;
      if (text.length > 0) {
        changes.push({
          rowIndex,
          columnId: column.id,
          columnName: column.name,
          before: null,
          after: text,
        });
      }
    });
    if (!op.keepOriginal) delete next[op.columnId];
    return next;
  });

  const columns: DatasetColumn[] = [];
  for (const column of dataset.columns) {
    if (column.id !== op.columnId) columns.push(column);
    else {
      if (op.keepOriginal) columns.push(column);
      columns.push(...created);
    }
  }
  return { dataset: { ...dataset, columns: reindexed(columns), rows }, changes };
}
