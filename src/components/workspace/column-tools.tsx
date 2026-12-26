"use client";

/**
 * ColumnTools — move, split and delete columns of the active file by hand.
 *
 * Every action is a normal engine operation applied through `applyResult`, so
 * it is one undo step and the cells it creates are highlighted. The split form
 * shows what it will create by running the real operation first.
 */

import * as React from "react";
import { ArrowLeft, ArrowRight, Check, Columns3, Scissors, Trash2 } from "lucide-react";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";
import { LIMITS } from "@/config/limits";
import { applyOperation, executePlan } from "@/lib/transformations/engine";
import { formatNumber } from "@/lib/utils";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useToast } from "@/components/ui/toast";
import { ErrorMessage } from "@/components/workspace/multi-dataset-ui";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

function SplitForm({
  dataset,
  columnId,
  columnName,
  onApply,
  onCancel,
}: {
  dataset: Dataset;
  columnId: string;
  columnName: string;
  onApply: (operation: Operation) => void;
  onCancel: () => void;
}) {
  const [delimiter, setDelimiter] = React.useState(",");
  const [maxParts, setMaxParts] = React.useState(2);
  const [keepOriginal, setKeepOriginal] = React.useState(true);

  const operation = React.useMemo<Operation | null>(
    () =>
      delimiter.length === 0
        ? null
        : { type: "SPLIT_TO_COLUMNS", columnId, columnName, delimiter, maxParts, keepOriginal },
    [columnId, columnName, delimiter, maxParts, keepOriginal],
  );

  const preview = React.useMemo(() => {
    if (!operation) return null;
    try {
      const before = new Set(dataset.columns.map((column) => column.id));
      const result = applyOperation(dataset, operation);
      const names = result.dataset.columns.filter((column) => !before.has(column.id)).map((column) => column.name);
      return { names, cells: result.changes.length, error: null };
    } catch (error) {
      return { names: [], cells: 0, error: error instanceof Error ? error.message : "Não foi possível dividir." };
    }
  }, [dataset, operation]);

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Separador</span>
          <Input value={delimiter} onChange={(event) => setDelimiter(event.target.value)} maxLength={10} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">Máximo de colunas novas</span>
          <Input
            type="number"
            min={2}
            max={LIMITS.MAX_SPLIT_PARTS}
            value={maxParts}
            onChange={(event) => {
              const value = Math.trunc(Number(event.target.value));
              if (Number.isFinite(value)) setMaxParts(Math.min(Math.max(value, 2), LIMITS.MAX_SPLIT_PARTS));
            }}
          />
        </label>
      </div>
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={keepOriginal}
          onChange={(event) => setKeepOriginal(event.target.checked)}
        />
        Manter a coluna original
      </label>
      {preview?.error && <ErrorMessage message={preview.error} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          size="sm"
          className="gap-2"
          disabled={!operation || !preview || preview.error !== null}
          onClick={() => operation && onApply(operation)}
        >
          <Check className="size-4" aria-hidden="true" />
          Dividir em colunas
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
        <p role="status" className="text-sm text-muted-foreground">
          {preview === null
            ? "Informe o separador."
            : preview.error
              ? ""
              : `Cria ${formatNumber(preview.names.length)} coluna(s): ${preview.names.join(", ")}.`}
        </p>
      </div>
    </div>
  );
}

export function ColumnTools({ dataset }: { dataset: Dataset }) {
  const { applyResult } = useWorkspace();
  const { toast } = useToast();
  const [confirmingDelete, setConfirmingDelete] = React.useState<string | null>(null);
  const [splitting, setSplitting] = React.useState<string | null>(null);

  const run = (operation: Operation, title: string) => {
    setConfirmingDelete(null);
    setSplitting(null);
    const result = executePlan(dataset, { version: 1, summary: title, operations: [operation], warnings: [] });
    if (result.warnings.length > 0 && result.dataset === dataset) {
      // The operation failed and nothing changed: no undo step for it.
      toast({ variant: "error", title: "Não foi possível aplicar.", description: result.warnings[0].message });
      return;
    }
    applyResult(result);
    toast({ variant: "success", title });
  };

  const total = dataset.columns.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Columns3 className="size-5 text-primary" aria-hidden="true" />
          Organizar colunas
        </CardTitle>
        <CardDescription>
          Mude a ordem, divida um texto em várias colunas ou exclua o que não precisa. Dá para desfazer.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2" aria-label="Colunas do arquivo">
          {dataset.columns.map((column, index) => (
            <li key={column.id} className="rounded-xl border border-border/80 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-medium">{column.name}</span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Mover ${column.name} para a esquerda`}
                    disabled={index === 0}
                    onClick={() =>
                      run(
                        { type: "MOVE_COLUMN", columnId: column.id, columnName: column.name, toPosition: index },
                        `Coluna "${column.name}" movida.`,
                      )
                    }
                  >
                    <ArrowLeft className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Mover ${column.name} para a direita`}
                    disabled={index === total - 1}
                    onClick={() =>
                      run(
                        { type: "MOVE_COLUMN", columnId: column.id, columnName: column.name, toPosition: index + 2 },
                        `Coluna "${column.name}" movida.`,
                      )
                    }
                  >
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="gap-1.5"
                    aria-label={`Dividir ${column.name} em colunas`}
                    aria-expanded={splitting === column.id}
                    onClick={() => {
                      setConfirmingDelete(null);
                      setSplitting(splitting === column.id ? null : column.id);
                    }}
                  >
                    <Scissors className="size-4" aria-hidden="true" />
                    Dividir
                  </Button>
                  {confirmingDelete === column.id ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          run(
                            { type: "DELETE_COLUMNS", columns: [{ columnId: column.id, columnName: column.name }] },
                            `Coluna "${column.name}" excluída.`,
                          )
                        }
                      >
                        Confirmar exclusão
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmingDelete(null)}>
                        Cancelar
                      </Button>
                    </>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="gap-1.5 text-destructive"
                      aria-label={`Excluir coluna ${column.name}`}
                      disabled={total <= 1}
                      onClick={() => {
                        setSplitting(null);
                        setConfirmingDelete(column.id);
                      }}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Excluir
                    </Button>
                  )}
                </div>
              </div>
              {splitting === column.id && (
                <SplitForm
                  dataset={dataset}
                  columnId={column.id}
                  columnName={column.name}
                  onApply={(operation) => run(operation, `Coluna "${column.name}" dividida.`)}
                  onCancel={() => setSplitting(null)}
                />
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
