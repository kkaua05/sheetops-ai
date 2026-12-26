import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { DataPreview } from "./data-preview";
import { getHealth } from "@/lib/quality/analysis";
import { makeDataset } from "@/tests/fixtures";
import { executePlan } from "@/lib/transformations/engine";
import type { Operation, OperationPlan } from "@/types/operations";

const dataset = makeDataset(
  [
    { id: "n", name: "Nome" },
    { id: "v", name: "Valor" },
  ],
  [
    { n: "João", v: "10" },
    { n: "Ana", v: "9" },
    { n: "Bruno", v: null },
    ...Array.from({ length: 60 }, (_, i) => ({ n: `Extra ${i}`, v: String(i + 1000) })),
  ],
);

const bodyRows = () => screen.getAllByRole("row").slice(1);
const firstColumn = () => bodyRows().map((row) => within(row).getAllByRole("cell")[1]?.textContent);

function setup() {
  return render(<DataPreview dataset={dataset} health={getHealth(dataset)} />);
}

describe("DataPreview", () => {
  it("shows the real row number and marks empty cells", () => {
    setup();
    expect(within(bodyRows()[2]).getAllByRole("cell")[0]).toHaveTextContent("3");
    expect(within(bodyRows()[2]).getByText("vazio")).toBeInTheDocument();
  });

  it("filters rows by text ignoring accents, keeping each row's real number", () => {
    setup();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nas linhas" }), { target: { value: "joao" } });
    expect(bodyRows()).toHaveLength(1);
    expect(within(bodyRows()[0]).getAllByRole("cell")[0]).toHaveTextContent("1");
    expect(screen.getByText("1 de 63 linhas")).toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "inexistente" } });
    expect(screen.getByText("Nenhuma linha corresponde à busca.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("sorts by a column header (asc, desc, off) without touching the dataset", () => {
    setup();
    const before = JSON.stringify(dataset.rows);
    const header = screen.getByRole("button", { name: /^Nome/ });

    fireEvent.click(header);
    expect(screen.getByRole("columnheader", { name: /Nome/ })).toHaveAttribute("aria-sort", "ascending");
    expect(firstColumn()[0]).toBe("Ana");

    fireEvent.click(header);
    expect(screen.getByRole("columnheader", { name: /Nome/ })).toHaveAttribute("aria-sort", "descending");
    expect(firstColumn()[0]).toBe("João");

    fireEvent.click(header);
    expect(screen.getByRole("columnheader", { name: /Nome/ })).toHaveAttribute("aria-sort", "none");
    expect(firstColumn()[0]).toBe("João");
    expect(JSON.stringify(dataset.rows)).toBe(before);
  });

  it("stops claiming a sort when the sorted column is gone, and resumes if it comes back", () => {
    const { rerender } = setup();
    fireEvent.click(screen.getByRole("button", { name: /^Nome/ }));
    expect(screen.getByText(/Ordenação só na visualização/)).toBeInTheDocument();

    const withoutName = makeDataset([{ id: "v", name: "Valor" }], dataset.rows.map((row) => ({ v: row.v })));
    rerender(<DataPreview dataset={withoutName} health={getHealth(withoutName)} />);
    expect(screen.queryByText(/Ordenação só na visualização/)).not.toBeInTheDocument();
    expect(bodyRows()[0]).toBeInTheDocument();

    rerender(<DataPreview dataset={dataset} health={getHealth(dataset)} />);
    expect(screen.getByText(/Ordenação só na visualização/)).toBeInTheDocument();
    expect(firstColumn()[0]).toBe("Ana");
  });

  it("paginates and lets the page size change", () => {
    setup();
    expect(bodyRows()).toHaveLength(50);
    expect(screen.getByText("Página 1 de 2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Próxima página" }));
    expect(bodyRows()).toHaveLength(13);

    fireEvent.change(screen.getByLabelText("Linhas por página"), { target: { value: "100" } });
    expect(bodyRows()).toHaveLength(63);
    expect(screen.getByText("Página 1 de 1")).toBeInTheDocument();
  });
});

