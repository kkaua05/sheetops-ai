import * as React from "react";
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QualityPanel } from "./quality-panel";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";

const columns = [
  { id: "nome", name: "Nome" },
  { id: "email", name: "Email" },
  { id: "tel", name: "Telefone" },
];

const messy = (): Dataset =>
  makeDataset(columns, [
    { nome: "  ANA LIMA ", email: "ana@exemplo.com", tel: "11988887777" },
    { nome: "Bia Souza", email: "bia@exemplo", tel: "(21) 3333-4444" },
    { nome: "Caio Dias", email: "caio@exemplo.com", tel: "11977776666" },
    { nome: "Caio Dias", email: "caio@exemplo.com", tel: "11977776666" },
  ]);

/** Feeds the panel from workspace state, like the real page does. */
function Harness({ initial }: { initial: Dataset }) {
  const workspace = useWorkspace();
  const { addDataset } = workspace;
  React.useEffect(() => {
    addDataset(initial);
  }, [addDataset, initial]);
  const dataset = workspace.activeDatasetId ? workspace.datasets[workspace.activeDatasetId] : null;
  return dataset ? (
    <>
      <output data-testid="rows">{dataset.rows.length}</output>
      <output data-testid="first-name">{String(dataset.rows[0].nome)}</output>
      <QualityPanel dataset={dataset} />
    </>
  ) : null;
}

function renderPanel(initial = messy()) {
  return render(
    <ToastProvider>
      <WorkspaceProvider>
        <Harness initial={initial} />
      </WorkspaceProvider>
    </ToastProvider>,
  );
}

describe("QualityPanel", () => {
  it("lists safe fixes and destructive fixes separately", async () => {
    renderPanel();

    const safe = await screen.findByRole("list", { name: "Correções seguras" });
    expect(within(safe).getByText("Remover espaços no início e no fim")).toBeInTheDocument();
    expect(within(safe).getByText("Padronizar telefones como (DD) 99999-9999")).toBeInTheDocument();

    const destructive = screen.getByRole("list", { name: "Correções que removem dados" });
    expect(within(destructive).getByText("Limpar e-mails inválidos")).toBeInTheDocument();
    expect(within(destructive).getByText("Remover linhas duplicadas")).toBeInTheDocument();
    expect(within(destructive).getAllByText("Remove ou apaga dados").length).toBeGreaterThan(0);
  });

  it("fixes everything that is safe in one click, without touching rows", async () => {
    renderPanel();
    await screen.findByRole("list", { name: "Correções seguras" });

    fireEvent.click(screen.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }));

    expect(await screen.findByText("Nenhuma correção de formatação pendente.")).toBeInTheDocument();
    expect(screen.getByTestId("rows")).toHaveTextContent("4");
    expect(screen.getByTestId("first-name")).toHaveTextContent("Ana Lima");
    // Destructive fixes were not run.
    expect(screen.getByText("Remover linhas duplicadas")).toBeInTheDocument();
  });

  it("applies a single fix", async () => {
    renderPanel();
    await screen.findByRole("list", { name: "Correções seguras" });

    fireEvent.click(screen.getByRole("button", { name: "Corrigir: Remover espaços no início e no fim" }));

    expect(screen.queryByRole("button", { name: "Corrigir: Remover espaços no início e no fim" })).not.toBeInTheDocument();
    expect(screen.getByTestId("first-name")).toHaveTextContent("ANA LIMA");
  });

  it("asks for confirmation before a destructive fix, and lets the user back out", async () => {
    renderPanel();
    await screen.findByRole("list", { name: "Correções que removem dados" });

    fireEvent.click(screen.getByRole("button", { name: "Aplicar: Remover linhas duplicadas" }));
    expect(screen.getByTestId("rows")).toHaveTextContent("4"); // nothing happened yet

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByTestId("rows")).toHaveTextContent("4");

    fireEvent.click(screen.getByRole("button", { name: "Aplicar: Remover linhas duplicadas" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(screen.getByTestId("rows")).toHaveTextContent("3");
  });

  it("can undo what it applied", async () => {
    renderPanel();
    await screen.findByRole("list", { name: "Correções seguras" });

    fireEvent.click(screen.getByRole("button", { name: /Corrigir tudo \(seguro\)/ }));
    expect(screen.getByTestId("first-name")).toHaveTextContent("Ana Lima");

    fireEvent.click(screen.getByRole("button", { name: /Desfazer/ }));
    expect(screen.getByTestId("first-name")).toHaveTextContent("ANA LIMA");
  });

  it("shows a profile of every column", async () => {
    renderPanel();
    const table = await screen.findByRole("table");
    expect(within(table).getByText("Nome")).toBeInTheDocument();
    expect(within(table).getAllByRole("progressbar")).toHaveLength(3);
  });

  it("congratulates a clean sheet instead of listing nothing", async () => {
    const clean = makeDataset(columns, [
      { nome: "Ana Lima", email: "ana@exemplo.com", tel: "(11) 98888-7777" },
      { nome: "Bia Souza", email: "bia@exemplo.com", tel: "(21) 3333-4444" },
      { nome: "Caio Dias", email: "caio@exemplo.com", tel: "(11) 97777-6666" },
    ]);
    renderPanel(clean);

    expect(await screen.findByText("Nenhuma correção de formatação pendente.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Corrigir tudo \(seguro\)/ })).toBeDisabled();
    expect(screen.queryByRole("list", { name: "Correções que removem dados" })).not.toBeInTheDocument();
  });
});
