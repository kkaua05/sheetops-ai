/**
 * Zod schemas for the AI planning API.
 *
 * These validate the request body and the Groq response. Every Groq response
 * MUST pass through `operationPlanSchema` before any operation is executed.
 */

import { z } from "zod";
import { operationSchema } from "./operations";

const count = z.number().int().min(0);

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
  columnId: z.string().min(1),
  name: z.string().min(1),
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
  nonEmpty: z.number().int().min(0),
  empty: z.number().int().min(0),
  unique: z.number().int().min(0),
  /** Tallies over `sampleSize` rows; absent for clients that don't send them. */
  stats: aiColumnStatsSchema.optional(),
});

/** A minimized, sanitized dataset profile sent to the AI. */
export const aiDatasetProfileSchema = z.object({
  datasetId: z.string().min(1),
  name: z.string().min(1),
  rowCount: z.number().int().min(0),
  columnCount: z.number().int().min(0),
  /** Rows scanned to compute the per-column `stats` (evenly spaced sample). */
  sampleSize: z.number().int().min(0).optional(),
  /** Rows where every cell is empty / rows repeated entirely (sample-based). */
  emptyRows: z.number().int().min(0).optional(),
  duplicateRows: z.number().int().min(0).optional(),
  columns: z.array(aiColumnProfileSchema).max(100),
});

/** The request body for `POST /api/ai/plan`. */
export const aiPlanRequestSchema = z.object({
  prompt: z.string().min(1).max(2000),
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