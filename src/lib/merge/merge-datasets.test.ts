import { describe, it, expect } from "vitest";
import { mergeDatasets } from "./merge-datasets";
import { makeDataset } from "@/tests/fixtures";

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
});
