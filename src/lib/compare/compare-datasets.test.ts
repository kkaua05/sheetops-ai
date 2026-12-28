import { describe, it, expect } from "vitest";
import { compareDatasets } from "./compare-datasets";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_id", name: "ID" },
  { id: "c_name", name: "Nome" },
];

describe("compareDatasets", () => {
  it("detects only-in-A, only-in-B, changed, and identical rows", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_name: "João" },
      { c_id: "2", c_name: "Maria" },
      { c_id: "3", c_name: "Pedro" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_name: "João" },
      { c_id: "2", c_name: "Maria Silva" },
      { c_id: "4", c_name: "Ana" },
    ]);

    const result = compareDatasets(a, b, { keyColumns: ["c_id"] });

    expect(result.onlyInA).toBe(1); // id 3
    expect(result.onlyInB).toBe(1); // id 4
    expect(result.changed).toBe(1); // id 2
    expect(result.identical).toBe(1); // id 1
  });

  it("applies case-insensitive normalization", () => {
    const a = makeDataset(columns, [{ c_id: "1", c_name: "João" }]);
    const b = makeDataset(columns, [{ c_id: "1", c_name: "JOÃO" }]);

    const result = compareDatasets(a, b, {
      keyColumns: ["c_id"],
      normalize: { caseInsensitive: true },
    });
    expect(result.identical).toBe(1);
    expect(result.changed).toBe(0);
  });

  it("treats case differences as changes without normalization", () => {
    const a = makeDataset(columns, [{ c_id: "1", c_name: "João" }]);
    const b = makeDataset(columns, [{ c_id: "1", c_name: "JOÃO" }]);

    const result = compareDatasets(a, b, { keyColumns: ["c_id"] });
    expect(result.changed).toBe(1);
  });

  it("matches columns by header when imported files have different ids", () => {
    const a = makeDataset(
      [{ id: "a_key", name: "Cliente" }, { id: "a_value", name: "Plano" }],
      [{ a_key: "1", a_value: "220MB" }],
    );
    const b = makeDataset(
      [{ id: "b_key", name: "Cliente" }, { id: "b_value", name: "Plano" }],
      [{ b_key: "1", b_value: "420MB" }],
    );

    const result = compareDatasets(a, b, { keyColumns: ["Cliente"] });

    expect(result.changed).toBe(1);
    expect(result.onlyInA).toBe(0);
    expect(result.onlyInB).toBe(0);
  });

  it("never pairs rows whose key is empty: each exists only in its own file", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_name: "Ana" },
      { c_id: null, c_name: "Sem chave A" },
      { c_id: "", c_name: "Outra sem chave A" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_name: "Ana" },
      { c_id: "   ", c_name: "Sem chave B" },
    ]);

    const result = compareDatasets(a, b, { keyColumns: ["c_id"], normalize: { trim: true } });

    expect(result.identical).toBe(1);
    expect(result.changed).toBe(0); // two unrelated rows are not "the same record changed"
    expect(result.onlyInA).toBe(2);
    expect(result.onlyInB).toBe(1);
    expect(result.differences.filter((d) => d.status === "only_in_a")).toHaveLength(2);
  });

  it("an empty part of a composite key is still a key; only an entirely empty key is unmatched", () => {
    const cols = [...columns, { id: "c_month", name: "Mês" }];
    const a = makeDataset(cols, [
      { c_id: "1", c_month: null, c_name: "x" },
      { c_id: null, c_month: null, c_name: "y" },
    ]);
    const b = makeDataset(cols, [
      { c_id: "1", c_month: null, c_name: "x" },
      { c_id: null, c_month: null, c_name: "y" },
    ]);

    const result = compareDatasets(a, b, { keyColumns: ["c_id", "c_month"] });

    expect(result.identical).toBe(1);
    expect(result.onlyInA).toBe(1);
    expect(result.onlyInB).toBe(1);
  });
});
