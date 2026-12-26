/**
 * Column reference resolution and validation for operations.
 *
 * Operations reference columns by `columnId` (plus a display name). Plans come
 * from an LLM, so ids can be wrong or belong to another file. Applying such an
 * operation blindly is dangerous — e.g. a REMOVE_DUPLICATES whose key column
 * does not exist would treat every row as having the same (empty) key and
 * collapse the dataset to a single row.
 *
 * This module resolves every reference against the real columns:
 * 1. exact `columnId` match wins;
 * 2. otherwise a *unique* case-insensitive match on the column name is used;
 * 3. otherwise the operation is rejected with a clear message.
 *
 * It is pure and shared by the engine (client) and the AI plan finalizer
 * (server), so both sides apply exactly the same rules.
 */

import type { ColumnTarget, Operation } from "@/types/operations";

/** Minimal column shape needed for resolution. */
export interface ColumnLike {
  id: string;
  name: string;
}

export type ResolveResult =
  | { ok: true; operation: Operation }
  | { ok: false; message: string };

const normalizeName = (value: string): string => value.trim().toLowerCase();

function findColumn(
  columns: ColumnLike[],
  id: string,
  name: string,
): ColumnLike | null {
  const byId = columns.find((column) => column.id === id);
  if (byId) return byId;
  const matches = columns.filter(
    (column) => normalizeName(column.name) === normalizeName(name),
  );
  return matches.length === 1 ? matches[0] : null;
}

class MissingColumnError extends Error {}

function resolveTarget(columns: ColumnLike[], target: ColumnTarget): ColumnTarget {
  const column = findColumn(columns, target.columnId, target.columnName);
  if (!column) {
    throw new MissingColumnError(
      `Coluna "${target.columnName}" não encontrada no arquivo.`,
    );
  }
  return { columnId: column.id, columnName: column.name };
}

function resolveTargets(
  columns: ColumnLike[],
  targets: ColumnTarget[],
): ColumnTarget[] {
  const resolved = targets.map((target) => resolveTarget(columns, target));
  // Drop duplicates introduced by remapping (same column referenced twice).
  const seen = new Set<string>();
  return resolved.filter((target) => {
    if (seen.has(target.columnId)) return false;
    seen.add(target.columnId);
    return true;
  });
}

/**
 * Resolve and validate every column reference of an operation against the
 * given columns. Returns a corrected copy of the operation, or an error
 * message (in Portuguese, ready to show to the user).
 */
export function resolveOperationColumns(
  operation: Operation,
  columns: ColumnLike[],
): ResolveResult {
  try {
    return { ok: true, operation: resolve(operation, columns) };
  } catch (error) {
    if (error instanceof MissingColumnError) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

function resolve(operation: Operation, columns: ColumnLike[]): Operation {
  switch (operation.type) {
    case "TRIM_WHITESPACE":
    case "NORMALIZE_MULTIPLE_SPACES":
    case "NORMALIZE_CASE":
    case "NORMALIZE_PHONE_BR":
    case "NORMALIZE_DATE":
    case "NORMALIZE_DOCUMENT":
    case "VALIDATE_EMAIL":
    case "VALIDATE_CPF":
    case "VALIDATE_CNPJ":
    case "FIND_REPLACE":
    case "REMOVE_ACCENTS":
    case "FILL_EMPTY":
    case "DELETE_COLUMNS":
      return { ...operation, columns: resolveTargets(columns, operation.columns) };

    case "REMOVE_DUPLICATES":
      return {
        ...operation,
        keyColumns: resolveTargets(columns, operation.keyColumns),
      };

    case "FILTER_ROWS":
    case "SORT_ROWS":
    case "SPLIT_BY_VALUE":
    case "MOVE_COLUMN":
    case "SPLIT_TO_COLUMNS": {
      const target = resolveTarget(columns, {
        columnId: operation.columnId,
        columnName: operation.columnName,
      });
      return { ...operation, ...target };
    }

    case "RENAME_COLUMN": {
      const column = findColumn(columns, operation.columnId, operation.from);
      if (!column) {
        throw new MissingColumnError(
          `Coluna "${operation.from}" não encontrada no arquivo.`,
        );
      }
      return { ...operation, columnId: column.id, from: column.name };
    }

    case "MAP_COLUMNS": {
      // Mappings carry no display name, so only exact ids can be verified.
      for (const mapping of operation.mappings) {
        if (!columns.some((column) => column.id === mapping.sourceColumnId)) {
          throw new MissingColumnError(
            `Coluna "${mapping.sourceColumnId}" não encontrada no arquivo.`,
          );
        }
      }
      return operation;
    }

    // No column references, or multi-dataset operations validated elsewhere.
    case "DROP_FULLY_EMPTY_ROWS":
    case "MERGE_DATASETS":
    case "COMPARE_DATASETS":
    case "RECONCILE_DATASETS":
      return operation;
  }
}
