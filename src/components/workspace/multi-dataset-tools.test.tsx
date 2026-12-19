import * as React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const exportComparisonReport = vi.fn();
const exportReconciliationReport = vi.fn();
const triggerDownload = vi.fn();

vi.mock("@/lib/spreadsheet/export-report", () => ({
  exportComparisonReport: (...args: unknown[]) => exportComparisonReport(...args),
  exportReconciliationReport: (...args: unknown[]) => exportReconciliationReport(...args),
}));
vi.mock("@/lib/spreadsheet/download", () => ({
  triggerDownload: (...args: unknown[]) => triggerDownload(...args),
}));

import { MultiDatasetTools } from "./multi-dataset-tools";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ImportProvider } from "./import-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";
import type { Dataset } from "@/types/dataset";

// The same sheet exported twice with its columns in a DIFFERENT ORDER, so the
// internal column ids differ between the files (col_<name>_<position>).
const fileA = (): Dataset =>
  makeDataset(
    [
      { id: "col_cliente_0", name: "Cliente" },
      { id: "col_mes_1", name: "Mês" },
      { id: "col_plano_2", name: "Plano" },
      { id: "col_valor_3", name: "Valor" },
    ],
    [
      { col_cliente_0: "Ana", col_mes_1: "01", col_plano_2: "220MB", col_valor_3: "100,00" },
      { col_cliente_0: "Ana", col_mes_1: "02", col_plano_2: "220MB", col_valor_3: "100,00" },
      { col_cliente_0: "Bia", col_mes_1: "01", col_plano_2: "420MB", col_valor_3: "150,00" },
    ],
    { id: "ds_a", name: "janeiro.csv" },
  );

const fileB = (): Dataset =>
  makeDataset(
    [
      { id: "col_valor_0", name: "Valor" },
      { id: "col_plano_1", name: "Plano" },
      { id: "col_mes_2", name: "Mês" },
      { id: "col_cliente_3", name: "Cliente" },
    ],
    [
      { col_valor_0: "100,00", col_plano_1: "220MB", col_mes_2: "01", col_cliente_3: "Ana" },
      { col_valor_0: "100,00", col_plano_1: "420MB", col_mes_2: "02", col_cliente_3: "Ana" },
      { col_valor_0: "149,00", col_plano_1: "420MB", col_mes_2: "01", col_cliente_3: "Bia" },
    ],
    { id: "ds_b", name: "fevereiro.csv" },
  );

function Harness({ mode }: { mode: "compare" | "reconcile" }) {
  const { addDataset, datasetOrder } = useWorkspace();
  React.useEffect(() => {
    addDataset(fileA());
    addDataset(fileB());
  }, [addDataset]);
  return datasetOrder.length === 2 ? <MultiDatasetTools mode={mode} /> : null;
}

function renderMode(mode: "compare" | "reconcile") {
  return render(
    <ToastProvider>
      <WorkspaceProvider>
        <ImportProvider>
          <Harness mode={mode} />
        </ImportProvider>
      </WorkspaceProvider>
    </ToastProvider>,
  );
}

const key = (name: string) => screen.getByRole("checkbox", { name });

afterEach(() => vi.clearAllMocks());

