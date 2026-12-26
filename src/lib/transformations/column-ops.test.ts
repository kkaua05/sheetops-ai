import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";
import { operationSchema } from "@/schemas/operations";
import type { Operation } from "@/types/operations";
import { applyOperation, executePlan } from "./engine";
import { applyDeleteColumns, applyMoveColumn, applySplitToColumns } from "./column-ops";

const columns = [
  { id: "c_nome", name: "Nome" },
  { id: "c_email", name: "Email" },
  { id: "c_uf", name: "UF" },
];
const rows = () => [
  { c_nome: "Ana Lima", c_email: "ana@x.com", c_uf: "SP" },
  { c_nome: "Bruno", c_email: null, c_uf: "RJ" },
  { c_nome: "Carla de Souza Dias", c_email: "carla@x.com", c_uf: null },
];
const dataset = () => makeDataset(columns, rows());
const target = (id: string, name: string) => [{ columnId: id, columnName: name }];

describe("DELETE_COLUMNS", () => {
  it("removes the columns and their values and renumbers the positions", () => {
    const { dataset: out, changes } = applyDeleteColumns(dataset(), {
      type: "DELETE_COLUMNS",
      columns: target("c_email", "Email"),
    });
    expect(out.columns.map((c) => [c.id, c.index])).toEqual([["c_nome", 0], ["c_uf", 1]]);
    expect(out.rows[0]).toEqual({ c_nome: "Ana Lima", c_uf: "SP" });
    expect("c_email" in out.rows[2]).toBe(false);
    expect(changes).toEqual([]);
  });

  it("does not mutate the input dataset", () => {
    const input = dataset();
    applyDeleteColumns(input, { type: "DELETE_COLUMNS", columns: target("c_uf", "UF") });
    expect(input.columns).toHaveLength(3);
    expect(input.rows[0].c_uf).toBe("SP");
  });

  it("refuses to delete every column", () => {
    expect(() =>
      applyDeleteColumns(dataset(), {
        type: "DELETE_COLUMNS",
        columns: columns.map((c) => ({ columnId: c.id, columnName: c.name })),
      }),
    ).toThrow(/todas as colunas/);
  });
});

describe("MOVE_COLUMN", () => {
  const move = (id: string, name: string, toPosition: number): Operation => ({
    type: "MOVE_COLUMN",
    columnId: id,
    columnName: name,
    toPosition,
  });

  it("moves a column to the first, middle and last position", () => {
    const first = applyOperation(dataset(), move("c_uf", "UF", 1)).dataset;
    expect(first.columns.map((c) => c.id)).toEqual(["c_uf", "c_nome", "c_email"]);
    const last = applyOperation(dataset(), move("c_nome", "Nome", 3)).dataset;
    expect(last.columns.map((c) => c.id)).toEqual(["c_email", "c_uf", "c_nome"]);
    expect(last.columns.map((c) => c.index)).toEqual([0, 1, 2]);
    const middle = applyOperation(dataset(), move("c_uf", "UF", 2)).dataset;
    expect(middle.columns.map((c) => c.id)).toEqual(["c_nome", "c_uf", "c_email"]);
  });

  it("keeps the rows exactly as they were", () => {
    const input = dataset();
    const out = applyOperation(input, move("c_uf", "UF", 1)).dataset;
    expect(out.rows).toBe(input.rows);
  });

  it("is a no-op for the current position and refuses positions outside the file", () => {
    const input = dataset();
    expect(applyMoveColumn(input, move("c_nome", "Nome", 1) as never).dataset).toBe(input);
    expect(() => applyOperation(input, move("c_nome", "Nome", 4))).toThrow(/entre 1 e 3/);
    expect(() => applyOperation(input, move("c_nome", "Nome", 0))).toThrow(/entre 1 e 3/);
  });
});

