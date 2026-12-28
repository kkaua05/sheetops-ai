"use client";

/**
 * Multi-dataset tools: consolidate (merge), compare and reconcile.
 *
 * These modules call the domain functions directly (they are not routed
 * through the AI plan engine). Compare and reconcile work on a pair of files
 * chosen by the user; merge works on any selection of two or more files.
 */

import * as React from "react";
import {
  ArrowRightLeft,
  Check,
  Download,
  FileSpreadsheet,
  Layers,
  Play,
  Scale,
  TableProperties,
} from "lucide-react";
import { compareDatasets } from "@/lib/compare/compare-datasets";
import { mergeDatasets } from "@/lib/merge/merge-datasets";
import { reconcileDatasets } from "@/lib/reconcile/reconcile-datasets";
import { formatCents, toCents } from "@/lib/reconcile/money";
import { reconcileStatusLabel } from "@/lib/reconcile/status-label";
import { formatNumber } from "@/lib/utils";
import { LIMITS } from "@/config/limits";
import { triggerDownload } from "@/lib/spreadsheet/download";
import type { Dataset } from "@/types/dataset";
import type { ComparisonResult, ReconciliationResult } from "@/types/results";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useImport } from "@/components/workspace/import-context";
import { ErrorMessage, Metric, SelectField } from "@/components/workspace/multi-dataset-ui";
import { JoinTool } from "@/components/workspace/join-tool";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui/primitives";

type Mode = "merge" | "compare" | "reconcile";

interface MultiDatasetToolsProps {
  mode: Mode;
}

/** Rows listed in result tables; the counters above them are always exact. */
const VISIBLE_ROWS = 20;

const COPY: Record<Mode, { title: string; description: string }> = {
  merge: {
    title: "Consolidar arquivos",
    description: "Empilhe arquivos em um só ou cruze dois arquivos por uma chave, como um PROCV.",
  },
  compare: {
    title: "Comparar datasets",
    description: "Encontre registros exclusivos, idênticos e modificados entre dois arquivos.",
  },
  reconcile: {
    title: "Reconciliar valores",
    description: "Compare valores equivalentes entre datasets utilizando uma coluna-chave.",
  },
};

const normalizeName = (name: string): string => name.trim().toLowerCase();

/** Keys join several columns with NUL; show them readably. */
const displayKey = (key: string): string => {
  const parts = key.split("\u0000");
  return parts.every((part) => part === "") ? "(vazio)" : parts.join(" · ");
};

function EmptyState({ onImport }: { onImport: () => void }) {
  return (
    <Card className="border-dashed bg-card/70">
      <CardContent className="flex flex-col items-center justify-center gap-2 py-16 text-center">
        <TableProperties className="size-8 text-muted-foreground" aria-hidden="true" />
        <p className="font-medium">Importe pelo menos dois arquivos</p>
        <p className="max-w-md text-sm text-muted-foreground">
          Estes módulos precisam de dois ou mais datasets para trabalhar com segurança.
        </p>
        <Button type="button" variant="outline" size="sm" className="mt-3 gap-2" onClick={onImport}>
          <FileSpreadsheet className="size-4" aria-hidden="true" />
          Importar arquivo
        </Button>
      </CardContent>
    </Card>
  );
}