describe("Compare tool", () => {
  it("matches records when the two files order their columns differently", async () => {
    renderMode("compare");
    // Default key = first common column ("Cliente"): Ana appears twice in each file.
    fireEvent.click(await screen.findByRole("button", { name: "Executar comparação" }));

    const status = await screen.findByRole("status");
    // Before the fix, B's key resolved to nothing and every record was "only in A/B".
    expect(within(status).getByText("Somente no arquivo A").nextSibling).toHaveTextContent("0");
    expect(within(status).getByText("Somente no arquivo B").nextSibling).toHaveTextContent("0");
  });

  it("supports composite keys and says exactly what changed", async () => {
    renderMode("compare");
    await screen.findByRole("button", { name: "Executar comparação" });

    fireEvent.click(key("Mês"));
    fireEvent.click(screen.getByRole("button", { name: "Executar comparação" }));

    const status = await screen.findByRole("status");
    // (Ana,01) is identical; (Ana,02) changed its plan; (Bia,01) changed its value.
    expect(within(status).getByText("Idênticos").nextSibling).toHaveTextContent("1");
    expect(within(status).getByText("Alterados").nextSibling).toHaveTextContent("2");

    const table = screen.getByRole("table");
    expect(within(table).getByText("Ana · 02")).toBeInTheDocument();
    expect(within(table).getByText("Plano: 220MB → 420MB")).toBeInTheDocument();
    expect(within(table).getByText("Valor: 150,00 → 149,00")).toBeInTheDocument();
    // Ranking of the columns that diverge the most.
    expect(screen.getByText("Plano: 1")).toBeInTheDocument();
    expect(screen.getByText("Valor: 1")).toBeInTheDocument();
  });

  it("will not run without a key column", async () => {
    renderMode("compare");
    const run = await screen.findByRole("button", { name: "Executar comparação" });
    fireEvent.click(key("Cliente")); // untick the only selected key
    expect(run).toBeDisabled();
  });

  it("exports a report with the chosen keys and downloads it", async () => {
    exportComparisonReport.mockResolvedValue({ fileName: "r.xlsx", url: "blob:r", mimeType: "x", rowCount: 1 });
    renderMode("compare");
    await screen.findByRole("button", { name: "Executar comparação" });
    fireEvent.click(key("Mês"));
    fireEvent.click(screen.getByRole("button", { name: "Executar comparação" }));

    fireEvent.click(await screen.findByRole("button", { name: "Exportar relatório (XLSX)" }));

    await waitFor(() => expect(triggerDownload).toHaveBeenCalledWith("blob:r", "r.xlsx"));
    const input = exportComparisonReport.mock.calls[0][0];
    expect(input.keyColumns).toEqual(["Cliente", "Mês"]);
    expect(input.a.name).toBe("janeiro.csv");
    expect(input.result.changed).toBe(2);
  });

  it("reports a failed export instead of failing silently", async () => {
    exportComparisonReport.mockRejectedValue(new Error("boom"));
    renderMode("compare");
    await screen.findByRole("button", { name: "Executar comparação" });
    fireEvent.click(key("Mês"));
    fireEvent.click(screen.getByRole("button", { name: "Executar comparação" }));

    fireEvent.click(await screen.findByRole("button", { name: "Exportar relatório (XLSX)" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível gerar o relatório");
    expect(triggerDownload).not.toHaveBeenCalled();
  });
});

describe("Reconcile tool", () => {
  it("reconciles by composite key across files with different column order", async () => {
    renderMode("reconcile");
    await screen.findByRole("button", { name: "Executar reconciliação" });
    fireEvent.click(key("Mês"));
    fireEvent.click(screen.getByRole("button", { name: "Executar reconciliação" }));

    const status = await screen.findByRole("status");
    expect(within(status).getByText("Conciliados").nextSibling).toHaveTextContent("2");
    expect(within(status).getByText("Fora da tolerância").nextSibling).toHaveTextContent("1");
    expect(within(status).getByText("Diferença total").nextSibling).toHaveTextContent("R$ 1,00");

    const table = screen.getByRole("table");
    expect(within(table).getByText("Bia · 01")).toBeInTheDocument();
  });

  it("exports the reconciliation report with tolerance and chosen columns", async () => {
    exportReconciliationReport.mockResolvedValue({ fileName: "rec.xlsx", url: "blob:rec", mimeType: "x", rowCount: 1 });
    renderMode("reconcile");
    await screen.findByRole("button", { name: "Executar reconciliação" });
    fireEvent.click(key("Mês"));
    fireEvent.change(screen.getByLabelText("Tolerância (R$)"), { target: { value: "0,50" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar reconciliação" }));

    fireEvent.click(await screen.findByRole("button", { name: "Exportar relatório (XLSX)" }));

    await waitFor(() => expect(triggerDownload).toHaveBeenCalledWith("blob:rec", "rec.xlsx"));
    const input = exportReconciliationReport.mock.calls[0][0];
    expect(input.keyColumns).toEqual(["Cliente", "Mês"]);
    expect(input.valueColumnA).toBe("Valor");
    expect(input.toleranceCents).toBe(50);
  });

  it("rejects an invalid tolerance", async () => {
    renderMode("reconcile");
    await screen.findByRole("button", { name: "Executar reconciliação" });
    fireEvent.change(screen.getByLabelText("Tolerância (R$)"), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Executar reconciliação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("tolerância válida");
  });
});
