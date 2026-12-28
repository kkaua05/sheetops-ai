/**
 * Zod schemas for the operation whitelist.
 *
 * These schemas validate both AI-generated operation plans and any
 * client-submitted plans. They mirror the TypeScript types in
 * `@/types/operations` and are the single source of truth for runtime
 * validation of untrusted input.
 */

import "./zod-config";
import { z } from "zod";
import { DATE_FORMATS } from "@/types/operations";
import { LIMITS } from "@/config/limits";

/**
 * Every string is bounded: these schemas validate untrusted input (model
 * output, client plans, localStorage), and unbounded strings are a memory and
 * cost lever.
 */
const NAME_MAX = LIMITS.MAX_COLUMN_NAME_LENGTH;
/** Column ids are `col_<slug>_<index>`: the slug is at most a column name long. */
const ID_MAX = NAME_MAX + 24;
const DATASET_ID_MAX = 100;
const idString = z.string().min(1).max(ID_MAX);
const nameString = z.string().min(1).max(NAME_MAX);
const datasetIdString = z.string().min(1).max(DATASET_ID_MAX);

/** A column target referenced by id and name. */
export const columnTargetSchema = z.object({
  columnId: idString,
  columnName: nameString,
});

/** Case normalization modes. */
export const caseModeSchema = z.enum(["UPPER", "LOWER", "TITLE"]);

/** Duplicate removal strategy. */
export const duplicateStrategySchema = z.enum(["KEEP_FIRST", "KEEP_LAST"]);

/** Sort direction. */
export const sortDirectionSchema = z.enum(["ASC", "DESC"]);

/** Shared optional description field. */
const baseOperationSchema = z.object({
  description: z.string().max(500).optional(),
});

