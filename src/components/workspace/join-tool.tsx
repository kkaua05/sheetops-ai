"use client";

/**
 * "Cruzar por chave" (PROCV): bring columns of one file into another by matching
 * a key, e.g. add each customer's orders to the customer list by CPF.
 *
 * The result becomes a new file in the workspace (the two originals are left
 * alone). Everything it decides on the user's behalf is stated afterwards:
 * rows that found nothing, rows that matched more than once, and a few keys
 * that were not found, since "the key is written differently" is the usual cause.
 */

import * as React from "react";
import { Check, Plus, Play, Table2, X } from "lucide-react";
import { joinDatasets, type JoinResult } from "@/lib/merge/join-datasets";
import { effectiveColumnType } from "@/lib/profiler/column-type";
import { formatNumber } from "@/lib/utils";
import type { Dataset } from "@/types/dataset";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { ErrorMessage, Metric, SelectField } from "@/components/workspace/multi-dataset-ui";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/primitives";

const MAX_KEY_PAIRS = 5;

const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

interface KeyPair {
  left: string;
  right: string;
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
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-primary"
      />
      {children}
    </label>
  );
}

function RadioGroup<T extends string>({
  legend,
  value,
  onChange,
  options,
}: {
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: Array<{ value: T; label: string; hint: string }>;
}) {
  return (
    <fieldset className="flex flex-col gap-2 text-sm">
      <legend className="font-medium">{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="flex cursor-pointer items-start gap-2">
          <input
            type="radio"
            name={legend}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
            className="mt-1 size-4 accent-primary"
          />
          <span>
            <span className="block">{option.label}</span>
            <span className="block text-xs text-muted-foreground">{option.hint}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

/** The key columns to start from: the first columns with the same name in both files. */
function suggestKeys(a: Dataset, b: Dataset): KeyPair {
  for (const left of a.columns) {
    const right = b.columns.find((candidate) => sameName(candidate.name, left.name));
    if (right) return { left: left.id, right: right.id };
  }
  return { left: a.columns[0]?.id ?? "", right: b.columns[0]?.id ?? "" };
}

/** Whether the key columns we would suggest look like documents or phones, by their names. */
function suggestedKeyIs(a: Dataset, b: Dataset, type: "document" | "phone"): boolean {
  const pair = suggestKeys(a, b);
  const columns = [a.columns.find((column) => column.id === pair.left), b.columns.find((column) => column.id === pair.right)];
  return columns.some((column) => column !== undefined && effectiveColumnType(column.name, "unknown") === type);
}

function JoinForm({ a, b }: { a: Dataset; b: Dataset }) {
  const { addDataset } = useWorkspace();
  const [pairs, setPairs] = React.useState<KeyPair[]>(() => [suggestKeys(a, b)]);
  const [type, setType] = React.useState<"left" | "inner">("left");
  const [onMultiple, setOnMultiple] = React.useState<"first" | "all">("first");
  const [caseInsensitive, setCaseInsensitive] = React.useState(true);
  // Keys that are documents or phones are written with punctuation in one file
  // and without it in the other, so those start ticked.
  const [normalizeDocuments, setNormalizeDocuments] = React.useState(() => suggestedKeyIs(a, b, "document"));
  const [normalizePhone, setNormalizePhone] = React.useState(() => suggestedKeyIs(a, b, "phone"));
  const [skipped, setSkipped] = React.useState<string[]>([]);
  const [outcome, setOutcome] = React.useState<JoinResult | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const rightKeyIds = pairs.map((pair) => pair.right);
  const bringable = b.columns.filter((column) => !rightKeyIds.includes(column.id));
  const brought = bringable.filter((column) => !skipped.includes(column.id));
  const complete = pairs.every((pair) => pair.left !== "" && pair.right !== "");
  const maxPairs = Math.min(MAX_KEY_PAIRS, a.columns.length, b.columns.length);

  const columnOptions = (dataset: Dataset) =>
    dataset.columns.map((column) => ({ value: column.id, label: column.name }));
  const updatePair = (index: number, patch: Partial<KeyPair>) =>
    setPairs((current) => current.map((pair, position) => (position === index ? { ...pair, ...patch } : pair)));

  const run = () => {
    setError(null);
    setOutcome(null);
    try {
      const result = joinDatasets(a, b, {
        leftKeys: pairs.map((pair) => pair.left),
        rightKeys: pairs.map((pair) => pair.right),
        type,
        onMultiple,
        normalize: { trim: true, caseInsensitive, normalizeDocuments, normalizePhone },
        bringColumns: brought.map((column) => column.id),
      });
      addDataset(result.dataset);
      setOutcome(result);
    } catch (joinError) {
      setError(joinError instanceof Error ? joinError.message : "Não foi possível cruzar os arquivos.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Table2 className="size-5 text-primary" aria-hidden="true" />
          Cruzar por chave (PROCV)
        </CardTitle>
        <CardDescription>
          Traga colunas do arquivo B para o arquivo A, ligando as linhas pela chave (ex.: CPF, e-mail, código).
          Os dois arquivos originais não mudam: o resultado vira um novo arquivo.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-3">
          {pairs.map((pair, index) => (
            <div key={index} className="flex flex-wrap items-end gap-3">
              <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                <SelectField
                  label={pairs.length > 1 ? `Chave ${index + 1} no arquivo A` : "Chave no arquivo A"}
                  value={pair.left}
                  onChange={(left) => updatePair(index, { left })}
                  options={columnOptions(a)}
                />
                <SelectField
                  label={pairs.length > 1 ? `Chave ${index + 1} no arquivo B` : "Chave no arquivo B"}
                  value={pair.right}
                  onChange={(right) => updatePair(index, { right })}
                  options={columnOptions(b)}
                />
              </div>
              {pairs.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remover chave ${index + 1}`}
                  onClick={() => setPairs((current) => current.filter((_, position) => position !== index))}
                >
                  <X className="size-4" aria-hidden="true" />
                </Button>
              )}
            </div>
          ))}
          {pairs.length < maxPairs && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={() => setPairs((current) => [...current, { left: "", right: "" }])}
            >
              <Plus className="size-4" aria-hidden="true" />
              Combinar com outra coluna (chave composta)
            </Button>
          )}
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <RadioGroup
            legend="Linhas do resultado"
            value={type}
            onChange={setType}
            options={[
              { value: "left", label: "Manter todas as linhas do arquivo A", hint: "Quem não tiver correspondência fica com as colunas novas vazias." },
              { value: "inner", label: "Só as linhas que têm correspondência", hint: "As demais ficam de fora do resultado." },
            ]}
          />
          <RadioGroup
            legend="Se a chave se repetir no arquivo B"
            value={onMultiple}
            onChange={setOnMultiple}
            options={[
              { value: "first", label: "Usar só a primeira correspondência", hint: "É o que o PROCV do Excel faz." },
              { value: "all", label: "Repetir a linha do A para cada correspondência", hint: "Aumenta o número de linhas." },
            ]}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Como comparar as chaves</legend>
          <p className="text-xs text-muted-foreground">Espaços nas pontas são sempre ignorados.</p>
          <CheckField checked={caseInsensitive} onChange={setCaseInsensitive}>
            Ignorar maiúsculas e minúsculas
          </CheckField>
          <CheckField checked={normalizeDocuments} onChange={setNormalizeDocuments}>
            Ignorar pontuação de CPF/CNPJ (529.982.247-25 = 52998224725)
          </CheckField>
          <CheckField checked={normalizePhone} onChange={setNormalizePhone}>
            Ignorar formatação de telefone
          </CheckField>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Colunas do arquivo B para trazer</legend>
          {bringable.length === 0 ? (
            <p className="text-sm text-muted-foreground">O arquivo B só tem a coluna-chave.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {bringable.map((column) => {
                const checked = !skipped.includes(column.id);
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
                      onChange={() =>
                        setSkipped((current) =>
                          checked ? [...current, column.id] : current.filter((id) => id !== column.id),
                        )
                      }
                    />
                    {column.name}
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        <Button onClick={run} disabled={!complete || brought.length === 0} className="gap-2">
          <Play className="size-4" aria-hidden="true" />
          Cruzar arquivos
        </Button>

        {error && <ErrorMessage message={error} />}
        {outcome && (
          <div className="space-y-4">
            <p
              role="status"
              className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm font-medium text-emerald-700 dark:text-emerald-300"
            >
              <Check className="size-4" aria-hidden="true" />
              {outcome.dataset.name} criado com {formatNumber(outcome.rows)} linhas e{" "}
              {formatNumber(outcome.addedColumns.length)} coluna(s) trazida(s). Veja na Visão geral.
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Metric label="Linhas no resultado" value={formatNumber(outcome.rows)} />
              <Metric label="Com correspondência" value={formatNumber(outcome.matched)} tone="text-emerald-600" />
              <Metric
                label="Sem correspondência"
                value={formatNumber(outcome.unmatchedLeft)}
                tone={outcome.unmatchedLeft > 0 ? "text-amber-600" : ""}
              />
              <Metric
                label="Com mais de uma correspondência"
                value={formatNumber(outcome.multiple)}
                tone={outcome.multiple > 0 ? "text-amber-600" : ""}
              />
            </div>
            {outcome.warnings.length > 0 && (
              <ul className="space-y-1 text-sm text-muted-foreground">
                {outcome.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}
            {outcome.unmatchedLeftSamples.length > 0 && (
              <div className="rounded-md border border-border p-3 text-sm">
                <p className="font-medium">Chaves do arquivo A que não foram encontradas no B</p>
                <p className="mt-1 break-words font-mono text-xs text-muted-foreground">
                  {outcome.unmatchedLeftSamples.join("  ·  ")}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Se esses valores existem no arquivo B, confira espaços, zeros à esquerda ou pontuação e ajuste as
                  opções de comparação acima.
                </p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Pick which two files to cross, then show the form for that pair. */
export function JoinTool({ available }: { available: Dataset[] }) {
  const [aId, setAId] = React.useState(available[0].id);
  const [bId, setBId] = React.useState(available[1].id);

  // Derive effective choices so a removed or duplicated selection self-heals.
  const a = available.find((dataset) => dataset.id === aId) ?? available[0];
  const b =
    available.find((dataset) => dataset.id === bId && dataset.id !== a.id) ??
    available.find((dataset) => dataset.id !== a.id) ??
    available[1];

  const options = (excludeId: string) =>
    available.filter((dataset) => dataset.id !== excludeId).map((dataset) => ({ value: dataset.id, label: dataset.name }));

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <SelectField label="Arquivo A (recebe as colunas)" value={a.id} onChange={setAId} options={options(b.id)} />
          <SelectField label="Arquivo B (de onde vêm as colunas)" value={b.id} onChange={setBId} options={options(a.id)} />
        </CardContent>
      </Card>
      <JoinForm key={`${a.id}:${b.id}`} a={a} b={b} />
    </div>
  );
}
