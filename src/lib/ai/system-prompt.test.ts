import { describe, it, expect } from "vitest";
import { buildSystemPrompt } from "./system-prompt";
import { MULTI_DATASET_OPERATION_TYPES, PLANNABLE_OPERATION_TYPES, DATE_FORMATS } from "@/types/operations";

describe("buildSystemPrompt", () => {
  const prompt = buildSystemPrompt();
  const whitelistLine = prompt.split("\n").find((line) => line.startsWith("Supported operations")) ?? "";

  it("offers every plannable operation", () => {
    for (const type of PLANNABLE_OPERATION_TYPES) {
      expect(whitelistLine).toContain(type);
    }
  });

  it("does not offer multi-dataset operations, which have their own screens", () => {
    for (const type of MULTI_DATASET_OPERATION_TYPES) {
      expect(whitelistLine).not.toContain(type);
    }
  });

  it("spells out the accepted date formats", () => {
    for (const format of DATE_FORMATS) {
      expect(prompt).toContain(format);
    }
  });
});
