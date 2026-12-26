"use client";

/**
 * TextTools — manual "find and replace", "remove accents" and "fill empty
 * cells" for the active file, no AI involved.
 *
 * Like the automatic fixes, the number shown is obtained by running the real
 * operation on the dataset, so it is exactly what the button will change. The
 * result goes through `applyResult`: one undo step, changed cells highlighted.
 */

import * as React from "react";
import { Check, Replace } from "lucide-react";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";
import { applyOperation, executePlan } from "@/lib/transformations/engine";
import { formatNumber } from "@/lib/utils";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useToast } from "@/components/ui/toast";
import { ErrorMessage } from "@/components/workspace/multi-dataset-ui";
import { SaveRecipeButton } from "@/components/workspace/recipes-panel";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "@/components/ui/primitives";

type Tool = "replace" | "accents" | "fill";

const TOOLS: Array<{ id: Tool; title: string; hint: string }> = [
  { id: "replace", title: "Localizar e substituir", hint: "Troca um texto por outro." },
  { id: "accents", title: "Remover acentos", hint: "São Paulo vira Sao Paulo." },
  { id: "fill", title: "Preencher vazios", hint: "Escreve um valor nas células vazias." },
];

function buildOperation(
  tool: Tool,
  columns: Array<{ columnId: string; columnName: string }>,
  form: { find: string; replaceWith: string; matchCase: boolean; wholeCell: boolean; fill: string },
): Operation | null {
  if (columns.length === 0) return null;
  if (tool === "accents") return { type: "REMOVE_ACCENTS", columns };
  if (tool === "fill") {
    if (form.fill.trim().length === 0) return null;
    return { type: "FILL_EMPTY", columns, value: form.fill };
  }
  if (form.find.trim().length === 0) return null;
  return {
    type: "FIND_REPLACE",
    columns,
    find: form.find,
    replaceWith: form.replaceWith,
    matchCase: form.matchCase,
    wholeCell: form.wholeCell,
  };
}

