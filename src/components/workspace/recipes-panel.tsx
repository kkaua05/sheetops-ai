"use client";

/**
 * Recipes UI: save a cleaning as a recipe, and replay saved recipes on the
 * active file. Works without any AI key.
 */

import * as React from "react";
import { BookmarkPlus, Download, Play, ScrollText, Trash2, Upload } from "lucide-react";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";
import { executePlan } from "@/lib/transformations/engine";
import { recipeCompatibility, recipeToPlan, type Recipe } from "@/lib/recipes/recipes";
import {
  MAX_RECIPE_FILE_BYTES,
  parseRecipeFile,
  recipeFileName,
  serializeRecipeFile,
} from "@/lib/recipes/share";
import { triggerDownload } from "@/lib/spreadsheet/download";
import { formatNumber } from "@/lib/utils";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { useRecipes } from "@/components/workspace/use-recipes";
import { useToast } from "@/components/ui/toast";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Textarea,
} from "@/components/ui/primitives";
import { ErrorMessage } from "@/components/workspace/multi-dataset-ui";

/**
 * "Save as recipe" control: a button that opens an inline name field.
 * Used wherever a list of operations is on screen (AI plan, quality fixes).
 */
export function SaveRecipeButton({
  operations,
  defaultName = "",
  disabled = false,
}: {
  operations: Operation[];
  defaultName?: string;
  disabled?: boolean;
}) {
  const { saveRecipe } = useRecipes();
  const { toast } = useToast();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(defaultName);
  const [error, setError] = React.useState<string | null>(null);

  const save = () => {
    const result = saveRecipe(name, operations);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setOpen(false);
    setError(null);
    toast({
      variant: "success",
      title: "Receita salva.",
      description: `"${result.recipe.name}" pode ser reaplicada em qualquer arquivo na aba Limpeza com IA.`,
    });
  };

  if (!open) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="gap-2"
        disabled={disabled}
        onClick={() => {
          setName(defaultName);
          setOpen(true);
        }}
      >
        <BookmarkPlus className="size-4" aria-hidden="true" />
        Salvar como receita
      </Button>
    );
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <Input
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="Nome da receita (ex.: Limpeza mensal de clientes)"
        aria-label="Nome da receita"
        aria-invalid={error ? true : undefined}
        className="h-9 w-72 max-w-full"
        maxLength={80}
      />
      <Button type="submit" size="sm">
        Salvar
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
        Cancelar
      </Button>
      {error && (
        <span role="alert" className="w-full text-sm text-destructive">
          {error}
        </span>
      )}
    </form>
  );
}

function RecipeRow({
  recipe,
  dataset,
  onApply,
  onExport,
  onDelete,
}: {
  recipe: Recipe;
  dataset: Dataset;
  onApply: () => void;
  onExport: () => void;
  onDelete: () => void;
}) {
  const compatibility = recipeCompatibility(
    recipe,
    dataset.columns.map((column) => ({ id: column.id, name: column.name })),
  );
  const none = compatibility.applicable === 0;
  const partial = !none && compatibility.applicable < compatibility.total;

  return (
    <li className="rounded-xl border border-border/80 bg-muted/30 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{recipe.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {recipe.operations.length} {recipe.operations.length === 1 ? "operação" : "operações"} · criada em{" "}
            {new Date(recipe.createdAt).toLocaleDateString("pt-BR")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            className="gap-2"
            disabled={none}
            onClick={onApply}
            aria-label={`Aplicar receita ${recipe.name}`}
          >
            <Play className="size-4" aria-hidden="true" />
            Aplicar
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onExport}
            aria-label={`Exportar receita ${recipe.name}`}
          >
            <Download className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={onDelete}
            aria-label={`Excluir receita ${recipe.name}`}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
      {(none || partial) && (
        <p className="mt-2 text-xs text-warning">
          {none
            ? "Este arquivo não tem as colunas que a receita usa."
            : `${compatibility.applicable} de ${compatibility.total} operações se aplicam a este arquivo.`}{" "}
          {compatibility.problems.slice(0, 2).join(" ")}
        </p>
      )}
      {!none && !partial && (
        <Badge variant="success" className="mt-2">
          Compatível com este arquivo
        </Badge>
      )}
    </li>
  );
}

/** Opens the browser's file chooser without a second `<input type="file">` in the page. */
function chooseRecipeFile(onFile: (file: File) => void): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (file) onFile(file);
  });
  input.click();
}

