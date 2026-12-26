"use client";

/**
 * ChangesPreview — shows the result of the last applied operation plan:
 * summary counts, warnings, and a bounded list of cell-level changes.
 */

import * as React from "react";
import type { ProcessingResult } from "@/types/results";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Spinner } from "@/components/ui/primitives";
import { triggerDownload } from "@/lib/spreadsheet/download";
import { AlertCircle, CheckCircle2, Download } from "lucide-react";
import { formatNumber } from "@/lib/utils";

const MAX_VISIBLE_CHANGES = 100;

function formatValue(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "∅";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

export function ChangesPreview({ result }: { result: ProcessingResult }) {
  const [exporting, setExporting] = React.useState(false);
  const [exportError, setExportError] = React.useState<string | null>(null);

  // Audit trail: what changed, from what, to what — for the record or a client.
  const exportReport = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const { exportChangesReport } = await import("@/lib/spreadsheet/export-report");
      const file = await exportChangesReport({
        result,
        datasetName: result.dataset.name,
        baseName: `relatorio-alteracoes-${result.dataset.name.replace(/\.[^.]+$/, "")}`,
      });
      triggerDownload(file.url, file.fileName);
    } catch {
      setExportError("Não foi possível gerar o relatório.");
    } finally {
      setExporting(false);
    }
  };

  const visibleChanges = result.changes.slice(0, MAX_VISIBLE_CHANGES);
  // `cellsChanged` is exact, while `changes` is capped for memory; the gap is
  // everything that is not listed below.
  const hiddenCount = Math.max(0, result.cellsChanged - visibleChanges.length);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-3">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-5 text-success" aria-hidden="true" />
            Operações aplicadas
          </span>
          {result.cellsChanged > 0 && (
            <Button type="button" variant="outline" size="sm" className="gap-2" onClick={exportReport} disabled={exporting}>
              {exporting ? <Spinner className="size-4" /> : <Download className="size-4" aria-hidden="true" />}
              Exportar relatório de alterações
            </Button>
          )}
        </CardTitle>
        {exportError && (
          <p role="alert" className="text-sm text-destructive">
            {exportError}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Summary */}
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">
            {formatNumber(result.cellsChanged)} célula{result.cellsChanged === 1 ? "" : "s"} alterada{result.cellsChanged === 1 ? "" : "s"}
          </Badge>
          {result.rowsRemoved > 0 && (
            <Badge variant="outline">
              {formatNumber(result.rowsRemoved)} linha{result.rowsRemoved === 1 ? "" : "s"} removida{result.rowsRemoved === 1 ? "" : "s"}
            </Badge>
          )}
          {result.rowsAdded > 0 && (
            <Badge variant="outline">
              {formatNumber(result.rowsAdded)} linha{result.rowsAdded === 1 ? "" : "s"} adicionada{result.rowsAdded === 1 ? "" : "s"}
            </Badge>
          )}
          {(result.columnsAdded ?? 0) > 0 && (
            <Badge variant="outline">
              {formatNumber(result.columnsAdded ?? 0)} coluna{result.columnsAdded === 1 ? "" : "s"} criada{result.columnsAdded === 1 ? "" : "s"}
            </Badge>
          )}
          {(result.columnsRemoved ?? 0) > 0 && (
            <Badge variant="outline">
              {formatNumber(result.columnsRemoved ?? 0)} coluna{result.columnsRemoved === 1 ? "" : "s"} excluída{result.columnsRemoved === 1 ? "" : "s"}
            </Badge>
          )}
          <Badge variant="outline">
            {formatNumber(result.originalRowCount)} →{formatNumber(result.finalRowCount)} linhas
          </Badge>
        </div>

        {/* Warnings */}
        {result.warnings.length > 0 && (
          <div className="space-y-1 rounded-md border border-warning/30 bg-warning/10 p-3">
            {result.warnings.map((warning, i) => (
              <p key={i} className="flex items-start gap-2 text-sm text-warning">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {warning.message}
              </p>
            ))}
          </div>
        )}

        {/* Cell changes */}
        {visibleChanges.length > 0 && (
          <div className="overflow-x-auto rounded-md border">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="bg-muted">
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Linha</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Coluna</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Antes</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Depois</th>
                </tr>
              </thead>
              <tbody>
                {visibleChanges.map((change, i) => (
                  <tr key={i} className="border-t">
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                      {change.rowIndex + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5">{change.columnName}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">
                      {formatValue(change.before)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 font-medium">
                      {formatValue(change.after)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {hiddenCount > 0 && (
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                + {formatNumber(hiddenCount)} alterações adicionais não exibidas.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}