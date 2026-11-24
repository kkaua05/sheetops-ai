import { describe, it, expect } from "vitest";
import { buildPromptSuggestions } from "./suggestions";
import type { DatasetProfile } from "@/lib/profiler/profile-dataset";

const profileOf = (columns: Array<{ type: DatasetProfile["columns"][number]["inferredType"]; nonEmpty?: number; unique?: number }>): DatasetProfile => ({
  datasetId: "d",
  rowCount: 10,
  columnCount: columns.length,
  columns: columns.map((c, i) => ({
    columnId: `c${i}`,
    name: `C${i}`,
    inferredType: c.type,
    total: 10,
    nonEmpty: c.nonEmpty ?? 10,
    empty: 0,
    unique: c.unique ?? 10,
  })),
});

describe("buildPromptSuggestions", () => {
  it("always offers the generic whitespace cleanup", () => {
    expect(buildPromptSuggestions(profileOf([{ type: "string" }]))).toEqual([
      "Remova espaços extras de todas as colunas de texto.",
    ]);
  });

  it("adds ideas that match the column types present", () => {
    const suggestions = buildPromptSuggestions(profileOf([{ type: "phone" }, { type: "date" }]));
    expect(suggestions.join(" ")).toContain("telefones");
    expect(suggestions.join(" ")).toContain("datas");
    expect(suggestions.join(" ")).not.toContain("CPF");
  });

  it("suggests deduplication only when some column has repeated values", () => {
    const repeated = buildPromptSuggestions(profileOf([{ type: "string", nonEmpty: 10, unique: 7 }]));
    expect(repeated.join(" ")).toContain("duplicadas");
    const distinct = buildPromptSuggestions(profileOf([{ type: "string" }]));
    expect(distinct.join(" ")).not.toContain("duplicadas");
  });

  it("caps the list", () => {
    const all = buildPromptSuggestions(
      profileOf([{ type: "phone" }, { type: "date" }, { type: "document" }, { type: "email", nonEmpty: 10, unique: 5 }]),
    );
    expect(all).toHaveLength(4);
  });
});
