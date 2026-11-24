import { describe, it, expect } from "vitest";
import { operationSchema } from "./operations";

const normalizeDate = (format: string) => ({
  type: "NORMALIZE_DATE",
  columns: [{ columnId: "c", columnName: "Data" }],
  format,
});

describe("NORMALIZE_DATE schema", () => {
  it.each(["DD/MM/YYYY", "MM/DD/YYYY", "YYYY-MM-DD"])("accepts %s", (format) => {
    expect(operationSchema.safeParse(normalizeDate(format)).success).toBe(true);
  });

  // Regression: any string used to pass and an unknown format was silently
  // rendered as YYYY-MM-DD by the engine.
  it.each(["DD-MM-YYYY", "dd/mm/yyyy", "YYYY/MM/DD", "", "iso"])("rejects %j", (format) => {
    expect(operationSchema.safeParse(normalizeDate(format)).success).toBe(false);
  });
});
