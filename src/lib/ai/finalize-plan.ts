/**
 * Semantic validation of an AI plan.
 *
 * Zod only proves that a plan has the right SHAPE. A model can still return a
 * well-formed operation that references a column that does not exist, one that
 * belongs to another file, or an operation the planner never offered. This
 * step checks the plan against the dataset profile that was actually sent:
 *
 * - multi-dataset operations are removed (they have dedicated screens);
 * - column references are resolved (exact id, else unique name) and fixed up;
 * - operations that cannot be resolved are dropped, each with a warning, so
 *   the user sees exactly what was ignored and why;
 * - exact repeats of an operation are dropped (models sometimes loop);
 * - an empty plan always carries an explanation.
 *
 * The plan targets the FIRST dataset of the request.
 */

import type { AiDatasetProfile, OperationPlanSchema } from "@/schemas/ai-plan";
import type { Operation } from "@/types/operations";
import { MULTI_DATASET_OPERATION_TYPES } from "@/types/operations";
import { resolveOperationColumns } from "@/lib/transformations/resolve-columns";

/** Maximum number of warnings a plan may carry (mirrors `operationPlanSchema`). */
const MAX_WARNINGS = 50;

export function finalizePlan(
  plan: OperationPlanSchema,
  dataset: AiDatasetProfile,
): OperationPlanSchema {
  const columns = dataset.columns.map((column) => ({
    id: column.columnId,
    name: column.name,
  }));

  const operations: Operation[] = [];
  const warnings = [...plan.warnings];
  const seen = new Set<string>();

  for (const candidate of plan.operations) {
    const operation = candidate as Operation;

    if ((MULTI_DATASET_OPERATION_TYPES as readonly string[]).includes(operation.type)) {
      warnings.push(
        `Operação ${operation.type} ignorada: use os módulos Consolidar, Comparar ou Reconciliar para trabalhar com vários arquivos.`,
      );
      continue;
    }

    const resolved = resolveOperationColumns(operation, columns);
    if (!resolved.ok) {
      warnings.push(`Operação ${operation.type} ignorada: ${resolved.message}`);
      continue;
    }

    // Compare AFTER resolution so a remapped repeat is also caught.
    const fingerprint = JSON.stringify({ ...resolved.operation, description: undefined });
    if (seen.has(fingerprint)) {
      warnings.push(`Operação ${operation.type} repetida foi ignorada.`);
      continue;
    }
    seen.add(fingerprint);
    operations.push(resolved.operation);
  }

  if (operations.length === 0 && warnings.length === 0) {
    warnings.push("Nenhuma operação aplicável foi encontrada para esta instrução.");
  }

  return {
    ...plan,
    operations: operations as OperationPlanSchema["operations"],
    warnings: warnings.slice(0, MAX_WARNINGS),
  };
}
