import { describe, it, expect } from "vitest";
import { applyOperation, executePlan } from "./engine";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";
import type { Operation, OperationPlan } from "@/types/operations";

const columns = [
  { id: "c_id", name: "ID" },
  { id: "c_name", name: "Nome" },
];

const plan = (operations: OperationPlan["operations"]): OperationPlan => ({
  version: 1,
  summary: "teste",
  operations,
  warnings: [],
});

describe("executePlan - column validation", () => {
  const dataset = makeDataset(columns, [
    { c_id: "1", c_name: "A" },
    { c_id: "2", c_name: "B" },
    { c_id: "3", c_name: "C" },
  ]);

  it("does not collapse the dataset when an operation targets a column that does not exist", () => {
    const result = executePlan(
      dataset,
      plan([
        {
          type: "REMOVE_DUPLICATES",
          strategy: "KEEP_FIRST",
          keyColumns: [{ columnId: "col_inventada", columnName: "Coluna Inventada" }],
        },
      ]),
    );
    expect(result.dataset.rows).toHaveLength(3);
    expect(result.rowsRemoved).toBe(0);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].code).toBe("OPERATION_FAILED");
    expect(result.warnings[0].message).toContain("Coluna Inventada");
    expect(result.warnings[0].message).toContain("Operação 1");
  });

  it("recovers a wrong id by unique column name", () => {
    const result = executePlan(
      dataset,
      plan([
        {
          type: "REMOVE_DUPLICATES",
          strategy: "KEEP_FIRST",
          keyColumns: [{ columnId: "id_errado", columnName: "id" }],
        },
      ]),
    );
    expect(result.warnings).toHaveLength(0);
    expect(result.dataset.rows).toHaveLength(3);
  });

  it("keeps running later operations after one fails", () => {
    const messy = makeDataset(columns, [{ c_id: "1", c_name: "  ana  " }]);
    const result = executePlan(
      messy,
      plan([
        { type: "SORT_ROWS", columnId: "nada", columnName: "Nada", direction: "ASC" },
        { type: "TRIM_WHITESPACE", columns: [{ columnId: "c_name", columnName: "Nome" }] },
      ]),
    );
    expect(result.warnings).toHaveLength(1);
    expect(result.dataset.rows[0].c_name).toBe("ana");
    expect(result.cellsChanged).toBe(1);
  });

  it("explains that multi-file operations belong to the dedicated modules", () => {
    const result = executePlan(
      dataset,
      plan([{ type: "MERGE_DATASETS", datasetIds: ["a", "b"], addSourceColumn: true }]),
    );
    expect(result.warnings[0].message).toContain("Consolidar");
    expect(result.dataset).toBe(dataset);
  });

  it("applyOperation throws for unresolved columns", () => {
    expect(() =>
      applyOperation(dataset, {
        type: "FILTER_ROWS",
        columnId: "x",
        columnName: "Nada",
        equals: "1",
      }),
    ).toThrow(/Nada/);
  });
});

describe("executePlan - large change sets", () => {
  it("reports exact counts, caps the recorded detail and does not overflow the stack", () => {
    const rowCount = 60_000;
    const rows = Array.from({ length: rowCount }, (_, i) => ({ c_id: ` ${i} `, c_name: "  x  " }));
    const result = executePlan(
      makeDataset(columns, rows),
      plan([
        {
          type: "TRIM_WHITESPACE",
          columns: [
            { columnId: "c_id", columnName: "ID" },
            { columnId: "c_name", columnName: "Nome" },
          ],
        },
      ]),
    );
    expect(result.warnings).toEqual([]);
    expect(result.cellsChanged).toBe(rowCount * 2);
    expect(result.changes).toHaveLength(LIMITS.MAX_RECORDED_CHANGES);
    expect(result.dataset.rows[0].c_id).toBe("0");
  });
});

describe("FILTER_ROWS with surrounding spaces", () => {
  it("ignores spaces around the cell value and around the wanted value", () => {
    const dataset = makeDataset(columns, [
      { c_id: "1", c_name: " 420MB " },
      { c_id: "2", c_name: "220MB" },
      { c_id: "3", c_name: "420MB" },
    ]);
    const result = executePlan(
      dataset,
      plan([{ type: "FILTER_ROWS", columnId: "c_name", columnName: "Nome", equals: " 420MB" }]),
    );
    expect(result.dataset.rows.map((r) => r.c_id)).toEqual(["1", "3"]);
  });
});


describe("executePlan - cellsAligned", () => {
  const dataset = makeDataset(columns, [
    { c_id: "1", c_name: " A " },
    { c_id: "2", c_name: "B" },
    { c_id: "2", c_name: "B" },
  ]);
  const trim: Operation = { type: "TRIM_WHITESPACE", columns: [{ columnId: "c_name", columnName: "Nome" }] };
  const dedupe: Operation = {
    type: "REMOVE_DUPLICATES",
    strategy: "KEEP_FIRST",
    keyColumns: [{ columnId: "c_id", columnName: "ID" }],
  };
  const sort: Operation = { type: "SORT_ROWS", columnId: "c_name", columnName: "Nome", direction: "DESC" };

  it("stays true when only cell values change", () => {
    expect(executePlan(dataset, plan([trim])).cellsAligned).toBe(true);
  });

  it("becomes false when rows are removed or reordered after cells changed", () => {
    expect(executePlan(dataset, plan([trim, dedupe])).cellsAligned).toBe(false);
    expect(executePlan(dataset, plan([trim, sort])).cellsAligned).toBe(false);
  });

  it("stays true when the row layout changes first and cells change afterwards", () => {
    const result = executePlan(dataset, plan([dedupe, trim]));
    expect(result.cellsAligned).toBe(true);
    expect(result.dataset.rows).toHaveLength(2);
  });

  it("ignores a layout operation that failed", () => {
    const broken: Operation = {
      type: "REMOVE_DUPLICATES",
      strategy: "KEEP_FIRST",
      keyColumns: [{ columnId: "nao_existe", columnName: "Fantasma" }],
    };
    const result = executePlan(dataset, plan([trim, broken]));
    expect(result.warnings).toHaveLength(1);
    expect(result.cellsAligned).toBe(true);
  });
});
