import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, act } from "@testing-library/react";
import { CommandPalette, filterCommands, type Command } from "./command-palette";

const make = (run = vi.fn()): Command[] => [
  { id: "a", label: "Ir para Qualidade", group: "Navegar", keywords: "módulo", run },
  { id: "b", label: "Importar arquivo", group: "Arquivo", keywords: "carregar", run },
  { id: "c", label: "Exportar CSV", group: "Arquivo", run },
];

describe("filterCommands", () => {
  it("matches every word, ignoring case and accents, across label, group and keywords", () => {
    const commands = make();
    expect(filterCommands(commands, "").map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(filterCommands(commands, "QUALIDADE").map((c) => c.id)).toEqual(["a"]);
    expect(filterCommands(commands, "modulo").map((c) => c.id)).toEqual(["a"]);
    expect(filterCommands(commands, "arquivo exportar").map((c) => c.id)).toEqual(["c"]);
    expect(filterCommands(commands, "zzz")).toEqual([]);
  });
});

describe("CommandPalette", () => {
  it("renders nothing while closed", () => {
    render(<CommandPalette open={false} onClose={() => {}} commands={make()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("filters as you type, moves with the arrows and runs the selected command on Enter", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} commands={make(run)} />);

    const input = screen.getByRole("combobox", { name: "Buscar comando" });
    expect(input).toHaveFocus();
    expect(screen.getAllByRole("option")).toHaveLength(3);

    fireEvent.change(input, { target: { value: "arquivo" } });
    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Importar arquivo", "Exportar CSV"]);
    expect(options[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "ArrowDown" }); // wraps around
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(input, { key: "ArrowUp" }); // wraps backwards
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(1);
    act(() => vi.runAllTimers());
    expect(run).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("closes on Escape and on a click outside, and says when nothing matches", () => {
    const onClose = vi.fn();
    render(<CommandPalette open onClose={onClose} commands={make()} />);
    const input = screen.getByRole("combobox");

    fireEvent.change(input, { target: { value: "nada disso existe" } });
    expect(screen.getByText("Nenhum comando encontrado.")).toBeInTheDocument();
    fireEvent.keyDown(input, { key: "Enter" }); // nothing to run: must not close
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(screen.getByRole("dialog").parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
