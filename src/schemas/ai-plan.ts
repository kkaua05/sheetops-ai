/**
 * Zod schemas for the AI planning API.
 *
 * These validate the request body and the Groq response. Every Groq response
 * MUST pass through `operationPlanSchema` before any operation is executed.
 */

import "./zod-config";
import { z } from "zod";
import { operationSchema } from "./operations";
import { LIMITS } from "@/config/limits";
import { isPersonalDataValue } from "@/lib/spreadsheet/header-detection";

// Tallies are bounded by the most rows a (merged) workspace can hold.
const count = z.number().int().min(0).max(LIMITS.MAX_ROWS * LIMITS.MAX_FILES_PER_OPERATION);

/** Aggregate counts describing a column's content. No values, only tallies. */
export const aiColumnStatsSchema = z.object({
  edgeWhitespace: count,
  multipleSpaces: count,
  allUpper: count,
  allLower: count,
  mixedCase: count,
  validEmail: count,
  validCpf: count,
  validCnpj: count,
  validPhone: count,
  dateBr: count,
  dateIso: count,
  dateUs: count,
  numeric: count,
});

/** A minimized, sanitized column profile sent to the AI. */
export const aiColumnProfileSchema = z.object({
  columnId: z.string().min(1).max(LIMITS.MAX_COLUMN_NAME_LENGTH + 24),
  // A column "named" like an e-mail, CPF or phone is a cell value (the file had
  // no header line). The server refuses to forward it to the provider, whatever
  // client sent it.
  name: z
    .string()
    .min(1)
    .max(LIMITS.MAX_COLUMN_NAME_LENGTH)
    .refine((name) => !isPersonalDataValue(name), "Column name looks like personal data."),
  inferredType: z.enum([
    "string",
    "number",
    "date",
    "boolean",
    "email",
    "phone",
    "document",
    "unknown",
  ]),
  nonEmpty: count,
  empty: count,
  unique: count,
  /** Tallies over `sampleSize` rows; absent for clients that don't send them. */
  stats: aiColumnStatsSchema.optional(),
});

/** A minimized, sanitized dataset profile sent to the AI. */
export const aiDatasetProfileSchema = z.object({
  datasetId: z.string().min(1).max(100),
  name: z.string().min(1).max(255),
  rowCount: count,
  columnCount: z.number().int().min(0).max(LIMITS.MAX_COLUMNS),
  /** Rows scanned to compute the per-column `stats` (evenly spaced sample). */
  sampleSize: count.optional(),
  /** Rows where every cell is empty / rows repeated entirely (sample-based). */
  emptyRows: count.optional(),
  duplicateRows: count.optional(),
  columns: z.array(aiColumnProfileSchema).max(LIMITS.MAX_COLUMNS),
});

/** The request body for `POST /api/ai/plan`. */
export const aiPlanRequestSchema = z.object({
  prompt: z.string().min(1).max(LIMITS.MAX_PROMPT_LENGTH),
  datasets: z.array(aiDatasetProfileSchema).min(1).max(10),
});

/** The validated operation plan returned by Groq. */
export const operationPlanSchema = z.object({
  version: z.literal(1),
  summary: z.string().min(1).max(2000),
  operations: z.array(operationSchema).max(20),
  warnings: z.array(z.string().max(500)).max(50),
});

export type AiPlanRequest = z.infer<typeof aiPlanRequestSchema>;
export type AiDatasetProfile = z.infer<typeof aiDatasetProfileSchema>;
export type OperationPlanSchema = z.infer<typeof operationPlanSchema>;