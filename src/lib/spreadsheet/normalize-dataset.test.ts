import { describe, it, expect } from "vitest";
import { coerceCellValue } from "./normalize-dataset";
import { parseCsv } from "./parse-csv";
import { applyClean } from "@/lib/transformations/clean";
import { sanitizeDatasetProfiles } from "@/lib/ai/sanitize-ai-context";
import { profileDataset } from "@/lib/profiler/profile-dataset";

describe("coerceCellValue", () => {
  it("keeps text exactly as written, including surrounding spaces", () => {
    expect(coerceCellValue("  Ana  ")).toBe("  Ana  ");
    expect(coerceCellValue("a  b")).toBe("a  b");
  });

  it("treats empty and whitespace-only cells as empty", () => {
    expect(coerceCellValue("")).toBeNull();
    expect(coerceCellValue("   ")).toBeNull();
    expect(coerceCellValue(null)).toBeNull();
    expect(coerceCellValue(undefined)).toBeNull();
  });

  it("keeps numbers and booleans, and rejects non-finite numbers", () => {
    expect(coerceCellValue(10.5)).toBe(10.5);
    expect(coerceCellValue(false)).toBe(false);
    expect(coerceCellValue(Number.NaN)).toBeNull();
    expect(coerceCellValue(Number.POSITIVE_INFINITY)).toBeNull();
  });
});

describe("imported files keep the problems the cleaning tools fix", () => {
  const csv = ["nome,cidade", "  Ana  ,São  Paulo", "Bruno,Rio", ""].join("\n");
  const dataset = parseCsv(csv, { fileName: "t.csv", fileSizeBytes: csv.length, hasHeader: true });

  it("leaves leading/trailing and repeated spaces in place after import", () => {
    expect(dataset.rows[0][dataset.columns[0].id]).toBe("  Ana  ");
    expect(dataset.rows[0][dataset.columns[1].id]).toBe("São  Paulo");
  });

  it("lets TRIM_WHITESPACE actually find and fix them", () => {
    const column = dataset.columns[0];
    const { dataset: cleaned, changes } = applyClean(dataset, {
      type: "TRIM_WHITESPACE",
      columns: [{ columnId: column.id, columnName: column.name }],
    });
    expect(changes).toHaveLength(1);
    expect(cleaned.rows[0][column.id]).toBe("Ana");
  });

  it("exposes them to the AI as counts", () => {
    const [profile] = sanitizeDatasetProfiles([{ profile: profileDataset(dataset), dataset }]);
    const [nome, cidade] = profile.columns;
    expect(nome.stats?.edgeWhitespace).toBe(1);
    expect(cidade.stats?.multipleSpaces).toBe(1);
  });
});
