"use client";

/**
 * NextStepBanner — tells a user who just imported a file what to do next.
 *
 * It reuses the cached quality diagnosis (same numbers as the Quality tab, no
 * extra scan), so the promise on the banner is exactly what one click does.
 */

import * as React from "react";
import { ArrowRight, CheckCircle2, Sparkles } from "lucide-react";
import type { Dataset } from "@/types/dataset";
import { getDiagnosis } from "@/lib/quality/analysis";
import { Button } from "@/components/ui/primitives";
import { formatNumber } from "@/lib/utils";

export function NextStepBanner({ dataset, onOpenQuality }: { dataset: Dataset; onOpenQuality: () => void }) {
  const { fixes, attention } = getDiagnosis(dataset);
  const safe = fixes.filter((fix) => !fix.destructive);
  const cells = safe.reduce((sum, fix) => sum + fix.count, 0);

  if (safe.length === 0 && attention.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
        <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          <span className="font-medium">Nenhum problema encontrado.</span>{" "}
          <span className="text-muted-foreground">Sua planilha está pronta para exportar.</span>
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3">
      <div className="flex items-start gap-3 text-sm">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        <p>
          {safe.length > 0 ? (
            <>
              <span className="font-medium">
                {safe.length} correç{safe.length === 1 ? "ão automática" : "ões automáticas"} disponíve
                {safe.length === 1 ? "l" : "is"}
              </span>{" "}
              <span className="text-muted-foreground">
                (cerca de {formatNumber(cells)} células). Aplique todas com um clique.
              </span>
            </>
          ) : (
            <>
              <span className="font-medium">
                {attention.length} ponto{attention.length === 1 ? "" : "s"} para revisar.
              </span>{" "}
              <span className="text-muted-foreground">Veja o que precisa de uma decisão sua.</span>
            </>
          )}
        </p>
      </div>
      <Button type="button" size="sm" onClick={onOpenQuality} className="gap-2">
        Ver correções
        <ArrowRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  );
}
