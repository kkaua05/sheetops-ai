import { describe, expect, it } from "vitest";
import { handleParseRequest } from "@/lib/spreadsheet/parse-core";
import { getDiagnosis } from "@/lib/quality/analysis";
import { applyOperation } from "@/lib/transformations/engine";
import { SAMPLE_FILE_NAME, sampleCsvBuffer, sampleCsvText } from "./sample-csv";

async function load() {
  const buffer = sampleCsvBuffer();
  const response = await handleParseRequest({
    buffer,
    fileName: SAMPLE_FILE_NAME,
    fileSizeBytes: buffer.byteLength,
    kind: "csv",
  });
  if (!response.ok) throw new Error(response.error.message);
  return response.dataset;
}

describe("sample CSV", () => {
  it("imports cleanly with the expected shape", async () => {
    const dataset = await load();
    expect(dataset.rows).toHaveLength(8);
    expect(dataset.columns.map((c) => c.name)).toEqual([
      "Nome",
      "E-mail",
      "Telefone",
      "CPF",
      "Data de cadastro",
      "Cidade",
      "Valor",
    ]);
  });

  it("has real problems for the product to find and fix", async () => {
    const dataset = await load();
    const diagnosis = getDiagnosis(dataset);
    expect(diagnosis.fixes.length).toBeGreaterThanOrEqual(3);
    // Every offered fix must actually change something when applied.
    for (const fix of diagnosis.fixes.filter((f) => !f.destructive)) {
      const { changes } = applyOperation(dataset, fix.operation);
      expect(changes.length, fix.title).toBeGreaterThan(0);
    }
  });

  it("has every date written in one standard after the date fix (all separators are understood)", async () => {
    const dataset = await load();
    const column = dataset.columns.find((c) => c.name === "Data de cadastro")!;
    const { dataset: fixed } = applyOperation(dataset, {
      type: "NORMALIZE_DATE",
      columns: [{ columnId: column.id, columnName: column.name }],
      format: "DD/MM/YYYY",
    });
    for (const row of fixed.rows) expect(String(row[column.id])).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  it("contains no real-looking personal data beyond made-up examples", () => {
    expect(sampleCsvText()).not.toMatch(/gmail|hotmail|outlook/i);
  });
});
