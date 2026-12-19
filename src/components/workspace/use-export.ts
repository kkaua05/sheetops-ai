"use client";

/**
 * Export the active dataset to XLSX or CSV.
 *
 * Shared by the export toolbar and the command palette so both behave the same
 * (including the notice about cells protected against spreadsheet formulas).
 * The export modules (ExcelJS/PapaParse) are client-only and dynamically
 * imported, so they never reach the server bundle.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import { triggerDownload } from "@/lib/spreadsheet/download";
import { useToast } from "@/components/ui/toast";

export type ExportFormat = "xlsx" | "csv";

export function useExport(dataset: Dataset | undefined) {
  const { toast } = useToast();
  const [exporting, setExporting] = React.useState<ExportFormat | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const baseName = React.useMemo(
    () => (dataset ? `${dataset.name.replace(/\.[^.]+$/, "")}-limpo` : ""),
    [dataset],
  );

  const exportAs = React.useCallback(
    async (format: ExportFormat) => {
      if (!dataset) return;
      setExporting(format);
      setError(null);
      try {
        if (format === "xlsx") {
          const { exportXlsx } = await import("@/lib/spreadsheet/export-xlsx");
          const result = await exportXlsx(dataset, { baseName });
          triggerDownload(result.url, result.fileName);
        } else {
          const { exportCsv } = await import("@/lib/spreadsheet/export-csv");
          const result = exportCsv(dataset, { baseName });
          triggerDownload(result.url, result.fileName);
          // Never alter the user's data silently: say what was neutralized.
          const protectedCount = result.protectedCells.length;
          if (protectedCount > 0) {
            toast({
              variant: "info",
              title: `${protectedCount.toLocaleString("pt-BR")} célula(s) protegida(s) contra fórmulas.`,
              description:
                "Valores que começam com =, +, - ou @ receberam um apóstrofo (') no início no CSV, para que o Excel não os execute como fórmula. O XLSX não é afetado.",
            });
          }
        }
      } catch {
        setError("Não foi possível exportar o arquivo.");
        toast({ variant: "error", title: "Não foi possível exportar o arquivo." });
      } finally {
        setExporting(null);
      }
    },
    [dataset, baseName, toast],
  );

  return { exporting, error, exportAs };
}
