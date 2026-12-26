"use client";

/**
 * SheetOps AI — Workspace.
 *
 * The main application surface. Wraps the workspace state provider and lays
 * out the module navigation (sidebar on desktop, tabs on mobile) alongside
 * the active module's content.
 */

import * as React from "react";
import Link from "next/link";
import { WorkspaceProvider, useWorkspace } from "@/components/workspace/workspace-context";
import {
  ArrowLeft,
  BarChart3,
  Command as CommandIcon,
  FileSpreadsheet,
  FileText,
  FileWarning,
  Files,
  GaugeCircle,
  GitCompareArrows,
  Layers,
  LockKeyhole,
  Moon,
  Redo2,
  Rows3,
  ShieldCheck,
  Sparkles,
  Sun,
  Table2,
  Undo2,
  Upload,
  Wand2,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { FileUpload } from "@/components/workspace/file-upload";
import { ImportProvider, useImport } from "@/components/workspace/import-context";
import { FilesBar } from "@/components/workspace/files-bar";
import { CommandPalette, type Command } from "@/components/workspace/command-palette";
import { NextStepBanner } from "@/components/workspace/next-step-banner";
import { useExport } from "@/components/workspace/use-export";
import { isEditableTarget, resolveShortcut, SHORTCUT_LABELS } from "@/lib/shortcuts";
import { DataPreview } from "@/components/workspace/data-preview";
import { AiPlanningPanel } from "@/components/workspace/ai-planning-panel";
import { ExportToolbar } from "@/components/workspace/export-toolbar";
import { ChangesPreview } from "@/components/workspace/changes-preview";
import { MultiDatasetTools } from "@/components/workspace/multi-dataset-tools";
import { getHealth } from "@/lib/quality/analysis";
import { editCell } from "@/lib/table/edit-cell";
import { QualityPanel } from "@/components/workspace/quality-panel";
import { RecipesPanel } from "@/components/workspace/recipes-panel";
import { formatNumber } from "@/lib/utils";
import { useTheme } from "@/components/theme/theme-provider";
import { Button, StatCard, Tooltip } from "@/components/ui/primitives";
import type { Dataset } from "@/types/dataset";

type ModuleId = "overview" | "quality" | "clean" | "merge" | "compare" | "reconcile";

const MODULES: Array<{ id: ModuleId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Visão geral", icon: Table2 },
  { id: "quality", label: "Qualidade", icon: ShieldCheck },
  { id: "clean", label: "Limpeza com IA", icon: Wand2 },
  { id: "merge", label: "Consolidar", icon: Layers },
  { id: "compare", label: "Comparar", icon: GitCompareArrows },
  { id: "reconcile", label: "Reconciliar", icon: BarChart3 },
];

function WorkspaceShell() {
  const { datasets, datasetOrder, activeDatasetId, setActiveDataset, undo, redo, canUndo, canRedo } = useWorkspace();
  const { openPicker, loadSample, busy } = useImport();
  const { theme, toggleTheme } = useTheme();
  const themeReady = React.useSyncExternalStore(
    () => () => undefined,
    () => true,
    () => false,
  );
  const [activeModule, setActiveModule] = React.useState<ModuleId>("overview");
  const [paletteOpen, setPaletteOpen] = React.useState(false);

  const activeDataset = activeDatasetId ? datasets[activeDatasetId] : undefined;
  const activeLabel = MODULES.find((module) => module.id === activeModule)?.label ?? "";
  const { exportAs } = useExport(activeDataset);

  const commands = React.useMemo<Command[]>(() => {
    const list: Command[] = MODULES.map(({ id, label, icon }, index) => ({
      id: `go-${id}`,
      label: `Ir para ${label}`,
      group: "Navegar",
      icon,
      keywords: "abrir módulo tela",
      shortcut: `Alt ${index + 1}`,
      run: () => setActiveModule(id),
    }));
    list.push(
      {
        id: "import",
        label: "Importar arquivo",
        group: "Arquivo",
        icon: Upload,
        keywords: "abrir carregar enviar planilha xlsx csv",
        shortcut: SHORTCUT_LABELS.import,
        run: openPicker,
      },
      {
        id: "sample",
        label: "Usar planilha de exemplo",
        group: "Arquivo",
        icon: Sparkles,
        keywords: "demo testar experimentar",
        run: () => void loadSample(),
      },
    );
    if (activeDataset) {
      list.push(
        { id: "export-xlsx", label: "Exportar XLSX", group: "Arquivo", icon: FileSpreadsheet, keywords: "baixar excel salvar", run: () => void exportAs("xlsx") },
        { id: "export-csv", label: "Exportar CSV", group: "Arquivo", icon: FileText, keywords: "baixar salvar", run: () => void exportAs("csv") },
      );
    }
    if (datasetOrder.length > 1) {
      for (const id of datasetOrder) {
        const dataset = datasets[id];
        if (dataset && id !== activeDatasetId) {
          list.push({
            id: `open-${id}`,
            label: `Trabalhar com ${dataset.name}`,
            group: "Arquivos abertos",
            icon: Files,
            keywords: "trocar alternar arquivo ativo",
            run: () => setActiveDataset(id),
          });
        }
      }
    }
    if (canUndo) list.push({ id: "undo", label: "Desfazer", group: "Edição", icon: Undo2, shortcut: SHORTCUT_LABELS.undo, run: undo });
    if (canRedo) list.push({ id: "redo", label: "Refazer", group: "Edição", icon: Redo2, shortcut: SHORTCUT_LABELS.redo, run: redo });
    if (themeReady) {
      list.push({
        id: "theme",
        label: theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro",
        group: "Aparência",
        icon: theme === "dark" ? Sun : Moon,
        keywords: "modo noite dia",
        run: toggleTheme,
      });
    }
    return list;
  }, [openPicker, loadSample, activeDataset, exportAs, datasetOrder, datasets, activeDatasetId, setActiveDataset, canUndo, canRedo, undo, redo, themeReady, theme, toggleTheme]);

  // "/workspace?exemplo=1" (the landing page's "Testar com exemplo") opens with
  // the sample already imported. Read in an effect, never at render: the first
  // render must match the server's. The parameter is removed straight away so a
  // reload does not import it again; the ref covers StrictMode's second run.
  const sampleRequested = React.useRef(false);
  React.useEffect(() => {
    if (sampleRequested.current) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has("exemplo")) return;
    sampleRequested.current = true;
    url.searchParams.delete("exemplo");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    void loadSample();
  }, [loadSample]);

  // Keyboard shortcuts. The handler reads the latest actions through a ref so
  // the listener is attached once instead of on every state change.
  const shortcutRef = React.useRef({ undo, redo, openPicker });
  React.useEffect(() => {
    shortcutRef.current = { undo, redo, openPicker };
  });
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = resolveShortcut(event, isEditableTarget(event.target));
      if (!action) return;
      event.preventDefault();
      switch (action.type) {
        case "palette":
          setPaletteOpen((open) => !open);
          break;
        case "undo":
          shortcutRef.current.undo();
          break;
        case "redo":
          shortcutRef.current.redo();
          break;
        case "import":
          shortcutRef.current.openPicker();
          break;
        case "module": {
          const target = MODULES[action.index];
          if (target) setActiveModule(target.id);
          break;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background lg:flex-row">
      {/* Sidebar (desktop) */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-border bg-card lg:flex">
        <div className="flex items-center gap-3 border-b border-border px-5 py-5">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Table2 className="size-5" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">SheetOps AI</p>
            <p className="text-[11px] text-muted-foreground">Operações inteligentes</p>
          </div>
        </div>
        <div className="px-5 pb-2 pt-6 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-subtle">
          Workspace
        </div>
        <nav className="flex flex-1 flex-col gap-0.5 px-3" aria-label="Módulos">
          {MODULES.map(({ id, label, icon: Icon }) => {
            const active = activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveModule(id)}
                className={cn(
                  "relative flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary/10 text-foreground"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
                aria-current={active ? "page" : undefined}
              >
                {active && (
                  <span
                    className="absolute inset-y-1.5 left-0 w-0.5 rounded-full bg-primary"
                    aria-hidden="true"
                  />
                )}
                <Icon className={cn("size-4", active && "text-primary")} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </nav>
        <div className="border-t border-border p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <LockKeyhole className="size-3.5 text-primary" aria-hidden="true" />
            Processamento local
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {datasetOrder.length} arquivo{datasetOrder.length === 1 ? "" : "s"} importado
            {datasetOrder.length === 1 ? "" : "s"}
          </p>
          <Link href="/" className="mt-3 flex items-center gap-2 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            Voltar ao início
          </Link>
        </div>
      </aside>

      <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3 lg:hidden">
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Table2 className="size-4" aria-hidden="true" />
          </div>
          <span className="text-sm font-semibold">SheetOps AI</span>
        </div>
        <div className="flex items-center gap-1 text-muted-foreground">
          <button type="button" aria-label="Desfazer última alteração" onClick={undo} disabled={!canUndo} className="rounded-md p-2 hover:bg-muted disabled:opacity-40">
            <Undo2 className="size-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Abrir paleta de comandos" onClick={() => setPaletteOpen(true)} className="rounded-md p-2 hover:bg-muted">
            <CommandIcon className="size-4" aria-hidden="true" />
          </button>
          <Link href="/" aria-label="Voltar ao início" className="rounded-md p-2 hover:bg-muted">
            <ArrowLeft className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* Mobile module tabs */}
      <div className="flex gap-1 overflow-x-auto border-b border-border bg-card px-3 py-2 lg:hidden" role="tablist" aria-label="Módulos">
        {MODULES.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeModule === id}
            onClick={() => setActiveModule(id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              activeModule === id
                ? "bg-primary/10 text-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <Icon className={cn("size-4", activeModule === id && "text-primary")} aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      {/* Main content */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="hidden h-[64px] items-center justify-between border-b border-border bg-card px-6 lg:flex">
          <p className="flex items-center gap-1.5 text-sm">
            <span className="text-muted-foreground">Workspace</span>
            <span className="text-muted-subtle">/</span>
            <span className="font-medium text-foreground">{activeLabel}</span>
          </p>
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              aria-label="Abrir paleta de comandos"
              className="flex items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-muted-foreground hover:border-border-hover hover:text-foreground"
            >
              <CommandIcon className="size-3.5" aria-hidden="true" />
              Buscar ou executar…
              <kbd className="rounded border border-border px-1.5 py-0.5 text-[10px]">Ctrl K</kbd>
            </button>
            <Tooltip label="Desfazer (Ctrl Z)">
              <button type="button" aria-label="Desfazer última alteração" onClick={undo} disabled={!canUndo} className="rounded-md p-2 hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent">
                <Undo2 className="size-4" aria-hidden="true" />
              </button>
            </Tooltip>
            <Tooltip label="Refazer (Ctrl Shift Z)">
              <button type="button" aria-label="Refazer alteração" onClick={redo} disabled={!canRedo} className="rounded-md p-2 hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent">
                <Redo2 className="size-4" aria-hidden="true" />
              </button>
            </Tooltip>
            <Button type="button" size="sm" onClick={openPicker} disabled={busy} aria-label="Importar (Ctrl O)" className="gap-2">
              <Upload className="size-4" aria-hidden="true" />
              Importar
            </Button>
            <span className="hidden items-center gap-1.5 rounded-full border border-border px-2.5 py-1 xl:flex">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              Processamento local
            </span>
            {themeReady ? (
              <Tooltip label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
                  className="rounded-md p-2 hover:bg-muted hover:text-foreground"
                >
                  {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
                </button>
              </Tooltip>
            ) : (
              <span className="size-8" aria-hidden="true" />
            )}
          </div>
        </header>
        <FilesBar />
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
            {activeModule === "overview" && (
              <OverviewModule
                dataset={activeDataset}
                datasets={datasets}
                datasetOrder={datasetOrder}
                onOpenQuality={() => setActiveModule("quality")}
              />
            )}
            {activeModule === "quality" && <QualityModule dataset={activeDataset} />}
            {activeModule === "clean" && <CleanModule dataset={activeDataset} />}
            {activeModule === "merge" && <MultiDatasetTools mode="merge" />}
            {activeModule === "compare" && <MultiDatasetTools mode="compare" />}
            {activeModule === "reconcile" && <MultiDatasetTools mode="reconcile" />}
          </div>
        </main>
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
    </div>
  );
}

function OverviewModule({
  dataset,
  datasets,
  datasetOrder,
  onOpenQuality,
}: {
  dataset?: Dataset;
  datasets: Record<string, Dataset>;
  datasetOrder: string[];
  onOpenQuality: () => void;
}) {
  if (!dataset) {
    return (
      <div className="flex flex-col gap-7">
        <PageHeader title="Visão geral" description="Importe uma planilha para começar sua análise." />
        <FileUpload />
      </div>
    );
  }

  return (
    <OverviewDashboard
      dataset={dataset}
      datasets={datasets}
      datasetOrder={datasetOrder}
      onOpenQuality={onOpenQuality}
    />
  );
}

function OverviewDashboard({
  dataset,
  datasets,
  datasetOrder,
  onOpenQuality,
}: {
  dataset: Dataset;
  datasets: Record<string, Dataset>;
  datasetOrder: string[];
  onOpenQuality: () => void;
}) {
  const { lastResult, applyResult } = useWorkspace();
  // Scanning every cell is expensive; recompute only when the dataset changes,
  // not on every unrelated re-render (toasts, theme toggle, ...).
  const health = getHealth(dataset);
  const totalRows = datasetOrder.reduce((sum, id) => sum + (datasets[id]?.rows.length ?? 0), 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Visão geral"
        description="Gerencie e analise seus arquivos em um único fluxo."
      />

      <NextStepBanner dataset={dataset} onOpenQuality={onOpenQuality} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Arquivos importados" value={formatNumber(datasetOrder.length)} icon={Files} />
        <StatCard label="Linhas analisadas" value={formatNumber(totalRows)} icon={Rows3} />
        <StatCard
          label="Problemas encontrados"
          value={formatNumber(health.totalIssues)}
          icon={FileWarning}
          tone={health.totalIssues > 0 ? "text-warning" : "text-foreground"}
        />
        <StatCard
          label="Qualidade dos dados"
          value={`${health.score}/100`}
          icon={GaugeCircle}
          tone={health.score >= 80 ? "text-primary" : health.score >= 60 ? "text-warning" : "text-destructive"}
        />
      </div>

      <ExportToolbar dataset={dataset} />
      {lastResult && lastResult.origin !== "manual" && <ChangesPreview result={lastResult} />}
      <DataPreview
        dataset={dataset}
        health={health}
        result={lastResult}
        onEditCell={(edit) => {
          const outcome = editCell(dataset, edit.rowIndex, edit.columnId, edit.text);
          if (outcome.kind === "error") return { ok: false, message: outcome.message };
          if (outcome.kind === "changed") applyResult(outcome.result);
          return { ok: true };
        }}
      />
    </div>
  );
}

function QualityModule({ dataset }: { dataset?: Dataset }) {
  const header = (
    <PageHeader
      title="Qualidade dos dados"
      description="Veja o que está errado na planilha e corrija com um clique, sem precisar de IA."
    />
  );
  if (!dataset) {
    return (
      <div className="flex flex-col gap-7">
        {header}
        <FileUpload />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-7">
      {header}
      <QualityPanel dataset={dataset} />
    </div>
  );
}

function CleanModule({ dataset }: { dataset?: Dataset }) {
  if (!dataset) {
    return (
      <div className="flex flex-col gap-7">
        <PageHeader title="Limpeza com IA" description="Descreva em linguagem natural o que deseja corrigir nos dados." />
        <FileUpload />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-7">
      <PageHeader title="Limpeza com IA" description="Descreva em linguagem natural o que deseja corrigir nos dados." />
      <AiPlanningPanel dataset={dataset} />
      <RecipesPanel dataset={dataset} />
    </div>
  );
}

export default function WorkspacePage() {
  return (
    <WorkspaceProvider>
      <ImportProvider>
        <WorkspaceShell />
      </ImportProvider>
    </WorkspaceProvider>
  );
}

function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[30px]">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}
