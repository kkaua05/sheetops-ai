import { describe, expect, it } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { foldText, nextSort, viewRows } from "./view-rows";

const ds = makeDataset(
  [
    { id: "n", name: "Nome" },
    { id: "v", name: "Valor" },
  ],
  [
    { n: "João Silva", v: "10" },
    { n: "ana", v: "9" },
    { n: "Bruno", v: null },
    { n: "  ", v: "100" },
  ],
);

describe("viewRows", () => {
  it("returns every row in file order when nothing is asked", () => {
    expect(viewRows(ds, {})).toEqual([0, 1, 2, 3]);
  });

  it("searches ignoring case and accents, across all columns", () => {
    expect(viewRows(ds, { query: "JOAO" })).toEqual([0]);
    expect(viewRows(ds, { query: "100" })).toEqual([3]);
    expect(viewRows(ds, { query: "zzz" })).toEqual([]);
  });

  it("requires every word to match, in any order", () => {
    expect(viewRows(ds, { query: "silva joao" })).toEqual([0]);
    expect(viewRows(ds, { query: "silva ana" })).toEqual([]);
  });

  it("sorts numbers by value, not alphabetically", () => {
    expect(viewRows(ds, { sort: { columnId: "v", direction: "asc" } })).toEqual([1, 0, 3, 2]);
    expect(viewRows(ds, { sort: { columnId: "v", direction: "desc" } })).toEqual([3, 0, 1, 2]);
  });

  it("sorts text ignoring case and accents, and keeps empty cells last both ways", () => {
    expect(viewRows(ds, { sort: { columnId: "n", direction: "asc" } })).toEqual([1, 2, 0, 3]);
    expect(viewRows(ds, { sort: { columnId: "n", direction: "desc" } })).toEqual([0, 2, 1, 3]);
  });

  it("combines search and sort and never mutates the dataset", () => {
    const before = JSON.stringify(ds.rows);
    expect(viewRows(ds, { query: "a", sort: { columnId: "n", direction: "asc" } })).toEqual([1, 0]);
    expect(JSON.stringify(ds.rows)).toBe(before);
  });

  it("ignores a sort on a column that no longer exists", () => {
    expect(viewRows(ds, { sort: { columnId: "gone", direction: "asc" } })).toEqual([0, 1, 2, 3]);
  });
});

describe("nextSort", () => {
  it("cycles ascending → descending → none, restarting on another column", () => {
    const asc = nextSort(null, "n");
    expect(asc).toEqual({ columnId: "n", direction: "asc" });
    const desc = nextSort(asc, "n");
    expect(desc).toEqual({ columnId: "n", direction: "desc" });
    expect(nextSort(desc, "n")).toBeNull();
    expect(nextSort(desc, "v")).toEqual({ columnId: "v", direction: "asc" });
  });
});

describe("foldText", () => {
  it("removes accents and lowercases", () => {
    expect(foldText("AÇÃO São")).toBe("acao sao");
  });
});
