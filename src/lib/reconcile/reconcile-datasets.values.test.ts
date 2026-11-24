import { describe, it, expect } from "vitest";
import { reconcileDatasets } from "./reconcile-datasets";
import { makeDataset } from "@/tests/fixtures";

describe("reconcileDatasets - value column handling", () => {
  it("resolves non-monetary value columns referenced by header name", () => {
    const a = makeDataset(
      [{ id: "a_id", name: "ID" }, { id: "a_status", name: "Status" }],
      [{ a_id: "1", a_status: "ativo" }, { a_id: "2", a_status: "ativo" }],
    );
    const b = makeDataset(
      [{ id: "b_id", name: "ID" }, { id: "b_status", name: "Status" }],
      [{ b_id: "1", b_status: "ativo" }, { b_id: "2", b_status: "cancelado" }],
    );

    const result = reconcileDatasets(a, b, {
      keyColumns: ["ID"],
      valueColumnA: "Status",
      valueColumnB: "Status",
    });

    expect(result.matched).toBe(1);
    expect(result.outsideTolerance).toBe(1);
  });

  it("treats international and pt-BR notation of the same amount as equal", () => {
    const columns = [{ id: "c_id", name: "ID" }, { id: "c_val", name: "Valor" }];
    const a = makeDataset(columns, [{ c_id: "1", c_val: "149.90" }]);
    const b = makeDataset(columns, [{ c_id: "1", c_val: "149,90" }]);

    const result = reconcileDatasets(a, b, {
      keyColumns: ["c_id"],
      valueColumnA: "c_val",
      valueColumnB: "c_val",
    });

    expect(result.matched).toBe(1);
    expect(result.totalDifferenceCents).toBe(0);
  });
});

describe("reconcileDatasets - keys with stray spaces", () => {
  it("matches keys that differ only by surrounding whitespace", () => {
    const columns = [{ id: "c_id", name: "ID" }, { id: "c_val", name: "Valor" }];
    const a = makeDataset(columns, [{ c_id: " 123 ", c_val: "10,00" }]);
    const b = makeDataset(columns, [{ c_id: "123", c_val: "10,00" }]);

    const result = reconcileDatasets(a, b, { keyColumns: ["c_id"], valueColumnA: "c_val", valueColumnB: "c_val" });

    expect(result.matched).toBe(1);
    expect(result.onlyInA + result.onlyInB).toBe(0);
  });
});
