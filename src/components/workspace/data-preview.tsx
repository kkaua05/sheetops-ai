"use client";

/**
 * DataPreview — the table at the centre of the workspace.
 *
 * Paginated and horizontally scrollable with a sticky header. Search and
 * column sorting change only what is *shown* (see `lib/table/view-rows.ts`),
 * never the dataset, so undo, exports and operations are unaffected. Empty
 * cells are made visible, and each header shows how complete its column is,
 * so problems can be spotted without running anything.
 */

import * as React from "react";
import type { Dataset } from "@/types/dataset";
import type { DataHealth } from "@/lib/quality/calculate-data-health";
import { getProfile } from "@/lib/quality/analysis";
import { HEALTH_LABELS, HEALTH_VARIANTS, TYPE_LABELS } from "@/components/workspace/labels";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";
import { LIMITS } from "@/config/limits";
import { formatBytes, formatNumber } from "@/lib/utils";
import { nextSort, viewRows, type SortSpec } from "@/lib/table/view-rows";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";

const PAGE_SIZES = [25, 50, 100, 200] as const;

function formatCell(value: string | number | boolean | null): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return String(value);
}

const isBlank = (value: string | number | boolean | null | undefined): boolean =>
  value === null || value === undefined || (typeof value === "string" && value.trim() === "");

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

export function DataPreview({ dataset, health }: { dataset: Dataset; health: DataHealth }) {
  const [page, setPage] = React.useState(0);
  const [pageSize, setPageSize] = React.useState<number>(LIMITS.PREVIEW_PAGE_SIZE);
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<SortSpec | null>(null);
  const profile = getProfile(dataset);
  const profileById = React.useMemo(
    () => new Map(profile.columns.map((col) => [col.columnId, col])),
    [profile],
  );

  // Typing stays responsive on big files: the filter runs at lower priority.
  const deferredQuery = React.useDeferredValue(query);
  const order = React.useMemo(
    () => viewRows(dataset, { query: deferredQuery, sort }),
    [dataset, deferredQuery, sort],
  );

  const totalPages = Math.max(1, Math.ceil(order.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const start = safePage * pageSize;
  const visible = order.slice(start, start + pageSize);
  const filtering = deferredQuery.trim() !== "";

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
              : sort
                ? "Ordenação só na visualização — o arquivo não é alterado."
                : ""}
          </p>
        </div>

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
                        {TYPE_LABELS[col.inferredType] ?? col.inferredType}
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
                    {filtering ? "Nenhuma linha corresponde à busca." : "Nenhum dado para exibir."}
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
                        return isBlank(value) ? (
                          <td key={col.id} className="px-3 py-3">
                            <span
                              className="inline-block rounded bg-warning/10 px-1.5 text-xs text-warning"
                              title="Célula vazia"
                            >
                              vazio
                            </span>
                          </td>
                        ) : (
                          <td key={col.id} className="max-w-[240px] truncate whitespace-nowrap px-3 py-3">
                            {formatCell(value ?? null)}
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
