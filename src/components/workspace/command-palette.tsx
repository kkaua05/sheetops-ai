"use client";

/**
 * CommandPalette — type to find and run anything (Ctrl/Cmd+K).
 *
 * The commands are supplied by the workspace shell, so this component knows
 * nothing about modules, files or export: it only filters, navigates and runs.
 * Search ignores case and accents and requires every typed word to match.
 */

import * as React from "react";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { foldText } from "@/lib/table/view-rows";

export interface Command {
  id: string;
  label: string;
  group: string;
  icon?: React.ComponentType<{ className?: string }>;
  /** Extra words that should find this command. */
  keywords?: string;
  /** Shortcut shown on the right, e.g. "Ctrl Z". */
  shortcut?: string;
  run: () => void;
}

export function filterCommands(commands: Command[], query: string): Command[] {
  const terms = foldText(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return commands;
  return commands.filter((command) => {
    const haystack = foldText(`${command.label} ${command.group} ${command.keywords ?? ""}`);
    return terms.every((term) => haystack.includes(term));
  });
}

export function CommandPalette({
  open,
  onClose,
  commands,
}: {
  open: boolean;
  onClose: () => void;
  commands: Command[];
}) {
  if (!open) return null;
  // Mounted only while open, so the query and selection reset on every opening.
  return <PaletteDialog onClose={onClose} commands={commands} />;
}

function PaletteDialog({ onClose, commands }: { onClose: () => void; commands: Command[] }) {
  const [query, setQuery] = React.useState("");
  const [selected, setSelected] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const listId = React.useId();

  const results = React.useMemo(() => filterCommands(commands, query), [commands, query]);
  const active = Math.min(selected, Math.max(0, results.length - 1));

  // Return focus to where the user was when the palette closes.
  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  React.useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const run = (command: Command | undefined) => {
    if (!command) return;
    onClose();
    // After closing, so focus returns first and the command can move it elsewhere.
    setTimeout(command.run, 0);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setSelected(results.length ? (active + 1) % results.length : 0);
        break;
      case "ArrowUp":
        event.preventDefault();
        setSelected(results.length ? (active - 1 + results.length) % results.length : 0);
        break;
      case "Home":
        event.preventDefault();
        setSelected(0);
        break;
      case "End":
        event.preventDefault();
        setSelected(Math.max(0, results.length - 1));
        break;
      case "Enter":
        event.preventDefault();
        run(results[active]);
        break;
      case "Escape":
        event.preventDefault();
        onClose();
        break;
      case "Tab":
        event.preventDefault(); // keep focus inside the dialog
        break;
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center bg-background/70 px-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Paleta de comandos"
        onKeyDown={onKeyDown}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelected(0);
            }}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={results[active] ? `${listId}-${active}` : undefined}
            aria-label="Buscar comando"
            placeholder="O que você quer fazer?"
            autoComplete="off"
            spellCheck={false}
            // Inline: the global unlayered `:focus-visible` rule beats utility classes.
            // The dialog is the focus context here and the caret stays visible.
            style={{ outline: "none" }}
            className="h-12 w-full bg-transparent text-sm placeholder:text-muted-foreground"
          />
          <kbd className="hidden shrink-0 rounded border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground sm:block">
            Esc
          </kbd>
        </div>

        <ul ref={listRef} id={listId} role="listbox" aria-label="Comandos" className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-8 text-center text-sm text-muted-foreground" role="presentation">
              Nenhum comando encontrado.
            </li>
          )}
          {results.map((command, index) => {
            const showGroup = results[index - 1]?.group !== command.group;
            const Icon = command.icon;
            return (
              <React.Fragment key={command.id}>
                {showGroup && (
                  <li
                    role="presentation"
                    className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-subtle first:pt-1"
                  >
                    {command.group}
                  </li>
                )}
                <li
                  id={`${listId}-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={index === active}
                  onMouseMove={() => setSelected(index)}
                  onClick={() => run(command)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-md px-3 py-2 text-sm",
                    index === active ? "bg-primary/10 text-foreground" : "text-muted-foreground",
                  )}
                >
                  {Icon && <Icon className={cn("size-4 shrink-0", index === active && "text-primary")} />}
                  <span className="flex-1 truncate text-foreground">{command.label}</span>
                  {command.shortcut && (
                    <kbd className="shrink-0 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
                      {command.shortcut}
                    </kbd>
                  )}
                </li>
              </React.Fragment>
            );
          })}
        </ul>

        <div className="flex items-center gap-4 border-t border-border px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ navegar</span>
          <span className="flex items-center gap-1">
            <CornerDownLeft className="size-3" aria-hidden="true" /> executar
          </span>
          <span className="ml-auto hidden sm:inline">Ctrl K abre e fecha</span>
        </div>
      </div>
    </div>
  );
}
