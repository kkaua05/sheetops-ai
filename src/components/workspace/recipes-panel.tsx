"use client";

/**
 * Recipes UI: save a cleaning as a recipe, and replay saved recipes on the
 * active file. Works without any AI key.
 */

import * as React from "react";
import { BookmarkPlus, Play, ScrollText, Trash2 } from "lucide-react";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";
import { executePlan } from "@/lib/transformations/engine";
import { recipeCompatibility, recipeToPlan, type Recipe } from "@/lib/recipes/recipes";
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
} from "@/components/ui/primitives";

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
  onDelete,
}: {
  recipe: Recipe;
  dataset: Dataset;
  onApply: () => void;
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

export function RecipesPanel({ dataset }: { dataset: Dataset }) {
  const { recipes, deleteRecipe } = useRecipes();
  const { applyResult } = useWorkspace();
  const { toast } = useToast();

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
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ScrollText className="size-5 text-primary" aria-hidden="true" />
          Receitas salvas
        </CardTitle>
        <CardDescription>
          Reaplique uma limpeza em qualquer arquivo novo com um clique. As colunas são reconhecidas pelo nome e tudo
          fica salvo apenas neste navegador.
        </CardDescription>
      </CardHeader>
      <CardContent>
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
                onDelete={() => deleteRecipe(recipe.id)}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