function RecipeImport({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { importRecipes } = useRecipes();
  const { toast } = useToast();
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  const importText = (content: string) => {
    const parsed = parseRecipeFile(content);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    const result = importRecipes(parsed.recipes);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const parts = [
      `${result.added} nova(s)`,
      ...(result.replaced > 0 ? [`${result.replaced} substituída(s) (mesmo nome)`] : []),
      ...(parsed.skipped > 0 ? [`${parsed.skipped} ignorada(s) por serem inválidas`] : []),
    ];
    toast({ variant: "success", title: "Receitas importadas.", description: `${parts.join(" · ")}.` });
    onDone();
  };

  const importFile = async (file: File) => {
    if (file.size > MAX_RECIPE_FILE_BYTES) {
      setError("O arquivo é grande demais para ser uma receita.");
      return;
    }
    try {
      importText(await file.text());
    } catch {
      setError("Não foi possível ler o arquivo.");
    }
  };

  return (
    <div className="mb-4 space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4">
      <label className="flex flex-col gap-1.5 text-sm">
        <span className="font-medium">Cole o conteúdo de um arquivo de receita</span>
        <Textarea
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
          rows={4}
          spellCheck={false}
          className="font-mono text-xs"
        />
      </label>
      {error && <ErrorMessage message={error} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" disabled={text.trim().length === 0} onClick={() => importText(text)}>
          Importar texto colado
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="gap-2"
          onClick={() => chooseRecipeFile((file) => void importFile(file))}
        >
          <Upload className="size-4" aria-hidden="true" />
          Escolher arquivo...
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

export function RecipesPanel({ dataset }: { dataset: Dataset }) {
  const { recipes, deleteRecipe } = useRecipes();
  const { applyResult } = useWorkspace();
  const { toast } = useToast();
  const [importing, setImporting] = React.useState(false);

  const exportRecipes = (selected: Recipe[]) => {
    const blob = new Blob([serializeRecipeFile(selected)], { type: "application/json" });
    triggerDownload(URL.createObjectURL(blob), recipeFileName(selected));
    toast({
      variant: "success",
      title: selected.length === 1 ? "Receita exportada." : "Receitas exportadas.",
      description: "O arquivo tem só os passos da limpeza, nunca os dados da planilha.",
    });
  };

  const apply = (recipe: Recipe) => {
    const result = executePlan(dataset, recipeToPlan(recipe));
    applyResult(result);
    toast({
      variant: result.warnings.length > 0 ? "info" : "success",
      title: result.warnings.length > 0 ? `Receita "${recipe.name}" aplicada com avisos.` : `Receita "${recipe.name}" aplicada.`,
      description: `${formatNumber(result.cellsChanged)} célula(s) alterada(s) · ${formatNumber(result.originalRowCount)} → ${formatNumber(result.finalRowCount)} linhas`,
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div>
          <CardTitle className="flex items-center gap-2">
            <ScrollText className="size-5 text-primary" aria-hidden="true" />
            Receitas salvas
          </CardTitle>
          <CardDescription>
            Reaplique uma limpeza em qualquer arquivo novo com um clique. As colunas são reconhecidas pelo nome e tudo
            fica salvo apenas neste navegador. Para usar em outro computador ou passar a um colega, exporte e importe
            como arquivo.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={recipes.length === 0}
            onClick={() => exportRecipes(recipes)}
          >
            <Download className="size-4" aria-hidden="true" />
            Exportar todas
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-2"
            aria-expanded={importing}
            onClick={() => setImporting((open) => !open)}
          >
            <Upload className="size-4" aria-hidden="true" />
            Importar receitas
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {importing && <RecipeImport onDone={() => setImporting(false)} onCancel={() => setImporting(false)} />}
        {recipes.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nenhuma receita ainda. Gere um plano com a IA, ou use a aba Qualidade, e clique em &ldquo;Salvar como
            receita&rdquo;.
          </p>
        ) : (
          <ul className="space-y-2" aria-label="Receitas salvas">
            {recipes.map((recipe) => (
              <RecipeRow
                key={recipe.id}
                recipe={recipe}
                dataset={dataset}
                onApply={() => apply(recipe)}
                onExport={() => exportRecipes([recipe])}
                onDelete={() => deleteRecipe(recipe.id)}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
