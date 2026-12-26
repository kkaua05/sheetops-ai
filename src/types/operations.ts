/**
 * Operation types for the deterministic transformation engine.
 *
 * The AI planner may only select operations from the whitelist defined here.
 * Every operation is a discriminated union keyed by `type`.
 */

/** The complete whitelist of supported operation types. */
export const OPERATION_TYPES = [
  "TRIM_WHITESPACE",
  "NORMALIZE_MULTIPLE_SPACES",
  "NORMALIZE_CASE",
  "NORMALIZE_PHONE_BR",
  "NORMALIZE_DATE",
  "NORMALIZE_DOCUMENT",
  "VALIDATE_EMAIL",
  "VALIDATE_CPF",
  "VALIDATE_CNPJ",
  "REMOVE_DUPLICATES",
  "DROP_FULLY_EMPTY_ROWS",
  "RENAME_COLUMN",
  "FILTER_ROWS",
  "SORT_ROWS",
  "SPLIT_BY_VALUE",
  "FIND_REPLACE",
  "REMOVE_ACCENTS",
  "FILL_EMPTY",
  "DELETE_COLUMNS",
  "MOVE_COLUMN",
  "SPLIT_TO_COLUMNS",
  "MAP_COLUMNS",
  "MERGE_DATASETS",
  "COMPARE_DATASETS",
  "RECONCILE_DATASETS",
] as const;

export type OperationType = (typeof OPERATION_TYPES)[number];

/** Operations that need more than one dataset and cannot run on a single one. */
export const MULTI_DATASET_OPERATION_TYPES = [
  "MERGE_DATASETS",
  "COMPARE_DATASETS",
  "RECONCILE_DATASETS",
] as const;

/** Operations the AI planner may propose for the active dataset. */
export const PLANNABLE_OPERATION_TYPES = OPERATION_TYPES.filter(
  (type) =>
    !(MULTI_DATASET_OPERATION_TYPES as readonly string[]).includes(type),
);

