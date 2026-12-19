import { describe, it, expect } from "vitest";
import { toCents, formatCents, differenceCents } from "./money";

describe("toCents", () => {
  it("converts a pt-BR decimal string to cents", () => {
    expect(toCents("149,90")).toBe(14990);
  });

  it("converts a pt-BR formatted string with thousands separator", () => {
    expect(toCents("1.234,56")).toBe(123456);
  });

  it("converts a number", () => {
    expect(toCents(10.5)).toBe(1050);
  });

  it("rounds numbers half up on the decimal the user typed, free of float error", () => {
    // 1.005 * 100 === 100.49999999999999, which used to give 100.
    expect(toCents(1.005)).toBe(101);
    expect(toCents(0.285)).toBe(29);
    expect(toCents(2.675)).toBe(268);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(-1.005)).toBe(-101);
    expect(toCents(19.9)).toBe(1990);
  });

  it("handles numbers JS writes in exponent notation", () => {
    expect(toCents(1e-7)).toBe(0);
    expect(toCents(1e21)).toBeNull();
    expect(toCents(Number.NaN)).toBeNull();
    expect(toCents(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it("handles negative values", () => {
    expect(toCents("-12,34")).toBe(-1234);
  });

  it("returns null for non-monetary values", () => {
    expect(toCents("abc")).toBeNull();
    expect(toCents(null)).toBeNull();
    expect(toCents(undefined)).toBeNull();
    expect(toCents(true)).toBeNull();
  });
});

describe("formatCents", () => {
  it("formats cents in pt-BR", () => {
    expect(formatCents(14990)).toBe("149,90");
    expect(formatCents(123456)).toBe("1.234,56");
    expect(formatCents(-1234)).toBe("-12,34");
  });
});

describe("differenceCents", () => {
  it("computes the difference in cents", () => {
    expect(differenceCents("150,00", "149,90")).toBe(10);
  });

  it("returns null when either value is non-monetary", () => {
    expect(differenceCents("abc", "10.00")).toBeNull();
  });
});
describe("toCents - notation handling", () => {
  it("reads international decimals as decimals, not thousands", () => {
    expect(toCents("149.90")).toBe(14990);
    expect(toCents("10.5")).toBe(1050);
    expect(toCents("0.5")).toBe(50);
    expect(toCents("0.500")).toBe(50);
  });

  it("reads grouped dots as pt-BR thousands", () => {
    expect(toCents("1.234")).toBe(123400);
    expect(toCents("1.234.567")).toBe(123456700);
  });

  it("uses the last separator as the decimal when both appear", () => {
    expect(toCents("1.234,56")).toBe(123456);
    expect(toCents("1,234.56")).toBe(123456);
  });

  it("ignores currency symbols and spaces", () => {
    expect(toCents("R$ 1.234,56")).toBe(123456);
    expect(toCents("R$ 149,90")).toBe(14990);
    expect(toCents("$10.00")).toBe(1000);
  });

  it("understands accounting negatives and explicit signs", () => {
    expect(toCents("(10,00)")).toBe(-1000);
    expect(toCents("-R$ 5,50")).toBe(-550);
    expect(toCents("+3,00")).toBe(300);
  });

  it("rounds half up on the third decimal using string math", () => {
    expect(toCents("1,239")).toBe(124);
    expect(toCents("1,234")).toBe(123);
    expect(toCents("-1,239")).toBe(-124);
  });

  it("rejects malformed amounts", () => {
    expect(toCents("1.2.3")).toBeNull();
    expect(toCents("12,34,56")).toBeNull();
    expect(toCents("1,2a")).toBeNull();
    expect(toCents("")).toBeNull();
    expect(toCents("R$")).toBeNull();
  });
});
