/**
 * Join two datasets by a key (the spreadsheet "PROCV" / VLOOKUP).
 *
 * Every row of the left file is kept (or, for an inner join, only those with a
 * match) and the chosen columns of the right file are added next to it.
 *
 * It follows the rest of the product's rules:
 * - It never guesses. When one left row matches several right rows it says so,
 *   and the caller picks: use the first one (what PROCV does) or repeat the left
 *   row once per match.
 * - A row whose key is entirely empty never matches anything, so blank cells
 *   are not "the same customer".
 * - The result is refused, before anything is built, if it would exceed the row
 *   or column limits that every import is held to.
 */

import type { CellValue, Dataset, DatasetColumn, DataRow } from "@/types/dataset";
import { LIMITS } from "@/config/limits";
import { cellToKey, generateId, isEmptyValue } from "@/lib/utils";
import { normalizeKeyText, resolveColumnId, type Normalize } from "@/lib/compare/compare-datasets";

export interface JoinOptions {
  /** Key columns of the left file (ids or names). `leftKeys[i]` pairs with `rightKeys[i]`. */
  leftKeys: string[];
  /** Key columns of the right file (ids or names); they may be named differently. */
  rightKeys: string[];
  /** `left` keeps every left row; `inner` keeps only rows that found a match. */
  type: "left" | "inner";
  /** One left row matched by several right rows: use the first, or repeat the row for each. */
  onMultiple: "first" | "all";
  /** How keys are compared. Without flags the comparison is exact. */
  normalize?: Normalize;
  /** Right columns (ids or names) to add. Default: every column that is not a key. */
  bringColumns?: string[];
}

export interface JoinResult {
  dataset: Dataset;
  rows: number;
  /** Left rows that found at least one right row. */
  matched: number;
  /** Left rows that found none. */
  unmatchedLeft: number;
  /** Right rows that no left row used. */
  unmatchedRight: number;
  /** Left rows whose key matched more than one right row. */
  multiple: number;
  /** Names of the columns added, as they appear in the result. */
  addedColumns: string[];
  /** A few left keys that found nothing, as written in the data. */
  unmatchedLeftSamples: string[];
  warnings: string[];
}

const SAMPLE_COUNT = 8;
const KEY_SEPARATOR = "\u0000";

const nameKey = (name: string): string => name.trim().toLowerCase();
const stripExtension = (name: string): string => name.replace(/\.[^./\\]+$/, "");
const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);
const formatInt = (n: number): string => n.toLocaleString("pt-BR");

/** The key of a row, or null when every part is empty (such a row never matches). */
function rowKey(row: DataRow, keyIds: string[], normalize?: Normalize): string | null {
  const parts: string[] = [];
  let anyValue = false;
  for (const id of keyIds) {
    const value = row[id];
    if (!isEmptyValue(value)) anyValue = true;
    parts.push(normalizeKeyText(cellToKey(value), normalize));
  }
  return anyValue ? parts.join(KEY_SEPARATOR) : null;
}

function requireColumn(dataset: Dataset, reference: string, label: string): DatasetColumn {
  const id = resolveColumnId(dataset, reference);
  const column = dataset.columns.find((candidate) => candidate.id === id);
  if (!column) {
    throw new Error(`A coluna "${reference}" não existe em ${label} (“${dataset.name}”).`);
  }
  return column;
}

/**
 * Names for the added columns: the right file's own name when free, otherwise
 * "Nome (arquivo)" and, as a last resort, a number. Column names must stay
 * unique because columns are looked up by name in several places.
 */
function uniqueNames(wanted: string[], taken: Set<string>, rightLabel: string): string[] {
  return wanted.map((name) => {
    let candidate = name;
    if (taken.has(nameKey(candidate))) candidate = `${name} (${rightLabel})`;
    for (let n = 2; taken.has(nameKey(candidate)); n++) candidate = `${name} (${rightLabel}) ${n}`;
    taken.add(nameKey(candidate));
    return candidate;
  });
}

