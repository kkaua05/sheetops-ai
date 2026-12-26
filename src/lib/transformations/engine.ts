/**
 * Deterministic transformation engine.
 *
 * Applies a sequence of operations to a Dataset, producing a new Dataset
 * (immutably) plus a list of cell-level changes for preview/undo.
 */

import type { Dataset } from "@/types/dataset";
import type { Operation, OperationPlan } from "@/types/operations";
import type {
  CellChange,
  ComparisonResult,
  ProcessingResult,
  ProcessingWarning,
  ReconciliationResult,
} from "@/types/results";
import { applyClean } from "./clean";
import { applyDeduplicate } from "./deduplicate";
import { applyNormalizePhone } from "./normalize-phone";
import { applyNormalizeDate } from "./normalize-date";
import { applyMapColumns } from "./map-columns";
import { applyFillEmpty, applyFindReplace, applyRemoveAccents } from "./text-edit";
import { applyDeleteColumns, applyMoveColumn, applySplitToColumns } from "./column-ops";
import { resolveOperationColumns } from "./resolve-columns";
import { LIMITS } from "@/config/limits";
import { mergeDatasets, type MergeResult } from "@/lib/merge/merge-datasets";
import { compareDatasets } from "@/lib/compare/compare-datasets";
import { reconcileDatasets } from "@/lib/reconcile/reconcile-datasets";

export interface EngineContext {
  /** Additional datasets available for multi-dataset operations. */
  datasets: Record<string, Dataset>;
}

/** Operations handled by the single-column clean module. */
const CLEAN_OPERATIONS = new Set<Operation["type"]>([
  "TRIM_WHITESPACE",
  "NORMALIZE_MULTIPLE_SPACES",
  "NORMALIZE_CASE",
  "NORMALIZE_DOCUMENT",
  "VALIDATE_EMAIL",
  "VALIDATE_CPF",
  "VALIDATE_CNPJ",
  "RENAME_COLUMN",
  "DROP_FULLY_EMPTY_ROWS",
  "FILTER_ROWS",
  "SORT_ROWS",
  "SPLIT_BY_VALUE",
]);

/**
 * Operations that only rewrite cell values (or names): they never add, remove
 * or reorder rows, so the row indices they report stay valid afterwards.
 * Anything not listed here, including operations added later, is treated as
 * possibly changing the row layout, which only costs the per-cell highlight.
 */
const CELL_ONLY_OPERATIONS: ReadonlySet<Operation["type"]> = new Set<Operation["type"]>([
  "TRIM_WHITESPACE",
  "NORMALIZE_MULTIPLE_SPACES",
  "NORMALIZE_CASE",
  "NORMALIZE_PHONE_BR",
  "NORMALIZE_DATE",
  "NORMALIZE_DOCUMENT",
  "VALIDATE_EMAIL",
  "VALIDATE_CPF",
  "VALIDATE_CNPJ",
  "RENAME_COLUMN",
  "MAP_COLUMNS",
  "SPLIT_BY_VALUE",
  "FIND_REPLACE",
  "REMOVE_ACCENTS",
  "FILL_EMPTY",
  // Columns come and go, but rows keep their number and order.
  "DELETE_COLUMNS",
  "MOVE_COLUMN",
  "SPLIT_TO_COLUMNS",
]);

/**
 * Apply a single operation to a dataset, returning the new dataset and the
 * cell changes it produced.
 *
 * Every column reference is resolved against the dataset first; an operation
 * that points to a column that does not exist throws instead of silently
 * operating on empty values.
 */
export function applyOperation(
  dataset: Dataset,
  rawOperation: Operation,
): { dataset: Dataset; changes: CellChange[] } {
  const resolved = resolveOperationColumns(rawOperation, dataset.columns);
  if (!resolved.ok) throw new Error(resolved.message);
  const operation = resolved.operation;

  if (CLEAN_OPERATIONS.has(operation.type)) {
    return applyClean(dataset, operation);
  }
  switch (operation.type) {
    case "REMOVE_DUPLICATES":
      return applyDeduplicate(dataset, operation);
    case "NORMALIZE_PHONE_BR":
      return applyNormalizePhone(dataset, operation);
    case "NORMALIZE_DATE":
      return applyNormalizeDate(dataset, operation);
    case "MAP_COLUMNS":
      return applyMapColumns(dataset, operation);
    case "FIND_REPLACE":
      return applyFindReplace(dataset, operation);
    case "REMOVE_ACCENTS":
      return applyRemoveAccents(dataset, operation);
    case "FILL_EMPTY":
      return applyFillEmpty(dataset, operation);
    case "DELETE_COLUMNS":
      return applyDeleteColumns(dataset, operation);
    case "MOVE_COLUMN":
      return applyMoveColumn(dataset, operation);
    case "SPLIT_TO_COLUMNS":
      return applySplitToColumns(dataset, operation);
    case "MERGE_DATASETS":
    case "COMPARE_DATASETS":
    case "RECONCILE_DATASETS":
      // Multi-dataset operations are handled by executeMultiDatasetOperation.
      throw new Error(
        "Esta operação envolve vários arquivos. Use os módulos Consolidar, Comparar ou Reconciliar.",
      );
    default:
      return { dataset, changes: [] };
  }
}

