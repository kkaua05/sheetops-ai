/**
 * XLSX reports for comparison, reconciliation and cleaning.
 *
 * Numbers on a screen are not something you can send to a client or attach to
 * an audit. These reports carry the full detail: which records differ, which
 * fields changed from what to what, and which cells a cleaning altered.
 *
 * This module is client-only and must be dynamically imported where used so
 * that it is never bundled into the server bundle. Text is written as text
 * cells, so values starting with "=" are never evaluated as formulas.
 */

import ExcelJS from "exceljs";
import type { Dataset } from "@/types/dataset";
import { reconcileStatusLabel } from "@/lib/reconcile/status-label";
import type {
  ComparisonResult,
  ExportResult,
  ProcessingResult,
  ReconciliationResult,
} from "@/types/results";

const XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

type Cell = string | number | boolean | null;

/** Keys join several columns with NUL; show them readably. */
const displayKey = (key: string): string => {
  const parts = key.split(String.fromCharCode(0));
  return parts.every((part) => part === "") ? "(vazio)" : parts.join(" · ");
};

const MAX_COLUMN_WIDTH = 60;

/** Add a sheet with a bold, frozen, filterable header row. */
function addTable(
  workbook: ExcelJS.Workbook,
  name: string,
  headers: string[],
  rows: Cell[][],
  options: { numberFormatColumns?: number[] } = {},
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name);
  sheet.addRow(headers).font = { bold: true };
  for (const row of rows) sheet.addRow(row);

  sheet.views = [{ state: "frozen", ySplit: 1 }];
  if (rows.length > 0) {
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  }

  headers.forEach((header, index) => {
    let width = header.length;
    for (const row of rows.slice(0, 200)) width = Math.max(width, String(row[index] ?? "").length);
    sheet.getColumn(index + 1).width = Math.min(MAX_COLUMN_WIDTH, Math.max(10, width + 2));
  });
  for (const column of options.numberFormatColumns ?? []) {
    sheet.getColumn(column + 1).numFmt = "#,##0.00";
  }
  return sheet;
}

/** Two-column "label | value" summary sheet. */
function addSummary(workbook: ExcelJS.Workbook, rows: Array<[string, Cell]>): ExcelJS.Worksheet {
  const sheet = addTable(workbook, "Resumo", ["Item", "Valor"], rows);
  sheet.getColumn(2).alignment = { horizontal: "left" };
  return sheet;
}

async function finish(workbook: ExcelJS.Workbook, baseName: string, rowCount: number): Promise<ExportResult> {
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: XLSX_MIME });
  return { fileName: `${baseName}.xlsx`, mimeType: XLSX_MIME, url: URL.createObjectURL(blob), rowCount };
}

function truncationNote(listed: number, total: number): string | null {
  return listed < total
    ? `Lista limitada aos primeiros ${listed.toLocaleString("pt-BR")} de ${total.toLocaleString("pt-BR")} registros.`
    : null;
}

/** Rows of a dataset as arrays following its column order. */
function datasetRows(dataset: Dataset, rows: Array<Record<string, Cell> | undefined>): Cell[][] {
  return rows.map((row) => dataset.columns.map((column) => row?.[column.id] ?? null));
}

export interface ComparisonReportInput {
  result: ComparisonResult;
  a: Dataset;
  b: Dataset;
  /** Display names of the key columns used. */
  keyColumns: string[];
  baseName: string;
}

export async function exportComparisonReport(input: ComparisonReportInput): Promise<ExportResult> {
  const { result, a, b, keyColumns, baseName } = input;
  const workbook = new ExcelJS.Workbook();

  const changed = result.differences.filter((d) => d.status === "changed");
  const onlyA = result.differences.filter((d) => d.status === "only_in_a");
  const onlyB = result.differences.filter((d) => d.status === "only_in_b");

  const notes = [
    truncationNote(changed.length, result.changed),
    truncationNote(onlyA.length, result.onlyInA),
    truncationNote(onlyB.length, result.onlyInB),
  ].filter((note): note is string => note !== null);

  const summary: Array<[string, Cell]> = [
    ["Arquivo A", a.name],
    ["Arquivo B", b.name],
    ["Coluna(s)-chave", keyColumns.join(", ")],
    ["Registros somente no arquivo A", result.onlyInA],
    ["Registros somente no arquivo B", result.onlyInB],
    ["Registros alterados", result.changed],
    ["Registros idênticos", result.identical],
  ];
  const ranking = Object.entries(result.changedByColumn).sort((x, y) => y[1] - x[1]);
  if (ranking.length > 0) {
    summary.push(["", null], ["Colunas que mais divergem", "Registros alterados"]);
    for (const [column, count] of ranking) summary.push([column, count]);
  }
  for (const note of notes) summary.push(["Aviso", note]);
  addSummary(workbook, summary);

  if (changed.length > 0) {
    const rows: Cell[][] = [];
    for (const difference of changed) {
      for (const field of difference.fields ?? []) {
        rows.push([displayKey(difference.key), field.column, field.a, field.b]);
      }
    }
    addTable(workbook, "Alterados", ["Chave", "Campo", "Valor em A", "Valor em B"], rows);
  }
  if (onlyA.length > 0) {
    addTable(workbook, "Somente em A", a.columns.map((c) => c.name), datasetRows(a, onlyA.map((d) => d.a)));
  }
  if (onlyB.length > 0) {
    addTable(workbook, "Somente em B", b.columns.map((c) => c.name), datasetRows(b, onlyB.map((d) => d.b)));
  }

  return finish(workbook, baseName, result.differences.length);
}

