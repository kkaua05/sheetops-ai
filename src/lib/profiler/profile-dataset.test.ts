import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { calculateDataHealth } from "@/lib/quality/calculate-data-health";
import { getHealth, getProfile } from "@/lib/quality/analysis";
import { detectIssues } from "./detect-issues";
import { profileDataset } from "./profile-dataset";

const cols = [
  { id: "c_nome", name: "Nome" },
  { id: "c_email", name: "Email" },
  { id: "c_valor", name: "Valor" },
];

const dataset = () =>
  makeDataset(cols, [
    { c_nome: "Ana", c_email: "ana@x.com", c_valor: "R$ 1.250,50" },
    { c_nome: "bruno", c_email: "bruno@x.com", c_valor: "99,90" },
    { c_nome: "Ágata", c_email: "invalido", c_valor: "5" },
    { c_nome: "Ana", c_email: null, c_valor: "10.000,00" },
    { c_nome: null, c_email: "ana@x.com", c_valor: 3 },
  ]);

describe("profileDataset", () => {
  it("counts values and distinct values (ignoring case and edge spaces)", () => {
    const profile = profileDataset(
      makeDataset([{ id: "c", name: "C" }], [{ c: "A" }, { c: " a " }, { c: "b" }, { c: null }]),
    );
    expect(profile.columns[0]).toMatchObject({ total: 4, nonEmpty: 3, empty: 1, unique: 2 });
  });

  it("reports the numeric range of a number column, reading Brazilian formats", () => {
    const valor = profileDataset(dataset()).columns[2];
    expect(valor.inferredType).toBe("number");
    expect(valor.min).toBe(3);
    expect(valor.max).toBe(10000);
  });

  it("reports the text range in default sort order, like sorting would", () => {
    const random = (() => {
      let seed = 7;
      return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    })();
    const alphabet = ["a", "B", "z", "Á", "é", "ç", "ñ", "0", "9", " ", "-", "😀", "Z", "é"];
    for (let round = 0; round < 300; round += 1) {
      const values = Array.from({ length: 1 + Math.floor(random() * 12) }, () =>
        Array.from({ length: 1 + Math.floor(random() * 5) }, () => alphabet[Math.floor(random() * alphabet.length)]).join(""),
      ).filter((text) => text.trim().length > 0);
      if (values.length === 0) continue;
      const profile = profileDataset(makeDataset([{ id: "c", name: "C" }], values.map((c) => ({ c }))));
      const sorted = [...values.map((value) => String(value))].sort();
      const column = profile.columns[0];
      if (column.inferredType === "number") continue;
      expect(column.min, JSON.stringify(values)).toBe(sorted[0]);
      expect(column.max, JSON.stringify(values)).toBe(sorted[sorted.length - 1]);
    }
  });
});

describe("health reuses the profile's types without changing its answer", () => {
  it("gives the same issues and score with or without precomputed types", () => {
    const ds = dataset();
    const types = new Map(profileDataset(ds).columns.map((column) => [column.columnId, column.inferredType]));
    expect(detectIssues(ds, types)).toEqual(detectIssues(ds));
    expect(calculateDataHealth(ds, types)).toEqual(calculateDataHealth(ds));
  });

  it("the cached getHealth equals a direct calculation and shares the cached profile", () => {
    const ds = dataset();
    expect(getHealth(ds)).toEqual(calculateDataHealth(ds));
    expect(getProfile(ds)).toBe(getProfile(ds));
  });
});
