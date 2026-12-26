import { describe, expect, it } from "vitest";
import { editCell, parseEditedValue } from "./edit-cell";
import { describeChangedCells } from "./changed-cells";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";

const dataset = makeDataset(
  [
    { id: "n", name: "Nome" },
    { id: "v", name: "Valor" },
  ],
  [
    { n: "Ana", v: 10 },
    { n: "Bruno", v: null },
  ],
);

describe("parseEditedValue", () => {
  it("keeps text exactly as typed and turns blank into an empty cell", () => {
    expect(parseEditedValue("  Ana  ", "x")).toBe("  Ana  ");
    expect(parseEditedValue("", "x")).toBeNull();
    expect(parseEditedValue("   ", "x")).toBeNull();
  });

  it("keeps a number a number when the cell held one", () => {
    expect(parseEditedValue("12,5", 10)).toBe(12.5);
    expect(parseEditedValue("-3", 10)).toBe(-3);
    expect(parseEditedValue("abc", 10)).toBe("abc");
    // Text columns are not converted: "007" must stay "007".
    expect(parseEditedValue("007", "001")).toBe("007");
    expect(parseEditedValue("007", null)).toBe("007");
  });
});

describe("editCell", () => {
  it("returns the edited dataset as a result that records the old value, without touching the input", () => {
    const outcome = editCell(dataset, 0, "n", "Ana Paula");
    if (outcome.kind !== "changed") throw new Error("expected a change");
    const { result } = outcome;
    expect(result.dataset.rows[0].n).toBe("Ana Paula");
    expect(result.dataset.rows[1]).toBe(dataset.rows[1]);
    expect(dataset.rows[0].n).toBe("Ana");
    expect(result.dataset.id).toBe(dataset.id);
    expect(result.cellsChanged).toBe(1);
    expect(result.origin).toBe("manual");
    expect(result.changes).toEqual([
      { rowIndex: 0, columnId: "n", columnName: "Nome", before: "Ana", after: "Ana Paula" },
    ]);
  });

  it("is highlighted by the table with its previous value", () => {
    const outcome = editCell(dataset, 0, "n", "Ana Paula");
    if (outcome.kind !== "changed") throw new Error("expected a change");
    const view = describeChangedCells(outcome.result, outcome.result.dataset);
    if (view.kind !== "ready") throw new Error("expected ready");
    expect(view.byRow.get(0)?.get("n")).toBe("Ana");
  });

  it("can fill and clear cells", () => {
    const filled = editCell(dataset, 1, "v", "7");
    if (filled.kind !== "changed") throw new Error("expected a change");
    expect(filled.result.dataset.rows[1].v).toBe("7");
    const cleared = editCell(dataset, 0, "n", "");
    if (cleared.kind !== "changed") throw new Error("expected a change");
    expect(cleared.result.dataset.rows[0].n).toBeNull();
  });

  it("reports no change when the text means the same value", () => {
    expect(editCell(dataset, 0, "n", "Ana")).toEqual({ kind: "unchanged" });
    expect(editCell(dataset, 0, "v", "10")).toEqual({ kind: "unchanged" });
    expect(editCell(dataset, 1, "v", "  ")).toEqual({ kind: "unchanged" });
  });

  it("refuses cells that do not exist and texts that are too long", () => {
    expect(editCell(dataset, 9, "n", "x").kind).toBe("error");
    expect(editCell(dataset, 0, "fantasma", "x").kind).toBe("error");
    expect(editCell(dataset, -1, "n", "x").kind).toBe("error");
    const tooLong = editCell(dataset, 0, "n", "a".repeat(LIMITS.MAX_EDITED_CELL_LENGTH + 1));
    expect(tooLong.kind).toBe("error");
    expect(editCell(dataset, 0, "n", "a".repeat(LIMITS.MAX_EDITED_CELL_LENGTH)).kind).toBe("changed");
  });
});
