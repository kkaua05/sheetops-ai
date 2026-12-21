"use client";

/**
 * FilesBar — every imported file as a chip: click to make it the active one,
 * × to remove it (undoable), "+" to add another.
 *
 * Before this bar existed there was no way to switch files or drop one after
 * importing several, even though the workspace state supported both.
 */

import * as React from "react";
import { FileSpreadsheet, Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useImport } from "@/components/workspace/import-context";
import { HeaderOption } from "@/components/workspace/header-option";
import { useToast } from "@/components/ui/toast";
import { LIMITS } from "@/config/limits";
import { formatNumber } from "@/lib/utils";

export function FilesBar() {
  const { datasets, datasetOrder, activeDatasetId, setActiveDataset, removeDataset } = useWorkspace();
  const { openPicker, busy } = useImport();
  const { toast } = useToast();

  if (datasetOrder.length === 0) return null;
  const canAdd = datasetOrder.length < LIMITS.MAX_FILES_PER_OPERATION;

  return (
    <nav
      aria-label="Arquivos importados"
      className="flex items-center gap-2 overflow-x-auto border-b border-border bg-card/60 px-4 py-2 sm:px-6 lg:px-8"
    >
      {datasetOrder.map((id) => {
        const dataset = datasets[id];
        if (!dataset) return null;
        const active = id === activeDatasetId;
        return (
          <div
            key={id}
            className={cn(
              "group flex shrink-0 items-center rounded-lg border text-sm transition-colors",
              active
                ? "border-primary/40 bg-primary/10 text-foreground"
                : "border-border bg-background text-muted-foreground hover:border-border-hover hover:text-foreground",
            )}
          >
            <button
              type="button"
              onClick={() => setActiveDataset(id)}
              aria-current={active ? "true" : undefined}
              title={`${dataset.name} · ${formatNumber(dataset.rows.length)} linhas`}
              className="flex max-w-[220px] items-center gap-2 rounded-l-lg py-1.5 pl-2.5 pr-2"
            >
              <FileSpreadsheet className={cn("size-3.5 shrink-0", active && "text-primary")} aria-hidden="true" />
              <span className="truncate font-medium">{dataset.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{formatNumber(dataset.rows.length)}</span>
            </button>
            <button
              type="button"
              aria-label={`Remover ${dataset.name}`}
              onClick={() => {
                removeDataset(id);
                toast({
                  variant: "info",
                  title: `${dataset.name} removido.`,
                  description: "Para voltar atrás, use Desfazer (Ctrl+Z).",
                });
              }}
              className="rounded-r-lg p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
      {canAdd && (
        <button
          type="button"
          onClick={openPicker}
          disabled={busy}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-sm text-muted-foreground hover:border-primary hover:text-foreground disabled:opacity-50"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          Adicionar arquivo
        </button>
      )}
      {canAdd && <HeaderOption className="ml-auto shrink-0 pl-2" />}
    </nav>
  );
}
