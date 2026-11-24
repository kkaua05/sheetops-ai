import { describe, it, expect } from "vitest";
import { detectIssues, summarizeIssues } from "./detect-issues";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "a", name: "A" },
  { id: "b", name: "B" },
];

describe("detectIssues", () => {
  it("does not flag rows as duplicates just because their values contain the old separator", () => {
    // With a "|" join these two distinct rows both became "x|y|z".
    const dataset = makeDataset(columns, [
      { a: "x|y", b: "z" },
      { a: "x", b: "y|z" },
    ]);
    const issues = detectIssues(dataset);
    expect(issues.some((issue) => issue.category === "duplicate")).toBe(false);
  });

  it("flags genuinely identical rows", () => {
    const dataset = makeDataset(columns, [
      { a: "1", b: "2" },
      { a: "1", b: "2" },
    ]);
    const duplicate = detectIssues(dataset).find((issue) => issue.category === "duplicate");
    expect(duplicate?.value).toBe("1");
  });

  it("describes issues in Portuguese, like the rest of the interface", () => {
    const dataset = makeDataset(columns, [{ a: "1", b: null }]);
    const missing = detectIssues(dataset).find((issue) => issue.category === "missing_value");
    expect(missing?.message).toBe('1 valor(es) ausente(s) em "B".');
  });

  it("summarizes by severity", () => {
    const summary = summarizeIssues(
      detectIssues(makeDataset(columns, [{ a: "1", b: null }, { a: "1", b: null }])),
    );
    expect(summary.total).toBe(summary.bySeverity.error + summary.bySeverity.warning + summary.bySeverity.info);
  });
});
