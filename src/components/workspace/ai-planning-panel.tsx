"use client";

/**
 * AiPlanningPanel — lets the user describe a transformation in natural
 * language, sends a sanitized profile of the ACTIVE dataset to the AI planner,
 * and shows the resulting plan. The user reviews it, can untick operations
 * they do not want, and applies the rest.
 *
 * It also checks up front whether the AI integration is available, so a
 * missing or rejected API key is explained before the user types a prompt.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import type { Operation, OperationPlan } from "@/types/operations";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { getProfile } from "@/lib/quality/analysis";
import { AiPrivacyError, sanitizeDatasetProfiles } from "@/lib/ai/sanitize-ai-context";
import { buildPromptSuggestions } from "@/lib/ai/suggestions";
import { executePlan } from "@/lib/transformations/engine";
import { ChangesPreview } from "@/components/workspace/changes-preview";
import { SaveRecipeButton } from "@/components/workspace/recipes-panel";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Spinner,
  Textarea,
} from "@/components/ui/primitives";
import { AlertCircle, CheckCircle2, Filter, Info, Sparkles, Wand2 } from "lucide-react";
import { LIMITS } from "@/config/limits";
import { useToast } from "@/components/ui/toast";

const OPERATION_LABELS: Record<Operation["type"], string> = {
  TRIM_WHITESPACE: "Remover espaços",
  NORMALIZE_MULTIPLE_SPACES: "Normalizar espaços múltiplos",
  NORMALIZE_CASE: "Normalizar maiúsculas/minúsculas",
  NORMALIZE_PHONE_BR: "Normalizar telefone (BR)",
  NORMALIZE_DATE: "Normalizar data",
  NORMALIZE_DOCUMENT: "Normalizar documento",
  VALIDATE_EMAIL: "Validar e-mail",
  // These only format documents that are already valid; they never flag or clear
  // invalid ones, so the label must not promise validation.
  VALIDATE_CPF: "Formatar CPF (válidos)",
  VALIDATE_CNPJ: "Formatar CNPJ (válidos)",
  REMOVE_DUPLICATES: "Remover duplicatas",
  DROP_FULLY_EMPTY_ROWS: "Remover linhas vazias",
  RENAME_COLUMN: "Renomear coluna",
  FILTER_ROWS: "Filtrar linhas",
  SORT_ROWS: "Ordenar linhas",
  SPLIT_BY_VALUE: "Dividir por valor",
  FIND_REPLACE: "Localizar e substituir",
  REMOVE_ACCENTS: "Remover acentos",
  FILL_EMPTY: "Preencher vazios",
  DELETE_COLUMNS: "Excluir colunas",
  MOVE_COLUMN: "Mover coluna",
  SPLIT_TO_COLUMNS: "Dividir em colunas",
  MAP_COLUMNS: "Mapear colunas",
  MERGE_DATASETS: "Consolidar datasets",
  COMPARE_DATASETS: "Comparar datasets",
  RECONCILE_DATASETS: "Reconciliar datasets",
};

/** Operations that remove or blank data; flagged so the user looks twice. */
const DESTRUCTIVE: ReadonlySet<Operation["type"]> = new Set([
  "REMOVE_DUPLICATES",
  "DROP_FULLY_EMPTY_ROWS",
  "FILTER_ROWS",
  "VALIDATE_EMAIL",
  "DELETE_COLUMNS",
]);

/** Browser-side wait; the server enforces its own, shorter, deadline. */
const REQUEST_TIMEOUT_MS = 75_000;

type Availability =
  | { state: "checking" }
  | { state: "ready"; model: string }
  /** Key missing: planning cannot work, the button is disabled. */
  | { state: "unavailable"; message: string }
  /** Key present but the probe failed: warn, but let the user try. */
  | { state: "degraded"; message: string }
  /** Could not even ask: stay out of the way. */
  | { state: "unknown" };

interface AiStatusResponse {
  configured: boolean;
  model?: string;
  reachable?: boolean;
  message?: string;
}

function operationSummary(op: Operation): string {
  if (op.description) return op.description;
  const label = OPERATION_LABELS[op.type] ?? op.type;
  if ("columns" in op && Array.isArray(op.columns)) {
    const names = op.columns.map((c) => c.columnName).join(", ");
    return `${label}: ${names}`;
  }
  if ("columnName" in op && op.columnName) {
    return `${label}: ${op.columnName}`;
  }
  return label;
}