export const trimWhitespaceSchema = baseOperationSchema.extend({
  type: z.literal("TRIM_WHITESPACE"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const normalizeMultipleSpacesSchema = baseOperationSchema.extend({
  type: z.literal("NORMALIZE_MULTIPLE_SPACES"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const normalizeCaseSchema = baseOperationSchema.extend({
  type: z.literal("NORMALIZE_CASE"),
  columns: z.array(columnTargetSchema).min(1).max(100),
  mode: caseModeSchema,
});

export const normalizePhoneBrSchema = baseOperationSchema.extend({
  type: z.literal("NORMALIZE_PHONE_BR"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const normalizeDateSchema = baseOperationSchema.extend({
  type: z.literal("NORMALIZE_DATE"),
  columns: z.array(columnTargetSchema).min(1).max(100),
  format: z.enum(DATE_FORMATS),
});

export const normalizeDocumentSchema = baseOperationSchema.extend({
  type: z.literal("NORMALIZE_DOCUMENT"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const validateEmailSchema = baseOperationSchema.extend({
  type: z.literal("VALIDATE_EMAIL"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const validateCpfSchema = baseOperationSchema.extend({
  type: z.literal("VALIDATE_CPF"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const validateCnpjSchema = baseOperationSchema.extend({
  type: z.literal("VALIDATE_CNPJ"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const removeDuplicatesSchema = baseOperationSchema.extend({
  type: z.literal("REMOVE_DUPLICATES"),
  keyColumns: z.array(columnTargetSchema).min(1).max(100),
  strategy: duplicateStrategySchema,
});

export const dropFullyEmptyRowsSchema = baseOperationSchema.extend({
  type: z.literal("DROP_FULLY_EMPTY_ROWS"),
});

export const renameColumnSchema = baseOperationSchema.extend({
  type: z.literal("RENAME_COLUMN"),
  columnId: idString,
  from: nameString,
  to: nameString,
});

export const filterRowsSchema = baseOperationSchema.extend({
  type: z.literal("FILTER_ROWS"),
  columnId: idString,
  columnName: nameString,
  equals: z.string().max(1_000),
});

export const sortRowsSchema = baseOperationSchema.extend({
  type: z.literal("SORT_ROWS"),
  columnId: idString,
  columnName: nameString,
  direction: sortDirectionSchema,
});

export const splitByValueSchema = baseOperationSchema.extend({
  type: z.literal("SPLIT_BY_VALUE"),
  columnId: idString,
  columnName: nameString,
  delimiter: z.string().min(1).max(10),
});

export const findReplaceSchema = baseOperationSchema.extend({
  type: z.literal("FIND_REPLACE"),
  columns: z.array(columnTargetSchema).min(1).max(100),
  find: z.string().min(1).max(1_000),
  replaceWith: z.string().max(1_000),
  matchCase: z.boolean(),
  wholeCell: z.boolean(),
});

export const removeAccentsSchema = baseOperationSchema.extend({
  type: z.literal("REMOVE_ACCENTS"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const fillEmptySchema = baseOperationSchema.extend({
  type: z.literal("FILL_EMPTY"),
  columns: z.array(columnTargetSchema).min(1).max(100),
  value: z.string().min(1).max(1_000),
});

export const deleteColumnsSchema = baseOperationSchema.extend({
  type: z.literal("DELETE_COLUMNS"),
  columns: z.array(columnTargetSchema).min(1).max(100),
});

export const moveColumnSchema = baseOperationSchema.extend({
  type: z.literal("MOVE_COLUMN"),
  columnId: idString,
  columnName: nameString,
  toPosition: z.number().int().min(1).max(LIMITS.MAX_COLUMNS),
});

export const splitToColumnsSchema = baseOperationSchema.extend({
  type: z.literal("SPLIT_TO_COLUMNS"),
  columnId: idString,
  columnName: nameString,
  delimiter: z.string().min(1).max(10),
  maxParts: z.number().int().min(2).max(LIMITS.MAX_SPLIT_PARTS),
  keepOriginal: z.boolean(),
});

export const mapColumnsSchema = baseOperationSchema.extend({
  type: z.literal("MAP_COLUMNS"),
  mappings: z
    .array(
      z.object({
        sourceColumnId: idString,
        targetName: nameString,
      }),
    )
    .min(1)
    .max(100),
});

export const mergeDatasetsSchema = baseOperationSchema.extend({
  type: z.literal("MERGE_DATASETS"),
  datasetIds: z.array(datasetIdString).min(2).max(10),
  columnMappings: z
    .record(datasetIdString, z.record(nameString, nameString).refine((m) => Object.keys(m).length <= 100))
    .refine((m) => Object.keys(m).length <= 10)
    .optional(),
  addSourceColumn: z.boolean(),
});

export const compareDatasetsSchema = baseOperationSchema.extend({
  type: z.literal("COMPARE_DATASETS"),
  datasetAId: datasetIdString,
  datasetBId: datasetIdString,
  keyColumns: z.array(nameString).min(1).max(100),
  normalize: z
    .object({
      trim: z.boolean().optional(),
      caseInsensitive: z.boolean().optional(),
      normalizeDocuments: z.boolean().optional(),
      normalizePhone: z.boolean().optional(),
    })
    .optional(),
});

export const reconcileDatasetsSchema = baseOperationSchema.extend({
  type: z.literal("RECONCILE_DATASETS"),
  datasetAId: datasetIdString,
  datasetBId: datasetIdString,
  keyColumns: z.array(nameString).min(1).max(100),
  valueColumnA: nameString.optional(),
  valueColumnB: nameString.optional(),
  toleranceCents: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
});

/** The discriminated union of all supported operations. */
export const operationSchema = z.discriminatedUnion("type", [
  trimWhitespaceSchema,
  normalizeMultipleSpacesSchema,
  normalizeCaseSchema,
  normalizePhoneBrSchema,
  normalizeDateSchema,
  normalizeDocumentSchema,
  validateEmailSchema,
  validateCpfSchema,
  validateCnpjSchema,
  removeDuplicatesSchema,
  dropFullyEmptyRowsSchema,
  renameColumnSchema,
  filterRowsSchema,
  sortRowsSchema,
  splitByValueSchema,
  findReplaceSchema,
  removeAccentsSchema,
  fillEmptySchema,
  deleteColumnsSchema,
  moveColumnSchema,
  splitToColumnsSchema,
  mapColumnsSchema,
  mergeDatasetsSchema,
  compareDatasetsSchema,
  reconcileDatasetsSchema,
]);

export type OperationSchema = z.infer<typeof operationSchema>;