/**
 * The result of a multi-dataset operation (merge, compare, reconcile).
 *
 * These operations do not fit the single-dataset `{ dataset, changes }` shape:
 * merge produces a new consolidated dataset, while compare and reconcile
 * produce analytical reports without mutating any dataset.
 */
export type MultiDatasetResult =
  | { kind: "merge"; result: MergeResult }
  | { kind: "compare"; result: ComparisonResult }
  | { kind: "reconcile"; result: ReconciliationResult };

/**
 * Execute a multi-dataset operation (MERGE_DATASETS, COMPARE_DATASETS,
 * RECONCILE_DATASETS) against the datasets available in the context.
 */
export function executeMultiDatasetOperation(
  operation: Operation,
  context: EngineContext,
): MultiDatasetResult {
  switch (operation.type) {
    case "MERGE_DATASETS": {
      const datasets = operation.datasetIds
        .map((id) => context.datasets[id])
        .filter((dataset): dataset is Dataset => dataset !== undefined);
      return { kind: "merge", result: mergeDatasets(datasets, operation) };
    }
    case "COMPARE_DATASETS": {
      const datasetA = context.datasets[operation.datasetAId];
      const datasetB = context.datasets[operation.datasetBId];
      if (!datasetA || !datasetB) {
        throw new Error("Os dois arquivos precisam estar importados para comparar.");
      }
      return {
        kind: "compare",
        result: compareDatasets(datasetA, datasetB, {
          keyColumns: operation.keyColumns,
          normalize: operation.normalize,
        }),
      };
    }
    case "RECONCILE_DATASETS": {
      const datasetA = context.datasets[operation.datasetAId];
      const datasetB = context.datasets[operation.datasetBId];
      if (!datasetA || !datasetB) {
        throw new Error("Os dois arquivos precisam estar importados para reconciliar.");
      }
      return {
        kind: "reconcile",
        result: reconcileDatasets(datasetA, datasetB, {
          keyColumns: operation.keyColumns,
          valueColumnA: operation.valueColumnA,
          valueColumnB: operation.valueColumnB,
          toleranceCents: operation.toleranceCents,
        }),
      };
    }
    default:
      throw new Error(
        `Operation "${operation.type}" is not a multi-dataset operation.`,
      );
  }
}

/**
 * Execute a full operation plan against a dataset.
 *
 * A failing operation never aborts the plan: it is reported as a warning and
 * the remaining operations still run on the last good dataset. `cellsChanged`
 * is always exact, while the detailed `changes` list is capped at
 * `LIMITS.MAX_RECORDED_CHANGES` to keep memory bounded on large files.
 */
export function executePlan(
  dataset: Dataset,
  plan: OperationPlan,
): ProcessingResult {
  const warnings: ProcessingWarning[] = [];
  const changes: CellChange[] = [];
  let cellsChanged = 0;
  let current = dataset;
  let rowsRemoved = 0;
  let rowsAdded = 0;
  // A change's rowIndex points into the dataset the operation received. If rows
  // are removed or reordered after some cell already changed, those indices no
  // longer match the final table (rows moved first are fine: nothing was
  // recorded yet).
  let cellsAligned = true;

  plan.operations.forEach((operation, index) => {
    const beforeRowCount = current.rows.length;
    try {
      const result = applyOperation(current, operation);
      current = result.dataset;
      if (cellsChanged > 0 && !CELL_ONLY_OPERATIONS.has(operation.type)) cellsAligned = false;
      cellsChanged += result.changes.length;
      // Plain loop: spreading a very large array into push() overflows the stack.
      for (const change of result.changes) {
        if (changes.length >= LIMITS.MAX_RECORDED_CHANGES) break;
        changes.push(change);
      }
      const afterRowCount = current.rows.length;
      if (afterRowCount < beforeRowCount) rowsRemoved += beforeRowCount - afterRowCount;
      if (afterRowCount > beforeRowCount) rowsAdded += afterRowCount - beforeRowCount;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Falha desconhecida.";
      warnings.push({
        code: "OPERATION_FAILED",
        message: `Operação ${index + 1} (${operation.type}) não foi aplicada: ${reason}`,
      });
    }
  });

  // Structural changes are read from the column ids themselves, so they stay
  // right even when a later operation of the plan failed.
  const before = new Set(dataset.columns.map((column) => column.id));
  const after = new Set(current.columns.map((column) => column.id));
  let columnsAdded = 0;
  let columnsRemoved = 0;
  for (const id of after) if (!before.has(id)) columnsAdded += 1;
  for (const id of before) if (!after.has(id)) columnsRemoved += 1;

  return {
    dataset: current,
    cellsChanged,
    rowsRemoved,
    rowsAdded,
    ...(columnsAdded > 0 && { columnsAdded }),
    ...(columnsRemoved > 0 && { columnsRemoved }),
    warnings,
    changes,
    cellsAligned,
    originalRowCount: dataset.rows.length,
    finalRowCount: current.rows.length,
  };
}
