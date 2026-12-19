import { describe, it, expect } from "vitest";
import { reconcileStatusLabel } from "./status-label";

describe("reconcileStatusLabel", () => {
  it("names every status", () => {
    expect(reconcileStatusLabel({ status: "matched" })).toBe("Conciliado");
    expect(reconcileStatusLabel({ status: "only_in_a" })).toBe("Somente em A");
    expect(reconcileStatusLabel({ status: "only_in_b" })).toBe("Somente em B");
    expect(reconcileStatusLabel({ status: "difference" })).toBe("Diferença");
  });

  it("says how many rows share an ambiguous key in each file", () => {
    expect(reconcileStatusLabel({ status: "ambiguous", countA: 2, countB: 1 })).toBe("Chave repetida (2 em A, 1 em B)");
  });
});
