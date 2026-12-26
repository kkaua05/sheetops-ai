"use client";

/**
 * FileUpload — the empty-state dropzone.
 *
 * Purely presentational: the file input, parsing, toasts and the page-wide
 * drop target live in `ImportProvider` (see `import-context.tsx`), so this card
 * only asks it to open the picker or load the sample.
 */

import * as React from "react";
import { useImport } from "@/components/workspace/import-context";
import { HeaderOption } from "@/components/workspace/header-option";
import type { FileError } from "@/components/workspace/use-file-parser";
import { Button, Card, Spinner } from "@/components/ui/primitives";
import { AlertCircle, FileSpreadsheet, Sparkles, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { LIMITS } from "@/config/limits";

const ERROR_MESSAGES: Record<FileError["code"], string> = {
  UNSUPPORTED_FILE: "Formato não suportado. Use .xlsx ou .csv.",
  FILE_TOO_LARGE: `O arquivo excede o limite de ${LIMITS.MAX_FILE_SIZE_MB} MB.`,
  TOO_MANY_ROWS: `O arquivo excede o limite de ${LIMITS.MAX_ROWS.toLocaleString("pt-BR")} linhas.`,
  TOO_MANY_COLUMNS: `O arquivo excede o limite de ${LIMITS.MAX_COLUMNS} colunas.`,
  INVALID_CSV: "Não foi possível ler o arquivo CSV.",
  INVALID_XLSX: "Não foi possível ler o arquivo XLSX.",
  EMPTY_FILE: "O arquivo está vazio.",
  NO_HEADER: "Não foi possível detectar o cabeçalho do arquivo.",
  FILE_TOO_COMPLEX: "O navegador não conseguiu processar este arquivo. Tente um arquivo menor.",
  PARSING_ERROR: "Ocorreu um erro ao processar o arquivo.",
};

/**
 * Typed errors already carry a specific pt-BR message (line of a bad quote,
 * which limit was hit, ...). Only unexpected failures fall back to the
 * generic text, since their raw message may be technical or in English.
 */
function messageFor(error: FileError): string {
  return error.code === "PARSING_ERROR" ? ERROR_MESSAGES.PARSING_ERROR : error.message;
}

const STATUS_LABELS: Record<string, string> = {
  reading: "Lendo arquivo...",
  parsing: "Analisando estrutura...",
};

export function FileUpload() {
  const { openPicker, loadSample, status, error, busy, dragging } = useImport();

  return (
    <Card className="w-full max-w-2xl">
      {/*
        The zone is only a big click target (a convenience for the mouse): the
        keyboard and screen reader control is the real button inside it, so
        no interactive element is nested in another.
      */}
      <div
        onClick={openPicker}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center gap-4 rounded-lg border border-dashed p-10 text-center transition-colors sm:p-14",
          dragging
            ? "border-primary bg-accent"
            : "border-border hover:border-border-hover hover:bg-accent/50",
        )}
      >
        {busy ? (
          <>
            <Spinner className="size-8 text-primary" />
            <p className="text-sm text-muted-foreground">
              {STATUS_LABELS[status] ?? "Processando..."}
            </p>
          </>
        ) : (
          <>
            <div
              className={cn(
                "flex size-14 items-center justify-center rounded-xl bg-primary/10 transition-transform duration-300",
                dragging && "scale-110",
              )}
            >
              <Upload className="size-6 text-primary" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-semibold">Arraste sua planilha aqui</p>
              <p className="mt-1 text-sm text-muted-foreground">
                XLSX ou CSV · até {LIMITS.MAX_FILE_SIZE_MB} MB · tudo é processado no seu navegador
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-2"
              onClick={(event) => {
                event.stopPropagation();
                openPicker();
              }}
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              Selecionar arquivo
            </Button>
          </>
        )}
      </div>

      {!busy && (
        <div className="flex flex-col items-center gap-2 px-4 py-4 text-sm text-muted-foreground">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
            <span>Quer só experimentar?</span>
            <button
              type="button"
              onClick={() => void loadSample()}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              Usar planilha de exemplo
            </button>
          </div>
          <HeaderOption />
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{messageFor(error)}</span>
        </div>
      )}
    </Card>
  );
}