describe("SPLIT_TO_COLUMNS", () => {
  const split = (over: Partial<Parameters<typeof applySplitToColumns>[1]> = {}) =>
    ({
      type: "SPLIT_TO_COLUMNS",
      columnId: "c_nome",
      columnName: "Nome",
      delimiter: " ",
      maxParts: 2,
      keepOriginal: true,
      ...over,
    }) as Parameters<typeof applySplitToColumns>[1];

  it("creates the columns right after the source, keeping the rest of the text in the last one", () => {
    const { dataset: out, changes } = applySplitToColumns(dataset(), split());
    expect(out.columns.map((c) => c.name)).toEqual(["Nome", "Nome 1", "Nome 2", "Email", "UF"]);
    expect(out.columns.map((c) => c.index)).toEqual([0, 1, 2, 3, 4]);
    const [a, b] = out.columns.slice(1, 3).map((col) => col.id);
    expect(out.rows[0]).toMatchObject({ c_nome: "Ana Lima", [a]: "Ana", [b]: "Lima" });
    expect(out.rows[1]).toMatchObject({ [a]: "Bruno", [b]: null });
    expect(out.rows[2]).toMatchObject({ [a]: "Carla", [b]: "de Souza Dias" });
    // One recorded change per filled new cell, so the table can highlight them.
    expect(changes).toHaveLength(5);
    expect(changes[0]).toMatchObject({ rowIndex: 0, before: null, after: "Ana", columnName: "Nome 1" });
  });

  it("creates only as many columns as the widest value needs, up to maxParts", () => {
    const wide = applySplitToColumns(dataset(), split({ maxParts: 10 })).dataset;
    expect(wide.columns.map((c) => c.name)).toEqual(["Nome", "Nome 1", "Nome 2", "Nome 3", "Nome 4", "Email", "UF"]);
    const narrow = applySplitToColumns(dataset(), split({ maxParts: 3 })).dataset;
    expect(narrow.columns).toHaveLength(6);
    expect(narrow.rows[2][narrow.columns[3].id]).toBe("Souza Dias");
  });

  it("can drop the original column and never loses its text", () => {
    const { dataset: out } = applySplitToColumns(dataset(), split({ keepOriginal: false }));
    expect(out.columns.map((c) => c.name)).toEqual(["Nome 1", "Nome 2", "Email", "UF"]);
    expect("c_nome" in out.rows[0]).toBe(false);
  });

  it("splits by a multi-character delimiter, trims parts and treats numbers as text", () => {
    const ds = makeDataset([{ id: "c_x", name: "X" }], [{ c_x: "a ::  b" }, { c_x: 12 }, { c_x: "   " }, { c_x: null }]);
    const { dataset: out } = applySplitToColumns(ds, { ...split({ columnId: "c_x", columnName: "X", delimiter: "::" }) });
    const [p1, p2] = out.columns.slice(1).map((c) => c.id);
    expect(out.rows.map((r) => [r[p1], r[p2]])).toEqual([["a", "b"], ["12", null], [null, null], [null, null]]);
  });

  it("gives the new columns names no other column uses", () => {
    const ds = makeDataset(
      [{ id: "c_nome", name: "Nome" }, { id: "c_n1", name: "nome 1" }],
      [{ c_nome: "a b", c_n1: "x" }],
    );
    const out = applySplitToColumns(ds, split()).dataset;
    expect(out.columns.map((c) => c.name)).toEqual(["Nome", "Nome 1 (2)", "Nome 2", "nome 1"]);
  });

  it("fails clearly when no value has the delimiter or the file would get too wide", () => {
    expect(() => applySplitToColumns(dataset(), split({ delimiter: ";" }))).toThrow(/Nenhum valor/);
    const many = Array.from({ length: LIMITS.MAX_COLUMNS - 1 }, (_, i) => ({ id: `c${i}`, name: `C${i}` }));
    const wide = makeDataset([...many, { id: "c_t", name: "T" }], [{ c_t: "a,b,c" }]);
    expect(() =>
      applySplitToColumns(wide, split({ columnId: "c_t", columnName: "T", delimiter: ",", maxParts: 3 })),
    ).toThrow(/limite/);
  });
});

describe("through the engine", () => {
  it("reports columns added and removed, keeps the highlight aligned and resolves names", () => {
    const result = executePlan(dataset(), {
      version: 1,
      summary: "",
      warnings: [],
      operations: [
        { type: "SPLIT_TO_COLUMNS", columnId: "wrong", columnName: "nome", delimiter: " ", maxParts: 2, keepOriginal: false },
        { type: "DELETE_COLUMNS", columns: target("c_uf", "UF") },
        { type: "MOVE_COLUMN", columnId: "c_email", columnName: "Email", toPosition: 1 },
      ],
    });
    expect(result.warnings).toEqual([]);
    expect(result.columnsAdded).toBe(2);
    expect(result.columnsRemoved).toBe(2); // the original name column and UF
    expect(result.cellsAligned).toBe(true);
    expect(result.dataset.columns.map((c) => c.name)).toEqual(["Email", "Nome 1", "Nome 2"]);
  });

  it("omits the column counts when the structure did not change", () => {
    const result = executePlan(dataset(), {
      version: 1,
      summary: "",
      warnings: [],
      operations: [{ type: "REMOVE_ACCENTS", columns: target("c_nome", "Nome") }],
    });
    expect(result).not.toHaveProperty("columnsAdded");
    expect(result).not.toHaveProperty("columnsRemoved");
  });

  it("an operation on a column deleted earlier becomes a warning", () => {
    const result = executePlan(dataset(), {
      version: 1,
      summary: "",
      warnings: [],
      operations: [
        { type: "DELETE_COLUMNS", columns: target("c_uf", "UF") },
        { type: "REMOVE_ACCENTS", columns: target("c_uf", "UF") },
      ],
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].message).toMatch(/^Operação 2 \(REMOVE_ACCENTS\)/);
  });
});

describe("schemas", () => {
  const ok = (op: unknown) => operationSchema.safeParse(op).success;

  it("accept well-formed operations and reject bad ones", () => {
    expect(ok({ type: "DELETE_COLUMNS", columns: target("a", "A") })).toBe(true);
    expect(ok({ type: "DELETE_COLUMNS", columns: [] })).toBe(false);
    expect(ok({ type: "MOVE_COLUMN", columnId: "a", columnName: "A", toPosition: 1 })).toBe(true);
    expect(ok({ type: "MOVE_COLUMN", columnId: "a", columnName: "A", toPosition: 0 })).toBe(false);
    expect(ok({ type: "MOVE_COLUMN", columnId: "a", columnName: "A", toPosition: 1.5 })).toBe(false);
    const split = { type: "SPLIT_TO_COLUMNS", columnId: "a", columnName: "A", delimiter: ",", maxParts: 3, keepOriginal: true };
    expect(ok(split)).toBe(true);
    expect(ok({ ...split, maxParts: 1 })).toBe(false);
    expect(ok({ ...split, maxParts: LIMITS.MAX_SPLIT_PARTS + 1 })).toBe(false);
    expect(ok({ ...split, delimiter: "" })).toBe(false);
    expect(ok({ ...split, keepOriginal: undefined })).toBe(false);
  });
});
