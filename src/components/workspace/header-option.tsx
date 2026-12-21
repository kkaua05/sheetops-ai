"use client";

/**
 * "Primeira linha é cabeçalho": the import option for files that start straight
 * with records. It is read by `ImportProvider`, so it applies to every way of
 * importing (picker, drop, palette, shortcut). It stays as the user left it.
 */

import * as React from "react";
import { useImport } from "@/components/workspace/import-context";
import { cn } from "@/lib/cn";

export function HeaderOption({ className }: { className?: string }) {
  const { firstRowIsHeader, setFirstRowIsHeader, busy } = useImport();
  const id = React.useId();

  return (
    <label
      htmlFor={id}
      title="Desmarque se o arquivo começa direto pelos dados, sem uma linha com os nomes das colunas."
      className={cn(
        "inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground hover:text-foreground",
        busy && "cursor-not-allowed opacity-60",
        className,
      )}
    >
      <input
        id={id}
        type="checkbox"
        checked={firstRowIsHeader}
        disabled={busy}
        onChange={(event) => setFirstRowIsHeader(event.target.checked)}
        className="size-4 cursor-[inherit] accent-primary"
      />
      Primeira linha é cabeçalho
    </label>
  );
}
