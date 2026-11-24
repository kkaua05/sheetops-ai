// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import ExcelJS from "exceljs";
import { exportChangesReport, exportComparisonReport, exportReconciliationReport } from "./export-report";
import { compareDatasets } from "@/lib/compare/compare-datasets";
import { reconcileDatasets } from "@/lib/reconcile/reconcile-datasets";
import { executePlan } from "@/lib/transformations/engine";
import { makeDataset } from "@/tests/fixtures";

let captured: Blob | null = null;

function stubObjectUrl() {
  captured = null;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    captured = blob as Blob;
    return "blob:test";
  });
}

async function readBack(): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load((await captured!.arrayBuffer()) as ArrayBuffer);
  return workbook;
}

/** All rows of a sheet as plain arrays (without the 1-based padding). */
const rowsOf = (sheet: ExcelJS.Worksheet): unknown[][] => {
  const rows: unknown[][] = [];
  sheet.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
  return rows;
};

afterEach(() => vi.restoreAllMocks());

const cols = [
  { id: "cliente", name: "Cliente" },
  { id: "plano", name: "Plano" },
  { id: "valor", name: "Valor" },
];

describe("exportComparisonReport", () => {
  const a = makeDataset(cols, [
    { cliente: "1", plano: "220MB", valor: "100,00" },
    { cliente: "2", plano: "420MB", valor: "150,00" },
    { cliente: "3", plano: "220MB", valor: "100,00" },
    { cliente: "4", plano: "100MB", valor: "50,00" },
  ], { name: "janeiro.csv" });
  const b = makeDataset(cols, [
    { cliente: "1", plano: "420MB", valor: "100,00" },
    { cliente: "2", plano: "420MB", valor: "200,00" },
    { cliente: "3", plano: "220MB", valor: "100,00" },
    { cliente: "9", plano: "500MB", valor: "99,00" },
  ], { name: "fevereiro.csv" });

  it("produces a summary, the changed fields and the one-sided records", async () => {
    stubObjectUrl();
    const result = compareDatasets(a, b, { keyColumns: ["cliente"] });
    const out = await exportComparisonReport({ result, a, b, keyColumns: ["Cliente"], baseName: "comparacao" });
    const workbook = await readBack();

    expect(out.fileName).toBe("comparacao.xlsx");
    expect(workbook.worksheets.map((s) => s.name)).toEqual(["Resumo", "Alterados", "Somente em A", "Somente em B"]);

    const summary = rowsOf(workbook.getWorksheet("Resumo")!);
    expect(summary).toContainEqual(["Arquivo A", "janeiro.csv"]);
    expect(summary).toContainEqual(["Registros alterados", 2]);
    expect(summary).toContainEqual(["Registros idênticos", 1]);
    expect(summary).toContainEqual(["Plano", 1]); // ranking of diverging columns
    expect(summary).toContainEqual(["Valor", 1]);

    const changed = rowsOf(workbook.getWorksheet("Alterados")!);
    expect(changed[0]).toEqual(["Chave", "Campo", "Valor em A", "Valor em B"]);
    expect(changed).toContainEqual(["1", "Plano", "220MB", "420MB"]);
    expect(changed).toContainEqual(["2", "Valor", "150,00", "200,00"]);

    expect(rowsOf(workbook.getWorksheet("Somente em A")!)[1]).toEqual(["4", "100MB", "50,00"]);
    expect(rowsOf(workbook.getWorksheet("Somente em B")!)[1]).toEqual(["9", "500MB", "99,00"]);
  });

  it("omits sheets that would be empty", async () => {
    stubObjectUrl();
    const result = compareDatasets(a, a, { keyColumns: ["cliente"] });
    await exportComparisonReport({ result, a, b: a, keyColumns: ["Cliente"], baseName: "x" });
    expect((await readBack()).worksheets.map((s) => s.name)).toEqual(["Resumo"]);
  });

  it("never lets a value be evaluated as a formula", async () => {
    stubObjectUrl();
    const evil = makeDataset(cols, [{ cliente: "1", plano: "=HYPERLINK(\"http://x\")", valor: "1" }]);
    const plain = makeDataset(cols, [{ cliente: "1", plano: "ok", valor: "1" }]);
    const result = compareDatasets(evil, plain, { keyColumns: ["cliente"] });
    await exportComparisonReport({ result, a: evil, b: plain, keyColumns: ["Cliente"], baseName: "x" });

    const cell = (await readBack()).getWorksheet("Alterados")!.getCell("C2");
    expect(cell.type).toBe(ExcelJS.ValueType.String);
    expect(cell.value).toBe('=HYPERLINK("http://x")');
  });
});