describe("DataPreview - cells changed by the last plan", () => {
  const source = makeDataset(
    [
      { id: "n", name: "Nome" },
      { id: "c", name: "Cidade" },
    ],
    [
      { n: "  maria ", c: "Recife" },
      { n: "Ana", c: "Natal" },
      { n: " joão", c: null },
    ],
  );
  const target = (columnId: string, columnName: string) => ({ columnId, columnName });
  const trim: Operation = { type: "TRIM_WHITESPACE", columns: [target("n", "Nome"), target("c", "Cidade")] };
  const sortByName: Operation = { type: "SORT_ROWS", columnId: "n", columnName: "Nome", direction: "ASC" };
  const plan = (...operations: Operation[]): OperationPlan => ({ version: 1, summary: "t", operations, warnings: [] });

  const show = (operations: Operation[]) => {
    const result = executePlan(source, plan(...operations));
    const view = render(
      <DataPreview dataset={result.dataset} health={getHealth(result.dataset)} result={result} />,
    );
    return { result, ...view };
  };
  const cell = (row: number, column: number) => within(bodyRows()[row]).getAllByRole("cell")[column];

  it("paints only the changed cells and shows the old value on hover", () => {
    show([trim]);
    expect(cell(0, 1)).toHaveAttribute("title", 'Antes: "  maria "');
    expect(cell(2, 1)).toHaveAttribute("title", 'Antes: " joão"');
    expect(cell(1, 1)).not.toHaveAttribute("title");
    expect(cell(0, 2)).not.toHaveAttribute("title");
    // The cell keeps its value as its name: the old value is only a description.
    expect(cell(0, 1)).toHaveTextContent(/^maria$/);
    expect(screen.getByText("2 células alteradas em 2 linhas")).toBeInTheDocument();
  });

  it("can hide the highlight and show only the changed rows", () => {
    show([trim]);
    fireEvent.click(screen.getByLabelText("Destacar alterações"));
    expect(cell(0, 1)).not.toHaveAttribute("title");
    fireEvent.click(screen.getByLabelText("Destacar alterações"));
    expect(cell(0, 1)).toHaveAttribute("title");

    fireEvent.click(screen.getByLabelText("Só linhas alteradas"));
    expect(bodyRows()).toHaveLength(2);
    expect(within(bodyRows()[1]).getAllByRole("cell")[0]).toHaveTextContent("3");
    expect(screen.getByText("2 de 3 linhas")).toBeInTheDocument();
  });

  it("explains instead of guessing when rows moved after cells changed", () => {
    show([trim, sortByName]);
    expect(screen.getByText(/não dá para marcar cada célula/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Destacar alterações")).not.toBeInTheDocument();
    for (const row of bodyRows()) {
      for (const c of within(row).getAllByRole("cell")) expect(c).not.toHaveAttribute("title", expect.stringMatching(/^Antes/));
    }
  });

  it("shows nothing for a result that belongs to another version of the table", () => {
    const result = executePlan(source, plan(trim));
    render(<DataPreview dataset={source} health={getHealth(source)} result={result} />);
    expect(screen.queryByLabelText("Destacar alterações")).not.toBeInTheDocument();
    expect(screen.queryByText(/alteradas? em/)).not.toBeInTheDocument();
  });

  it("describes a cell that became empty", () => {
    const validate: Operation = { type: "VALIDATE_EMAIL", columns: [target("n", "Nome")] };
    const result = executePlan(source, plan(validate));
    render(<DataPreview dataset={result.dataset} health={getHealth(result.dataset)} result={result} />);
    expect(screen.getAllByTitle(/agora vazia/).length).toBeGreaterThan(0);
  });
});

describe("DataPreview - column types", () => {
  // Imported columns all start as "unknown": the real type is not stored on
  // them, it comes from the profile (and the header, for dirty columns).
  const imported = makeDataset(
    [
      { id: "n", name: "Nome", inferredType: "unknown" },
      { id: "t", name: "Telefone", inferredType: "unknown" },
      { id: "q", name: "Qtd", inferredType: "unknown" },
      { id: "x", name: "Extra", inferredType: "unknown" },
    ],
    [
      { n: "Ana", t: "11 9876-5432x", q: "1", x: null },
      { n: "Bruno", t: "ligar depois", q: "20", x: null },
      { n: "Carla", t: "(21) 98888", q: "3", x: "a" },
      { n: "Davi", t: "7133334444", q: "4", x: null },
    ],
  );

  it("labels columns by their real type, using the header when the values are too dirty", () => {
    render(<DataPreview dataset={imported} health={getHealth(imported)} />);
    // A header reads "<name><type>"; "Telefone" is both a name and a type here.
    const header = (name: RegExp) => screen.getByRole("columnheader", { name });
    expect(header(/^Nome/)).toHaveTextContent(/^NomeTexto/);
    expect(header(/^Telefone/)).toHaveTextContent(/^TelefoneTelefone/);
    expect(header(/^Qtd/)).toHaveTextContent(/^QtdNúmero/);
    // One value is too few to say anything: that is the honest "unknown".
    expect(header(/^Extra/)).toHaveTextContent(/^ExtraDesconhecido/);
  });
});

describe("DataPreview - editing cells", () => {
  const accept = () => vi.fn((): { ok: true } | { ok: false; message: string } => ({ ok: true }));
  const setupEditable = (onEditCell = accept()) => {
    render(<DataPreview dataset={dataset} health={getHealth(dataset)} onEditCell={onEditCell} />);
    return onEditCell;
  };
  const cellAt = (row: number, column: number) => within(bodyRows()[row]).getAllByRole("cell")[column];
  const editor = () => screen.getByRole("textbox", { name: /^Editar / });

  it("is read-only unless the owner offers editing", () => {
    setup();
    fireEvent.doubleClick(cellAt(0, 1));
    expect(screen.queryByRole("textbox", { name: /^Editar / })).not.toBeInTheDocument();
    expect(cellAt(0, 1)).not.toHaveAttribute("tabindex");
    expect(screen.queryByText(/clique duas vezes/)).not.toBeInTheDocument();
  });

  it("opens an editor on double click and saves with Enter, returning to the cell", () => {
    const onEditCell = setupEditable();
    fireEvent.doubleClick(cellAt(0, 1));
    expect(editor()).toHaveValue("João");
    expect(editor()).toHaveAccessibleName("Editar Nome, linha 1");

    fireEvent.change(editor(), { target: { value: "João Pedro" } });
    fireEvent.keyDown(editor(), { key: "Enter" });

    expect(onEditCell).toHaveBeenCalledTimes(1);
    expect(onEditCell).toHaveBeenCalledWith({ rowIndex: 0, columnId: "n", text: "João Pedro" });
    expect(screen.queryByRole("textbox", { name: /^Editar / })).not.toBeInTheDocument();
    expect(cellAt(0, 1)).toHaveFocus();
  });

  it("Escape cancels without saving", () => {
    const onEditCell = setupEditable();
    fireEvent.doubleClick(cellAt(1, 1));
    fireEvent.change(editor(), { target: { value: "outro" } });
    fireEvent.keyDown(editor(), { key: "Escape" });
    expect(onEditCell).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: /^Editar / })).not.toBeInTheDocument();
    expect(cellAt(1, 1)).toHaveFocus();
  });

  it("clicking away saves, and edits an empty cell as an empty text", () => {
    const onEditCell = setupEditable();
    fireEvent.doubleClick(cellAt(2, 2));
    expect(editor()).toHaveValue("");
    fireEvent.change(editor(), { target: { value: "5" } });
    fireEvent.blur(editor());
    expect(onEditCell).toHaveBeenCalledWith({ rowIndex: 2, columnId: "v", text: "5" });
  });

  it("does not save twice when Enter closes the editor", () => {
    const onEditCell = setupEditable();
    fireEvent.doubleClick(cellAt(0, 1));
    fireEvent.change(editor(), { target: { value: "X" } });
    fireEvent.keyDown(editor(), { key: "Enter" });
    expect(onEditCell).toHaveBeenCalledTimes(1);
  });

  it("keeps the editor open with the message when Enter is refused", () => {
    const onEditCell = vi.fn((): { ok: false; message: string } => ({ ok: false, message: "Texto grande demais." }));
    setupEditable(onEditCell);
    fireEvent.doubleClick(cellAt(0, 1));
    fireEvent.change(editor(), { target: { value: "x".repeat(10) } });
    fireEvent.keyDown(editor(), { key: "Enter" });
    expect(screen.getByRole("alert")).toHaveTextContent("Texto grande demais.");
    expect(editor()).toHaveValue("x".repeat(10));
    expect(editor()).toHaveAttribute("aria-invalid", "true");
  });

  it("reports a refusal but closes the editor when the user clicks away", () => {
    const onEditCell = vi.fn((): { ok: false; message: string } => ({ ok: false, message: "Texto grande demais." }));
    setupEditable(onEditCell);
    fireEvent.doubleClick(cellAt(0, 1));
    fireEvent.change(editor(), { target: { value: "x" } });
    fireEvent.blur(editor());
    expect(screen.queryByRole("textbox", { name: /^Editar / })).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Texto grande demais.");
  });

  it("moves between cells with the arrow keys and opens the editor with Enter", () => {
    const onEditCell = setupEditable();
    // One tab stop for the whole table.
    expect(cellAt(0, 1)).toHaveAttribute("tabindex", "0");
    expect(cellAt(0, 2)).toHaveAttribute("tabindex", "-1");
    expect(cellAt(1, 1)).toHaveAttribute("tabindex", "-1");

    act(() => cellAt(0, 1).focus());
    fireEvent.keyDown(cellAt(0, 1), { key: "ArrowDown" });
    expect(cellAt(1, 1)).toHaveFocus();
    expect(cellAt(1, 1)).toHaveAttribute("tabindex", "0");
    fireEvent.keyDown(cellAt(1, 1), { key: "ArrowRight" });
    expect(cellAt(1, 2)).toHaveFocus();
    fireEvent.keyDown(cellAt(1, 2), { key: "ArrowRight" });
    expect(cellAt(1, 2)).toHaveFocus();
    fireEvent.keyDown(cellAt(1, 2), { key: "ArrowLeft" });
    fireEvent.keyDown(cellAt(1, 1), { key: "ArrowUp" });
    expect(cellAt(0, 1)).toHaveFocus();
    fireEvent.keyDown(cellAt(0, 1), { key: "ArrowUp" });
    expect(cellAt(0, 1)).toHaveFocus();

    fireEvent.keyDown(cellAt(0, 1), { key: "Enter" });
    expect(editor()).toHaveValue("João");
    expect(onEditCell).not.toHaveBeenCalled();
  });

  it("sends the real row number even when the rows are filtered or sorted", () => {
    const onEditCell = setupEditable();
    fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nas linhas" }), { target: { value: "bruno" } });
    fireEvent.doubleClick(cellAt(0, 1));
    fireEvent.change(editor(), { target: { value: "Bruno Lima" } });
    fireEvent.keyDown(editor(), { key: "Enter" });
    expect(onEditCell).toHaveBeenCalledWith({ rowIndex: 2, columnId: "n", text: "Bruno Lima" });
  });

  it("ignores keys typed inside the editor as cell navigation", () => {
    setupEditable();
    fireEvent.doubleClick(cellAt(0, 1));
    fireEvent.keyDown(editor(), { key: "ArrowDown" });
    expect(editor()).toBeInTheDocument();
  });
});
