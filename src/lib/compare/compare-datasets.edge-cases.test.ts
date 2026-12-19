import { describe, it, expect } from "vitest";
import { compareDatasets } from "./compare-datasets";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_id", name: "ID" },
  { id: "c_name", name: "Nome" },
];

describe("compareDatasets - edge cases", () => {
  it("counts every row when a key is repeated, pairing by position", () => {
    const a = makeDataset(columns, [
      { c_id: "1", c_name: "João" },
      { c_id: "1", c_name: "João" },
      { c_id: "1", c_name: "João" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "1", c_name: "João" },
      { c_id: "1", c_name: "Outro" },
    ]);
    const result = compareDatasets(a, b, { keyColumns: ["c_id"] });

    expect(result.identical).toBe(1);
    expect(result.changed).toBe(1);
    expect(result.onlyInA).toBe(1);
    expect(result.onlyInB).toBe(0);
    // Every A row is accounted for.
    expect(result.identical + result.changed + result.onlyInA).toBe(3);
  });

  it("trim alone does not make the comparison case-insensitive", () => {
    const a = makeDataset(columns, [{ c_id: "1", c_name: " João " }]);
    const b = makeDataset(columns, [{ c_id: "1", c_name: "JOÃO" }]);

    expect(compareDatasets(a, b, { keyColumns: ["c_id"], normalize: { trim: true } }).changed).toBe(1);
    expect(
      compareDatasets(a, b, { keyColumns: ["c_id"], normalize: { trim: true, caseInsensitive: true } }).identical,
    ).toBe(1);
  });

  it("normalizes formatted CPFs and CNPJs in keys", () => {
    const a = makeDataset(columns, [
      { c_id: "529.982.247-25", c_name: "Ana" },
      { c_id: "11.222.333/0001-81", c_name: "Empresa" },
    ]);
    const b = makeDataset(columns, [
      { c_id: "52998224725", c_name: "Ana" },
      { c_id: "11222333000181", c_name: "Empresa" },
    ]);
    const result = compareDatasets(a, b, { keyColumns: ["c_id"], normalize: { normalizeDocuments: true } });

    expect(result.identical).toBe(2);
    expect(result.onlyInA + result.onlyInB).toBe(0);
  });

  it("matches non-key columns by header regardless of case and spaces", () => {
    const a = makeDataset([{ id: "a1", name: "ID" }, { id: "a2", name: "Plano" }], [{ a1: "1", a2: "220MB" }]);
    const b = makeDataset([{ id: "b1", name: "id" }, { id: "b2", name: "plano " }], [{ b1: "1", b2: "220MB" }]);
    expect(compareDatasets(a, b, { keyColumns: ["ID"] }).identical).toBe(1);
  });
});

describe("compareDatasets - what exactly changed", () => {
  const cols = [
    { id: "id", name: "Cliente" },
    { id: "plano", name: "Plano" },
    { id: "valor", name: "Valor" },
  ];

  const a = makeDataset(cols, [
    { id: "1", plano: "220MB", valor: "100" },
    { id: "2", plano: "420MB", valor: "150" },
    { id: "3", plano: "220MB", valor: "100" },
  ]);
  const b = makeDataset(cols, [
    { id: "1", plano: "420MB", valor: "100" },
    { id: "2", plano: "420MB", valor: "200" },
    { id: "3", plano: "220MB", valor: "100" },
  ]);

  it("lists the fields that differ with their before/after values", () => {
    const result = compareDatasets(a, b, { keyColumns: ["id"] });
    const first = result.differences.find((d) => d.key === "1");

    expect(first?.status).toBe("changed");
    expect(first?.fields).toEqual([{ column: "Plano", a: "220MB", b: "420MB" }]);
  });

  it("reports several fields on the same row", () => {
    const c = makeDataset(cols, [{ id: "9", plano: "A", valor: "1" }]);
    const d = makeDataset(cols, [{ id: "9", plano: "B", valor: "2" }]);
    const result = compareDatasets(c, d, { keyColumns: ["id"] });
    expect(result.differences[0].fields?.map((f) => f.column)).toEqual(["Plano", "Valor"]);
  });

  it("ranks which columns diverge the most", () => {
    const result = compareDatasets(a, b, { keyColumns: ["id"] });
    expect(result.changedByColumn).toEqual({ Plano: 1, Valor: 1 });
    expect(result.changed).toBe(2);
  });

  it("never lists the key column as a changed field", () => {
    const result = compareDatasets(a, b, { keyColumns: ["id"] });
    for (const difference of result.differences) {
      expect(difference.fields?.some((f) => f.column === "Cliente")).toBeFalsy();
    }
  });

  it("supports composite keys", () => {
    const cols2 = [
      { id: "cliente", name: "Cliente" },
      { id: "mes", name: "Mês" },
      { id: "valor", name: "Valor" },
    ];
    const left = makeDataset(cols2, [
      { cliente: "Ana", mes: "01", valor: "10" },
      { cliente: "Ana", mes: "02", valor: "20" },
    ]);
    const right = makeDataset(cols2, [
      { cliente: "Ana", mes: "01", valor: "10" },
      { cliente: "Ana", mes: "02", valor: "25" },
    ]);

    const single = compareDatasets(left, right, { keyColumns: ["cliente"] });
    expect(single.identical + single.changed).toBe(2); // paired by position when the key repeats

    const composite = compareDatasets(left, right, { keyColumns: ["cliente", "mes"] });
    expect(composite.identical).toBe(1);
    expect(composite.changed).toBe(1);
    expect(composite.differences[0].fields).toEqual([{ column: "Valor", a: "20", b: "25" }]);
    // Key parts are joined with NUL so "a"+"bc" can never equal "ab"+"c".
    expect(composite.differences[0].key).toBe(["Ana", "02"].join(String.fromCharCode(0)));
  });
});

describe("compareDatasets - reported keys", () => {
  it("reports the key as written in the data, even when matching ignores case and spaces", () => {
    const cols = [{ id: "c", name: "Cliente" }, { id: "v", name: "Valor" }];
    const left = makeDataset(cols, [{ c: "  Ana Lima ", v: "1" }, { c: "Bia", v: "1" }]);
    const right = makeDataset(cols, [{ c: "ANA LIMA", v: "2" }, { c: "Caio", v: "1" }]);

    const result = compareDatasets(left, right, {
      keyColumns: ["Cliente"],
      normalize: { trim: true, caseInsensitive: true },
    });

    const byStatus = (status: string) => result.differences.filter((d) => d.status === status).map((d) => d.key);
    expect(byStatus("changed")).toEqual(["Ana Lima"]); // from A, trimmed, original case
    expect(byStatus("only_in_a")).toEqual(["Bia"]);
    expect(byStatus("only_in_b")).toEqual(["Caio"]);
  });
});

describe("compareDatasets - hostile column names", () => {
  it("counts changes in columns named like object internals", () => {
    const columns = [
      { id: "k", name: "Chave" },
      { id: "p", name: "__proto__" },
      { id: "c", name: "constructor" },
    ];
    const a = makeDataset(columns, [{ k: "1", p: "x", c: "y" }]);
    const b = makeDataset(columns, [{ k: "1", p: "z", c: "w" }]);
    const result = compareDatasets(a, b, { keyColumns: ["Chave"] });

    expect(result.changed).toBe(1);
    expect(Object.entries(result.changedByColumn).sort()).toEqual([
      ["__proto__", 1],
      ["constructor", 1],
    ]);
  });
});
