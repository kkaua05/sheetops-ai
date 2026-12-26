import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { RecipesPanel, SaveRecipeButton } from "./recipes-panel";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { RECIPES_STORAGE_KEY, parseRecipes } from "@/lib/recipes/recipes";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";
import type { Operation } from "@/types/operations";
import { triggerDownload } from "@/lib/spreadsheet/download";
import { RECIPE_FILE_KIND, parseRecipeFile } from "@/lib/recipes/share";

vi.mock("@/lib/spreadsheet/download", () => ({ triggerDownload: vi.fn() }));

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

describe("Sharing recipes as a file", () => {
  const readBlob = (blob: Blob) =>
    new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });

  const sharedFile = (recipes: unknown) => JSON.stringify({ kind: RECIPE_FILE_KIND, version: 1, recipes });
  const trimOp = { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_1", columnName: "Nome" }] };

  async function saveOne() {
    fireEvent.click(await screen.findByRole("button", { name: "Salvar como receita" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await screen.findByRole("list", { name: "Receitas salvas" });
  }

  const openImport = () => fireEvent.click(screen.getByRole("button", { name: "Importar receitas" }));
  const pasteAndImport = (text: string) => {
    fireEvent.change(screen.getByLabelText("Cole o conteúdo de um arquivo de receita"), { target: { value: text } });
    fireEvent.click(screen.getByRole("button", { name: "Importar texto colado" }));
  };

  it("exports one recipe as a file that holds only its steps", async () => {
    let captured: Blob | null = null;
    URL.createObjectURL = vi.fn((blob: Blob) => {
      captured = blob;
      return "blob:recipe";
    });
    renderHarness();
    await saveOne();

    fireEvent.click(screen.getByRole("button", { name: "Exportar receita Limpeza mensal" }));

    expect(triggerDownload).toHaveBeenCalledWith("blob:recipe", "receita-limpeza-mensal.json");
    const text = await readBlob(captured as unknown as Blob);
    const parsed = parseRecipeFile(text);
    expect(parsed.ok && parsed.recipes[0].operations).toEqual(trimAndUpper);
    expect(text).not.toMatch(/"id"|createdAt|rcp_/);
  });

  it("disables 'Exportar todas' until there is something to export", async () => {
    renderHarness();
    expect(await screen.findByRole("button", { name: "Exportar todas" })).toBeDisabled();
    await saveOne();
    expect(screen.getByRole("button", { name: "Exportar todas" })).toBeEnabled();
  });

  it("imports pasted text, saves it and reports what happened", async () => {
    renderHarness();
    await screen.findByText(/Nenhuma receita ainda/);
    openImport();
    pasteAndImport(
      sharedFile([
        { name: "Do colega", operations: [trimOp] },
        { name: "Quebrada", operations: [{ type: "RUN_SCRIPT" }] },
      ]),
    );

    expect(await screen.findByText("1 nova(s) · 1 ignorada(s) por serem inválidas.")).toBeInTheDocument();
    const list = await screen.findByRole("list", { name: "Receitas salvas" });
    expect(within(list).getByText("Do colega")).toBeInTheDocument();
    expect(parseRecipes(window.localStorage.getItem(RECIPES_STORAGE_KEY)).map((r) => r.name)).toEqual(["Do colega"]);
    // The import box closes once it worked.
    expect(screen.queryByLabelText("Cole o conteúdo de um arquivo de receita")).not.toBeInTheDocument();
  });

  it("replaces a saved recipe that has the same name", async () => {
    renderHarness();
    await saveOne();
    openImport();
    pasteAndImport(sharedFile([{ name: "limpeza mensal", operations: [trimOp] }]));

    expect(await screen.findByText("0 nova(s) · 1 substituída(s) (mesmo nome).")).toBeInTheDocument();
    const stored = parseRecipes(window.localStorage.getItem(RECIPES_STORAGE_KEY));
    expect(stored).toHaveLength(1);
    expect(stored[0].operations).toEqual([trimOp]);
  });

  it("explains an unusable text and keeps the box open", async () => {
    renderHarness();
    await screen.findByText(/Nenhuma receita ainda/);
    openImport();
    expect(screen.getByRole("button", { name: "Importar texto colado" })).toBeDisabled();
    pasteAndImport("isto não é uma receita");

    expect(screen.getByRole("alert")).toHaveTextContent("Este arquivo não é uma receita do SheetOps.");
    expect(window.localStorage.getItem(RECIPES_STORAGE_KEY)).toBeNull();
  });

  it("imports from the file chooser without adding a file input to the page", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    // The input the panel creates on the fly: the element `click()` was called on.
    const chooser = () =>
      (click.mock.contexts as HTMLInputElement[]).find((input) => input.type === "file") ?? null;
    renderHarness();
    await screen.findByText(/Nenhuma receita ainda/);
    openImport();
    fireEvent.click(screen.getByRole("button", { name: "Escolher arquivo..." }));

    expect(chooser()).not.toBeNull();
    expect(document.querySelectorAll('input[type="file"]')).toHaveLength(0);
    const content = sharedFile([{ name: "Por arquivo", operations: [trimOp] }]);
    const picked = chooser() as HTMLInputElement;
    Object.defineProperty(picked, "files", {
      value: [{ size: content.length, text: async () => content }],
    });
    await act(async () => {
      picked.dispatchEvent(new Event("change"));
    });

    expect(await screen.findByText("1 nova(s).")).toBeInTheDocument();
    expect(parseRecipes(window.localStorage.getItem(RECIPES_STORAGE_KEY)).map((r) => r.name)).toEqual(["Por arquivo"]);
  });

  it("refuses a huge file before reading it", async () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => undefined);
    // The input the panel creates on the fly: the element `click()` was called on.
    const chooser = () =>
      (click.mock.contexts as HTMLInputElement[]).find((input) => input.type === "file") ?? null;
    renderHarness();
    await screen.findByText(/Nenhuma receita ainda/);
    openImport();
    fireEvent.click(screen.getByRole("button", { name: "Escolher arquivo..." }));
    const text = vi.fn(async () => "");
    const picked = chooser() as HTMLInputElement;
    Object.defineProperty(picked, "files", { value: [{ size: 50 * 1024 * 1024, text }] });
    await act(async () => {
      picked.dispatchEvent(new Event("change"));
    });

    expect(await screen.findByRole("alert")).toHaveTextContent("grande demais");
    expect(text).not.toHaveBeenCalled();
  });
});

