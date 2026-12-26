import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MultiDatasetTools } from "./multi-dataset-tools";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ImportProvider } from "./import-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";

const clientes = makeDataset(
  [
    { id: "a_cpf", name: "CPF" },
    { id: "a_nome", name: "Nome" },
  ],
  [
    { a_cpf: "529.982.247-25", a_nome: "Ana" },
    { a_cpf: "111.444.777-35", a_nome: "Bruno" },
    { a_cpf: "390.533.447-05", a_nome: "Carla" },
  ],
  { id: "ds_clientes", name: "clientes.csv" },
);

const pedidos = makeDataset(
  [
    { id: "b_doc", name: "CPF" },
    { id: "b_valor", name: "Valor" },
  ],
  [
    { b_doc: "52998224725", b_valor: "100" },
    { b_doc: "11144477735", b_valor: "250" },
    { b_doc: "11144477735", b_valor: "300" },
  ],
  { id: "ds_pedidos", name: "pedidos.csv" },
);

function Harness() {
  const { addDataset, datasetOrder, datasets, activeDatasetId } = useWorkspace();
  React.useEffect(() => {
    addDataset(clientes);
    addDataset(pedidos);
  }, [addDataset]);
  if (datasetOrder.length < 2) return null;
  const active = activeDatasetId ? datasets[activeDatasetId] : undefined;
  return (
    <>
      <MultiDatasetTools mode="merge" />
      <output aria-label="ativo">{active ? `${active.name}|${active.rows.length}|${active.columns.map((c) => c.name).join(",")}` : ""}</output>
    </>
  );
}

const setup = () =>
  render(
    <ToastProvider>
      <WorkspaceProvider>
        <ImportProvider>
          <Harness />
        </ImportProvider>
      </WorkspaceProvider>
    </ToastProvider>,
  );

describe("Consolidar: cruzar por chave", () => {
  it("offers stacking first and the join as a second way to combine files", () => {
    setup();
    expect(screen.getByRole("button", { name: "Consolidar arquivos" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Empilhar arquivos/ })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: /Cruzar por chave/ }));
    expect(screen.getByRole("button", { name: /Cruzar por chave/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Consolidar arquivos" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cruzar arquivos" })).toBeEnabled();
  });

  it("starts from the same-named key, ticks the CPF punctuation option, and adds the result as a new file", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cruzar por chave/ }));
    expect(screen.getByLabelText("Chave no arquivo A")).toHaveValue("a_cpf");
    expect(screen.getByLabelText("Chave no arquivo B")).toHaveValue("b_doc");
    expect(screen.getByLabelText(/Ignorar pontuação de CPF/)).toBeChecked();
    expect(screen.getByLabelText(/Ignorar formatação de telefone/)).not.toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: "Cruzar arquivos" }));

    const status = screen.getAllByRole("status")[0];
    expect(status).toHaveTextContent("clientes + pedidos criado com 3 linhas e 1 coluna(s) trazida(s)");
    // Bruno matches two orders and the first one is used, and it says so.
    expect(screen.getByText(/mais de uma correspondência no arquivo B: foi usada a primeira/)).toBeInTheDocument();
    expect(screen.getByText(/Carla|390\.533\.447-05/)).toBeInTheDocument();
    // The new file is open in the workspace.
    expect(screen.getByLabelText("ativo")).toHaveTextContent("clientes + pedidos|3|CPF,Nome,Valor");
  });

  it("repeats the row for each match when asked", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cruzar por chave/ }));
    fireEvent.click(screen.getByLabelText(/Repetir a linha do A/));
    fireEvent.click(screen.getByRole("button", { name: "Cruzar arquivos" }));
    expect(screen.getAllByRole("status")[0]).toHaveTextContent("criado com 4 linhas");
  });

  it("lets the user add a composite key and remove it again, and blocks an unfinished one", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cruzar por chave/ }));
    fireEvent.click(screen.getByRole("button", { name: /outra coluna \(chave composta\)/ }));
    expect(screen.getByLabelText("Chave 2 no arquivo A")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Cruzar arquivos" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Remover chave 2" }));
    expect(screen.getByRole("button", { name: "Cruzar arquivos" })).toBeEnabled();
  });

  it("only brings the columns that stay ticked", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Cruzar por chave/ }));
    const group = screen.getByRole("group", { name: "Colunas do arquivo B para trazer" });
    fireEvent.click(within(group).getByLabelText("Valor"));
    // Nothing left to bring: the button is disabled instead of failing later.
    expect(screen.getByRole("button", { name: "Cruzar arquivos" })).toBeDisabled();
  });
});
