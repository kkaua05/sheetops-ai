import { describe, it, expect } from "vitest";
import { finalizePlan } from "./finalize-plan";
import type { AiDatasetProfile, OperationPlanSchema } from "@/schemas/ai-plan";

const profile: AiDatasetProfile = {
  datasetId: "ds_1",
  name: "clientes.csv",
  rowCount: 10,
  columnCount: 2,
  columns: [
    { columnId: "col_nome_0", name: "Nome", inferredType: "string", nonEmpty: 10, empty: 0, unique: 10 },
    { columnId: "col_cpf_1", name: "CPF", inferredType: "document", nonEmpty: 9, empty: 1, unique: 9 },
  ],
};

const plan = (operations: OperationPlanSchema["operations"], warnings: string[] = []): OperationPlanSchema => ({
  version: 1,
  summary: "resumo",
  operations,
  warnings,
});

describe("finalizePlan", () => {
  it("keeps valid operations untouched", () => {
    const result = finalizePlan(
      plan([{ type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] }]),
      profile,
    );
    expect(result.operations).toHaveLength(1);
    expect(result.warnings).toEqual([]);
  });

  it("drops operations on invented columns and says why", () => {
    const result = finalizePlan(
      plan([
        { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] },
        { type: "NORMALIZE_PHONE_BR", columns: [{ columnId: "col_tel_9", columnName: "Telefone" }] },
      ]),
      profile,
    );
    expect(result.operations.map((op) => op.type)).toEqual(["TRIM_WHITESPACE"]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("NORMALIZE_PHONE_BR");
    expect(result.warnings[0]).toContain("Telefone");
  });

  it("repairs a wrong id when the name identifies a single column", () => {
    const result = finalizePlan(
      plan([
        {
          type: "REMOVE_DUPLICATES",
          strategy: "KEEP_FIRST",
          keyColumns: [{ columnId: "c2", columnName: "cpf" }],
        },
      ]),
      profile,
    );
    expect(result.warnings).toEqual([]);
    const [operation] = result.operations;
    expect(operation.type === "REMOVE_DUPLICATES" && operation.keyColumns[0].columnId).toBe("col_cpf_1");
  });

  it("removes multi-dataset operations and points to the dedicated modules", () => {
    const result = finalizePlan(
      plan([{ type: "MERGE_DATASETS", datasetIds: ["a", "b"], addSourceColumn: true }]),
      profile,
    );
    expect(result.operations).toEqual([]);
    expect(result.warnings[0]).toContain("Consolidar");
  });

  it("preserves the model's own warnings and caps the total", () => {
    const manyBad = Array.from({ length: 60 }, () => ({
      type: "SORT_ROWS" as const,
      columnId: "nope",
      columnName: "Nope",
      direction: "ASC" as const,
    }));
    const result = finalizePlan(plan(manyBad, ["aviso da IA"]), profile);
    expect(result.warnings[0]).toBe("aviso da IA");
    expect(result.warnings.length).toBeLessThanOrEqual(50);
  });
});

describe("finalizePlan - repeats and empty plans", () => {
  it("drops an identical repeated operation, even when only the description differs", () => {
    const op = { type: "TRIM_WHITESPACE" as const, columns: [{ columnId: "col_nome_0", columnName: "Nome" }] };
    const result = finalizePlan(plan([op, { ...op, description: "de novo" }]), profile);
    expect(result.operations).toHaveLength(1);
    expect(result.warnings.join(" ")).toContain("repetida");
  });

  it("catches a repeat that only becomes identical after remapping", () => {
    const result = finalizePlan(
      plan([
        { type: "TRIM_WHITESPACE", columns: [{ columnId: "col_nome_0", columnName: "Nome" }] },
        { type: "TRIM_WHITESPACE", columns: [{ columnId: "id_errado", columnName: "nome" }] },
      ]),
      profile,
    );
    expect(result.operations).toHaveLength(1);
  });

  it("explains an empty plan that arrived without any warning", () => {
    const result = finalizePlan(plan([]), profile);
    expect(result.operations).toEqual([]);
    expect(result.warnings).toHaveLength(1);
  });

  it("does not add the generic message when the model already explained", () => {
    const result = finalizePlan(plan([], ["Os dados já estão limpos."]), profile);
    expect(result.warnings).toEqual(["Os dados já estão limpos."]);
  });
});
