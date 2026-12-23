import { describe, it, expect } from "vitest";
import { mergeDatasets } from "./merge-datasets";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";

const op = (addSourceColumn: boolean, columnMappings?: Record<string, Record<string, string>>) => ({
  type: "MERGE_DATASETS" as const,
  datasetIds: [],
  addSourceColumn,
  columnMappings,
});

describe("mergeDatasets", () => {
  const a = makeDataset(
    [{ id: "a_nome", name: "Nome" }, { id: "a_email", name: "Email" }],
    [{ a_nome: "Ana", a_email: "ana@x.com" }],
    { id: "ds_a", name: "a.csv" },
  );
  const b = makeDataset(
    [{ id: "b_nome", name: "nome " }, { id: "b_email", name: "E-mail" }, { id: "b_obs", name: "Obs" }],
    [{ b_nome: "Bia", b_email: "bia@x.com", b_obs: "vip" }],
    { id: "ds_b", name: "b.csv" },
  );

  it("maps columns by header (case/space-insensitive) onto the base schema", () => {
    const { dataset } = mergeDatasets([a, b], op(false));
    expect(dataset.rows.map((r) => r.a_nome)).toEqual(["Ana", "Bia"]);
    expect(dataset.rows[1].a_email).toBeNull();
  });

  it("uses explicit column mappings", () => {
    const { dataset, warnings } = mergeDatasets([a, b], op(false, { ds_b: { "E-mail": "Email" } }));
    expect(dataset.rows[1].a_email).toBe("bia@x.com");
    expect(warnings.join(" ")).not.toContain("não possui as colunas");
  });

  it("warns about columns of later files that would otherwise be dropped silently", () => {
    const { warnings } = mergeDatasets([a, b], op(false, { ds_b: { "E-mail": "Email" } }));
    expect(warnings.some((w) => w.includes("b.csv") && w.includes("Obs"))).toBe(true);
  });

  it("warns about base columns missing in a later file and counts the rows", () => {
    const { warnings, warningRows } = mergeDatasets([a, b], op(false));
    expect(warnings.some((w) => w.includes("Email"))).toBe(true);
    expect(warningRows).toBe(1);
  });

  it("adds the source column when requested", () => {
    const { dataset } = mergeDatasets([a, b], op(true));
    const source = dataset.columns[dataset.columns.length - 1];
    expect(source.name).toBe("_source_file");
    expect(dataset.rows.map((r) => r[source.id])).toEqual(["a.csv", "b.csv"]);
  });

  it("requires at least one dataset", () => {
    expect(() => mergeDatasets([], op(false))).toThrow();
  });

  describe("limits", () => {
    const big = (id: string, rows: number) =>
      makeDataset([{ id: "c", name: "Nome" }], Array.from({ length: rows }, (_, i) => ({ c: `n${i}` })), { id, name: `${id}.csv` });

    it("refuses a result larger than the import row limit, naming both numbers", () => {
      const half = LIMITS.MAX_ROWS / 2;
      expect(() => mergeDatasets([big("x", half), big("y", half + 1)], op(false))).toThrowError(
        /50\.001 linhas e o limite é 50\.000/,
      );
    });

    it("accepts a result of exactly the row limit", () => {
      const half = LIMITS.MAX_ROWS / 2;
      const { dataset, totalRows } = mergeDatasets([big("x", half), big("y", half)], op(false));
      expect(totalRows).toBe(LIMITS.MAX_ROWS);
      expect(dataset.rows).toHaveLength(LIMITS.MAX_ROWS);
    });

    it("checks the limit before building anything (cheap to refuse)", () => {
      const start = performance.now();
      expect(() => mergeDatasets([big("x", LIMITS.MAX_ROWS), big("y", 1)], op(false))).toThrow();
      expect(performance.now() - start).toBeLessThan(500);
    });

    const wide = (columns: number) =>
      makeDataset(
        Array.from({ length: columns }, (_, i) => ({ id: `c${i}`, name: `Coluna ${i}` })),
        [{}],
        { id: "w", name: "w.csv" },
      );

    it("does not let the source column push the file past the column limit", () => {
      expect(() => mergeDatasets([wide(LIMITS.MAX_COLUMNS), wide(LIMITS.MAX_COLUMNS)], op(true))).toThrowError(
        /coluna de origem/,
      );
      // Without the source column the same merge is fine, and one column of room is enough.
      expect(mergeDatasets([wide(LIMITS.MAX_COLUMNS), wide(LIMITS.MAX_COLUMNS)], op(false)).dataset.columns).toHaveLength(
        LIMITS.MAX_COLUMNS,
      );
      expect(mergeDatasets([wide(LIMITS.MAX_COLUMNS - 1), wide(1)], op(true)).dataset.columns).toHaveLength(
        LIMITS.MAX_COLUMNS,
      );
    });
  });
});
