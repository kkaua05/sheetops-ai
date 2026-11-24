import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { RecipesPanel, SaveRecipeButton } from "./recipes-panel";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { RECIPES_STORAGE_KEY, parseRecipes } from "@/lib/recipes/recipes";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";

const trimAndUpper: Operation[] = [
  { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] },
  { type: "NORMALIZE_CASE", mode: "UPPER", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] },
];

/** A different export of the "same" sheet: other column order and ids. */
const nextMonth = (): Dataset =>
  makeDataset(
    [{ id: "col_cidade_0", name: "Cidade" }, { id: "col_nome_1", name: "Nome" }],
    [{ col_cidade_0: "SP", col_nome_1: "  ana " }],
  );

function Harness({ initial }: { initial: Dataset }) {
  const workspace = useWorkspace();
  const { addDataset } = workspace;
  React.useEffect(() => {
    addDataset(initial);
  }, [addDataset, initial]);
  const dataset = workspace.activeDatasetId ? workspace.datasets[workspace.activeDatasetId] : null;
  if (!dataset) return null;
  return (
    <>
      <output data-testid="nome">{String(dataset.rows[0].col_nome_1 ?? "")}</output>
      <SaveRecipeButton operations={trimAndUpper} defaultName="Limpeza mensal" />
      <RecipesPanel dataset={dataset} />
    </>
  );
}

function renderHarness(initial = nextMonth()) {
  return render(
    <ToastProvider>
      <WorkspaceProvider>
        <Harness initial={initial} />
      </WorkspaceProvider>
    </ToastProvider>,
  );
}

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("Recipes UI", () => {
  it("starts empty with guidance", async () => {
    renderHarness();
    expect(await screen.findByText(/Nenhuma receita ainda/)).toBeInTheDocument();
  });

  it("saves a recipe, persists it, and lists it", async () => {
    renderHarness();
    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));

    const name = screen.getByLabelText("Nome da receita") as HTMLInputElement;
    expect(name.value).toBe("Limpeza mensal");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    const list = await screen.findByRole("list", { name: "Receitas salvas" });
    expect(within(list).getByText("Limpeza mensal")).toBeInTheDocument();
    expect(within(list).getByText(/2 operações/)).toBeInTheDocument();

    const stored = parseRecipes(window.localStorage.getItem(RECIPES_STORAGE_KEY));
    expect(stored).toHaveLength(1);
    expect(stored[0].operations).toEqual(trimAndUpper);
  });

  it("validates the name before saving", async () => {
    renderHarness();
    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));
    fireEvent.change(screen.getByLabelText("Nome da receita"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("alert")).toHaveTextContent("Dê um nome");
    expect(window.localStorage.getItem(RECIPES_STORAGE_KEY)).toBeNull();
  });

  it("applies a saved recipe to a file with different column ids", async () => {
    renderHarness();
    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(await screen.findByText("Compatível com este arquivo")).toBeInTheDocument();
    expect(screen.getByTestId("nome")).toHaveTextContent("ana");

    fireEvent.click(screen.getByRole("button", { name: "Aplicar receita Limpeza mensal" }));
    expect(screen.getByTestId("nome")).toHaveTextContent("ANA");
  });

  it("warns, and blocks applying, when the file lacks the recipe's columns", async () => {
    window.localStorage.setItem(
      RECIPES_STORAGE_KEY,
      JSON.stringify([
        {
          id: "r1",
          name: "Outra planilha",
          createdAt: "2026-01-01T00:00:00.000Z",
          operations: [{ type: "TRIM_WHITESPACE", columns: [{ columnId: "col_produto_0", columnName: "Produto" }] }],
        },
      ]),
    );
    renderHarness();

    expect(await screen.findByText(/não tem as colunas/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aplicar receita Outra planilha" })).toBeDisabled();
  });

  it("deletes a recipe", async () => {
    renderHarness();
    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByRole("list", { name: "Receitas salvas" });

    fireEvent.click(screen.getByRole("button", { name: "Excluir receita Limpeza mensal" }));

    expect(await screen.findByText(/Nenhuma receita ainda/)).toBeInTheDocument();
    expect(parseRecipes(window.localStorage.getItem(RECIPES_STORAGE_KEY))).toEqual([]);
  });

  it("tells the user when the browser refuses to store the recipe", async () => {
    renderHarness();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });

    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("alert")).toHaveTextContent("armazenamento do navegador");
  });

  it("ignores corrupted storage instead of crashing", async () => {
    window.localStorage.setItem(RECIPES_STORAGE_KEY, "{definitely not json");
    renderHarness();
    expect(await screen.findByText(/Nenhuma receita ainda/)).toBeInTheDocument();
  });
});
