import { describe, it, expect } from "vitest";
import { applyMapColumns } from "./map-columns";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_a", name: "A" },
  { id: "c_b", name: "B" },
];

describe("applyMapColumns (MAP_COLUMNS)", () => {
  it("renames mapped columns", () => {
    const dataset = makeDataset(columns, [{ c_a: "x", c_b: "y" }]);
    const { dataset: result } = applyMapColumns(dataset, {
      type: "MAP_COLUMNS",
      mappings: [
        { sourceColumnId: "c_a", targetName: "Primeiro" },
        { sourceColumnId: "c_b", targetName: "Segundo" },
      ],
    });
    expect(result.columns.find((c) => c.id === "c_a")?.name).toBe("Primeiro");
    expect(result.columns.find((c) => c.id === "c_b")?.name).toBe("Segundo");
  });

  it("leaves unmapped columns unchanged", () => {
    const dataset = makeDataset(columns, [{ c_a: "x", c_b: "y" }]);
    const { dataset: result } = applyMapColumns(dataset, {
      type: "MAP_COLUMNS",
      mappings: [{ sourceColumnId: "c_a", targetName: "Primeiro" }],
    });
    expect(result.columns.find((c) => c.id === "c_b")?.name).toBe("B");
  });

  it("does not change cell values", () => {
    const dataset = makeDataset(columns, [{ c_a: "x", c_b: "y" }]);
    const { dataset: result, changes } = applyMapColumns(dataset, {
      type: "MAP_COLUMNS",
      mappings: [{ sourceColumnId: "c_a", targetName: "Primeiro" }],
    });
    expect(result.rows[0].c_a).toBe("x");
    expect(changes).toEqual([]);
  });

  it("refuses to create two columns with the same name", () => {
    const dataset = makeDataset(columns, []);
    // Onto an existing, untouched column...
    expect(() =>
      applyMapColumns(dataset, { type: "MAP_COLUMNS", mappings: [{ sourceColumnId: "c_a", targetName: "b" }] }),
    ).toThrow(/Já existe uma coluna chamada/);
    // ...or two mappings onto the same new name.
    expect(() =>
      applyMapColumns(dataset, {
        type: "MAP_COLUMNS",
        mappings: [
          { sourceColumnId: "c_a", targetName: "Igual" },
          { sourceColumnId: "c_b", targetName: "igual" },
        ],
      }),
    ).toThrow(/Já existe uma coluna chamada/);
  });

  it("allows swapping two names in one operation", () => {
    const dataset = makeDataset(columns, []);
    const { dataset: result } = applyMapColumns(dataset, {
      type: "MAP_COLUMNS",
      mappings: [
        { sourceColumnId: "c_a", targetName: "B" },
        { sourceColumnId: "c_b", targetName: "A" },
      ],
    });
    expect(result.columns.map((c) => c.name)).toEqual(["B", "A"]);
  });
});
