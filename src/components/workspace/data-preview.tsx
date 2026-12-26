"use client";

/**
 * DataPreview — the table at the centre of the workspace.
 *
 * Paginated and horizontally scrollable with a sticky header. Search and
 * column sorting change only what is *shown* (see `lib/table/view-rows.ts`),
 * never the dataset, so undo, exports and operations are unaffected. Empty
 * cells are made visible, and each header shows how complete its column is,
 * so problems can be spotted without running anything.
 *
 * After a plan is applied, the cells it changed are painted and carry their
 * previous value in the hover title (`lib/table/changed-cells.ts`). That too is
 * only a view of `lastResult`: it appears while the table still shows exactly
 * that result, and disappears on undo, on another edit or on another file.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import type { ProcessingResult } from "@/types/results";
import type { DataHealth } from "@/lib/quality/calculate-data-health";
import { getProfile } from "@/lib/quality/analysis";
import { effectiveColumnType } from "@/lib/profiler/column-type";
import { HEALTH_LABELS, HEALTH_VARIANTS, TYPE_LABELS } from "@/components/workspace/labels";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { LIMITS } from "@/config/limits";
import { formatBytes, formatNumber } from "@/lib/utils";
import { nextSort, viewRows, type SortSpec } from "@/lib/table/view-rows";
import { describeChangedCells } from "@/lib/table/changed-cells";
import { useCellEditing, type CellEdit, type CellEditOutcome } from "@/components/workspace/use-cell-editing";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Info, Search, Sparkles, X } from "lucide-react";
import { cn } from "@/lib/cn";

const PAGE_SIZES = [25, 50, 100, 200] as const;

function formatCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

const isBlank = (value: string | number | boolean | null | undefined): boolean =>
  value === null || value === undefined || (typeof value === "string" && value.trim() === "");

/**
 * `col.inferredType` is a placeholder written at import ("unknown"); the real
 * type comes from the profile, with the header as a second opinion for dirty
 * columns.
 */
function typeLabel(name: string, inferred: Dataset["columns"][number]["inferredType"] | undefined): string {
  const type = effectiveColumnType(name, inferred ?? "unknown");
  return TYPE_LABELS[type] ?? type;
}

/** What a cell held before, as shown in the hover title. */
function formatBefore(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    return typeof value === "string" && value !== "" ? `"${value}" (só espaços)` : "(vazio)";
  }
  return `"${formatCell(value)}"`;
}

const CHANGED_CELL_CLASS = "relative bg-primary/10 shadow-[inset_0_0_0_1px] shadow-primary/30";

function SortIcon({ sort, columnId }: { sort: SortSpec | null; columnId: string }) {
  if (sort?.columnId !== columnId) {
    return <ChevronsUpDown className="size-3 opacity-40" aria-hidden="true" />;
  }
  return sort.direction === "asc" ? (
    <ArrowUp className="size-3 text-primary" aria-hidden="true" />
  ) : (
    <ArrowDown className="size-3 text-primary" aria-hidden="true" />
  );
}

