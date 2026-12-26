"use client";

/**
 * QualityPanel — shows what is wrong with the active dataset and fixes it.
 *
 * Every automatic fix is deterministic (no AI involved) and is counted by
 * running the real operation, so the number on the button is exactly what
 * will change. Fixes that only reformat values can be applied together;
 * fixes that remove rows or blank cells are listed apart, each needing an
 * explicit confirmation. Everything is undoable.
 */

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  GaugeCircle,
  Info,
  Rows3,
  Sparkles,
  Undo2,
  Wrench,
} from "lucide-react";
import type { Dataset } from "@/types/dataset";
import { executePlan } from "@/lib/transformations/engine";
import { getDiagnosis, getHealth, getProfile } from "@/lib/quality/analysis";
import type { AttentionItem, FixSuggestion } from "@/lib/quality/diagnose";
import { formatNumber } from "@/lib/utils";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useToast } from "@/components/ui/toast";
import { TYPE_LABELS } from "@/components/workspace/labels";
import { SaveRecipeButton } from "@/components/workspace/recipes-panel";
import { TextTools } from "@/components/workspace/text-tools";
import { ColumnTools } from "@/components/workspace/column-tools";
import { effectiveColumnType } from "@/lib/profiler/column-type";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Progress,
  StatCard,
} from "@/components/ui/primitives";

const SEVERITY_ICON = {
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
} as const;

const SEVERITY_TONE = {
  error: "text-destructive",
  warning: "text-warning",
  info: "text-muted-foreground",
} as const;

function FixRow({
  fix,
  confirming,
  onApply,
  onAskConfirm,
  onCancel,
}: {
  fix: FixSuggestion;
  confirming: boolean;
  onApply: () => void;
  onAskConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/30 p-4">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{fix.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{fix.description}</p>
        {fix.destructive && (
          <Badge variant="warning" className="mt-2">
            Remove ou apaga dados
          </Badge>
        )}
      </div>
      {confirming ? (
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="destructive" onClick={onApply}>
            Confirmar
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
            Cancelar
          </Button>
        </div>
      ) : (
        <Button
          type="button"
          size="sm"
          variant={fix.destructive ? "outline" : "default"}
          onClick={fix.destructive ? onAskConfirm : onApply}
          aria-label={`${fix.destructive ? "Aplicar" : "Corrigir"}: ${fix.title}`}
        >
          {fix.destructive ? "Aplicar" : "Corrigir"}
        </Button>
      )}
    </li>
  );
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const Icon = SEVERITY_ICON[item.severity];
  return (
    <li className="flex items-start gap-3 rounded-xl border border-border/80 p-4 text-sm">
      <Icon className={`mt-0.5 size-4 shrink-0 ${SEVERITY_TONE[item.severity]}`} aria-hidden="true" />
      <div>
        <p className="font-medium">{item.title}</p>
        <p className="mt-0.5 text-muted-foreground">{item.detail}</p>
      </div>
    </li>
  );
}

