/**
 * Sharing recipes as a file.
 *
 * A recipe is a list of whitelisted operations plus a name: no cell values and
 * no file name. The shared file holds only that, so a colleague can import the
 * same cleaning. The text that arrives is untrusted: it is size-capped before
 * parsing, and every recipe is rebuilt through `createRecipe` (the same
 * operation schema as AI plans), with a fresh id and date. Nothing in the file
 * is executed or trusted as-is.
 */

import {
  MAX_RECIPES,
  addRecipe,
  createRecipe,
  type Recipe,
} from "@/lib/recipes/recipes";

export const RECIPE_FILE_KIND = "sheetops-recipes";
export const RECIPE_FILE_VERSION = 1;
/** Far above any real recipe file (50 recipes of 20 operations is ~100 KB). */
export const MAX_RECIPE_FILE_BYTES = 256 * 1024;

export function serializeRecipeFile(recipes: Recipe[]): string {
  return JSON.stringify(
    {
      kind: RECIPE_FILE_KIND,
      version: RECIPE_FILE_VERSION,
      recipes: recipes.map(({ name, operations }) => ({ name, operations })),
    },
    null,
    2,
  );
}

/** A name that is safe for a download and says what is inside. */
export function recipeFileName(recipes: Recipe[]): string {
  if (recipes.length === 1) {
    const slug = recipes[0].name
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50);
    return `receita-${slug || "sheetops"}.json`;
  }
  return "receitas-sheetops.json";
}

export type ParsedRecipeFile =
  | { ok: true; recipes: Recipe[]; skipped: number }
  | { ok: false; error: string };

const NOT_A_RECIPE_FILE = "Este arquivo não é uma receita do SheetOps.";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Read a shared recipe file. Entries that are invalid are counted in `skipped`
 * instead of failing the whole import; a file with nothing usable is an error.
 */
export function parseRecipeFile(text: string, now = new Date()): ParsedRecipeFile {
  // Characters, not bytes, but the cap is a safety net, not an exact quota.
  if (text.length > MAX_RECIPE_FILE_BYTES) {
    return { ok: false, error: "O arquivo é grande demais para ser uma receita." };
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: NOT_A_RECIPE_FILE };
  }
  if (!isRecord(data) || data.kind !== RECIPE_FILE_KIND || !Array.isArray(data.recipes)) {
    return { ok: false, error: NOT_A_RECIPE_FILE };
  }
  if (typeof data.version !== "number" || data.version > RECIPE_FILE_VERSION) {
    return {
      ok: false,
      error: "Este arquivo foi criado por uma versão mais nova do SheetOps. Atualize o aplicativo para importá-lo.",
    };
  }

  const recipes: Recipe[] = [];
  let skipped = 0;
  data.recipes.forEach((entry: unknown, index) => {
    if (index >= MAX_RECIPES) {
      skipped += 1;
      return;
    }
    if (!isRecord(entry) || typeof entry.name !== "string" || !Array.isArray(entry.operations)) {
      skipped += 1;
      return;
    }
    if (!entry.operations.every(isRecord)) {
      skipped += 1;
      return;
    }
    const created = createRecipe(entry.name, entry.operations as never, now);
    // A recipe that lost operations on the way (multi-file ones cannot be
    // replayed) is not what the author shared: skip it rather than import half.
    if (!created.ok || created.recipe.operations.length !== entry.operations.length) {
      skipped += 1;
      return;
    }
    recipes.push(created.recipe);
  });

  if (recipes.length === 0) {
    return { ok: false, error: "Nenhuma receita válida foi encontrada no arquivo." };
  }
  return { ok: true, recipes, skipped };
}

export type MergeImportedResult =
  | { ok: true; recipes: Recipe[]; added: number; replaced: number }
  | { ok: false; error: string };

/**
 * Add imported recipes to the saved ones. A recipe with the same name as a saved
 * one replaces it (as saving does). Importing never silently evicts the user's
 * own recipes: past the limit it refuses.
 */
export function mergeImportedRecipes(saved: Recipe[], imported: Recipe[]): MergeImportedResult {
  const key = (recipe: Recipe) => recipe.name.trim().toLowerCase();
  const savedNames = new Set(saved.map(key));
  const importedNames = new Set(imported.map(key));
  const replaced = [...importedNames].filter((name) => savedNames.has(name)).length;
  const total = new Set([...savedNames, ...importedNames]).size;
  if (total > MAX_RECIPES) {
    return {
      ok: false,
      error: `Você pode ter no máximo ${MAX_RECIPES} receitas. Exclua algumas antes de importar.`,
    };
  }

  // Oldest first, so the file's first recipe ends up first in the list.
  let merged = saved;
  for (const recipe of [...imported].reverse()) merged = addRecipe(merged, recipe);
  return { ok: true, recipes: merged, added: importedNames.size - replaced, replaced };
}