function CheckField({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        className="size-4 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}

export function TextTools({ dataset }: { dataset: Dataset }) {
  const { applyResult } = useWorkspace();
  const { toast } = useToast();
  const [tool, setTool] = React.useState<Tool>("replace");
  const [selected, setSelected] = React.useState<string[]>([]);
  const [find, setFind] = React.useState("");
  const [replaceWith, setReplaceWith] = React.useState("");
  const [matchCase, setMatchCase] = React.useState(false);
  const [wholeCell, setWholeCell] = React.useState(false);
  const [fill, setFill] = React.useState("");

  // Ids that no longer exist (another file became active) simply stop counting.
  const columns = React.useMemo(
    () =>
      dataset.columns
        .filter((column) => selected.includes(column.id))
        .map((column) => ({ columnId: column.id, columnName: column.name })),
    [dataset, selected],
  );

  // Typing stays responsive on big files: the count may lag a keystroke behind.
  // The object must keep its identity between renders that do not touch the
  // form: a fresh one each time would look "changed" to useDeferredValue and to
  // the memos below, re-running the operation over the whole file for nothing.
  const form = React.useMemo(
    () => ({ find, replaceWith, matchCase, wholeCell, fill }),
    [find, replaceWith, matchCase, wholeCell, fill],
  );
  const deferred = React.useDeferredValue(form);
  const operation = React.useMemo(
    () => buildOperation(tool, columns, deferred),
    [tool, columns, deferred],
  );

  const preview = React.useMemo(() => {
    if (!operation) return null;
    try {
      return { count: applyOperation(dataset, operation).changes.length, error: null };
    } catch (error) {
      return { count: 0, error: error instanceof Error ? error.message : "Não foi possível aplicar." };
    }
  }, [dataset, operation]);

  const apply = () => {
    if (!operation) return;
    const title = TOOLS.find((entry) => entry.id === tool)?.title ?? "Edição de texto";
    const result = executePlan(dataset, { version: 1, summary: title, operations: [operation], warnings: [] });
    applyResult(result);
    toast({
      variant: result.warnings.length > 0 ? "info" : "success",
      title: result.warnings.length > 0 ? `${title} (com avisos)` : title,
      description: `${formatNumber(result.cellsChanged)} célula(s) alterada(s).`,
    });
  };

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id]));

  const count = preview?.count ?? 0;
  const canApply = operation !== null && preview !== null && preview.error === null && count > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Replace className="size-5 text-primary" aria-hidden="true" />
          Editar texto em massa
        </CardTitle>
        <CardDescription>
          Sem IA: escolha as colunas e veja quantas células mudam antes de aplicar. Dá para desfazer.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-2 sm:grid-cols-3">
          {TOOLS.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-pressed={tool === entry.id}
              onClick={() => setTool(entry.id)}
              className={`rounded-xl border p-3 text-left text-sm transition-colors ${
                tool === entry.id ? "border-primary/60 bg-primary/10" : "border-border hover:border-primary/30"
              }`}
            >
              <span className="block font-medium">{entry.title}</span>
              <span className="block text-xs text-muted-foreground">{entry.hint}</span>
            </button>
          ))}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Colunas</legend>
          <div className="flex flex-wrap gap-2">
            {dataset.columns.map((column) => {
              const checked = selected.includes(column.id);
              return (
                <label
                  key={column.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs transition-colors ${
                    checked ? "border-primary/50 bg-primary/10" : "border-border hover:border-primary/30"
                  }`}
                >
                  <input
                    type="checkbox"
                    className="size-3.5 accent-primary"
                    checked={checked}
                    onChange={() => toggle(column.id)}
                  />
                  {column.name}
                </label>
              );
            })}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected(dataset.columns.map((c) => c.id))}>
              Marcar todas
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setSelected([])} disabled={selected.length === 0}>
              Limpar
            </Button>
          </div>
        </fieldset>

        {tool === "replace" && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium">Localizar</span>
                <Input value={find} onChange={(event) => setFind(event.target.value)} maxLength={1_000} />
              </label>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-medium">Substituir por</span>
                <Input
                  value={replaceWith}
                  onChange={(event) => setReplaceWith(event.target.value)}
                  maxLength={1_000}
                  placeholder="(vazio apaga o texto)"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <CheckField checked={matchCase} onChange={setMatchCase}>
                Diferenciar maiúsculas de minúsculas
              </CheckField>
              <CheckField checked={wholeCell} onChange={setWholeCell}>
                Só células com exatamente esse texto
              </CheckField>
            </div>
          </div>
        )}

        {tool === "fill" && (
          <label className="flex max-w-md flex-col gap-1.5 text-sm">
            <span className="font-medium">Valor para as células vazias</span>
            <Input value={fill} onChange={(event) => setFill(event.target.value)} maxLength={1_000} />
          </label>
        )}

        {preview?.error && <ErrorMessage message={preview.error} />}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" onClick={apply} disabled={!canApply} className="gap-2">
            <Check className="size-4" aria-hidden="true" />
            Aplicar{canApply ? ` em ${formatNumber(count)} célula(s)` : ""}
          </Button>
          {operation && (
            <SaveRecipeButton
              operations={[operation]}
              defaultName={TOOLS.find((entry) => entry.id === tool)?.title ?? "Edição de texto"}
              disabled={preview?.error != null}
            />
          )}
          <p role="status" className="text-sm text-muted-foreground">
            {columns.length === 0
              ? "Marque ao menos uma coluna."
              : operation === null
                ? tool === "fill"
                  ? "Informe o valor de preenchimento."
                  : "Informe o texto a localizar."
                : preview?.error
                  ? ""
                  : count === 0
                    ? "Nada a alterar com esses critérios."
                    : `${formatNumber(count)} célula(s) serão alteradas.`}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
