import { describe, it, expect } from "vitest";
import { applyDeduplicate } from "./deduplicate";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_id", name: "ID" },
  { id: "c_name", name: "Nome" },
];

describe("applyDeduplicate", () => {
  const rows = [
    { c_id: "1", c_name: "João" },
    { c_id: "2", c_name: "Maria" },
    { c_id: "1", c_name: "João Atualizado" },
    { c_id: "3", c_name: "Pedro" },
  ];

  it("keeps the first occurrence with KEEP_FIRST", () => {
    const dataset = makeDataset(columns, rows);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: [{ columnId: "c_id", columnName: "ID" }],
      strategy: "KEEP_FIRST",
    });
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0].c_name).toBe("João");
  });

  it("keeps the last occurrence with KEEP_LAST", () => {
    const dataset = makeDataset(columns, rows);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: [{ columnId: "c_id", columnName: "ID" }],
      strategy: "KEEP_LAST",
    });
    expect(result.rows).toHaveLength(3);
    // The kept row for id "1" should be the last occurrence.
    const kept = result.rows.find((r) => r.c_id === "1");
    expect(kept?.c_name).toBe("João Atualizado");
  });

  it("preserves order for KEEP_LAST", () => {
    const dataset = makeDataset(columns, rows);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: [{ columnId: "c_id", columnName: "ID" }],
      strategy: "KEEP_LAST",
    });
    expect(result.rows.map((r) => r.c_id)).toEqual(["2", "1", "3"]);
  });

  it("returns no changes", () => {
    const dataset = makeDataset(columns, rows);
    const { changes } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: [{ columnId: "c_id", columnName: "ID" }],
      strategy: "KEEP_FIRST",
    });
    expect(changes).toEqual([]);
  });
});
describe("applyDeduplicate - empty and loose keys", () => {
  const key = [{ columnId: "c_id", columnName: "ID" }];

  it("never collapses rows whose key is empty (KEEP_FIRST)", () => {
    const dataset = makeDataset(columns, [
      { c_id: null, c_name: "Sem chave 1" },
      { c_id: "", c_name: "Sem chave 2" },
      { c_id: null, c_name: "Sem chave 3" },
      { c_id: "1", c_name: "A" },
      { c_id: "1", c_name: "B" },
    ]);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: key,
      strategy: "KEEP_FIRST",
    });
    expect(result.rows.map((r) => r.c_name)).toEqual(["Sem chave 1", "Sem chave 2", "Sem chave 3", "A"]);
  });

  it("never collapses rows whose key is empty (KEEP_LAST) and keeps order", () => {
    const dataset = makeDataset(columns, [
      { c_id: null, c_name: "Sem chave 1" },
      { c_id: "1", c_name: "A" },
      { c_id: null, c_name: "Sem chave 2" },
      { c_id: "1", c_name: "B" },
    ]);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: key,
      strategy: "KEEP_LAST",
    });
    expect(result.rows.map((r) => r.c_name)).toEqual(["Sem chave 1", "Sem chave 2", "B"]);
  });

  it("treats keys that differ only by surrounding spaces as duplicates", () => {
    const dataset = makeDataset(columns, [
      { c_id: "1", c_name: "A" },
      { c_id: " 1 ", c_name: "B" },
    ]);
    const { dataset: result } = applyDeduplicate(dataset, {
      type: "REMOVE_DUPLICATES",
      keyColumns: key,
      strategy: "KEEP_FIRST",
    });
    expect(result.rows).toHaveLength(1);
  });

  it("handles a large dataset without overflowing the stack", () => {
    const rows = Array.from({ length: 60_000 }, (_, i) => ({ c_id: String(i), c_name: "x" }));
    const { dataset: result } = applyDeduplicate(makeDataset(columns, rows), {
      type: "REMOVE_DUPLICATES",
      keyColumns: key,
      strategy: "KEEP_LAST",
    });
    expect(result.rows).toHaveLength(60_000);
  });
});