/** Date output formats supported by NORMALIZE_DATE. */
export const DATE_FORMATS = ["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] as const;

export type DateFormat = (typeof DATE_FORMATS)[number];

/** Case normalization modes. */
export type CaseMode = "UPPER" | "LOWER" | "TITLE";

/** Duplicate removal strategy. */
export type DuplicateStrategy = "KEEP_FIRST" | "KEEP_LAST";

/** Sort direction. */
export type SortDirection = "ASC" | "DESC";

/** A single column target for a column-scoped operation. */
export interface ColumnTarget {
  columnId: string;
  columnName: string;
}

/** Base fields shared by all operations. */
interface BaseOperation {
  /** Human-readable description shown in the plan and preview. */
  description?: string;
}

export interface TrimWhitespaceOperation extends BaseOperation {
  type: "TRIM_WHITESPACE";
  columns: ColumnTarget[];
}

export interface NormalizeMultipleSpacesOperation extends BaseOperation {
  type: "NORMALIZE_MULTIPLE_SPACES";
  columns: ColumnTarget[];
}

export interface NormalizeCaseOperation extends BaseOperation {
  type: "NORMALIZE_CASE";
  columns: ColumnTarget[];
  mode: CaseMode;
}

export interface NormalizePhoneBrOperation extends BaseOperation {
  type: "NORMALIZE_PHONE_BR";
  columns: ColumnTarget[];
}

export interface NormalizeDateOperation extends BaseOperation {
  type: "NORMALIZE_DATE";
  columns: ColumnTarget[];
  /** Output format. */
  format: DateFormat;
}

export interface NormalizeDocumentOperation extends BaseOperation {
  type: "NORMALIZE_DOCUMENT";
  columns: ColumnTarget[];
}

export interface ValidateEmailOperation extends BaseOperation {
  type: "VALIDATE_EMAIL";
  columns: ColumnTarget[];
}

export interface ValidateCpfOperation extends BaseOperation {
  type: "VALIDATE_CPF";
  columns: ColumnTarget[];
}

export interface ValidateCnpjOperation extends BaseOperation {
  type: "VALIDATE_CNPJ";
  columns: ColumnTarget[];
}

export interface RemoveDuplicatesOperation extends BaseOperation {
  type: "REMOVE_DUPLICATES";
  /** Columns used as the deduplication key. */
  keyColumns: ColumnTarget[];
  strategy: DuplicateStrategy;
}

export interface DropFullyEmptyRowsOperation extends BaseOperation {
  type: "DROP_FULLY_EMPTY_ROWS";
}

export interface RenameColumnOperation extends BaseOperation {
  type: "RENAME_COLUMN";
  columnId: string;
  from: string;
  to: string;
}

export interface FilterRowsOperation extends BaseOperation {
  type: "FILTER_ROWS";
  columnId: string;
  columnName: string;
  /** Keep rows whose value equals this (case-sensitive). */
  equals: string;
}

export interface SortRowsOperation extends BaseOperation {
  type: "SORT_ROWS";
  columnId: string;
  columnName: string;
  direction: SortDirection;
}

export interface SplitByValueOperation extends BaseOperation {
  type: "SPLIT_BY_VALUE";
  columnId: string;
  columnName: string;
  /** Delimiter used to split the value. */
  delimiter: string;
}

export interface FindReplaceOperation extends BaseOperation {
  type: "FIND_REPLACE";
  columns: ColumnTarget[];
  /** Text to look for (plain text, never a pattern). */
  find: string;
  /** Replacement; empty text deletes the match. */
  replaceWith: string;
  /** Distinguish upper and lower case when matching. */
  matchCase: boolean;
  /** Only replace cells whose whole text equals `find` (ignoring edge spaces). */
  wholeCell: boolean;
}

export interface RemoveAccentsOperation extends BaseOperation {
  type: "REMOVE_ACCENTS";
  columns: ColumnTarget[];
}

export interface FillEmptyOperation extends BaseOperation {
  type: "FILL_EMPTY";
  columns: ColumnTarget[];
  /** Text written into every empty cell of the columns. */
  value: string;
}

export interface DeleteColumnsOperation extends BaseOperation {
  type: "DELETE_COLUMNS";
  columns: ColumnTarget[];
}

export interface MoveColumnOperation extends BaseOperation {
  type: "MOVE_COLUMN";
  columnId: string;
  columnName: string;
  /** New 1-based position of the column (1 = first). */
  toPosition: number;
}

export interface SplitToColumnsOperation extends BaseOperation {
  type: "SPLIT_TO_COLUMNS";
  columnId: string;
  columnName: string;
  /** Text that separates the parts (plain text, not a pattern). */
  delimiter: string;
  /** At most this many new columns; the rest of the text stays in the last one. */
  maxParts: number;
  /** Keep the original column next to the new ones. */
  keepOriginal: boolean;
}

export interface MapColumnsOperation extends BaseOperation {
  type: "MAP_COLUMNS";
  /** Source column id -> target column name. */
  mappings: Array<{ sourceColumnId: string; targetName: string }>;
}

export interface MergeDatasetsOperation extends BaseOperation {
  type: "MERGE_DATASETS";
  /** Dataset ids to merge (in order). */
  datasetIds: string[];
  /** Optional column mappings keyed by dataset id. */
  columnMappings?: Record<string, Record<string, string>>;
  /** Whether to add a `_source_file` column for traceability. */
  addSourceColumn: boolean;
}

export interface CompareDatasetsOperation extends BaseOperation {
  type: "COMPARE_DATASETS";
  datasetAId: string;
  datasetBId: string;
  keyColumns: string[];
  /** Optional normalization flags applied before comparison. */
  normalize?: {
    trim?: boolean;
    caseInsensitive?: boolean;
    normalizeDocuments?: boolean;
    normalizePhone?: boolean;
  };
}

export interface ReconcileDatasetsOperation extends BaseOperation {
  type: "RECONCILE_DATASETS";
  datasetAId: string;
  datasetBId: string;
  keyColumns: string[];
  valueColumnA?: string;
  valueColumnB?: string;
  /** Monetary tolerance in cents (integer). */
  toleranceCents: number;
}

/** The discriminated union of all supported operations. */
export type Operation =
  | TrimWhitespaceOperation
  | NormalizeMultipleSpacesOperation
  | NormalizeCaseOperation
  | NormalizePhoneBrOperation
  | NormalizeDateOperation
  | NormalizeDocumentOperation
  | ValidateEmailOperation
  | ValidateCpfOperation
  | ValidateCnpjOperation
  | RemoveDuplicatesOperation
  | DropFullyEmptyRowsOperation
  | RenameColumnOperation
  | FilterRowsOperation
  | SortRowsOperation
  | SplitByValueOperation
  | FindReplaceOperation
  | RemoveAccentsOperation
  | FillEmptyOperation
  | DeleteColumnsOperation
  | MoveColumnOperation
  | SplitToColumnsOperation
  | MapColumnsOperation
  | MergeDatasetsOperation
  | CompareDatasetsOperation
  | ReconcileDatasetsOperation;

/** A validated, structured plan produced by the AI planner. */
export interface OperationPlan {
  version: 1;
  summary: string;
  operations: Operation[];
  warnings: string[];
}