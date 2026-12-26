/**
 * Random plans over random files: whatever the operations do, the engine must
 * keep a few promises. This is how structural bugs (orphan cells, duplicate
 * column ids/names, a mutated input) show up before a user finds them.
 */

import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";
import type { ColumnTarget, Operation } from "@/types/operations";
import { operationSchema } from "@/schemas/operations";
import { executePlan } from "./engine";

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAMES = ["Nome", "Email", "Telefone", "CPF", "Data", "Valor", "UF", "Obs"];
const VALUES: Array<string | number | null> = [
  "  Ana Lima ", "bruno@X.com", "(11) 98888-7777", "529.982.247-25", "2024-01-05", "R$ 1.250,50",
  "SP", "sp", "São Paulo", null, null, "", "a,b,c", "x - y - z", 12, 3.5, "ÁÉÍ", "N/A", "01/02/2024",
];

function randomDataset(random: () => number): Dataset {
  const columnCount = 1 + Math.floor(random() * 7);
  const columns = Array.from({ length: columnCount }, (_, i) => ({ id: `c${i}`, name: NAMES[i % NAMES.length] + (i >= NAMES.length ? ` ${i}` : "") }));
  const rowCount = Math.floor(random() * 12);
  const rows = Array.from({ length: rowCount }, () =>
    Object.fromEntries(columns.map((c) => [c.id, VALUES[Math.floor(random() * VALUES.length)] ?? null])),
  );
  return makeDataset(columns, rows);
}

