import { describe, it, expect } from "vitest";
import {
  MAX_RECIPES,
  MAX_RECIPE_NAME_LENGTH,
  addRecipe,
  createRecipe,
  parseRecipes,
  recipeCompatibility,
  recipeToPlan,
  removeRecipe,
  serializeRecipes,
  type Recipe,
} from "./recipes";
import { executePlan } from "@/lib/transformations/engine";
import { makeDataset } from "@/tests/fixtures";
import type { Operation } from "@/types/operations";

const trim: Operation = { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] };
const upper: Operation = { type: "NORMALIZE_CASE", mode: "UPPER", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] };
const merge: Operation = { type: "MERGE_DATASETS", datasetIds: ["a", "b"], addSourceColumn: true };

const make = (name: string, ops: Operation[] = [trim]): Recipe => {
  const result = createRecipe(name, ops, new Date("2026-01-15T10:00:00Z"));
  if (!result.ok) throw new Error(result.error);
  return result.recipe;
};

describe("createRecipe", () => {
  it("creates a recipe with a trimmed name and a timestamp", () => {
    const recipe = make("  Limpeza mensal  ");
    expect(recipe.name).toBe("Limpeza mensal");
    expect(recipe.createdAt).toBe("2026-01-15T10:00:00.000Z");
    expect(recipe.id).toMatch(/^rcp_/);
    expect(recipe.operations).toEqual([trim]);
  });

  it("rejects an empty or oversized name", () => {
    expect(createRecipe("   ", [trim])).toMatchObject({ ok: false });
    expect(createRecipe("x".repeat(MAX_RECIPE_NAME_LENGTH + 1), [trim])).toMatchObject({ ok: false });
  });

  it("drops multi-file operations and refuses a recipe that ends up empty", () => {
    const mixed = createRecipe("Mista", [trim, merge]);
    expect(mixed.ok && mixed.recipe.operations).toEqual([trim]);
    expect(createRecipe("So multi", [merge])).toMatchObject({ ok: false });
  });

  it("rejects operations that fail the schema", () => {
    const bad = { type: "NORMALIZE_DATE", columns: [{ columnId: "a", columnName: "A" }], format: "DD-MM" } as unknown as Operation;
    expect(createRecipe("Ruim", [bad])).toMatchObject({ ok: false });
  });
});

describe("parseRecipes", () => {
  it("round-trips through storage", () => {
    const recipes = [make("A"), make("B", [trim, upper])];
    expect(parseRecipes(serializeRecipes(recipes))).toEqual(recipes);
  });

  it("treats missing, corrupted or non-list storage as empty", () => {
    expect(parseRecipes(null)).toEqual([]);
    expect(parseRecipes("")).toEqual([]);
    expect(parseRecipes("{nope")).toEqual([]);
    expect(parseRecipes('{"a":1}')).toEqual([]);
  });

  it("drops invalid entries but keeps the valid ones", () => {
    const good = make("Boa");
    const raw = JSON.stringify([
      good,
      { id: "x", name: "", createdAt: "t", operations: [trim] },
      { id: "y", name: "Sem ops", createdAt: "t", operations: [] },
      { id: "z", name: "Op inventada", createdAt: "t", operations: [{ type: "RUN_SHELL", cmd: "rm -rf /" }] },
      "lixo",
      null,
    ]);
    expect(parseRecipes(raw)).toEqual([good]);
  });

  it("never loads a stored multi-file operation", () => {
    const raw = JSON.stringify([{ id: "m", name: "Multi", createdAt: "t", operations: [merge] }]);
    expect(parseRecipes(raw)).toEqual([]);
  });

  it("caps the list", () => {
    const many = Array.from({ length: MAX_RECIPES + 10 }, (_, i) => make(`R${i}`));
    expect(parseRecipes(serializeRecipes(many))).toHaveLength(MAX_RECIPES);
  });
});

describe("addRecipe / removeRecipe", () => {
  it("puts the newest first and replaces a recipe saved under the same name", () => {
    const first = make("Mensal");
    const other = make("Outra");
    const replacement = make("  mensal ", [trim, upper]);

    const list = addRecipe(addRecipe([], first), other);
    expect(list.map((r) => r.name)).toEqual(["Outra", "Mensal"]);

    const replaced = addRecipe(list, replacement);
    expect(replaced.map((r) => r.name)).toEqual(["mensal", "Outra"]);
    expect(replaced[0].operations).toHaveLength(2);
  });

  it("removes by id", () => {
    const a = make("A");
    const b = make("B");
    expect(removeRecipe([a, b], a.id)).toEqual([b]);
  });
});

describe("recipes applied to another file", () => {
  const recipe = make("Limpar", [trim, upper]);

  it("runs on a file whose columns have a different order or ids, matched by name", () => {
    const other = makeDataset(
      [{ id: "col_cidade_0", name: "Cidade" }, { id: "col_nome_1", name: "Nome" }],
      [{ col_cidade_0: "SP", col_nome_1: "  ana " }],
    );
    const result = executePlan(other, recipeToPlan(recipe));

    expect(result.warnings).toEqual([]);
    expect(result.dataset.rows[0].col_nome_1).toBe("ANA");
    expect(result.dataset.rows[0].col_cidade_0).toBe("SP");
  });

  it("reports which steps do not fit before running", () => {
    const noName = [{ id: "col_x_0", name: "Outra" }];
    expect(recipeCompatibility(recipe, noName)).toMatchObject({ applicable: 0, total: 2 });
    expect(recipeCompatibility(recipe, noName).problems[0]).toContain("Nome");

    const fits = [{ id: "col_nome_0", name: "Nome" }];
    expect(recipeCompatibility(recipe, fits)).toEqual({ applicable: 2, total: 2, problems: [] });
  });

  it("skips the steps that do not fit without damaging the data", () => {
    const partial = make("Parcial", [trim, { type: "SORT_ROWS", columnId: "nada", columnName: "Inexistente", direction: "ASC" }]);
    const dataset = makeDataset([{ id: "col_nome_0", name: "Nome" }], [{ col_nome_0: " b " }, { col_nome_0: "a" }]);

    const result = executePlan(dataset, recipeToPlan(partial));

    expect(result.warnings).toHaveLength(1);
    expect(result.dataset.rows.map((r) => r.col_nome_0)).toEqual(["b", "a"]); // trimmed, not re-sorted
  });
});