export function DataPreview({
  dataset,
  health,
  result = null,
  onEditCell,
}: {
  dataset: Dataset;
  health: DataHealth;
  /** The last applied plan; its changed cells are marked while it matches `dataset`. */
  result?: ProcessingResult | null;
  /** When given, cells can be edited by hand; it says whether the edit was accepted. */
  onEditCell?: (edit: CellEdit) => CellEditOutcome;
}) {
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState<number>(LIMITS.PREVIEW_PAGE_SIZE);
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<SortSpec | null>(null);
  const profile = getProfile(dataset);
  const changed = React.useMemo(() => describeChangedCells(result, dataset), [result, dataset]);
  // Both choices belong to one result: a new plan starts highlighted and
  // unfiltered again, without an effect to reset them.
  const [highlightOffFor, setHighlightOffFor] = React.useState<ProcessingResult | null>(null);
  const [onlyChangedFor, setOnlyChangedFor] = React.useState<ProcessingResult | null>(null);
  const highlights =
    changed.kind === "ready" && result !== null && highlightOffFor !== result ? changed : null;
  const onlyChangedRows = changed.kind === "ready" && result !== null && onlyChangedFor === result ? changed : null;
  const profileById = React.useMemo(
    () => new Map(profile.columns.map((col) => [col.columnId, col])),
    [profile],
  );

  // Typing stays responsive on big files: the filter runs at lower priority.
  const deferredQuery = React.useDeferredValue(query);
  const order = React.useMemo(() => {
    const rows = viewRows(dataset, { query: deferredQuery, sort });
    return onlyChangedRows ? rows.filter((rowIndex) => onlyChangedRows.byRow.has(rowIndex)) : rows;
  }, [dataset, deferredQuery, sort, onlyChangedRows]);

  const totalPages = Math.max(1, Math.ceil(order.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const visible = order.slice(start, start + pageSize);
  const grid = useCellEditing({ dataset, rowOrder: visible, onEditCell });
  const searching = deferredQuery.trim() !== "";
  const filtering = searching || onlyChangedRows !== null;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
        <div className="min-w-0">
          <CardTitle className="truncate text-base">{dataset.name}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatNumber(dataset.rows.length)} linhas · {dataset.columns.length} colunas ·{" "}
            {formatBytes(dataset.metadata.fileSizeBytes)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden text-sm text-muted-foreground sm:inline">Saúde dos dados</span>
          <Badge variant={HEALTH_VARIANTS[health.label]}>
            {health.score}/100 · {HEALTH_LABELS[health.label]}
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Search */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setPage(0);
              }}
              placeholder="Buscar em todas as colunas…"
              aria-label="Buscar nas linhas"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/40 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => {
                  setQuery("");
                  setPage(0);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-sm text-muted-foreground" aria-live="polite">
            {filtering
              ? `${formatNumber(order.length)} de ${formatNumber(dataset.rows.length)} linhas`
              : sort && dataset.columns.some((column) => column.id === sort.columnId)
                ? "Ordenação só na visualização — o arquivo não é alterado."
                : ""}
          </p>
        </div>

        {/* What the last plan changed */}
        {changed.kind === "ready" && result && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-sm">
            <p className="flex items-center gap-2 font-medium text-foreground">
              <Sparkles className="size-4 text-primary" aria-hidden="true" />
              {formatNumber(changed.cellCount)} célula{changed.cellCount === 1 ? "" : "s"} alterada
              {changed.cellCount === 1 ? "" : "s"} em {formatNumber(changed.rowCount)} linha
              {changed.rowCount === 1 ? "" : "s"}
            </p>
            {!changed.partial && result.cellsChanged > changed.cellCount && (
              <span className="text-xs text-muted-foreground">
                {formatNumber(result.cellsChanged)} ajustes no total: algumas células receberam mais de um
              </span>
            )}
            <label className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground hover:text-foreground">
              <input
                type="checkbox"
                checked={highlights !== null}
                onChange={(event) => setHighlightOffFor(event.target.checked ? null : result)}
                className="size-4 accent-primary"
              />
              Destacar alterações
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground hover:text-foreground">
              <input
                type="checkbox"
                checked={onlyChangedRows !== null}
                onChange={(event) => {
                  setOnlyChangedFor(event.target.checked ? result : null);
                  setPage(0);
                }}
                className="size-4 accent-primary"
              />
              Só linhas alteradas
            </label>
            <p className="text-xs text-muted-foreground">Passe o mouse sobre uma célula destacada para ver o valor anterior.</p>
            {changed.partial && (
              <p className="basis-full text-xs text-warning">
                Foram alteradas mais células do que o limite de detalhes guardado: algumas não estão marcadas.
              </p>
            )}
          </div>
        )}
        {changed.kind === "unaligned" && (
          <p className="flex items-start gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Linhas foram removidas ou reordenadas depois de células serem alteradas, então não dá para marcar cada
            célula aqui. A lista completa está em “Operações aplicadas”.
          </p>
        )}

        {/* Table */}
        <div className="overflow-x-auto rounded-xl border border-border/80">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr className="bg-muted">
                <th className="sticky left-0 z-10 bg-muted px-3 py-3 text-left text-xs font-semibold text-muted-foreground">
                  #
                </th>
                {dataset.columns.map((col) => {
                  const stats = profileById.get(col.id);
                  const filled = stats && stats.total > 0 ? stats.nonEmpty / stats.total : 1;
                  const sorted = sort?.columnId === col.id;
                  return (
                    <th
                      key={col.id}
                      aria-sort={sorted ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}
                      className="whitespace-nowrap px-3 py-2 text-left text-xs font-semibold text-muted-foreground"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSort((current) => nextSort(current, col.id));
                          setPage(0);
                        }}
                        title="Clique para ordenar"
                        className="group -mx-1 flex w-full items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-background/60 hover:text-foreground"
                      >
                        <span className="truncate">{col.name}</span>
                        <SortIcon sort={sort} columnId={col.id} />
                      </button>
                      <span className="block px-0 text-xs font-normal text-muted-foreground">
                        {typeLabel(col.name, stats?.inferredType)}
                      </span>
                      <span
                        className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-border"
                        title={`${Math.round(filled * 100)}% preenchida`}
                        aria-hidden="true"
                      >
                        <span
                          className={cn(
                            "block h-full rounded-full",
                            filled >= 0.95 ? "bg-primary" : filled >= 0.7 ? "bg-warning" : "bg-destructive",
                          )}
                          style={{ width: `${Math.round(filled * 100)}%` }}
                        />
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td
                    colSpan={dataset.columns.length + 1}
                    className="px-3 py-8 text-center text-muted-foreground"
                  >
                    {searching
                      ? "Nenhuma linha corresponde à busca."
                      : filtering
                        ? "Nenhuma linha alterada para mostrar."
                        : "Nenhum dado para exibir."}
                  </td>
                </tr>
              ) : (
                visible.map((rowIndex, i) => {
                  const row = dataset.rows[rowIndex];
                  return (
                    <tr
                      key={rowIndex}
                      className={cn("border-t border-border/70 hover:bg-accent/40", i % 2 === 1 && "bg-muted/20")}
                    >
                      <td className="sticky left-0 z-10 bg-card px-3 py-3 text-xs text-muted-foreground">
                        {rowIndex + 1}
                      </td>
                      {dataset.columns.map((col) => {
                        const value = row?.[col.id];
                        const position = { rowIndex, columnId: col.id };
                        const editingHere =
                          grid.editing?.rowIndex === rowIndex && grid.editing.columnId === col.id;
                        const blank = isBlank(value);
                        const marked = highlights?.byRow.get(rowIndex);
                        const wasChanged = marked?.has(col.id) ?? false;
                        // The title is also the cell's accessible description; the
                        // cell's name stays its value.
                        const title = wasChanged ? `Antes: ${formatBefore(marked?.get(col.id))}` : undefined;
                        return (
                          <td
                            key={col.id}
                            title={editingHere ? undefined : title}
                            {...grid.cellProps(position)}
                            className={cn(
                              "px-3 py-3",
                              !blank && !editingHere && "max-w-[240px] truncate whitespace-nowrap",
                              editingHere && "p-1.5",
                              wasChanged && !editingHere && CHANGED_CELL_CLASS,
                              grid.editable && !editingHere && "cursor-cell",
                            )}
                          >
                            {editingHere ? (
                              <input
                                type="text"
                                {...grid.inputProps(col.name)}
                                className="h-8 w-full min-w-[8rem] rounded-md border border-primary bg-background px-2 text-sm outline-none ring-2 ring-primary/30"
                              />
                            ) : blank ? (
                              <span
                                className="inline-block rounded bg-warning/10 px-1.5 text-xs text-warning"
                                title={title ? `${title} · agora vazia` : "Célula vazia"}
                              >
                                vazio
                              </span>
                            ) : (
                              formatCell(value ?? null)
                            )}
                            {wasChanged && !editingHere && (
                              <span
                                className="absolute right-1 top-1 size-1.5 rounded-full bg-primary"
                                aria-hidden="true"
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {grid.error && (
          <p role="alert" className="text-sm text-destructive">
            {grid.error}
          </p>
        )}
        {grid.editable && (
          <p className="text-xs text-muted-foreground">
            Para editar uma célula, clique duas vezes nela ou use as setas e Enter. Esc cancela e Ctrl+Z desfaz.
          </p>
        )}

        {/* Pagination */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted-foreground">
              Página {safePage + 1} de {totalPages}
            </p>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              Linhas por página
              <select
                value={pageSize}
                onChange={(event) => {
                  setPageSize(Number(event.target.value));
                  setPage(0);
                }}
                className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Página anterior"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Próxima página"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              >
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