function AvailabilityNotice({ availability }: { availability: Availability }) {
  if (availability.state === "unavailable" || availability.state === "degraded") {
    const blocking = availability.state === "unavailable";
    return (
      <div
        role={blocking ? "status" : "alert"}
        className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-sm text-warning"
      >
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>{availability.message}</span>
      </div>
    );
  }
  if (availability.state === "ready") {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
        IA conectada · modelo {availability.model}
      </p>
    );
  }
  return null;
}

export function AiPlanningPanel({ dataset }: { dataset: Dataset }) {
  const { setPlan, plan, applyResult, lastResult } = useWorkspace();
  const { toast } = useToast();
  const [prompt, setPrompt] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [applying, setApplying] = React.useState(false);
  const [availability, setAvailability] = React.useState<Availability>({ state: "checking" });

  // Operations the user unticked, remembered together with the plan they belong
  // to so a new plan always starts with everything selected.
  const [skip, setSkip] = React.useState<{ plan: OperationPlan | null; indices: number[] }>({
    plan: null,
    indices: [],
  });
  const skipped = React.useMemo(
    () => new Set(skip.plan === plan ? skip.indices : []),
    [skip, plan],
  );

  const suggestions = React.useMemo(() => buildPromptSuggestions(getProfile(dataset)), [dataset]);

  React.useEffect(() => {
    const controller = new AbortController();
    fetch("/api/ai/status?probe=1", { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<AiStatusResponse>) : Promise.reject(new Error("status"))))
      .then((status) => {
        if (!status.configured) {
          setAvailability({ state: "unavailable", message: status.message ?? "A IA não está configurada." });
        } else if (status.reachable === false) {
          setAvailability({ state: "degraded", message: status.message ?? "Não foi possível validar a conexão com a IA." });
        } else {
          setAvailability({ state: "ready", model: status.model ?? "" });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setAvailability({ state: "unknown" });
      });
    return () => controller.abort();
  }, []);

  const canGenerate = prompt.trim().length > 0 && !loading && availability.state !== "unavailable";

  const handleGenerate = React.useCallback(async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError(null);
    try {
      // Only the active dataset is described to the AI: the plan is applied to
      // that file, so extra files would just add ambiguity (and expose more
      // column names than necessary).
      const profiles = sanitizeDatasetProfiles([
        { profile: getProfile(dataset), dataset },
      ]);

      const response = await fetch("/api/ai/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: prompt.trim(), datasets: profiles }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      // Error pages from a proxy/platform are not JSON.
      const data = (await response.json().catch(() => null)) as {
        plan?: OperationPlan;
        error?: string;
      } | null;

      if (!response.ok || !data?.plan) {
        setError(data?.error ?? "Não foi possível gerar o plano.");
        return;
      }

      setPlan(data.plan);
    } catch (caught) {
      if (caught instanceof AiPrivacyError) {
        // Raised before any request: nothing left the browser.
        setError(caught.message);
        return;
      }
      const timedOut = caught instanceof DOMException && caught.name === "TimeoutError";
      setError(
        timedOut
          ? "A IA demorou demais para responder. Tente novamente."
          : "Falha de conexão ao gerar o plano.",
      );
    } finally {
      setLoading(false);
    }
  }, [prompt, dataset, setPlan]);

  const selectedOperations = plan ? plan.operations.filter((_, index) => !skipped.has(index)) : [];

  const toggleOperation = (index: number) => {
    const next = new Set(skipped);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setSkip({ plan, indices: [...next] });
  };

  const handleApply = React.useCallback(() => {
    if (!plan || selectedOperations.length === 0) return;
    setApplying(true);
    try {
      const result = executePlan(dataset, { ...plan, operations: selectedOperations });
      applyResult(result);
      const failed = result.warnings.length;
      toast({
        variant: failed > 0 ? "info" : "success",
        title: failed > 0 ? "Plano aplicado com avisos." : "Plano aplicado com sucesso.",
        description: `${result.cellsChanged.toLocaleString("pt-BR")} célula(s) alterada(s) · ${result.originalRowCount.toLocaleString("pt-BR")} → ${result.finalRowCount.toLocaleString("pt-BR")} linhas`,
      });
    } finally {
      setApplying(false);
    }
    // `selectedOperations` is derived from `plan` and `skipped`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, skipped, dataset, applyResult, toast]);

  return (
    <div className="flex flex-col gap-4">
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Sparkles className="size-5 text-primary" aria-hidden="true" />
            Limpeza inteligente
          </CardTitle>
          <CardDescription>
            Descreva em linguagem natural o que deseja corrigir nos dados. A IA cria um plano seguro antes de alterar qualquer coisa.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <AvailabilityNotice availability={availability} />

          {suggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sugestões de instrução">
              {suggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setPrompt(suggestion)}
                  className="rounded-full border border-border bg-muted/40 px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && canGenerate) {
                event.preventDefault();
                void handleGenerate();
              }
            }}
            placeholder="Ex.: remova linhas duplicadas, normalize telefones e mantenha apenas clientes do plano 420MB."
            rows={4}
            maxLength={LIMITS.MAX_PROMPT_LENGTH}
            aria-label="Instrução para a IA"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs tabular-nums text-muted-foreground">
              {prompt.length}/{LIMITS.MAX_PROMPT_LENGTH} · Ctrl+Enter para gerar
            </span>
            <Button
              type="button"
              onClick={handleGenerate}
              disabled={!canGenerate}
              className="gap-2"
            >
              {loading ? (
                <>
                  <Spinner className="size-4" />
                  Interpretando instrução com IA...
                </>
              ) : (
                <>
                  <Wand2 className="size-4" aria-hidden="true" />
                  Gerar plano
                </>
              )}
            </Button>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {plan && (
        <Card>
          <CardHeader>
            <CardTitle>Plano de operações</CardTitle>
            <CardDescription>{plan.summary}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {plan.warnings.length > 0 && (
              <div className="space-y-1 rounded-md border border-warning/30 bg-warning/10 p-3">
                {plan.warnings.map((warning, i) => (
                  <p
                    key={i}
                    className="flex items-start gap-2 text-sm text-warning"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    {warning}
                  </p>
                ))}
              </div>
            )}

            <ol className="space-y-2">
              {plan.operations.map((op, i) => {
                const included = !skipped.has(i);
                return (
                  <li
                    key={i}
                    className={`flex items-start gap-3 rounded-xl border border-border/80 bg-muted/30 p-4 text-sm transition-opacity ${included ? "" : "opacity-50"}`}
                  >
                    <input
                      type="checkbox"
                      checked={included}
                      onChange={() => toggleOperation(i)}
                      aria-label={`Aplicar operação ${i + 1}: ${OPERATION_LABELS[op.type] ?? op.type}`}
                      className="mt-1 size-4 shrink-0 accent-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        <span className="mr-2 text-xs text-muted-foreground">{i + 1}.</span>
                        {operationSummary(op)}
                      </p>
                      {op.type === "FILTER_ROWS" && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Filter className="size-3.5 text-primary" /> {op.columnName} · igual a · {op.equals}</p>}
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Badge variant="outline">{op.type}</Badge>
                        {DESTRUCTIVE.has(op.type) && <Badge variant="warning">Remove ou apaga dados</Badge>}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            {plan.operations.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nenhuma operação foi sugerida para esta instrução.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                onClick={handleApply}
                disabled={applying || selectedOperations.length === 0}
                className="gap-2"
              >
                {applying ? (
                  <Spinner className="size-4" />
                ) : (
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                )}
                Aplicar operações
                {plan.operations.length > 0 && ` (${selectedOperations.length}/${plan.operations.length})`}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPlan(null)}
              >
                Descartar
              </Button>
              <SaveRecipeButton
                operations={selectedOperations}
                defaultName={plan.summary.slice(0, 60)}
                disabled={selectedOperations.length === 0}
              />
              <span className="text-xs text-muted-foreground">
                Você pode desfazer depois em &ldquo;Desfazer&rdquo;.
              </span>
            </div>
          </CardContent>
        </Card>
      )}

      {lastResult && <ChangesPreview result={lastResult} />}
    </div>
  );
}
