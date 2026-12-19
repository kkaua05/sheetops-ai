/**
 * Sanitization of AI context.
 *
 * No raw cell values or samples are ever sent to Groq. The AI never needs to
 * know the identity of individual records — only column names, inferred
 * types, and aggregate statistics (row/empty/unique counts plus tallies such
 * as "how many values have extra spaces", see `column-stats.ts`).
 */

import type { Dataset } from "@/types/dataset";
import type { DatasetProfile } from "@/lib/profiler/profile-dataset";
import type { AiDatasetProfile } from "@/schemas/ai-plan";
import { LIMITS } from "@/config/limits";
import { computeColumnStats, computeRowStats, sampleRows } from "@/lib/ai/column-stats";

/** Neutral label standing in for the real file name. */
export const AI_DATASET_LABEL = "planilha";

/**
 * Build a minimized, sanitized dataset profile for the AI.
 *
 * Only column names, inferred types, and aggregate statistics are sent.
 * No raw cell values are included.
 */
export function sanitizeDatasetProfile(
  profile: DatasetProfile,
  dataset: Dataset,
): AiDatasetProfile {
  const rows = sampleRows(dataset);
  const columns = profile.columns
    .slice(0, LIMITS.MAX_AI_COLUMNS)
    .map((column) => ({
      columnId: column.columnId,
      name: column.name,
      inferredType: column.inferredType,
      nonEmpty: column.nonEmpty,
      empty: column.empty,
      unique: column.unique,
      stats: computeColumnStats(rows, column.columnId),
    }));
  const { emptyRows, duplicateRows } = computeRowStats(
    rows,
    columns.map((column) => column.columnId),
  );

  return {
    datasetId: profile.datasetId,
    // The file name is never sent: it often carries people or company names.
    name: AI_DATASET_LABEL,
    rowCount: profile.rowCount,
    columnCount: profile.columnCount,
    sampleSize: rows.length,
    emptyRows,
    duplicateRows,
    columns,
  };
}

/**
 * Sanitize a list of dataset profiles for the AI, enforcing the dataset limit.
 */
export function sanitizeDatasetProfiles(
  profiles: Array<{ profile: DatasetProfile; dataset: Dataset }>,
): AiDatasetProfile[] {
  return profiles
    .slice(0, LIMITS.MAX_AI_DATASETS)
    .map(({ profile, dataset }) => sanitizeDatasetProfile(profile, dataset));
}