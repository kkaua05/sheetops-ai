"use client";

/**
 * ImportProvider — the one place files enter the workspace.
 *
 * It owns the (single) hidden file input, the parsing state, the toasts and a
 * page-wide drop target, so "Importar", the keyboard shortcut, the command
 * palette, the empty-state dropzone and dropping a file anywhere on the page
 * all go through the same code path. Mount it inside WorkspaceProvider.
 */

import * as React from "react";
import { Upload } from "lucide-react";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useFileParser, type FileError, type ParseStatus } from "@/components/workspace/use-file-parser";
import { useToast } from "@/components/ui/toast";
import { LIMITS } from "@/config/limits";
import { SAMPLE_FILE_NAME, sampleCsvBuffer } from "@/lib/samples/sample-csv";

interface ImportContextValue {
  /** Open the system file picker. */
  openPicker: () => void;
  importFiles: (files: FileList | File[]) => Promise<void>;
  /** Import the built-in messy customer list. */
  loadSample: () => Promise<void>;
  status: ParseStatus;
  error: FileError | null;
  busy: boolean;
  /** A file is being dragged over the page. */
  dragging: boolean;
}

const ImportContext = React.createContext<ImportContextValue | null>(null);

const hasFiles = (event: DragEvent): boolean => Array.from(event.dataTransfer?.types ?? []).includes("Files");

export function ImportProvider({ children }: { children: React.ReactNode }) {
  const { addDataset } = useWorkspace();
  const { toast } = useToast();
  const { status, error, parseFile, reset } = useFileParser();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = React.useState(false);

  const importFiles = React.useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      // Several files can be dropped at once (needed for merge/compare).
      const accepted = list.slice(0, LIMITS.MAX_FILES_PER_OPERATION);
      if (list.length > accepted.length) {
        toast({
          variant: "info",
          title: `Apenas ${accepted.length} arquivos foram importados.`,
          description: `O limite é de ${LIMITS.MAX_FILES_PER_OPERATION} arquivos por vez.`,
        });
      }

      for (const file of accepted) {
        const dataset = await parseFile(file);
        if (!dataset) continue;
        addDataset(dataset);
        toast({
          variant: "success",
          title: "Arquivo importado com sucesso.",
          description: `${dataset.name} · ${dataset.rows.length.toLocaleString("pt-BR")} linhas`,
        });
      }
    },
    [parseFile, addDataset, toast],
  );

  const openPicker = React.useCallback(() => {
    reset();
    inputRef.current?.click();
  }, [reset]);

  const loadSample = React.useCallback(async () => {
    const buffer = sampleCsvBuffer();
    await importFiles([new File([buffer], SAMPLE_FILE_NAME, { type: "text/csv" })]);
  }, [importFiles]);

  // Surface import failures as a toast (the dropzone also shows them inline).
  React.useEffect(() => {
    if (error) {
      toast({
        variant: "error",
        title: "Não foi possível importar o arquivo.",
        description: error.code === "PARSING_ERROR" ? "Ocorreu um erro ao processar o arquivo." : error.message,
      });
    }
    // Only when a new error appears, not when `toast` changes identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  // Page-wide drop target. A counter handles the dragenter/dragleave pairs
  // that fire for every child element the pointer crosses.
  React.useEffect(() => {
    let depth = 0;
    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragging(true);
    };
    const onOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault(); // required for the drop to be accepted
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragging(false);
      if (event.dataTransfer?.files.length) void importFiles(event.dataTransfer.files);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [importFiles]);

  const value = React.useMemo<ImportContextValue>(
    () => ({
      openPicker,
      importFiles,
      loadSample,
      status,
      error,
      busy: status === "reading" || status === "parsing",
      dragging,
    }),
    [openPicker, importFiles, loadSample, status, error, dragging],
  );

  return (
    <ImportContext.Provider value={value}>
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.csv"
        multiple
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          if (event.target.files) void importFiles(event.target.files);
          event.target.value = "";
        }}
      />
      {children}
      {dragging && (
        <div
          className="pointer-events-none fixed inset-0 z-[60] flex items-center justify-center bg-background/80 backdrop-blur-sm"
          aria-hidden="true"
        >
          <div className="flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-primary bg-card px-12 py-10 shadow-xl">
            <Upload className="size-8 text-primary" />
            <p className="text-lg font-semibold">Solte para importar</p>
            <p className="text-sm text-muted-foreground">XLSX ou CSV · até {LIMITS.MAX_FILE_SIZE_MB} MB</p>
          </div>
        </div>
      )}
    </ImportContext.Provider>
  );
}

export function useImport(): ImportContextValue {
  const ctx = React.useContext(ImportContext);
  if (!ctx) throw new Error("useImport must be used within an ImportProvider");
  return ctx;
}