describe("exportReconciliationReport", () => {
  const a = makeDataset(cols, [
    { cliente: "1", plano: "x", valor: "100,00" },
    { cliente: "2", plano: "x", valor: "150,00" },
    { cliente: "3", plano: "x", valor: "80,00" },
  ], { name: "sistema.csv" });
  const b = makeDataset(cols, [
    { cliente: "1", plano: "x", valor: "100,00" },
    { cliente: "2", plano: "x", valor: "149,00" },
    { cliente: "7", plano: "x", valor: "10,50" },
  ], { name: "banco.csv" });

  it("lists only the unreconciled records, with money as numbers", async () => {
    stubObjectUrl();
    const result = reconcileDatasets(a, b, { keyColumns: ["cliente"], valueColumnA: "valor", valueColumnB: "valor", toleranceCents: 0 });
    await exportReconciliationReport({
      result, a, b, keyColumns: ["Cliente"], valueColumnA: "Valor", valueColumnB: "Valor", toleranceCents: 0, baseName: "rec",
    });
    const workbook = await readBack();

    const summary = rowsOf(workbook.getWorksheet("Resumo")!);
    expect(summary).toContainEqual(["Conciliados", 1]);
    expect(summary).toContainEqual(["Fora da tolerância", 1]);
    expect(summary).toContainEqual(["Diferença total absoluta (R$)", 1]);

    const divergences = rowsOf(workbook.getWorksheet("Divergências")!);
    expect(divergences).toHaveLength(4); // header + difference + only A + only B
    expect(divergences).toContainEqual(["2", "Diferença", 150, 149, 1]);
    // Empty cells (no value in B, no difference) are simply absent.
    expect(divergences.find((row) => row[0] === "3")?.slice(0, 3)).toEqual(["3", "Somente em A", 80]);
    expect(divergences.find((row) => row[0] === "7")?.slice(0, 4)).toEqual(["7", "Somente em B", undefined, 10.5]);
    expect(workbook.getWorksheet("Divergências")!.getColumn(3).numFmt).toBe("#,##0.00");
  });
});

describe("exportChangesReport", () => {
  it("records every changed cell, with before and after", async () => {
    stubObjectUrl();
    const dataset = makeDataset(
      [{ id: "nome", name: "Nome" }],
      [{ nome: "  ana " }, { nome: "bia" }, { nome: " caio" }],
    );
    const result = executePlan(dataset, {
      version: 1,
      summary: "x",
      operations: [{ type: "TRIM_WHITESPACE", columns: [{ columnId: "nome", columnName: "Nome" }] }],
      warnings: [],
    });
    await exportChangesReport({ result, datasetName: "clientes.csv", baseName: "alteracoes" });
    const workbook = await readBack();

    const summary = rowsOf(workbook.getWorksheet("Resumo")!);
    expect(summary).toContainEqual(["Arquivo", "clientes.csv"]);
    expect(summary).toContainEqual(["Células alteradas", 2]);

    const changes = rowsOf(workbook.getWorksheet("Alterações")!);
    expect(changes).toEqual([
      ["Linha", "Coluna", "Antes", "Depois"],
      [1, "Nome", "  ana ", "ana"],
      [3, "Nome", " caio", "caio"],
    ]);
  });

  it("explains a truncated detail list and surfaces execution warnings", async () => {
    stubObjectUrl();
    const dataset = makeDataset([{ id: "nome", name: "Nome" }], [{ nome: " a" }]);
    const base = executePlan(dataset, {
      version: 1,
      summary: "x",
      operations: [
        { type: "TRIM_WHITESPACE", columns: [{ columnId: "nome", columnName: "Nome" }] },
        { type: "SORT_ROWS", columnId: "nada", columnName: "Inexistente", direction: "ASC" },
      ],
      warnings: [],
    });
    // Pretend the cap was hit: more cells changed than were recorded.
    const result = { ...base, cellsChanged: 50_000 };
    await exportChangesReport({ result, datasetName: "x.csv", baseName: "a" });

    const summary = rowsOf((await readBack()).getWorksheet("Resumo")!);
    expect(summary.some((row) => String(row[1]).includes("limitada"))).toBe(true);
    expect(summary.some((row) => row[0] === "Aviso de execução" && String(row[1]).includes("Inexistente"))).toBe(true);
  });
});
