import { describe, expect, it } from "vitest";
import { describeChangedCells } from "./changed-cells";
import { executePlan } from "@/lib/transformations/engine";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";
import type { Operation, OperationPlan } from "@/types/operations";
import type { ProcessingResult } from "@/types/results";

const columns = [
  { id: "n", name: "Nome" },
  { id: "c", name: "Cidade" },
];
const target = (id: string, name: string) => ({ columnId: id, columnName: name });
const trim: Operation = { type: "TRIM_WHITESPACE", columns: [target("n", "Nome"), target("c", "Cidade")] };
const title: Operation = { type: "NORMALIZE_CASE", mode: "TITLE", columns: [target("n", "Nome")] };
const sortByName: Operation = { type: "SORT_ROWS", columnId: "n", columnName: "Nome", direction: "ASC" };
const dedupe: Operation = {
  type: "REMOVE_DUPLICATES",
  strategy: "KEEP_FIRST",
  keyColumns: [target("n", "Nome")],
};
const plan = (...operations: Operation[]): OperationPlan => ({ version: 1, summary: "t", operations, warnings: [] });

const dataset = makeDataset(columns, [
  { n: "  maria  ", c: "Recife" },
  { n: "Ana", c: " Natal " },
  { n: "joão", c: "Belém" },
]);

describe("describeChangedCells", () => {
  it("marks each changed cell with the value it had before", () => {
    const result = executePlan(dataset, plan(trim));
    const view = describeChangedCells(result, result.dataset);
    expect(view.kind).toBe("ready");
    if (view.kind !== "ready") return;
    expect(view.cellCount).toBe(2);
    expect(view.rowCount).toBe(2);
    expect(view.byRow.get(0)?.get("n")).toBe("  maria  ");
    expect(view.byRow.get(1)?.get("c")).toBe(" Natal ");
    expect(view.byRow.has(2)).toBe(false);
    expect(view.partial).toBe(false);
  });

  it("keeps the ORIGINAL value when a cell is edited by several steps", () => {
    const result = executePlan(dataset, plan(trim, title));
    const view = describeChangedCells(result, result.dataset);
    if (view.kind !== "ready") throw new Error("expected ready");
    // "  maria  " -> "maria" -> "Maria": before is the first one, not "maria".
    expect(view.byRow.get(0)?.get("n")).toBe("  maria  ");
    expect(result.dataset.rows[0].n).toBe("Maria");
    expect(view.byRow.get(2)?.get("n")).toBe("joão");
  });

  it("does not mark a cell that ended up exactly as it started", () => {
    const upper: Operation = { type: "NORMALIZE_CASE", mode: "UPPER", columns: [target("n", "Nome")] };
    const lower: Operation = { type: "NORMALIZE_CASE", mode: "LOWER", columns: [target("n", "Nome")] };
    const source = makeDataset(columns, [{ n: "ana", c: "x" }]);
    const result = executePlan(source, plan(upper, lower));
    expect(result.cellsChanged).toBe(2);
    expect(describeChangedCells(result, result.dataset)).toEqual({ kind: "none" });
  });

  it("is only valid for the exact dataset the result produced", () => {
    const result = executePlan(dataset, plan(trim));
    // Undo, another edit or another file: the table shows a different object.
    expect(describeChangedCells(result, dataset)).toEqual({ kind: "none" });
    expect(describeChangedCells(null, result.dataset)).toEqual({ kind: "none" });
    expect(describeChangedCells(undefined, result.dataset)).toEqual({ kind: "none" });
  });

  it("reports nothing when no cell changed", () => {
    const clean = makeDataset(columns, [{ n: "Ana", c: "Natal" }]);
    const result = executePlan(clean, plan(trim));
    expect(describeChangedCells(result, result.dataset)).toEqual({ kind: "none" });
  });

  it("refuses to point at cells after rows were reordered or removed", () => {
    for (const layoutOp of [sortByName, dedupe]) {
      const result = executePlan(dataset, plan(trim, layoutOp));
      expect(result.cellsAligned).toBe(false);
      expect(describeChangedCells(result, result.dataset)).toEqual({ kind: "unaligned" });
    }
  });

  it("still works when the rows were reordered BEFORE any cell changed", () => {
    const result = executePlan(dataset, plan(sortByName, trim));
    expect(result.cellsAligned).toBe(true);
    const view = describeChangedCells(result, result.dataset);
    if (view.kind !== "ready") throw new Error("expected ready");
    // After sorting (Ana, joão, "  maria  ") the padded name is on row 2.
    expect(view.byRow.get(2)?.get("n")).toBe("  maria  ");
    expect(result.dataset.rows[2].n).toBe("maria");
  });

  it("treats a result without alignment information as unreliable", () => {
    const result: ProcessingResult = { ...executePlan(dataset, plan(trim)), cellsAligned: undefined };
    expect(describeChangedCells(result, result.dataset)).toEqual({ kind: "unaligned" });
  });

  it("ignores entries that point outside the table", () => {
    const base = executePlan(dataset, plan(trim));
    const result: ProcessingResult = {
      ...base,
      changes: [
        ...base.changes,
        { rowIndex: 99, columnId: "n", columnName: "Nome", before: "x", after: "y" },
        { rowIndex: 0, columnId: "fantasma", columnName: "Fantasma", before: "x", after: "y" },
        { rowIndex: -1, columnId: "n", columnName: "Nome", before: "x", after: "y" },
      ],
    };
    const view = describeChangedCells(result, result.dataset);
    if (view.kind !== "ready") throw new Error("expected ready");
    expect(view.cellCount).toBe(2);
  });

  it("flags a capped change list and takes the final value from the dataset", () => {
    const total = LIMITS.MAX_RECORDED_CHANGES + 5;
    const big = makeDataset(
      [{ id: "n", name: "Nome" }],
      Array.from({ length: total }, (_, i) => ({ n: ` v${i} ` })),
    );
    const result = executePlan(big, plan({ type: "TRIM_WHITESPACE", columns: [target("n", "Nome")] }));
    expect(result.cellsChanged).toBe(total);
    expect(result.changes).toHaveLength(LIMITS.MAX_RECORDED_CHANGES);
    const view = describeChangedCells(result, result.dataset);
    if (view.kind !== "ready") throw new Error("expected ready");
    expect(view.partial).toBe(true);
    expect(view.cellCount).toBe(LIMITS.MAX_RECORDED_CHANGES);
  });
});
