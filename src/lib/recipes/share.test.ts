import { describe, it, expect } from "vitest";
import { MAX_RECIPES, createRecipe, type Recipe } from "./recipes";
import {
  MAX_RECIPE_FILE_BYTES,
  RECIPE_FILE_KIND,
  mergeImportedRecipes,
  parseRecipeFile,
  recipeFileName,
  serializeRecipeFile,
} from "./share";
import type { Operation } from "@/types/operations";

const trim: Operation = { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] };
const replace: Operation = {
  type: "FIND_REPLACE",
  columns: [{ columnId: "col_uf_1", columnName: "UF" }],
  find: "SP",
  replaceWith: "São Paulo",
  matchCase: true,
  wholeCell: true,
};
const multi: Operation = { type: "MERGE_DATASETS", datasetIds: ["a", "b"], addSourceColumn: true };

const make = (name: string, ops: Operation[] = [trim]): Recipe => {
  const result = createRecipe(name, ops, new Date("2026-01-15T10:00:00Z"));
  if (!result.ok) throw new Error(result.error);
  return result.recipe;
};

const file = (recipes: unknown, over: Record<string, unknown> = {}) =>
  JSON.stringify({ kind: RECIPE_FILE_KIND, version: 1, recipes, ...over });

describe("serializeRecipeFile / parseRecipeFile", () => {
  it("round-trips recipes, giving them new ids and dates", () => {
    const original = [make("Limpeza mensal", [trim, replace]), make("Outra")];
    const parsed = parseRecipeFile(serializeRecipeFile(original), new Date("2027-02-01T00:00:00Z"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.skipped).toBe(0);
    expect(parsed.recipes.map((r) => r.name)).toEqual(["Limpeza mensal", "Outra"]);
    expect(parsed.recipes[0].operations).toEqual([trim, replace]);
    // The file never carries ids or dates, so nothing foreign survives.
    expect(parsed.recipes[0].id).not.toBe(original[0].id);
    expect(parsed.recipes[0].createdAt).toBe("2027-02-01T00:00:00.000Z");
    expect(serializeRecipeFile(original)).not.toContain(original[0].id);
  });

  it("rejects what is not a recipe file", () => {
    for (const text of ["", "not json", "[]", "{}", "null", file([make("A")], { kind: "other" }), file("x")]) {
      expect(parseRecipeFile(text)).toEqual({ ok: false, error: "Este arquivo não é uma receita do SheetOps." });
    }
  });

  it("refuses files from a newer version and oversized text", () => {
    const newer = parseRecipeFile(file([{ name: "A", operations: [trim] }], { version: 2 }));
    expect(newer).toMatchObject({ ok: false });
    expect(newer.ok === false && newer.error).toMatch(/versão mais nova/);
    expect(parseRecipeFile(file([{ name: "A", operations: [trim] }], { version: "1" }))).toMatchObject({ ok: false });
    const big = parseRecipeFile("x".repeat(MAX_RECIPE_FILE_BYTES + 1));
    expect(big.ok === false && big.error).toMatch(/grande demais/);
  });

  it("skips invalid entries and keeps the good ones", () => {
    const text = file([
      { name: "Boa", operations: [trim] },
      { name: "", operations: [trim] }, // no name
      { name: "Sem operações", operations: [] },
      { name: "Operação inventada", operations: [{ type: "RUN_SCRIPT", code: "alert(1)" }] },
      { name: "Campo faltando", operations: [{ type: "FIND_REPLACE", columns: [], find: "a" }] },
      { name: "Com multi", operations: [trim, multi] }, // cannot be replayed on one file
      { name: "Lixo", operations: [null, 3] },
      "texto solto",
      null,
    ]);
    const parsed = parseRecipeFile(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.recipes.map((r) => r.name)).toEqual(["Boa"]);
    expect(parsed.skipped).toBe(8);
  });

  it("is an error when nothing in the file is usable", () => {
    expect(parseRecipeFile(file([{ name: "x", operations: [{ type: "NOPE" }] }]))).toEqual({
      ok: false,
      error: "Nenhuma receita válida foi encontrada no arquivo.",
    });
  });

  it("never reads more than MAX_RECIPES entries", () => {
    const entries = Array.from({ length: MAX_RECIPES + 5 }, (_, i) => ({ name: `R${i}`, operations: [trim] }));
    const parsed = parseRecipeFile(file(entries));
    expect(parsed.ok && parsed.recipes.length).toBe(MAX_RECIPES);
    expect(parsed.ok && parsed.skipped).toBe(5);
  });

  it("does not let a prototype-polluting payload through", () => {
    const text = '{"kind":"sheetops-recipes","version":1,"__proto__":{"polluted":true},"recipes":[{"name":"A","operations":[{"type":"TRIM_WHITESPACE","columns":[{"columnId":"c","columnName":"C"}],"__proto__":{"polluted":true}}]}]}';
    parseRecipeFile(text);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("recipeFileName", () => {
  it("names a single recipe after itself, without accents or odd characters", () => {
    expect(recipeFileName([make("Limpeza Mensal: Clientes/Ação!")])).toBe("receita-limpeza-mensal-clientes-acao.json");
    expect(recipeFileName([make("???")])).toBe("receita-sheetops.json");
  });

  it("uses a generic name for several", () => {
    expect(recipeFileName([make("A"), make("B")])).toBe("receitas-sheetops.json");
  });
});

describe("mergeImportedRecipes", () => {
  it("adds new recipes and replaces same-named ones, counting both", () => {
    const saved = [make("Antiga"), make("Mensal", [trim])];
    const imported = [make("mensal", [replace]), make("Nova")];
    const merged = mergeImportedRecipes(saved, imported);
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.added).toBe(1);
    expect(merged.replaced).toBe(1);
    expect(merged.recipes.map((r) => r.name)).toEqual(["mensal", "Nova", "Antiga"]);
    expect(merged.recipes[0].operations).toEqual([replace]);
  });

  it("keeps the file's order at the top of the list", () => {
    const merged = mergeImportedRecipes([make("Saved")], [make("A"), make("B")]);
    expect(merged.ok && merged.recipes.map((r) => r.name)).toEqual(["A", "B", "Saved"]);
  });

  it("refuses to push the user's own recipes out past the limit", () => {
    const saved = Array.from({ length: MAX_RECIPES }, (_, i) => make(`S${i}`));
    const refused = mergeImportedRecipes(saved, [make("Extra")]);
    expect(refused).toMatchObject({ ok: false });
    // Replacing one of the same names stays within the limit.
    expect(mergeImportedRecipes(saved, [make("s0")]).ok).toBe(true);
  });
});

describe("parseRecipeFile on arbitrary input", () => {
  it("never throws, whatever the text or the JSON shape", () => {
    const shapes: unknown[] = [
      null, 0, "x", [], {}, { kind: RECIPE_FILE_KIND }, { kind: RECIPE_FILE_KIND, version: 1 },
      { kind: RECIPE_FILE_KIND, version: 1, recipes: null },
      { kind: RECIPE_FILE_KIND, version: 1, recipes: [[], 3, null, { name: 1 }, { name: "a", operations: "x" }] },
      { kind: RECIPE_FILE_KIND, version: 1, recipes: [{ name: "a", operations: [{ type: 5 }, [], "x"] }] },
      { kind: RECIPE_FILE_KIND, version: 1, recipes: [{ name: "a", operations: [{ type: "TRIM_WHITESPACE", columns: "x" }] }] },
      { kind: RECIPE_FILE_KIND, version: 1, recipes: [{ name: "a".repeat(500), operations: [] }] },
    ];
    for (const shape of shapes) {
      expect(() => parseRecipeFile(JSON.stringify(shape))).not.toThrow();
      expect(parseRecipeFile(JSON.stringify(shape)).ok).toBe(false);
    }
    for (const text of ["{", "}", "\u0000", "undefined", "[[[[", "{\"kind\":", "\ud800"]) {
      expect(() => parseRecipeFile(text)).not.toThrow();
    }
  });
});
