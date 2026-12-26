import { describe, it, expect } from "vitest";
import type { CellValue, InferredType } from "@/types/dataset";
import { isValidEmail } from "@/lib/validation/email";
import { isValidCpf } from "@/lib/validation/cpf";
import { isValidCnpj } from "@/lib/validation/cnpj";
import { isValidPhoneBr } from "@/lib/validation/phone";
import { isValidDate } from "@/lib/validation/dates";
import { restoreNumericDocument } from "@/lib/validation/document";
import { isNumberText } from "@/lib/validation/number";
import { inferColumnType } from "./infer-type";

/**
 * The straightforward implementation (count every predicate over every value,
 * then compare the ratio). `inferColumnType` stops counting early; this keeps
 * it honest: both must agree on every column.
 */
function referenceInfer(values: CellValue[]): InferredType {
  const nonEmpty = values.filter((v): v is string | number | boolean => v !== null && v !== undefined);
  if (nonEmpty.length < 3) return "unknown";
  const strings = nonEmpty.map((v) => String(v));
  const count = (predicate: (s: string) => boolean) => strings.reduce((acc, s) => acc + (predicate(s) ? 1 : 0), 0);
  const total = strings.length;
  const documentLike = nonEmpty.filter(
    (v) => isValidCpf(String(v)) || isValidCnpj(String(v)) || restoreNumericDocument(v) !== null,
  ).length;
  if (documentLike / total >= 0.8) return "document";
  if (count((s) => isValidEmail(s)) / total >= 0.8) return "email";
  if (count((s) => isValidPhoneBr(s)) / total >= 0.8) return "phone";
  if (count((s) => isValidDate(s, "DD/MM/YYYY") || isValidDate(s, "YYYY-MM-DD")) / total >= 0.8) return "date";
  if (count((s) => ["true", "false", "sim", "não", "nao", "yes", "no", "0", "1"].includes(s.trim().toLowerCase())) / total >= 0.8) {
    return "boolean";
  }
  if (count(isNumberText) / total >= 0.8) return "number";
  return "string";
}

/** Small deterministic generator so a failure is reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SAMPLES: CellValue[][] = [
  ["529.982.247-25", "111.444.777-35", 52998224725, 5998224725],
  ["a@b.com", "x@y.org", "c@d.net"],
  ["(11) 98888-7777", "11988887777", "(21) 3333-4444"],
  ["2024-01-05", "05/01/2024", "31/12/2023", "2024-02-29"],
  ["sim", "não", "true", "0", "1", true, false],
  ["10", "12,5", "R$ 1.250,50", 42, -3.5, "(10,00)"],
  ["texto", "Maria da Silva", "x", "abc 123", "  espaço "],
  [null, undefined as unknown as CellValue, "", "   "],
];

describe("inferColumnType", () => {
  it("recognizes each semantic type", () => {
    expect(inferColumnType(["529.982.247-25", "111.444.777-35", "390.533.447-05"])).toBe("document");
    expect(inferColumnType(["a@b.com", "x@y.org", "c@d.net"])).toBe("email");
    expect(inferColumnType(["(11) 98888-7777", "(21) 3333-4444", "(31) 97777-6666"])).toBe("phone");
    expect(inferColumnType(["2024-01-05", "05/01/2024", "31/12/2023"])).toBe("date");
    expect(inferColumnType(["sim", "não", "sim"])).toBe("boolean");
    expect(inferColumnType(["10", "12,5", "R$ 1.250,50"])).toBe("number");
    expect(inferColumnType(["Ana", "Bruno", "Carla"])).toBe("string");
    expect(inferColumnType(["Ana", "Bruno"])).toBe("unknown");
    expect(inferColumnType([null, "", "x"])).toBe("unknown");
  });

  it("needs 80% of the values: 4 of 5 is enough, 3 of 5 is not", () => {
    const email = (n: number) => `p${n}@x.com`;
    expect(inferColumnType([email(1), email(2), email(3), email(4), "lixo"])).toBe("email");
    expect(inferColumnType([email(1), email(2), email(3), "lixo", "mais lixo"])).toBe("string");
  });

  it("agrees with a plain full count on thousands of random columns", () => {
    const random = mulberry32(20260101);
    let mixed = 0;
    for (let round = 0; round < 4000; round += 1) {
      const length = 3 + Math.floor(random() * 28);
      // Mostly one kind of value with a random share of noise, so the 80%
      // boundary is crossed in both directions.
      const dominant = SAMPLES[Math.floor(random() * (SAMPLES.length - 1))];
      const noise = SAMPLES[Math.floor(random() * SAMPLES.length)];
      const noiseShare = random() * 0.45;
      const column = Array.from({ length }, () => {
        const pool = random() < noiseShare ? noise : dominant;
        return pool[Math.floor(random() * pool.length)];
      });
      const expected = referenceInfer(column);
      if (expected !== "string" && expected !== "unknown") mixed += 1;
      expect(inferColumnType(column), JSON.stringify(column)).toBe(expected);
    }
    // The generator must actually exercise the typed branches, not just "string".
    expect(mixed).toBeGreaterThan(1000);
  });
});
