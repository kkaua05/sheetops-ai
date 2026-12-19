import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FilesBar } from "./files-bar";
import { ImportProvider } from "./import-context";
import { WorkspaceProvider, useWorkspace } from "./workspace-context";
import { ToastProvider } from "@/components/ui/toast";
import { makeDataset } from "@/tests/fixtures";

const ds = (id: string) => makeDataset([{ id: "c", name: "A" }], [{ c: "1" }, { c: "2" }], { id, name: `${id}.csv` });

function Harness() {
  const { addDataset, activeDatasetId, canUndo, undo } = useWorkspace();
  return (
    <>
      <button onClick={() => { addDataset(ds("um")); addDataset(ds("dois")); }}>seed</button>
      <button onClick={undo} disabled={!canUndo}>undo</button>
      <output aria-label="ativo">{activeDatasetId}</output>
      <FilesBar />
    </>
  );
}

const renderBar = () =>
  render(
    <ToastProvider>
      <WorkspaceProvider>
        <ImportProvider>
          <Harness />
        </ImportProvider>
      </WorkspaceProvider>
    </ToastProvider>,
  );

describe("FilesBar", () => {
  it("renders nothing until a file is imported", () => {
    renderBar();
    expect(screen.queryByRole("navigation", { name: "Arquivos importados" })).toBeNull();
  });

  it("switches the active file, removes one and brings it back with undo", () => {
    renderBar();
    fireEvent.click(screen.getByText("seed"));
    expect(screen.getByLabelText("ativo")).toHaveTextContent("dois");

    fireEvent.click(screen.getByTitle(/^um\.csv/));
    expect(screen.getByLabelText("ativo")).toHaveTextContent("um");
    expect(screen.getByTitle(/^um\.csv/)).toHaveAttribute("aria-current", "true");

    fireEvent.click(screen.getByRole("button", { name: "Remover um.csv" }));
    expect(screen.queryByTitle(/^um\.csv/)).toBeNull();
    expect(screen.getByLabelText("ativo")).toHaveTextContent("dois");

    fireEvent.click(screen.getByText("undo"));
    expect(screen.getByTitle(/^um\.csv/)).toBeInTheDocument();
  });

  it("offers to add another file", () => {
    renderBar();
    fireEvent.click(screen.getByText("seed"));
    expect(screen.getByRole("button", { name: /Adicionar arquivo/ })).toBeEnabled();
  });
});
