import { describe, expect, it } from "vitest";
import { BEFORE_AFTER_EXAMPLES } from "./before-after";
import { executePlan } from "@/lib/transformations/engine";
import { sampleCsvText } from "@/lib/samples/sample-csv";
import { makeDataset } from "@/tests/fixtures";
import type { Operation } from "@/types/operations";

const on = (columnId: string, columnName: string) => [{ columnId, columnName }];

/** The operation(s) each landing example advertises, as the Quality tab applies them. */
const OPERATIONS: Record<string, Operation[]> = {
  Nome: [
    { type: "NORMALIZE_MULTIPLE_SPACES", columns: on("c", "Nome") },
    { type: "NORMALIZE_CASE", mode: "TITLE", columns: on("c", "Nome") },
  ],
  "E-mail": [{ type: "NORMALIZE_CASE", mode: "LOWER", columns: on("c", "E-mail") }],
  Telefone: [{ type: "NORMALIZE_PHONE_BR", columns: on("c", "Telefone") }],
  CPF: [{ type: "NORMALIZE_DOCUMENT", columns: on("c", "CPF") }],
  Data: [{ type: "NORMALIZE_DATE", format: "DD/MM/YYYY", columns: on("c", "Data") }],
};

describe("landing page before/after examples", () => {
  it.each(BEFORE_AFTER_EXAMPLES.map((example) => [example.column, example] as const))(
    "%s: the real engine turns the 'before' into the 'after'",
    (_column, example) => {
      const operations = OPERATIONS[example.column];
      expect(operations, `no operation registered for ${example.column}`).toBeDefined();
      const dataset = makeDataset([{ id: "c", name: example.column }], [{ c: example.before }]);
      const result = executePlan(dataset, { version: 1, summary: "t", operations, warnings: [] });
      expect(result.warnings).toEqual([]);
      expect(result.dataset.rows[0].c).toBe(example.after);
    },
  );

  it("only advertises values that exist in the sample file", () => {
    const sample = sampleCsvText();
    for (const example of BEFORE_AFTER_EXAMPLES) {
      expect(sample, `"${example.before}" is not in the sample`).toContain(example.before);
    }
  });

  it("never lists a correction that changes nothing", () => {
    for (const example of BEFORE_AFTER_EXAMPLES) expect(example.after).not.toBe(example.before);
  });
});
