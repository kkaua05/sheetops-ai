import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";
import type { Operation } from "@/types/operations";
import { operationSchema } from "@/schemas/operations";
import { applyOperation, executePlan } from "./engine";
import { applyFillEmpty, applyFindReplace, applyRemoveAccents } from "./text-edit";

const columns = [
  { id: "c_city", name: "Cidade" },
  { id: "c_note", name: "Obs" },
];
const city = [{ columnId: "c_city", columnName: "Cidade" }];

const find = (over: Partial<Parameters<typeof applyFindReplace>[1]> = {}) =>
  ({
    type: "FIND_REPLACE",
    columns: city,
    find: "SP",
    replaceWith: "São Paulo",
    matchCase: true,
    wholeCell: false,
    ...over,
  }) as Parameters<typeof applyFindReplace>[1];

describe("FIND_REPLACE", () => {
  it("replaces every occurrence inside a value and records the changes", () => {
    const dataset = makeDataset(columns, [{ c_city: "SP - SP", c_note: "SP" }, { c_city: "RJ", c_note: null }]);
    const { dataset: out, changes } = applyFindReplace(dataset, find());
    expect(out.rows[0].c_city).toBe("São Paulo - São Paulo");
    expect(out.rows[0].c_note).toBe("SP"); // other columns are untouched
    expect(out.rows[1]).toBe(dataset.rows[1]); // unchanged rows are shared
    expect(changes).toEqual([
      { rowIndex: 0, columnId: "c_city", columnName: "Cidade", before: "SP - SP", after: "São Paulo - São Paulo" },
    ]);
  });

  it("is case sensitive only when asked", () => {
    const dataset = makeDataset(columns, [{ c_city: "sp" }, { c_city: "SP" }]);
    expect(applyFindReplace(dataset, find({ matchCase: true })).changes).toHaveLength(1);
    expect(applyFindReplace(dataset, find({ matchCase: false })).changes).toHaveLength(2);
  });

  it("whole-cell mode ignores edge spaces and leaves partial matches alone", () => {
    const dataset = makeDataset(columns, [{ c_city: " SP " }, { c_city: "SP Capital" }, { c_city: "ESP" }]);
    const { dataset: out } = applyFindReplace(dataset, find({ wholeCell: true }));
    expect(out.rows.map((r) => r.c_city)).toEqual(["São Paulo", "SP Capital", "ESP"]);
  });

  it("treats the search text and the replacement as plain text, not as a pattern", () => {
    const dataset = makeDataset(columns, [{ c_city: "a.b (x) a.b" }]);
    const { dataset: out } = applyFindReplace(dataset, find({ find: "a.b", replaceWith: "$&|$1" }));
    expect(out.rows[0].c_city).toBe("$&|$1 (x) $&|$1");
    const parens = applyFindReplace(dataset, find({ find: "(x)", replaceWith: "[y]" }));
    expect(parens.dataset.rows[0].c_city).toBe("a.b [y] a.b");
  });

  it("matches accented letters case-insensitively", () => {
    const dataset = makeDataset(columns, [{ c_city: "SÃO PAULO" }]);
    const { dataset: out } = applyFindReplace(dataset, find({ find: "são", replaceWith: "Santo", matchCase: false }));
    expect(out.rows[0].c_city).toBe("Santo PAULO");
  });

  it("an empty replacement deletes the match, and an emptied cell becomes empty", () => {
    const dataset = makeDataset(columns, [{ c_city: "N/A" }, { c_city: "Rio N/A" }]);
    const { dataset: out } = applyFindReplace(dataset, find({ find: "N/A", replaceWith: "" }));
    expect(out.rows[0].c_city).toBeNull();
    expect(out.rows[1].c_city).toBe("Rio ");
  });

  it("skips numbers and empty cells", () => {
    const dataset = makeDataset(columns, [{ c_city: 55 }, { c_city: null }]);
    expect(applyFindReplace(dataset, find({ find: "5", replaceWith: "6" })).changes).toEqual([]);
  });

  it("refuses an empty or blank search text", () => {
    const dataset = makeDataset(columns, [{ c_city: "x" }]);
    expect(() => applyFindReplace(dataset, find({ find: "" }))).toThrow(/localizar/);
    expect(() => applyFindReplace(dataset, find({ find: "   " }))).toThrow(/localizar/);
  });

  it("refuses to grow a cell past the limit instead of skipping cells silently", () => {
    const big = "a".repeat(LIMITS.MAX_CELL_TEXT_LENGTH - 1);
    const dataset = makeDataset(columns, [{ c_city: big }]);
    expect(() => applyFindReplace(dataset, find({ find: "a", replaceWith: "bb" }))).toThrow(/mais de/);
  });
});

describe("REMOVE_ACCENTS", () => {
  const op: Operation = { type: "REMOVE_ACCENTS", columns: city };

  it("strips diacritics, keeping the letters", () => {
    const dataset = makeDataset(columns, [{ c_city: "São Paulo" }, { c_city: "Maçã ÀÉÎÕÜ" }, { c_city: "Natal" }]);
    const { dataset: out, changes } = applyRemoveAccents(dataset, op as never);
    expect(out.rows.map((r) => r.c_city)).toEqual(["Sao Paulo", "Maca AEIOU", "Natal"]);
    expect(changes).toHaveLength(2);
  });

  it("handles text typed with combining marks and ignores non-text cells", () => {
    const dataset = makeDataset(columns, [{ c_city: "Sa\u0303o" }, { c_city: 12 }, { c_city: null }]);
    const { dataset: out } = applyRemoveAccents(dataset, op as never);
    expect(out.rows.map((r) => r.c_city)).toEqual(["Sao", 12, null]);
  });
});

