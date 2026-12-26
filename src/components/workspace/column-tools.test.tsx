import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ColumnTools } from "./column-tools";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";

const base = makeDataset(
  [
    { id: "c_nome", name: "Nome" },
    { id: "c_email", name: "Email" },
    { id: "c_uf", name: "UF" },
  ],
  [
    { c_nome: "Ana Lima", c_email: "ana@x.com", c_uf: "SP" },
    { c_nome: "Bruno", c_email: null, c_uf: "RJ" },
  ],
  { id: "ds_a", name: "a.csv" },
);

function Harness() {
  const { addDataset, activeDatasetId, datasets, undo } = useWorkspace();
  React.useEffect(() => {
    addDataset(base);
  }, [addDataset]);
  const active = activeDatasetId ? datasets[activeDatasetId] : undefined;
  if (!active) return null;
  return (
    <>
      <ColumnTools dataset={active} />
      <output aria-label="colunas">{active.columns.map((c) => c.name).join("|")}</output>
      <output aria-label="primeira-linha">{active.columns.map((c) => String(active.rows[0][c.id] ?? "∅")).join("|")}</output>
      <button onClick={undo}>desfazer</button>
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

const columnsNow = () => screen.getByLabelText("colunas").textContent;
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("ColumnTools", () => {
  it("moves a column left and right and can undo", () => {
    setup();
    expect(screen.getByRole("button", { name: "Mover Nome para a esquerda" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mover UF para a direita" })).toBeDisabled();

    click("Mover UF para a esquerda");
    expect(columnsNow()).toBe("Nome|UF|Email");
    click("Mover Nome para a direita");
    expect(columnsNow()).toBe("UF|Nome|Email");

    click("desfazer");
    click("desfazer");
    expect(columnsNow()).toBe("Nome|Email|UF");
  });

  it("asks for confirmation before deleting and lets the user back out", () => {
    setup();
    click("Excluir coluna Email");
    expect(columnsNow()).toBe("Nome|Email|UF");
    click("Cancelar");
    expect(columnsNow()).toBe("Nome|Email|UF");

    click("Excluir coluna Email");
    click("Confirmar exclusão");
    expect(columnsNow()).toBe("Nome|UF");
    expect(screen.getByLabelText("primeira-linha").textContent).toBe("Ana Lima|SP");

    click("desfazer");
    expect(columnsNow()).toBe("Nome|Email|UF");
  });

  it("previews and applies a split into columns", async () => {
    setup();
    click("Dividir Nome em colunas");
    fireEvent.change(screen.getByLabelText("Separador"), { target: { value: " " } });
    expect(await screen.findByText("Cria 2 coluna(s): Nome 1, Nome 2.")).toBeInTheDocument();

    click("Dividir em colunas");
    expect(columnsNow()).toBe("Nome|Nome 1|Nome 2|Email|UF");
    expect(screen.getByLabelText("primeira-linha").textContent).toBe("Ana Lima|Ana|Lima|ana@x.com|SP");

    click("desfazer");
    expect(columnsNow()).toBe("Nome|Email|UF");
  });

  it("explains why a split is impossible and keeps the button disabled", async () => {
    setup();
    click("Dividir UF em colunas");
    // The default separator (a comma) is in no UF value.
    expect(await screen.findByRole("alert")).toHaveTextContent('Nenhum valor da coluna "UF" contém ","');
    expect(screen.getByRole("button", { name: "Dividir em colunas" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Separador"), { target: { value: "" } });
    expect(await screen.findByText("Informe o separador.")).toBeInTheDocument();
  });
});