export interface ReconciliationReportInput {
  result: ReconciliationResult;
  a: Dataset;
  b: Dataset;
  keyColumns: string[];
  valueColumnA: string;
  valueColumnB: string;
  toleranceCents: number;
  baseName: string;
}

const reais = (cents: number | undefined): number | null => (cents === undefined ? null : cents / 100);

export async function exportReconciliationReport(input: ReconciliationReportInput): Promise<ExportResult> {
  const { result, a, b, keyColumns, valueColumnA, valueColumnB, toleranceCents, baseName } = input;
  const workbook = new ExcelJS.Workbook();

  const unmatched = result.rows.filter((row) => row.status !== "matched");
  const expected = result.outsideTolerance + result.onlyInA + result.onlyInB + result.ambiguous;
  const note = truncationNote(unmatched.length, expected);

  const summary: Array<[string, Cell]> = [
    ["Arquivo A", a.name],
    ["Arquivo B", b.name],
    ["Coluna(s)-chave", keyColumns.join(", ")],
    ["Valor em A", valueColumnA],
    ["Valor em B", valueColumnB],
    ["Tolerância (R$)", toleranceCents / 100],
    ["Conciliados", result.matched],
    ["Dentro da tolerância", result.withinTolerance],
    ["Fora da tolerância", result.outsideTolerance],
    ["Somente no arquivo A", result.onlyInA],
    ["Somente no arquivo B", result.onlyInB],
    ["Chaves repetidas (ambíguas)", result.ambiguous],
    ["Diferença total absoluta (R$)", result.totalDifferenceCents / 100],
  ];
  if (note) summary.push(["Aviso", note]);
  const sheet = addSummary(workbook, summary);
  for (const label of ["Tolerância (R$)", "Diferença total absoluta (R$)"]) {
    sheet.eachRow((row) => {
      if (row.getCell(1).value === label) row.getCell(2).numFmt = "#,##0.00";
    });
  }

  if (unmatched.length > 0) {
    addTable(
      workbook,
      "Divergências",
      ["Chave", "Situação", "Valor em A (R$)", "Valor em B (R$)", "Diferença A − B (R$)"],
      unmatched.map((row) => [
        displayKey(row.key),
        reconcileStatusLabel(row),
        reais(row.valueA),
        reais(row.valueB),
        reais(row.differenceCents),
      ]),
      { numberFormatColumns: [2, 3, 4] },
    );
  }

  return finish(workbook, baseName, unmatched.length);
}

export interface ChangesReportInput {
  result: ProcessingResult;
  datasetName: string;
  baseName: string;
}

/** Audit trail of a cleaning: what changed, from what, to what. */
export async function exportChangesReport(input: ChangesReportInput): Promise<ExportResult> {
  const { result, datasetName, baseName } = input;
  const workbook = new ExcelJS.Workbook();

  const summary: Array<[string, Cell]> = [
    ["Arquivo", datasetName],
    ["Gerado em", new Date().toLocaleString("pt-BR")],
    ["Linhas antes", result.originalRowCount],
    ["Linhas depois", result.finalRowCount],
    ["Células alteradas", result.cellsChanged],
    ["Linhas removidas", result.rowsRemoved],
    ["Linhas adicionadas", result.rowsAdded],
    ["Colunas criadas", result.columnsAdded ?? 0],
    ["Colunas excluídas", result.columnsRemoved ?? 0],
  ];
  const note = truncationNote(result.changes.length, result.cellsChanged);
  if (note) summary.push(["Aviso", note]);
  summary.push([
    "Observação",
    "A coluna Linha indica a posição do registro no momento em que a alteração foi feita (operações que removem ou reordenam linhas deslocam as posições seguintes).",
  ]);
  for (const warning of result.warnings) summary.push(["Aviso de execução", warning.message]);
  addSummary(workbook, summary);

  if (result.changes.length > 0) {
    addTable(
      workbook,
      "Alterações",
      ["Linha", "Coluna", "Antes", "Depois"],
      result.changes.map((change) => [change.rowIndex + 1, change.columnName, change.before, change.after]),
    );
  }

  return finish(workbook, baseName, result.changes.length);
}