describe("FILL_EMPTY", () => {
  const fill = (value: string) => ({ type: "FILL_EMPTY", columns: city, value }) as Parameters<typeof applyFillEmpty>[1];

  it("fills empty and whitespace-only cells only", () => {
    const dataset = makeDataset(columns, [{ c_city: null }, { c_city: "  " }, { c_city: "Natal" }, { c_city: 0 }]);
    const { dataset: out, changes } = applyFillEmpty(dataset, fill("Não informado"));
    expect(out.rows.map((r) => r.c_city)).toEqual(["Não informado", "Não informado", "Natal", 0]);
    expect(changes).toHaveLength(2);
    expect(changes[1].before).toBe("  ");
  });

  it("refuses a blank fill value", () => {
    const dataset = makeDataset(columns, [{ c_city: null }]);
    expect(() => applyFillEmpty(dataset, fill("   "))).toThrow(/preencher/);
  });
});

describe("integration with the engine", () => {
  const dataset = makeDataset(columns, [{ c_city: "SP", c_note: null }, { c_city: "Ribeirão", c_note: null }]);

  it("resolves columns by name and rejects unknown ones like every other operation", () => {
    const byName = applyOperation(dataset, {
      type: "FIND_REPLACE",
      columns: [{ columnId: "wrong", columnName: "cidade" }],
      find: "SP",
      replaceWith: "São Paulo",
      matchCase: true,
      wholeCell: true,
    });
    expect(byName.dataset.rows[0].c_city).toBe("São Paulo");
    expect(() =>
      applyOperation(dataset, { type: "REMOVE_ACCENTS", columns: [{ columnId: "x", columnName: "Inexistente" }] }),
    ).toThrow(/não encontrada/);
  });

  it("keeps the changed-cell highlight aligned (they only rewrite cells)", () => {
    const result = executePlan(dataset, {
      version: 1,
      summary: "",
      warnings: [],
      operations: [
        { type: "REMOVE_ACCENTS", columns: city },
        { type: "FILL_EMPTY", columns: [{ columnId: "c_note", columnName: "Obs" }], value: "-" },
        { type: "FIND_REPLACE", columns: city, find: "SP", replaceWith: "São Paulo", matchCase: true, wholeCell: true },
      ],
    });
    expect(result.cellsAligned).toBe(true);
    expect(result.cellsChanged).toBe(4);
    expect(result.dataset.rows[1]).toMatchObject({ c_city: "Ribeirao", c_note: "-" });
  });

  it("a failing operation becomes a warning and the plan goes on", () => {
    const result = executePlan(dataset, {
      version: 1,
      summary: "",
      warnings: [],
      operations: [
        { type: "FIND_REPLACE", columns: city, find: " ", replaceWith: "x", matchCase: true, wholeCell: false },
        { type: "REMOVE_ACCENTS", columns: city },
      ],
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].message).toMatch(/^Operação 1 \(FIND_REPLACE\)/);
    expect(result.dataset.rows[1].c_city).toBe("Ribeirao");
  });
});

describe("output budget", () => {
  it("refuses an edit that would create more text than the budget, instead of freezing the tab", () => {
    // 70,000 cells x a 1,000-character replacement = 70 million characters.
    const rows = Array.from({ length: 70_000 }, () => ({ c_city: "a", c_note: null }));
    const dataset = makeDataset(columns, rows);
    expect(() => applyFindReplace(dataset, find({ find: "a", replaceWith: "b".repeat(1_000) }))).toThrow(/texto demais/);
    // The input is untouched.
    expect(dataset.rows[0].c_city).toBe("a");
  });

  it("does not count filling empty cells with the same text again and again", () => {
    // 70,000 cells x 1,000 characters would be over budget if every cell were counted,
    // but the very same string is written each time and nothing new is allocated.
    const rows = Array.from({ length: 70_000 }, () => ({ c_city: null, c_note: null }));
    const dataset = makeDataset(columns, rows);
    const result = applyFillEmpty(dataset, { type: "FILL_EMPTY", columns: city, value: "x".repeat(1_000) });
    expect(result.changes).toHaveLength(70_000);
  });

  it("a normal edit on a big file stays far below the budget", () => {
    const rows = Array.from({ length: 50_000 }, () => ({ c_city: "SP - SP", c_note: null }));
    const result = applyFindReplace(makeDataset(columns, rows), find());
    expect(result.changes).toHaveLength(50_000);
  });
});

describe("schemas", () => {
  const ok = (op: unknown) => operationSchema.safeParse(op).success;

  it("accept well-formed operations", () => {
    expect(ok(find())).toBe(true);
    expect(ok({ type: "REMOVE_ACCENTS", columns: city })).toBe(true);
    expect(ok({ type: "FILL_EMPTY", columns: city, value: "-" })).toBe(true);
  });

  it("reject missing, empty or oversized fields", () => {
    expect(ok(find({ find: "" }))).toBe(false);
    expect(ok({ ...find(), matchCase: undefined })).toBe(false);
    expect(ok(find({ replaceWith: "x".repeat(1_001) }))).toBe(false);
    expect(ok({ type: "FILL_EMPTY", columns: city, value: "" })).toBe(false);
    expect(ok({ type: "REMOVE_ACCENTS", columns: [] })).toBe(false);
  });
});
