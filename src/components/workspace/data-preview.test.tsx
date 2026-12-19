import * as React from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { DataPreview } from "./data-preview";
import { getHealth } from "@/lib/quality/analysis";
import { makeDataset } from "@/tests/fixtures";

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
