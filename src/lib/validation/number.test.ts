import { describe, it, expect } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { inferColumnType } from "@/lib/profiler/infer-type";
import { profileDataset } from "@/lib/profiler/profile-dataset";
import { computeColumnStats } from "@/lib/ai/column-stats";
import { applyOperation } from "@/lib/transformations/engine";
import { viewRows } from "@/lib/table/view-rows";
import { isNumberText, parseNumber } from "./number";

describe("parseNumber", () => {
  it("keeps the meaning of plain numbers exactly as before", () => {
    expect(parseNumber("42")).toBe(42);
    expect(parseNumber("-5")).toBe(-5);
    expect(parseNumber("12.5")).toBe(12.5);
    expect(parseNumber("12,5")).toBe(12.5);
    // A single "." stays a decimal separator in plain numbers, as it always did.
    expect(parseNumber("1.234")).toBe(1.234);
    expect(parseNumber("  7  ")).toBe(7);
    expect(parseNumber(3.5)).toBe(3.5);
  });

  it("reads Brazilian and international money formats", () => {
    expect(parseNumber("1.250,50")).toBe(1250.5);
    expect(parseNumber("R$ 1.250,50")).toBe(1250.5);
    expect(parseNumber("R$10")).toBe(10);
    expect(parseNumber("-R$ 3,20")).toBe(-3.2);
    expect(parseNumber("(10,00)")).toBe(-10);
    expect(parseNumber("1,234.56")).toBe(1234.56);
    expect(parseNumber("1.234.567")).toBe(1234567);
    expect(parseNumber("+12,5")).toBe(12.5);
  });

  it("does not turn other kinds of text into numbers", () => {
    for (const text of [
      "",
      "   ",
      "abc",
      "12abc",
      "12/05/2024",
      "2024-05-12",
      "01.02.2024",
      "529.982.247-25", // CPF
      "01310-100", // CEP
      "(11) 98888-7777", // phone
      "1,2,3x",
      "R$",
      "--5",
      "1.2.3",
    ]) {
      expect(parseNumber(text), JSON.stringify(text)).toBeNull();
    }
    expect(parseNumber(null)).toBeNull();
    expect(parseNumber(undefined)).toBeNull();
    expect(parseNumber(true)).toBeNull();
    expect(parseNumber(Number.NaN)).toBeNull();
    expect(parseNumber(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("isNumberText mirrors it", () => {
    expect(isNumberText("1.250,50")).toBe(true);
    expect(isNumberText("1.250,5x")).toBe(false);
  });
});

describe("where the new formats are used", () => {
  const prices = ["R$ 1.250,50", "R$ 99,90", "R$ 10.000,00", "R$ 5,00"];

  it("a column of Brazilian prices is inferred as a number", () => {
    expect(inferColumnType(prices)).toBe("number");
    expect(inferColumnType(["1.250,50", "99,90", "10.000,00"])).toBe("number");
  });

  it("a mostly-text column is still text", () => {
    expect(inferColumnType(["R$ 10,00", "abc", "def", "ghi"])).toBe("string");
  });

  it("the profile reports the real minimum and maximum", () => {
    const dataset = makeDataset([{ id: "c_v", name: "Valor" }], prices.map((v) => ({ c_v: v })));
    const column = profileDataset(dataset).columns[0];
    expect(column.inferredType).toBe("number");
    expect(column.min).toBe(5);
    expect(column.max).toBe(10000);
  });

  it("the AI tally counts them as numeric", () => {
    const dataset = makeDataset([{ id: "c_v", name: "Valor" }], prices.concat("texto").map((v) => ({ c_v: v })));
    const stats = computeColumnStats(dataset.rows, "c_v");
    expect(stats.numeric).toBe(4);
  });

  it("SORT_ROWS orders by value, not by text", () => {
    const values = ["R$ 1.250,50", "R$ 99,90", "R$ 10.000,00", "R$ 5,00"];
    const dataset = makeDataset([{ id: "c_v", name: "Valor" }], values.map((v) => ({ c_v: v })));
    const { dataset: asc } = applyOperation(dataset, {
      type: "SORT_ROWS",
      columnId: "c_v",
      columnName: "Valor",
      direction: "ASC",
    });
    expect(asc.rows.map((r) => r.c_v)).toEqual(["R$ 5,00", "R$ 99,90", "R$ 1.250,50", "R$ 10.000,00"]);
  });

  it("the table's sort view orders them by value too", () => {
    const values = ["1.250,50", "99,90", "10.000,00", "5,00"];
    const dataset = makeDataset([{ id: "c_v", name: "Valor" }], values.map((v) => ({ c_v: v })));
    const order = viewRows(dataset, { sort: { columnId: "c_v", direction: "asc" } });
    expect(order.map((i) => values[i])).toEqual(["5,00", "99,90", "1.250,50", "10.000,00"]);
  });
});

describe("parseNumber on arbitrary text", () => {
  it("never throws and only returns finite numbers", () => {
    let seed = 99;
    const random = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const alphabet = "0123456789.,-+() R$€ eE\u00a0\t/ab";
    for (let i = 0; i < 5000; i += 1) {
      const text = Array.from({ length: Math.floor(random() * 14) }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
      const parsed = parseNumber(text);
      expect(parsed === null || Number.isFinite(parsed), JSON.stringify(text)).toBe(true);
    }
  });
});
