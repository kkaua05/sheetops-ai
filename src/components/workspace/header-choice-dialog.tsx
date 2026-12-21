"use client";

/**
 * Asks whether a file's first row is really a header.
 *
 * Shown by `ImportProvider` when the first row of an imported file looks like a
 * record (an e-mail, a CPF, a phone, a row of dates/amounts) instead of column
 * names. Column names are what the AI planner is told about, so a wrong guess
 * is also a privacy matter. Closing the dialog (Escape, click outside) keeps
 * the file as it was parsed, i.e. "first row is the header".
 */

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Table2 } from "lucide-react";
import { Button } from "@/components/ui/primitives";

export interface HeaderQuestion {
  fileName: string;
  /** Cells of the first row that look like data. */
  examples: string[];
}

const MAX_EXAMPLES = 3;
const MAX_EXAMPLE_LENGTH = 40;

const shorten = (text: string): string =>
  text.length > MAX_EXAMPLE_LENGTH ? `${text.slice(0, MAX_EXAMPLE_LENGTH - 1)}…` : text;

export function HeaderChoiceDialog({
  question,
  onAnswer,
}: {
  question: HeaderQuestion | null;
  /** `true` = treat the first row as data. */
  onAnswer: (useFirstRowAsData: boolean) => void;
}) {
  const examples = question?.examples.slice(0, MAX_EXAMPLES).map(shorten) ?? [];

  return (
    <Dialog.Root open={question !== null} onOpenChange={(open) => !open && onAnswer(false)}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-background/80 backdrop-blur-sm" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-[70] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-6 shadow-xl focus:outline-none"
        >
          <div className="flex items-start gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10">
              <Table2 className="size-5 text-primary" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <Dialog.Title className="text-base font-semibold">A primeira linha parece ser um dado</Dialog.Title>
              <Dialog.Description className="mt-1.5 text-sm text-muted-foreground">
                Em <strong className="break-all font-medium text-foreground">{question?.fileName}</strong>, a primeira
                linha tem valores como{" "}
                {examples.map((example, index) => (
                  <React.Fragment key={index}>
                    {index > 0 && ", "}
                    <span className="break-all font-mono text-xs text-foreground">“{example}”</span>
                  </React.Fragment>
                ))}
                , que parecem registros, não nomes de coluna.
              </Dialog.Description>
              <p className="mt-2 text-sm text-muted-foreground">
                Tratada como dado, ela entra na tabela e as colunas se chamam “Coluna 1”, “Coluna 2”… Os nomes de coluna
                também são o que a IA recebe, por isso essa escolha protege a privacidade dos seus dados.
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => onAnswer(false)}>
              Manter como cabeçalho
            </Button>
            <Button onClick={() => onAnswer(true)} autoFocus>
              Tratar como dado
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
