import { describe, it, expect } from "vitest";
import { reconcileDatasets } from "./reconcile-datasets";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_id", name: "ID" },
  { id: "c_value", name: "Valor" },
];

describe("reconcileDatasets", () => {
  it("matches rows within tolerance", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_value: "100,00" },
      { c_id: "2", c_value: "50,00" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_value: "100,05" },
      { c_id: "3", c_value: "20,00" },
    ]);

    const result = reconcileDatasets(a, b, {
      keyColumns: ["c_id"],
      valueColumnA: "c_value",
      valueColumnB: "c_value",
      toleranceCents: 10,
    });

    expect(result.matched).toBe(1);
    expect(result.withinTolerance).toBe(1);
    expect(result.onlyInA).toBe(1); // id 2
    expect(result.onlyInB).toBe(1); // id 3
  });

  it("flags differences outside tolerance", () => {
    const a = makeDataset(columns, [{ c_id: "1", c_value: "100,00" }]);
    const b = makeDataset(columns, [{ c_id: "1", c_value: "200,00" }]);

    const result = reconcileDatasets(a, b, {
      keyColumns: ["c_id"],
      valueColumnA: "c_value",
      valueColumnB: "c_value",
      toleranceCents: 0,
    });

    expect(result.outsideTolerance).toBe(1);
    expect(result.totalDifferenceCents).toBe(10000);
  });

  it("matches key and value headers when column ids differ", () => {
    const a = makeDataset(
      [{ id: "a_key", name: "Cliente" }, { id: "a_value", name: "Total" }],
      [{ a_key: "1", a_value: "100,00" }],
    );
    const b = makeDataset(
      [{ id: "b_key", name: "Cliente" }, { id: "b_value", name: "Total" }],
      [{ b_key: "1", b_value: "100,00" }],
    );

    const result = reconcileDatasets(a, b, {
      keyColumns: ["Cliente"],
      valueColumnA: "Total",
      valueColumnB: "Total",
      toleranceCents: 0,
    });

    expect(result.matched).toBe(1);
    expect(result.outsideTolerance).toBe(0);
  });
});
describe("reconcileDatasets - repeated keys", () => {
  const options = { keyColumns: ["c_id"], valueColumnA: "c_value", valueColumnB: "c_value", toleranceCents: 0 };

  it("reports a key repeated on either side as ambiguous, once per key, not as missing", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_value: "10,00" },
      { c_id: "1", c_value: "20,00" },
      { c_id: "2", c_value: "5,00" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_value: "30,00" },
      { c_id: "2", c_value: "5,00" },
    ]);

    const result = reconcileDatasets(a, b, options);

    expect(result.ambiguous).toBe(1);
    // The rows exist in BOTH files: they must not inflate the "only in" counters.
    expect(result.onlyInA).toBe(0);
    expect(result.onlyInB).toBe(0);
    expect(result.matched).toBe(1); // id 2
    expect(result.rows.find((row) => row.status === "ambiguous")).toEqual({
      key: "1",
      status: "ambiguous",
      countA: 2,
      countB: 1,
    });
  });

  it("still reports repeated keys that exist in only one file as missing from the other", () => {
    const a = makeDataset(columns, [
      { c_id: "9", c_value: "1,00" },
      { c_id: "9", c_value: "2,00" },
    ]);
    const b = makeDataset(columns, [{ c_id: "1", c_value: "1,00" }]);

    const result = reconcileDatasets(a, b, options);

    expect(result.ambiguous).toBe(0);
    expect(result.onlyInA).toBe(2);
    expect(result.onlyInB).toBe(1);
  });

  it("never pairs rows whose key is empty: they are only in their own file", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_value: "10,00" },
      { c_id: null, c_value: "50,00" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_value: "10,00" },
      { c_id: "  ", c_value: "99,00" },
    ]);

    const result = reconcileDatasets(a, b, {
      keyColumns: ["c_id"],
      valueColumnA: "c_value",
      valueColumnB: "c_value",
    });

    expect(result.matched).toBe(1);
    expect(result.onlyInA).toBe(1);
    expect(result.onlyInB).toBe(1);
    expect(result.ambiguous).toBe(0);
    expect(result.outsideTolerance).toBe(0);
    expect(result.rows.find((row) => row.status === "only_in_a")).toMatchObject({ key: "", valueA: 5000 });
  });
});
