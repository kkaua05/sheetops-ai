"use client";

/**
 * ExportToolbar — export the active dataset to XLSX or CSV and undo the last
 * applied transformation.
 *
 * Export modules (ExcelJS/PapaParse) are client-only and are dynamically
 * imported here so they are never bundled into the server bundle.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { Button, Spinner } from "@/components/ui/primitives";
import { useExport } from "@/components/workspace/use-export";
import { FileSpreadsheet, FileText, Redo2, Undo2 } from "lucide-react";

export function ExportToolbar({ dataset }: { dataset: Dataset }) {
  const { undo, canUndo, redo, canRedo } = useWorkspace();
  const { exporting, error, exportAs } = useExport(dataset);
  const handleExport = exportAs;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-card p-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-2"
        onClick={() => handleExport("xlsx")}
        disabled={exporting !== null}
      >
        {exporting === "xlsx" ? (
          <Spinner className="size-4" />
        ) : (
          <FileSpreadsheet className="size-4" aria-hidden="true" />
        )}
        Exportar XLSX
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-2"
        onClick={() => handleExport("csv")}
        disabled={exporting !== null}
      >
        {exporting === "csv" ? (
          <Spinner className="size-4" />
        ) : (
          <FileText className="size-4" aria-hidden="true" />
        )}
        Exportar CSV
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-2"
        onClick={undo}
        disabled={!canUndo}
      >
        <Undo2 className="size-4" aria-hidden="true" />
        Desfazer
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="gap-2"
        onClick={redo}
        disabled={!canRedo}
      >
        <Redo2 className="size-4" aria-hidden="true" />
        Refazer
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}