/** Simple, readable table for the first rows of a result. */
function ResultTable({
  caption,
  headers,
  rows,
  total,
}: {
  caption: string;
  headers: string[];
  rows: React.ReactNode[][];
  total: number;
}) {
  if (rows.length === 0) return null;
  const hidden = total - rows.length;
  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="bg-muted">
            {headers.map((header) => (
              <th key={header} className="px-3 py-2 text-left font-medium text-muted-foreground">
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((cells, rowIndex) => (
            <tr key={rowIndex} className="border-t border-border">
              {cells.map((cell, cellIndex) => (
                <td key={cellIndex} className="whitespace-nowrap px-3 py-1.5">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {hidden > 0 && (
        <p className="border-t border-border px-3 py-2 text-xs text-muted-foreground">
          + {formatNumber(hidden)} registro(s) não listado(s).
        </p>
      )}
    </div>
  );
}

function MergeTool({ available }: { available: Dataset[] }) {
  const { addDataset } = useWorkspace();
  // Track exclusions (not selections) so files imported later are selected by
  // default and removed files never linger in the state.
  const [excluded, setExcluded] = React.useState<string[]>([]);
  const [addSourceColumn, setAddSourceColumn] = React.useState(true);
  const [result, setResult] = React.useState<{ name: string; rows: number; warnings: string[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const selected = available.filter((dataset) => !excluded.includes(dataset.id));

  const toggleDataset = (id: string) => {
    setExcluded((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));
  };

  const handleMerge = () => {
    setError(null);
    setResult(null);
    if (selected.length < 2) {
      setError("Selecione pelo menos dois arquivos para consolidar.");
      return;
    }
    try {
      const merged = mergeDatasets(selected, {
        type: "MERGE_DATASETS",
        datasetIds: selected.map((dataset) => dataset.id),
        addSourceColumn,
      });
      addDataset(merged.dataset);
      setResult({ name: merged.dataset.name, rows: merged.totalRows, warnings: merged.warnings });
    } catch (mergeError) {
      setError(mergeError instanceof Error ? mergeError.message : "Não foi possível consolidar os arquivos.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Layers className="size-5 text-primary" aria-hidden="true" />
          Consolidar arquivos
        </CardTitle>
        <CardDescription>
          Combine vários datasets usando o primeiro arquivo selecionado como esquema principal.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-2 sm:grid-cols-2">
          {available.map((dataset) => (
            <label
              key={dataset.id}
              className="flex cursor-pointer items-center gap-3 rounded-xl border border-border/80 p-4 text-sm hover:border-primary/30 hover:bg-accent/40"
            >
              <input
                type="checkbox"
                checked={!excluded.includes(dataset.id)}
                onChange={() => toggleDataset(dataset.id)}
                className="size-4 accent-primary"
              />
              <span className="min-w-0">
                <span className="block truncate font-medium">{dataset.name}</span>
                <span className="text-xs text-muted-foreground">
                  {formatNumber(dataset.rows.length)} linhas · {dataset.columns.length} colunas
                </span>
              </span>
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={addSourceColumn}
            onChange={(event) => setAddSourceColumn(event.target.checked)}
            className="size-4 accent-primary"
          />
          Adicionar coluna de origem (<code>_source_file</code>)
        </label>
        <Button onClick={handleMerge} disabled={selected.length < 2} className="gap-2">
          <Play className="size-4" aria-hidden="true" />
          Consolidar arquivos
        </Button>
        {error && <ErrorMessage message={error} />}
        {result && (
          <div role="status" className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm">
            <p className="flex items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
              <Check className="size-4" aria-hidden="true" />
              {result.name} criado com {formatNumber(result.rows)} linhas.
            </p>
            {result.warnings.map((warning) => (
              <p key={warning} className="mt-1 text-muted-foreground">
                {warning}
              </p>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Checkbox group to choose one or more key columns (composite keys). */
function KeyColumnPicker({
  columns,
  selected,
  onChange,
}: {
  columns: Dataset["columns"];
  selected: string[];
  onChange: (names: string[]) => void;
}) {
  const toggle = (name: string) =>
    onChange(selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name]);

  return (
    <fieldset className="flex flex-col gap-1.5 text-sm">
      <legend className="font-medium">Coluna(s)-chave</legend>
      <p className="text-xs text-muted-foreground">
        Marque mais de uma para combinar colunas (ex.: Cliente + Mês).
      </p>
      <div className="flex flex-wrap gap-2 pt-1">
        {columns.map((column) => {
          const checked = selected.includes(column.name);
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
                onChange={() => toggle(column.name)}
              />
              {column.name}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/** Generates a report on demand and downloads it. */
function ExportReportButton({ onExport }: { onExport: () => Promise<void> }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const click = async () => {
    setBusy(true);
    setError(null);
    try {
      await onExport();
    } catch {
      setError("Não foi possível gerar o relatório.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" variant="outline" size="sm" className="gap-2" disabled={busy} onClick={click}>
        <Download className="size-4" aria-hidden="true" />
        {busy ? "Gerando relatório..." : "Exportar relatório (XLSX)"}
      </Button>
      {error && (
        <span role="alert" className="text-sm text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

const COMPARE_STATUS: Record<ComparisonResult["differences"][number]["status"], string> = {
  only_in_a: "Somente em A",
  only_in_b: "Somente em B",
  changed: "Alterado",
};

const showValue = (value: string | number | boolean | null): string =>
  value === null || value === "" ? "(vazio)" : String(value);

/** "Plano: 220MB → 420MB · Valor: 150 → 200", capped to keep rows readable. */
function describeChange(difference: ComparisonResult["differences"][number]): string {
  if (difference.status !== "changed") return "—";
  const fields = difference.fields ?? [];
  const shown = fields
    .slice(0, 3)
    .map((field) => `${field.column}: ${showValue(field.a)} → ${showValue(field.b)}`)
    .join(" · ");
  return fields.length > 3 ? `${shown} · +${fields.length - 3}` : shown;
}

function CompareTool({ a, b, commonColumns }: { a: Dataset; b: Dataset; commonColumns: Dataset["columns"] }) {
  const [keys, setKeys] = React.useState<string[]>(() => (commonColumns[0] ? [commonColumns[0].name] : []));
  const [caseInsensitive, setCaseInsensitive] = React.useState(true);
  const [outcome, setOutcome] = React.useState<{ result: ComparisonResult; keys: string[] } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const run = () => {
    if (keys.length === 0) {
      setError("Selecione ao menos uma coluna-chave presente nos dois arquivos.");
      return;
    }
    try {
      setError(null);
      // Keys go by NAME: the two files may order their columns differently, so
      // the id of a column in A means nothing in B.
      setOutcome({
        keys,
        result: compareDatasets(a, b, {
          keyColumns: keys,
          normalize: { trim: true, caseInsensitive },
        }),
      });
    } catch (compareError) {
      setError(compareError instanceof Error ? compareError.message : "Não foi possível comparar os arquivos.");
    }
  };

  const exportReport = async () => {
    if (!outcome) return;
    const { exportComparisonReport } = await import("@/lib/spreadsheet/export-report");
    const file = await exportComparisonReport({
      result: outcome.result,
      a,
      b,
      keyColumns: outcome.keys,
      baseName: "relatorio-comparacao",
    });
    triggerDownload(file.url, file.fileName);
  };

  const result = outcome?.result;
  const total = result ? result.onlyInA + result.onlyInB + result.changed : 0;
  const ranking = result ? Object.entries(result.changedByColumn).sort((x, y) => y[1] - x[1]) : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ArrowRightLeft className="size-5 text-primary" aria-hidden="true" />
          Comparar datasets
        </CardTitle>
        <CardDescription>Encontre registros exclusivos, idênticos e alterados entre dois arquivos.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <KeyColumnPicker columns={commonColumns} selected={keys} onChange={setKeys} />
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={caseInsensitive}
            onChange={(event) => setCaseInsensitive(event.target.checked)}
            className="size-4 accent-primary"
          />
          Ignorar maiúsculas/minúsculas
        </label>
        <Button onClick={run} disabled={keys.length === 0} className="gap-2">
          <Play className="size-4" aria-hidden="true" />
          Executar comparação
        </Button>
        {error && <ErrorMessage message={error} />}
        {result && (
          <div className="space-y-4">
            <div role="status" className="grid gap-3 sm:grid-cols-4">
              <Metric label="Somente no arquivo A" value={formatNumber(result.onlyInA)} />
              <Metric label="Somente no arquivo B" value={formatNumber(result.onlyInB)} />
              <Metric label="Alterados" value={formatNumber(result.changed)} tone="text-amber-600" />
              <Metric label="Idênticos" value={formatNumber(result.identical)} tone="text-emerald-600" />
            </div>
            {ranking.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold">Colunas que mais divergem</h3>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {ranking.slice(0, 6).map(([column, count]) => (
                    <li key={column}>
                      <Badge variant="outline">
                        {column}: {formatNumber(count)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <ResultTable
              caption="Registros com diferenças"
              headers={["Chave", "Situação", "O que mudou"]}
              total={total}
              rows={result.differences
                .slice(0, VISIBLE_ROWS)
                .map((difference) => [
                  displayKey(difference.key),
                  COMPARE_STATUS[difference.status],
                  describeChange(difference),
                ])}
            />
            {total > 0 && <ExportReportButton onExport={exportReport} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

const formatMoney = (cents: number | undefined): string =>
  cents === undefined ? "—" : `R$ ${formatCents(cents)}`;

interface ReconcileOutcome {
  result: ReconciliationResult;
  keys: string[];
  valueColumnA: string;
  valueColumnB: string;
  toleranceCents: number;
}

function ReconcileTool({ a, b, commonColumns }: { a: Dataset; b: Dataset; commonColumns: Dataset["columns"] }) {
  const [keys, setKeys] = React.useState<string[]>(() => (commonColumns[0] ? [commonColumns[0].name] : []));
  const [valueColumnA, setValueColumnA] = React.useState(
    () =>
      a.columns.find((column) => /valor|pre[çc]o|total|montante|saldo|amount|value|price/i.test(column.name))?.name ??
      a.columns[0]?.name ??
      "",
  );
  const [valueColumnB, setValueColumnB] = React.useState(
    () =>
      b.columns.find((column) => normalizeName(column.name) === normalizeName(valueColumnA))?.name ??
      b.columns[0]?.name ??
      "",
  );
  const [tolerance, setTolerance] = React.useState("0");
  const [outcome, setOutcome] = React.useState<ReconcileOutcome | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const run = () => {
    if (keys.length === 0) {
      setError("Selecione ao menos uma coluna-chave presente nos dois arquivos.");
      return;
    }
    // Same parser as the reconciliation itself, so "0,05" and "0.05" both work.
    const toleranceCents = toCents(tolerance.trim() === "" ? "0" : tolerance);
    if (toleranceCents === null || toleranceCents < 0) {
      setError("Informe uma tolerância válida (ex.: 0,05).");
      return;
    }
    try {
      setError(null);
      setOutcome({
        keys,
        valueColumnA,
        valueColumnB,
        toleranceCents,
        // Keys go by NAME: the two files may order their columns differently.
        result: reconcileDatasets(a, b, { keyColumns: keys, valueColumnA, valueColumnB, toleranceCents }),
      });
    } catch (reconcileError) {
      setError(reconcileError instanceof Error ? reconcileError.message : "Não foi possível reconciliar os arquivos.");
    }
  };

  const exportReport = async () => {
    if (!outcome) return;
    const { exportReconciliationReport } = await import("@/lib/spreadsheet/export-report");
    const file = await exportReconciliationReport({
      result: outcome.result,
      a,
      b,
      keyColumns: outcome.keys,
      valueColumnA: outcome.valueColumnA,
      valueColumnB: outcome.valueColumnB,
      toleranceCents: outcome.toleranceCents,
      baseName: "relatorio-reconciliacao",
    });
    triggerDownload(file.url, file.fileName);
  };

  const result = outcome?.result;
  const unmatched = result ? result.rows.filter((row) => row.status !== "matched") : [];
  const totalUnmatched = result ? result.outsideTolerance + result.onlyInA + result.onlyInB + result.ambiguous : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Scale className="size-5 text-primary" aria-hidden="true" />
          Reconciliar valores
        </CardTitle>
        <CardDescription>Compare valores entre arquivos usando centavos inteiros e tolerância explícita.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <KeyColumnPicker columns={commonColumns} selected={keys} onChange={setKeys} />
        <div className="grid gap-4 md:grid-cols-2">
          <SelectField
            label={`Valor em ${a.name}`}
            value={valueColumnA}
            onChange={setValueColumnA}
            options={a.columns.map((column) => ({ value: column.name, label: column.name }))}
          />
          <SelectField
            label={`Valor em ${b.name}`}
            value={valueColumnB}
            onChange={setValueColumnB}
            options={b.columns.map((column) => ({ value: column.name, label: column.name }))}
          />
          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-medium">Tolerância (R$)</span>
            <Input
              type="text"
              inputMode="decimal"
              value={tolerance}
              onChange={(event) => setTolerance(event.target.value)}
            />
          </label>
        </div>
        <Button onClick={run} disabled={keys.length === 0 || !valueColumnA || !valueColumnB} className="gap-2">
          <Play className="size-4" aria-hidden="true" />
          Executar reconciliação
        </Button>
        {error && <ErrorMessage message={error} />}
        {result && (
          <div className="space-y-4">
            <div role="status" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Metric label="Conciliados" value={formatNumber(result.matched)} tone="text-emerald-600" />
              <Metric label="Fora da tolerância" value={formatNumber(result.outsideTolerance)} tone="text-amber-600" />
              <Metric label="Somente em um arquivo" value={formatNumber(result.onlyInA + result.onlyInB)} />
              {result.ambiguous > 0 && (
                <Metric label="Chaves repetidas (ambíguas)" value={formatNumber(result.ambiguous)} tone="text-amber-600" />
              )}
              <Metric label="Diferença total" value={formatMoney(result.totalDifferenceCents)} />
            </div>
            <ResultTable
              caption="Registros não conciliados"
              headers={["Chave", "Situação", "Valor A", "Valor B", "Diferença"]}
              total={totalUnmatched}
              rows={unmatched.slice(0, VISIBLE_ROWS).map((row) => [
                displayKey(row.key),
                <Badge key="status" variant="outline">
                  {reconcileStatusLabel(row)}
                </Badge>,
                formatMoney(row.valueA),
                formatMoney(row.valueB),
                formatMoney(row.differenceCents),
              ])}
            />
            {totalUnmatched > 0 && <ExportReportButton onExport={exportReport} />}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Compare and reconcile work on a pair of files; let the user choose which. */
function PairTools({ mode, available }: { mode: "compare" | "reconcile"; available: Dataset[] }) {
  const [aId, setAId] = React.useState(available[0].id);
  const [bId, setBId] = React.useState(available[1].id);

  // Derive effective choices so a removed or duplicated selection self-heals.
  const a = available.find((dataset) => dataset.id === aId) ?? available[0];
  const b =
    available.find((dataset) => dataset.id === bId && dataset.id !== a.id) ??
    available.find((dataset) => dataset.id !== a.id) ??
    available[1];

  const commonColumns = a.columns.filter((column) =>
    b.columns.some((candidate) => normalizeName(candidate.name) === normalizeName(column.name)),
  );

  const options = (excludeId: string) =>
    available
      .filter((dataset) => dataset.id !== excludeId)
      .map((dataset) => ({ value: dataset.id, label: dataset.name }));

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <SelectField label="Arquivo A" value={a.id} onChange={setAId} options={options(b.id)} />
          <SelectField label="Arquivo B" value={b.id} onChange={setBId} options={options(a.id)} />
        </CardContent>
      </Card>
      {commonColumns.length === 0 ? (
        <ErrorMessage message="Os dois arquivos não possuem colunas com o mesmo nome para usar como chave." />
      ) : mode === "compare" ? (
        <CompareTool key={`${a.id}:${b.id}`} a={a} b={b} commonColumns={commonColumns} />
      ) : (
        <ReconcileTool key={`${a.id}:${b.id}`} a={a} b={b} commonColumns={commonColumns} />
      )}
    </div>
  );
}

/** Consolidate has two ways to combine files: stack their rows, or cross them by a key. */
function MergeSection({ available }: { available: Dataset[] }) {
  const [kind, setKind] = React.useState<"stack" | "join">("stack");
  const choices = [
    { value: "stack", label: "Empilhar arquivos", hint: "Soma as linhas de arquivos com as mesmas colunas." },
    { value: "join", label: "Cruzar por chave (PROCV)", hint: "Traz colunas de um arquivo para outro." },
  ] as const;

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label="Como combinar os arquivos" className="grid gap-2 sm:grid-cols-2">
        {choices.map((choice) => (
          <button
            key={choice.value}
            type="button"
            aria-pressed={kind === choice.value}
            onClick={() => setKind(choice.value)}
            className={`rounded-xl border p-4 text-left transition-colors ${
              kind === choice.value
                ? "border-primary/50 bg-primary/10"
                : "border-border/80 hover:border-primary/30 hover:bg-accent/40"
            }`}
          >
            <span className="block text-sm font-medium">{choice.label}</span>
            <span className="block text-xs text-muted-foreground">{choice.hint}</span>
          </button>
        ))}
      </div>
      {kind === "stack" ? <MergeTool available={available} /> : <JoinTool available={available} />}
    </div>
  );
}

export function MultiDatasetTools({ mode }: MultiDatasetToolsProps) {
  const { datasets, datasetOrder } = useWorkspace();
  const available = datasetOrder.map((id) => datasets[id]).filter((dataset): dataset is Dataset => Boolean(dataset));
  const copy = COPY[mode];
  const { openPicker: openImport } = useImport();

  return (
    <div className="flex flex-col gap-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[30px]">{copy.title}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{copy.description}</p>
        </div>
        {available.length >= 2 && available.length < LIMITS.MAX_FILES_PER_OPERATION && (
          <Button type="button" variant="outline" onClick={openImport} className="gap-2">
            <FileSpreadsheet className="size-4" aria-hidden="true" />
            Importar arquivo
          </Button>
        )}
      </div>

      {available.length < 2 ? (
        <EmptyState onImport={openImport} />
      ) : mode === "merge" ? (
        <MergeSection available={available} />
      ) : (
        <PairTools mode={mode} available={available} />
      )}
    </div>
  );
}
