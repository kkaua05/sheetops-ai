/**
 * Recipes: reusable cleaning plans.
 *
 * People clean the same kind of sheet again and again (this month's export,
 * next month's export). A recipe stores a list of operations so the whole
 * cleaning can be replayed on a new file in one click. Columns are matched by
 * id first and then by unique name, so a recipe survives a different column
 * order or a re-exported file.
 *
 * Recipes live in the browser (localStorage) and are validated with the same
 * operation schema as AI plans every time they are read: whatever is in
 * storage is untrusted input.
 */

import "@/schemas/zod-config";
import { z } from "zod";
import { operationSchema } from "@/schemas/operations";
import {
  MULTI_DATASET_OPERATION_TYPES,
  type Operation,
  type OperationPlan,
} from "@/types/operations";
import { resolveOperationColumns, type ColumnLike } from "@/lib/transformations/resolve-columns";
import { generateId } from "@/lib/utils";

export const RECIPES_STORAGE_KEY = "sheetops-recipes";
export const MAX_RECIPES = 50;
export const MAX_RECIPE_NAME_LENGTH = 80;
export const MAX_RECIPE_OPERATIONS = 20;

export interface Recipe {
  id: string;
  name: string;
  /** ISO timestamp. */
  createdAt: string;
  operations: Operation[];
}

const recipeSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(MAX_RECIPE_NAME_LENGTH),
  createdAt: z.string().min(1),
  operations: z.array(operationSchema).min(1).max(MAX_RECIPE_OPERATIONS),
});

const isMultiDataset = (operation: Operation): boolean =>
  (MULTI_DATASET_OPERATION_TYPES as readonly string[]).includes(operation.type);

export type CreateRecipeResult =
  | { ok: true; recipe: Recipe }
  | { ok: false; error: string };

/** Build a recipe, rejecting anything that could not be replayed safely. */
export function createRecipe(name: string, operations: Operation[], now = new Date()): CreateRecipeResult {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { ok: false, error: "Dê um nome à receita." };
  if (trimmed.length > MAX_RECIPE_NAME_LENGTH) {
    return { ok: false, error: `O nome pode ter no máximo ${MAX_RECIPE_NAME_LENGTH} caracteres.` };
  }

  const replayable = operations.filter((operation) => !isMultiDataset(operation));
  if (replayable.length === 0) return { ok: false, error: "Não há operações para salvar." };
  if (replayable.length > MAX_RECIPE_OPERATIONS) {
    return { ok: false, error: `Uma receita pode ter no máximo ${MAX_RECIPE_OPERATIONS} operações.` };
  }

  const candidate = { id: generateId("rcp"), name: trimmed, createdAt: now.toISOString(), operations: replayable };
  const parsed = recipeSchema.safeParse(candidate);
  if (!parsed.success) return { ok: false, error: "As operações selecionadas não são válidas." };
  return { ok: true, recipe: parsed.data as Recipe };
}

/**
 * Read recipes from stored JSON. Corrupted JSON yields an empty list, and
 * individual invalid entries are dropped instead of poisoning the whole list.
 */
export function parseRecipes(raw: string | null): Recipe[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];

  const recipes: Recipe[] = [];
  for (const entry of data) {
    const parsed = recipeSchema.safeParse(entry);
    if (parsed.success && !parsed.data.operations.some((op) => isMultiDataset(op as Operation))) {
      recipes.push(parsed.data as Recipe);
    }
    if (recipes.length >= MAX_RECIPES) break;
  }
  return recipes;
}

export function serializeRecipes(recipes: Recipe[]): string {
  return JSON.stringify(recipes);
}

/** Add a recipe; saving under an existing name replaces it (newest first). */
export function addRecipe(recipes: Recipe[], recipe: Recipe): Recipe[] {
  const sameName = (other: Recipe) => other.name.trim().toLowerCase() === recipe.name.trim().toLowerCase();
  return [recipe, ...recipes.filter((other) => !sameName(other))].slice(0, MAX_RECIPES);
}

export function removeRecipe(recipes: Recipe[], id: string): Recipe[] {
  return recipes.filter((recipe) => recipe.id !== id);
}

export function recipeToPlan(recipe: Recipe): OperationPlan {
  return { version: 1, summary: recipe.name, operations: recipe.operations, warnings: [] };
}

export interface RecipeCompatibility {
  /** Operations whose columns all exist in the file. */
  applicable: number;
  total: number;
  /** One message per operation that cannot run on this file. */
  problems: string[];
}

/** Check, before running, how much of a recipe fits a given file. */
export function recipeCompatibility(recipe: Recipe, columns: ColumnLike[]): RecipeCompatibility {
  const problems: string[] = [];
  let applicable = 0;
  for (const operation of recipe.operations) {
    const resolved = resolveOperationColumns(operation, columns);
    if (resolved.ok) applicable += 1;
    else problems.push(resolved.message);
  }
  return { applicable, total: recipe.operations.length, problems };
}
