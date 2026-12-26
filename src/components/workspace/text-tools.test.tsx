import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TextTools } from "./text-tools";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";
import { applyOperation } from "@/lib/transformations/engine";

// Passes through to the real engine, but lets a test count how often the live
// preview runs an operation over the whole file.
vi.mock("@/lib/transformations/engine", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/transformations/engine")>();
  return { ...actual, applyOperation: vi.fn(actual.applyOperation) };
});

const base = makeDataset(
  [
    { id: "c_nome", name: "Nome" },
    { id: "c_uf", name: "UF" },
  ],
  [
    { c_nome: "João", c_uf: "SP" },
    { c_nome: "Ação", c_uf: "sp" },
    { c_nome: "Lúcia", c_uf: null },
  ],
  { id: "ds_a", name: "a.csv" },
);

function Harness() {
  const { addDataset, activeDatasetId, datasets, undo } = useWorkspace();
  const [ticks, setTicks] = React.useState(0);
  React.useEffect(() => {
    addDataset(base);
  }, [addDataset]);
  const active = activeDatasetId ? datasets[activeDatasetId] : undefined;
  if (!active) return null;
  return (
    <>
      <TextTools dataset={active} />
      <output aria-label="valores">{active.rows.map((r) => `${r.c_nome}/${r.c_uf ?? "∅"}`).join(" ")}</output>
      <button onClick={undo}>desfazer</button>
      <button onClick={() => setTicks((n) => n + 1)}>re-render {ticks}</button>
    </>
  );
}

const setup = () =>
  render(
    <ToastProvider>
      <WorkspaceProvider>
        <Harness />
      </WorkspaceProvider>
    </ToastProvider>,
  );

const values = () => screen.getByLabelText("valores").textContent;
const pickColumn = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const apply = () => screen.getByRole("button", { name: /^Aplicar/ });

describe("TextTools", () => {
  it("asks for a column first and keeps Aplicar disabled", () => {
    setup();
    expect(screen.getByText("Marque ao menos uma coluna.")).toBeInTheDocument();
    expect(apply()).toBeDisabled();
  });

  it("shows how many cells will change, applies, and can be undone", async () => {
    setup();
    pickColumn("UF");
    fireEvent.change(screen.getByLabelText("Localizar"), { target: { value: "sp" } });
    fireEvent.change(screen.getByLabelText("Substituir por"), { target: { value: "São Paulo" } });
    // Case-insensitive by default: both "SP" and "sp".
    expect(await screen.findByText("2 célula(s) serão alteradas.")).toBeInTheDocument();
    expect(apply()).toHaveTextContent("Aplicar em 2 célula(s)");

    fireEvent.click(apply());
    expect(values()).toBe("João/São Paulo Ação/São Paulo Lúcia/∅");
    expect(await screen.findByText("Nada a alterar com esses critérios.")).toBeInTheDocument();
    expect(apply()).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "desfazer" }));
    expect(values()).toBe("João/SP Ação/sp Lúcia/∅");
  });

  it("respects the case and whole-cell options in the count", async () => {
    setup();
    pickColumn("UF");
    fireEvent.change(screen.getByLabelText("Localizar"), { target: { value: "SP" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /Diferenciar maiúsculas/ }));
    expect(await screen.findByText("1 célula(s) serão alteradas.")).toBeInTheDocument();
  });

  it("removes accents from the selected columns only", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Remover acentos/ }));
    pickColumn("Nome");
    expect(await screen.findByText("3 célula(s) serão alteradas.")).toBeInTheDocument();
    fireEvent.click(apply());
    expect(values()).toBe("Joao/SP Acao/sp Lucia/∅");
  });

  it("fills only the empty cells", async () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Preencher vazios/ }));
    pickColumn("UF");
    expect(screen.getByText("Informe o valor de preenchimento.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Valor para as células vazias"), { target: { value: "N/D" } });
    expect(await screen.findByText("1 célula(s) serão alteradas.")).toBeInTheDocument();
    fireEvent.click(apply());
    expect(values()).toBe("João/SP Ação/sp Lúcia/N/D");
  });

  it("does not recount over the whole file when it re-renders for an unrelated reason", async () => {
    setup();
    pickColumn("UF");
    fireEvent.change(screen.getByLabelText("Localizar"), { target: { value: "sp" } });
    expect(await screen.findByText("2 célula(s) serão alteradas.")).toBeInTheDocument();

    const mocked = vi.mocked(applyOperation);
    const before = mocked.mock.calls.length;
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByRole("button", { name: /^re-render/ }));
    await screen.findByRole("button", { name: "re-render 5" });
    expect(mocked.mock.calls.length).toBe(before);
  });

  it("marks all columns and clears the choice", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Marcar todas" }));
    expect(screen.getByRole("checkbox", { name: "Nome" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "UF" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Limpar" }));
    expect(screen.getByRole("checkbox", { name: "Nome" })).not.toBeChecked();
  });
});