export function joinDatasets(left: Dataset, right: Dataset, options: JoinOptions): JoinResult {
  const { leftKeys, rightKeys, type, onMultiple, normalize } = options;
  if (leftKeys.length === 0 || rightKeys.length === 0) {
    throw new Error("Escolha ao menos uma coluna-chave em cada arquivo.");
  }
  if (leftKeys.length !== rightKeys.length) {
    throw new Error("Cada coluna-chave de um arquivo precisa de uma correspondente no outro.");
  }

  const leftKeyIds = leftKeys.map((reference) => requireColumn(left, reference, "o arquivo A").id);
  const rightKeyColumns = rightKeys.map((reference) => requireColumn(right, reference, "o arquivo B"));
  const rightKeyIds = rightKeyColumns.map((column) => column.id);

  const brought: DatasetColumn[] = options.bringColumns
    ? options.bringColumns.map((reference) => requireColumn(right, reference, "o arquivo B"))
    : right.columns.filter((column) => !rightKeyIds.includes(column.id));
  if (brought.length === 0) {
    throw new Error("Não há colunas do arquivo B para trazer: escolha ao menos uma que não seja a chave.");
  }
  if (left.columns.length + brought.length > LIMITS.MAX_COLUMNS) {
    throw new Error(
      `O resultado teria ${left.columns.length + brought.length} colunas e o limite é ${LIMITS.MAX_COLUMNS}. ` +
        "Traga menos colunas do arquivo B.",
    );
  }

  // Index the right file once: key -> its rows, in file order.
  const index = new Map<string, DataRow[]>();
  for (const row of right.rows) {
    const key = rowKey(row, rightKeyIds, normalize);
    if (key === null) continue;
    const bucket = index.get(key);
    if (bucket) bucket.push(row);
    else index.set(key, [row]);
  }

  // Count first, build later: the size of the result is known from the counts
  // alone, so an oversized join is refused before it allocates anything.
  const matchesPerRow: Array<DataRow[] | undefined> = left.rows.map((row) => {
    const key = rowKey(row, leftKeyIds, normalize);
    return key === null ? undefined : index.get(key);
  });
  let totalRows = 0;
  for (const matches of matchesPerRow) {
    if (matches) totalRows += onMultiple === "all" ? matches.length : 1;
    else if (type === "left") totalRows += 1;
  }
  if (totalRows > LIMITS.MAX_ROWS) {
    throw new Error(
      `O cruzamento teria ${formatInt(totalRows)} linhas e o limite é ${formatInt(LIMITS.MAX_ROWS)}. ` +
        (onMultiple === "all"
          ? "Escolha “usar só a primeira correspondência” ou reduza os arquivos."
          : "Reduza os arquivos antes de cruzar."),
    );
  }

  const taken = new Set(left.columns.map((column) => nameKey(column.name)));
  const names = uniqueNames(
    brought.map((column) => column.name.trim() || column.name),
    taken,
    stripExtension(right.name),
  );
  const addedColumns: DatasetColumn[] = brought.map((column, position) => ({
    id: generateId("col"),
    name: names[position],
    index: left.columns.length + position,
    inferredType: "unknown",
  }));
  const columns: DatasetColumn[] = [...left.columns.map((column) => ({ ...column })), ...addedColumns];

  let matched = 0;
  let multiple = 0;
  const unmatchedLeftSamples: string[] = [];
  const usedRight = new Set<DataRow>();
  const rows: DataRow[] = [];

  const withMatch = (leftRow: DataRow, rightRow: DataRow | undefined): DataRow => {
    const out: DataRow = { ...leftRow };
    for (let position = 0; position < brought.length; position++) {
      const value: CellValue | undefined = rightRow?.[brought[position].id];
      out[addedColumns[position].id] = value ?? null;
    }
    return out;
  };

  left.rows.forEach((leftRow, position) => {
    const matches = matchesPerRow[position];
    if (!matches) {
      if (unmatchedLeftSamples.length < SAMPLE_COUNT) {
        const shown = leftKeyIds.map((id) => cellToKey(leftRow[id]).trim()).join(" · ");
        // A row with no key at all is not a sample of "key not found".
        if (shown.replace(/[\s·]/g, "") !== "") unmatchedLeftSamples.push(shown);
      }
      if (type === "left") rows.push(withMatch(leftRow, undefined));
      return;
    }
    matched += 1;
    if (matches.length > 1) multiple += 1;
    for (const match of matches) usedRight.add(match);
    if (onMultiple === "all") for (const match of matches) rows.push(withMatch(leftRow, match));
    else rows.push(withMatch(leftRow, matches[0]));
  });

  const unmatchedLeft = left.rows.length - matched;
  const unmatchedRight = right.rows.filter((row) => !usedRight.has(row)).length;

  const warnings: string[] = [];
  if (unmatchedLeft > 0) {
    warnings.push(
      `${formatInt(unmatchedLeft)} ${plural(unmatchedLeft, "linha do arquivo A não encontrou", "linhas do arquivo A não encontraram")} correspondência no arquivo B` +
        (type === "left" ? ": as colunas trazidas ficaram vazias." : " e foram deixadas de fora."),
    );
  }
  if (multiple > 0) {
    warnings.push(
      `${formatInt(multiple)} ${plural(multiple, "linha do arquivo A tem", "linhas do arquivo A têm")} mais de uma correspondência no arquivo B: ` +
        (onMultiple === "all"
          ? "a linha foi repetida para cada uma."
          : "foi usada a primeira. Confira se a chave identifica uma linha única."),
    );
  }
  if (unmatchedRight > 0) {
    warnings.push(
      `${formatInt(unmatchedRight)} ${plural(unmatchedRight, "linha do arquivo B não foi usada", "linhas do arquivo B não foram usadas")}.`,
    );
  }

  const dataset: Dataset = {
    id: generateId("ds"),
    name: `${stripExtension(left.name)} + ${stripExtension(right.name)}`,
    sourceType: left.sourceType,
    columns,
    rows,
    metadata: {
      ...left.metadata,
      fileName: `${stripExtension(left.name)}-cruzado-com-${stripExtension(right.name)}`,
      fileSizeBytes: left.metadata.fileSizeBytes + right.metadata.fileSizeBytes,
      importedAt: new Date().toISOString(),
      sheetName: undefined,
    },
  };

  return {
    dataset,
    rows: rows.length,
    matched,
    unmatchedLeft,
    unmatchedRight,
    multiple,
    addedColumns: addedColumns.map((column) => column.name),
    unmatchedLeftSamples,
    warnings,
  };
}