export function QualityPanel({ dataset }: { dataset: Dataset }) {
  const { applyResult, undo, canUndo } = useWorkspace();
  const { toast } = useToast();
  const [confirming, setConfirming] = React.useState<string | null>(null);

  // Cached per dataset object: switching tabs or re-rendering costs nothing.
  const health = getHealth(dataset);
  const profile = getProfile(dataset);
  const { fixes, attention } = getDiagnosis(dataset);

  const safeFixes = fixes.filter((fix) => !fix.destructive);
  const destructiveFixes = fixes.filter((fix) => fix.destructive);

  const run = (toApply: FixSuggestion[], title: string) => {
    setConfirming(null);
    const result = executePlan(dataset, {
      version: 1,
      summary: title,
      operations: toApply.map((fix) => fix.operation),
      warnings: [],
    });
    applyResult(result);
    toast({
      variant: result.warnings.length > 0 ? "info" : "success",
      title: result.warnings.length > 0 ? `${title} (com avisos)` : title,
      description: `${formatNumber(result.cellsChanged)} célula(s) alterada(s) · ${formatNumber(result.originalRowCount)} → ${formatNumber(result.finalRowCount)} linhas`,
    });
  };

  const scoreTone =
    health.score >= 80 ? "text-primary" : health.score >= 60 ? "text-warning" : "text-destructive";

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Qualidade dos dados" value={`${health.score}/100`} icon={GaugeCircle} tone={scoreTone} />
        <StatCard label="Correções disponíveis" value={formatNumber(fixes.length)} icon={Wrench} />
        <StatCard
          label="Itens para revisar"
          value={formatNumber(attention.length)}
          icon={FileWarning}
          tone={attention.length > 0 ? "text-warning" : "text-foreground"}
        />
        <StatCard label="Linhas" value={formatNumber(dataset.rows.length)} icon={Rows3} />
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-primary" aria-hidden="true" />
              Correções automáticas
            </CardTitle>
            <CardDescription>
              Sem IA: cada correção usa as regras do sistema e altera exatamente o número de valores indicado.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SaveRecipeButton
              operations={safeFixes.map((fix) => fix.operation)}
              defaultName="Correções de qualidade"
              disabled={safeFixes.length === 0}
            />
            <Button type="button" variant="ghost" size="sm" className="gap-2" onClick={undo} disabled={!canUndo}>
              <Undo2 className="size-4" aria-hidden="true" />
              Desfazer
            </Button>
            <Button
              type="button"
              size="sm"
              className="gap-2"
              disabled={safeFixes.length === 0}
              onClick={() => run(safeFixes, "Correções seguras aplicadas")}
            >
              <CheckCircle2 className="size-4" aria-hidden="true" />
              Corrigir tudo (seguro){safeFixes.length > 0 && ` · ${safeFixes.length}`}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {safeFixes.length > 0 ? (
            <ul className="space-y-2" aria-label="Correções seguras">
              {safeFixes.map((fix) => (
                <FixRow
                  key={fix.id}
                  fix={fix}
                  confirming={false}
                  onApply={() => run([fix], fix.title)}
                  onAskConfirm={() => undefined}
                  onCancel={() => undefined}
                />
              ))}
            </ul>
          ) : (
            <p role="status" className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">
              <CheckCircle2 className="size-4 text-primary" aria-hidden="true" />
              Nenhuma correção de formatação pendente.
            </p>
          )}

          {destructiveFixes.length > 0 && (
            <div className="space-y-2">
              <div>
                <h3 className="text-sm font-semibold">Exigem confirmação</h3>
                <p className="text-sm text-muted-foreground">
                  Estas correções removem linhas ou esvaziam células. Você pode desfazê-las em seguida.
                </p>
              </div>
              <ul className="space-y-2" aria-label="Correções que removem dados">
                {destructiveFixes.map((fix) => (
                  <FixRow
                    key={fix.id}
                    fix={fix}
                    confirming={confirming === fix.id}
                    onApply={() => run([fix], fix.title)}
                    onAskConfirm={() => setConfirming(fix.id)}
                    onCancel={() => setConfirming(null)}
                  />
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      {attention.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Para revisar manualmente</CardTitle>
            <CardDescription>Problemas que dependem de uma decisão sua; não há correção automática segura.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2" aria-label="Itens para revisar">
              {attention.map((item) => (
                <AttentionRow key={item.id} item={item} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <TextTools dataset={dataset} />

      <ColumnTools dataset={dataset} />

      <Card>
        <CardHeader>
          <CardTitle>Colunas</CardTitle>
          <CardDescription>Tipo detectado, preenchimento e valores distintos de cada coluna.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[560px] border-collapse text-sm">
              <thead>
                <tr className="bg-muted">
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Coluna</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Tipo</th>
                  <th className="px-3 py-2 text-left font-medium text-muted-foreground">Preenchimento</th>
                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Distintos</th>
                  <th className="px-3 py-2 text-right font-medium text-muted-foreground">Vazios</th>
                </tr>
              </thead>
              <tbody>
                {profile.columns.map((column) => {
                  const filled = column.total === 0 ? 0 : Math.round((column.nonEmpty / column.total) * 100);
                  return (
                    <tr key={column.columnId} className="border-t border-border">
                      <td className="whitespace-nowrap px-3 py-2 font-medium">{column.name}</td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {TYPE_LABELS[effectiveColumnType(column.name, column.inferredType)] ?? column.inferredType}
                      </td>
                      <td className="min-w-40 px-3 py-2">
                        <div className="flex items-center gap-2">
                          <Progress value={filled} label={`${column.name}: ${filled}% preenchido`} className="flex-1" />
                          <span className="w-10 text-right text-xs tabular-nums text-muted-foreground">{filled}%</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(column.unique)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{formatNumber(column.empty)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
