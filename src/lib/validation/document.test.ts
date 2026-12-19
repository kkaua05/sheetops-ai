import { describe, it, expect } from "vitest";
import { restoreNumericDocument } from "./document";

describe("restoreNumericDocument", () => {
  it("pads a CPF that lost its leading zero when Excel stored it as a number", () => {
    // 042.520.110-43 has valid check digits; as a number it is 4252011043.
    expect(restoreNumericDocument(4252011043)).toBe("04252011043");
  });

  it("keeps an 11-digit CPF number as it is", () => {
    expect(restoreNumericDocument(52998224725)).toBe("52998224725");
  });

  it("pads a CNPJ that lost its leading zero", () => {
    // 01.234.567/0001-95 as a number is 1234567000195.
    expect(restoreNumericDocument(1234567000195)).toBe("01234567000195");
  });

  it("ignores text, non-integers, negatives and numbers that are not documents", () => {
    expect(restoreNumericDocument("4252011043")).toBeNull();
    expect(restoreNumericDocument(1.5)).toBeNull();
    expect(restoreNumericDocument(-4252011043)).toBeNull();
    expect(restoreNumericDocument(1234567891)).toBeNull();
    expect(restoreNumericDocument(191)).toBeNull(); // would need too many zeros
  });
});
