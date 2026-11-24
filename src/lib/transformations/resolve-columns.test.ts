import { describe, it, expect } from "vitest";
import { resolveOperationColumns } from "./resolve-columns";
import type { Operation } from "@/types/operations";

const columns = [
  { id: "col_nome_0", name: "Nome" },
  { id: "col_cpf_1", name: "CPF" },
  { id: "col_cidade_2", name: "Cidade" },
];

describe("resolveOperationColumns", () => {
  it("keeps references that match by id and fixes the display name", () => {
    const result = resolveOperationColumns(
      { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "nome errado" }] },
      columns,
    );
    expect(result).toEqual({
      ok: true,
      operation: { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] },
    });
  });

  it("remaps a wrong id when the name matches exactly one column (case-insensitive)", () => {
    const result = resolveOperationColumns(
      { type: "REMOVE_DUPLICATES", strategy: "KEEP_FIRST", keyColumns: [{ columnId: "c1", columnName: " cpf " }] },
      columns,
    );
    expect(result.ok).toBe(true);
    if (result.ok && result.operation.type === "REMOVE_DUPLICATES") {
      expect(result.operation.keyColumns).toEqual([{ columnId: "col_cpf_1", columnName: "CPF" }]);
    }
  });

  it("rejects a column that does not exist", () => {
    const result = resolveOperationColumns(
      { type: "SORT_ROWS", columnId: "c9", columnName: "Telefone", direction: "ASC" },
      columns,
    );
    expect(result).toEqual({ ok: false, message: 'Coluna "Telefone" não encontrada no arquivo.' });
  });

  it("does not guess when a name is ambiguous", () => {
    const result = resolveOperationColumns(
      { type: "TRIM_WHITESPACE", columns: [{ columnId: "x", columnName: "nome" }] },
      [
        { id: "a", name: "Nome" },
        { id: "b", name: "NOME" },
      ],
    );
    expect(result.ok).toBe(false);
  });

  it("drops duplicate targets created by remapping", () => {
    const result = resolveOperationColumns(
      {
        type: "NORMALIZE_PHONE_BR",
        columns: [
          { columnId: "col_nome_0", columnName: "Nome" },
          { columnId: "zzz", columnName: "Nome" },
        ],
      },
      columns,
    );
    expect(result.ok).toBe(true);
    if (result.ok && "columns" in result.operation) {
      expect(result.operation.columns).toHaveLength(1);
    }
  });

  it("validates RENAME_COLUMN and MAP_COLUMNS", () => {
    expect(
      resolveOperationColumns({ type: "RENAME_COLUMN", columnId: "nope", from: "Inexistente", to: "X" }, columns).ok,
    ).toBe(false);
    expect(
      resolveOperationColumns(
        { type: "MAP_COLUMNS", mappings: [{ sourceColumnId: "nope", targetName: "X" }] },
        columns,
      ).ok,
    ).toBe(false);
    expect(
      resolveOperationColumns(
        { type: "MAP_COLUMNS", mappings: [{ sourceColumnId: "col_cpf_1", targetName: "Documento" }] },
        columns,
      ).ok,
    ).toBe(true);
  });

  it("passes operations without column references through untouched", () => {
    const op: Operation = { type: "DROP_FULLY_EMPTY_ROWS" };
    expect(resolveOperationColumns(op, columns)).toEqual({ ok: true, operation: op });
  });
});
