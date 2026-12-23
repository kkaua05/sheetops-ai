/**
 * Dataset merge (consolidation).
 *
 * Merges multiple datasets into a single dataset using an optional column
 * mapping. The first dataset defines the canonical schema; subsequent
 * datasets are mapped onto it by header name (case/space-insensitive) or by
 * the explicit `columnMappings`.
 *
 * Nothing is dropped silently: columns of later files that have no
 * counterpart in the base schema, and base columns missing from a later file,
 * are both reported in `warnings`.
 */

import type { Dataset, DatasetColumn, DataRow } from "@/types/dataset";
import type { MergeDatasetsOperation } from "@/types/operations";
import { generateId } from "@/lib/utils";
import { LIMITS } from "@/config/limits";

export interface MergeResult {
  dataset: Dataset;
  /** Number of rows consolidated. */
  totalRows: number;
  /** Number of rows that could not be mapped (missing columns). */
  warningRows: number;
  /** Warnings describing unmapped columns. */
  warnings: string[];
}

const nameKey = (name: string): string => name.trim().toLowerCase();

/**
 * For one dataset, find which source column feeds each base column.
 * Returns the mapping plus the source columns that matched nothing.
 */
function mapToBase(
  base: Dataset,
  dataset: Dataset,
  mapping: Record<string, string> | undefined,
): { sourceFor: Map<string, string | null>; unmatched: DatasetColumn[] } {
  const sourceFor = new Map<string, string | null>();
  const used = new Set<string>();

  for (const target of base.columns) {
    const byName = dataset.columns.find((c) => nameKey(c.name) === nameKey(target.name));
    const byMapping = byName
      ? undefined
      : dataset.columns.find(
          (c) => mapping && Object.hasOwn(mapping, c.name) && nameKey(mapping[c.name]) === nameKey(target.name),
        );
    const source = byName ?? byMapping;
    sourceFor.set(target.id, source ? source.id : null);
    if (source) used.add(source.id);
  }

  return {
    sourceFor,
    unmatched: dataset.columns.filter((c) => !used.has(c.id)),
  };
}

/**
 * Merge the datasets referenced by the operation into a single dataset.
 */
export function mergeDatasets(
  datasets: Dataset[],
  operation: MergeDatasetsOperation,
): MergeResult {
  if (datasets.length === 0) {
    throw new Error("Selecione ao menos um arquivo para consolidar.");
  }

  // Every import is capped, but merging ten capped files is not: without this
  // the result could reach MAX_ROWS x MAX_FILES_PER_OPERATION rows, which the
  // main-thread operations (clean, sort, compare) cannot handle, and it would
  // not even be accepted by the AI planner. Checked before anything is built.
  const totalRows = datasets.reduce((sum, dataset) => sum + dataset.rows.length, 0);
  if (totalRows > LIMITS.MAX_ROWS) {
    throw new Error(
      `A consolidação teria ${totalRows.toLocaleString("pt-BR")} linhas e o limite é ${LIMITS.MAX_ROWS.toLocaleString("pt-BR")}. ` +
        "Desmarque algum arquivo ou reduza as linhas antes de consolidar.",
    );
  }

  const base = datasets[0];
  if (operation.addSourceColumn && base.columns.length + 1 > LIMITS.MAX_COLUMNS) {
    throw new Error(
      `O arquivo base já tem ${base.columns.length} colunas e a coluna de origem ultrapassaria o limite de ${LIMITS.MAX_COLUMNS}. ` +
        "Desmarque “Adicionar coluna de origem”.",
    );
  }
  const warnings: string[] = [];
  let warningRows = 0;

  // The base dataset defines the canonical schema.
  const columns: DatasetColumn[] = base.columns.map((column) => ({ ...column }));

  const sourceColumn: DatasetColumn | null = operation.addSourceColumn
    ? {
        id: generateId("col"),
        name: "_source_file",
        index: columns.length,
        inferredType: "string",
      }
    : null;
  if (sourceColumn) columns.push(sourceColumn);

  const rows: DataRow[] = [];

  for (const dataset of datasets) {
    const { sourceFor, unmatched } = mapToBase(
      base,
      dataset,
      operation.columnMappings?.[dataset.id],
    );

    const missingColumns = base.columns.filter((c) => sourceFor.get(c.id) === null);
    if (dataset !== base) {
      if (unmatched.length > 0) {
        warnings.push(
          `Colunas de "${dataset.name}" ignoradas por não existirem no arquivo base: ${unmatched
            .map((c) => c.name)
            .join(", ")}.`,
        );
      }
      if (missingColumns.length > 0) {
        warnings.push(
          `"${dataset.name}" não possui as colunas: ${missingColumns
            .map((c) => c.name)
            .join(", ")}. Os campos ficaram vazios.`,
        );
      }
    }

    for (const sourceRow of dataset.rows) {
      const row: DataRow = {};
      for (const target of base.columns) {
        const sourceId = sourceFor.get(target.id);
        row[target.id] = sourceId ? (sourceRow[sourceId] ?? null) : null;
      }
      if (sourceColumn) row[sourceColumn.id] = dataset.name;
      if (missingColumns.length > 0) warningRows += 1;
      rows.push(row);
    }
  }

  const merged: Dataset = {
    id: generateId("ds"),
    name: `Consolidado (${datasets.length} arquivos)`,
    sourceType: base.sourceType,
    columns,
    rows,
    metadata: {
      ...base.metadata,
      fileName: `consolidado-${datasets.length}-arquivos`,
      fileSizeBytes: datasets.reduce((sum, d) => sum + d.metadata.fileSizeBytes, 0),
      importedAt: new Date().toISOString(),
    },
  };

  return { dataset: merged, totalRows: rows.length, warningRows, warnings };
}