function randomOperation(random: () => number, dataset: Dataset): Operation {
  const pick = <T,>(items: T[]): T => items[Math.floor(random() * items.length)];
  // Sometimes a column that is not there (stale id, wrong name): must become a warning.
  const target = (): ColumnTarget => {
    if (dataset.columns.length === 0 || random() < 0.08) return { columnId: "ghost", columnName: "Fantasma" };
    const column = pick(dataset.columns);
    return { columnId: random() < 0.2 ? "wrong_id" : column.id, columnName: column.name };
  };
  const targets = (): ColumnTarget[] => Array.from({ length: 1 + Math.floor(random() * 3) }, target);
  const one = () => {
    const t = target();
    return { columnId: t.columnId, columnName: t.columnName };
  };

  const builders: Array<() => Operation> = [
    () => ({ type: "TRIM_WHITESPACE", columns: targets() }),
    () => ({ type: "NORMALIZE_MULTIPLE_SPACES", columns: targets() }),
    () => ({ type: "NORMALIZE_CASE", columns: targets(), mode: pick(["UPPER", "LOWER", "TITLE"] as const) }),
    () => ({ type: "NORMALIZE_PHONE_BR", columns: targets() }),
    () => ({ type: "NORMALIZE_DATE", columns: targets(), format: pick(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"] as const) }),
    () => ({ type: "NORMALIZE_DOCUMENT", columns: targets() }),
    () => ({ type: "VALIDATE_EMAIL", columns: targets() }),
    () => ({ type: "REMOVE_DUPLICATES", keyColumns: targets(), strategy: pick(["KEEP_FIRST", "KEEP_LAST"] as const) }),
    () => ({ type: "DROP_FULLY_EMPTY_ROWS" }),
    () => ({ type: "RENAME_COLUMN", ...one(), from: one().columnName, to: pick(NAMES) }),
    () => ({ type: "FILTER_ROWS", ...one(), equals: pick(["SP", "sp", "", "x"]) }),
    () => ({ type: "SORT_ROWS", ...one(), direction: pick(["ASC", "DESC"] as const) }),
    () => ({ type: "SPLIT_BY_VALUE", ...one(), delimiter: pick([",", "-", " "]) }),
    () => ({
      type: "FIND_REPLACE",
      columns: targets(),
      find: pick(["SP", "a", "(", ".", " ", ""]),
      replaceWith: pick(["", "X", "$&", "yy"]),
      matchCase: random() < 0.5,
      wholeCell: random() < 0.5,
    }),
    () => ({ type: "REMOVE_ACCENTS", columns: targets() }),
    () => ({ type: "FILL_EMPTY", columns: targets(), value: pick(["-", "N/D", " "]) }),
    () => ({ type: "DELETE_COLUMNS", columns: targets() }),
    () => ({ type: "MOVE_COLUMN", ...one(), toPosition: 1 + Math.floor(random() * 9) }),
    () => ({
      type: "SPLIT_TO_COLUMNS",
      ...one(),
      delimiter: pick([",", "-", " ", "a"]),
      maxParts: 2 + Math.floor(random() * 5),
      keepOriginal: random() < 0.5,
    }),
  ];
  return pick(builders)();
}

describe("engine invariants under random plans", () => {
  it("holds for thousands of random plans", () => {
    const random = mulberry32(424242);
    let applied = 0;
    let failed = 0;
    for (let round = 0; round < 1500; round += 1) {
      const input = randomDataset(random);
      const snapshot = JSON.stringify(input);
      const operations = Array.from({ length: 1 + Math.floor(random() * 5) }, () => randomOperation(random, input));
      // The generator must only produce shapes the whitelist accepts.
      for (const operation of operations) {
        expect(operationSchema.safeParse(operation).success || (operation as { find?: string }).find === "" || (operation as { value?: string }).value?.trim() === "", JSON.stringify(operation)).toBe(true);
      }
      const label = JSON.stringify({ input: JSON.parse(snapshot), operations });

      const result = executePlan(input, { version: 1, summary: "", warnings: [], operations });

      // 1. The input is never mutated.
      expect(JSON.stringify(input), label).toBe(snapshot);

      const { dataset } = result;
      const ids = dataset.columns.map((column) => column.id);
      // 2. Column ids are unique.
      expect(new Set(ids).size, label).toBe(ids.length);
      // 3. Column names stay unique (case-insensitive), as long as they started so.
      const names = dataset.columns.map((column) => column.name.trim().toLowerCase());
      if (new Set(input.columns.map((c) => c.name.toLowerCase())).size === input.columns.length) {
        expect(new Set(names).size, label).toBe(names.length);
      }
      // 4. Never a cell for a column that does not exist, never a column without its cell.
      const known = new Set(ids);
      for (const row of dataset.rows) {
        for (const key of Object.keys(row)) expect(known.has(key), `${label} orphan ${key}`).toBe(true);
        for (const id of ids) expect(id in row, `${label} missing ${id}`).toBe(true);
      }
      // 5. At least one column always remains (when there was one).
      if (input.columns.length > 0) expect(ids.length, label).toBeGreaterThan(0);
      // 6. Counts add up.
      expect(result.finalRowCount, label).toBe(dataset.rows.length);
      expect(result.finalRowCount, label).toBe(result.originalRowCount - result.rowsRemoved + result.rowsAdded);
      expect(result.cellsChanged, label).toBeGreaterThanOrEqual(result.changes.length);
      // 7. Reported column counts match the real ids.
      const before = new Set(input.columns.map((c) => c.id));
      expect(result.columnsAdded ?? 0, label).toBe(ids.filter((id) => !before.has(id)).length);
      expect(result.columnsRemoved ?? 0, label).toBe([...before].filter((id) => !known.has(id)).length);
      // 8. When changes are claimed to be aligned, each points at a real row.
      if (result.cellsAligned) {
        for (const change of result.changes) expect(change.rowIndex, label).toBeLessThan(dataset.rows.length);
      }
      // 9. Positions mirror the order after a structural change.
      if (result.columnsAdded || result.columnsRemoved) {
        dataset.columns.forEach((column, index) => expect(column.index, label).toBe(index));
      }

      applied += operations.length - result.warnings.length;
      failed += result.warnings.length;
    }
    // Both paths must really be exercised.
    expect(applied).toBeGreaterThan(1500);
    expect(failed).toBeGreaterThan(300);
  });
});
