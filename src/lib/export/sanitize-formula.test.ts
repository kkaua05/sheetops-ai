import { describe, it, expect } from "vitest";
import {
  isFormulaInjectionRisk,
  sanitizeFormulaValue,
  sanitizeCell,
} from "./sanitize-formula";

describe("isFormulaInjectionRisk", () => {
  it("detects dangerous prefixes", () => {
    expect(isFormulaInjectionRisk("=SUM(A1)")).toBe(true);
    expect(isFormulaInjectionRisk("+SUM(A1)")).toBe(true);
    expect(isFormulaInjectionRisk("-A1")).toBe(true);
    expect(isFormulaInjectionRisk("@cmd")).toBe(true);
    expect(isFormulaInjectionRisk("\t=1")).toBe(true);
    expect(isFormulaInjectionRisk("\r@x")).toBe(true);
  });

  it("ignores safe values", () => {
    expect(isFormulaInjectionRisk("hello")).toBe(false);
    expect(isFormulaInjectionRisk("")).toBe(false);
    expect(isFormulaInjectionRisk("1+1")).toBe(false);
  });

  it("leaves signed numbers alone: they are data, not formulas", () => {
    for (const value of ["-1", "+1", "-50.00", "-149,90", "-1.234,56", "-1,234.56", "+10", "-0,5"]) {
      expect(isFormulaInjectionRisk(value), value).toBe(false);
    }
  });

  it("leaves international phone numbers alone", () => {
    for (const value of ["+5511999998888", "+55 (11) 99999-8888", "+55 11 99999-8888", "+1 415.555.2671"]) {
      expect(isFormulaInjectionRisk(value), value).toBe(false);
    }
  });

  it("still protects arithmetic, references and anything that is not a plain literal", () => {
    for (const value of ["+1+1", "-1-1", "-2+3", "+1-1", "-1.5.3", "-1e5+1", "-A1", "+A1", "-", "+", "=1", "=+55 (11) 99999-8888", "-R$ 10,00", "-1;2", "-(1)", "-1 2"]) {
      expect(isFormulaInjectionRisk(value), value).toBe(true);
    }
  });

  it("does not accept a phone that carries letters, pipes or quotes", () => {
    for (const value of ["+55 11 99999-8888 cmd", "+cmd|' /C calc'!A0", "+55\"11\"99999999"]) {
      expect(isFormulaInjectionRisk(value), value).toBe(true);
    }
  });
});

describe("sanitizeFormulaValue", () => {
  it("prefixes dangerous values with a quote", () => {
    expect(sanitizeFormulaValue("=SUM(A1)")).toBe("'=SUM(A1)");
  });

  it("leaves safe values unchanged", () => {
    expect(sanitizeFormulaValue("hello")).toBe("hello");
  });

  it("leaves negative amounts and phone numbers exactly as they were", () => {
    expect(sanitizeFormulaValue("-50.00")).toBe("-50.00");
    expect(sanitizeFormulaValue("+55 (11) 99999-8888")).toBe("+55 (11) 99999-8888");
  });
});

describe("sanitizeCell", () => {
  it("protects a dangerous string and reports the change", () => {
    const result = sanitizeCell("=SUM(A1)", 0, "c_a", "A");
    expect(result.value).toBe("'=SUM(A1)");
    expect(result.protectedCell).toEqual({
      rowIndex: 0,
      columnId: "c_a",
      columnName: "A",
      original: "=SUM(A1)",
      sanitized: "'=SUM(A1)",
    });
  });

  it("passes through non-string values", () => {
    expect(sanitizeCell(42, 0, "c_a", "A").value).toBe("42");
    expect(sanitizeCell(null, 0, "c_a", "A").value).toBe("");
    expect(sanitizeCell(true, 0, "c_a", "A").value).toBe("true");
  });
});