/**
 * Shared, memoized dataset analysis.
 *
 * Profiling, the health score and the diagnosis each scan every cell, and
 * several screens need them. Results are cached per Dataset OBJECT in
 * WeakMaps: datasets are immutable (every operation returns a new object), so
 * the cache never goes stale, is shared by all screens, and is garbage
 * collected together with the dataset it describes.
 */

import type { Dataset } from "@/types/dataset";
import { profileDataset, type DatasetProfile } from "@/lib/profiler/profile-dataset";
import { calculateDataHealth, type DataHealth } from "@/lib/quality/calculate-data-health";
import { diagnoseDataset, type QualityDiagnosis } from "@/lib/quality/diagnose";

function memoize<T>(compute: (dataset: Dataset) => T): (dataset: Dataset) => T {
  const cache = new WeakMap<Dataset, T>();
  return (dataset) => {
    const hit = cache.get(dataset);
    if (hit !== undefined) return hit;
    const value = compute(dataset);
    cache.set(dataset, value);
    return value;
  };
}

export const getProfile: (dataset: Dataset) => DatasetProfile = memoize(profileDataset);

// The profile already inferred every column's type: reuse it instead of
// inferring them all a second time.
export const getHealth: (dataset: Dataset) => DataHealth = memoize((dataset) =>
  calculateDataHealth(
    dataset,
    new Map(getProfile(dataset).columns.map((column) => [column.columnId, column.inferredType])),
  ),
);

export const getDiagnosis: (dataset: Dataset) => QualityDiagnosis = memoize((dataset) =>
  diagnoseDataset(dataset, getProfile(dataset)),
);
