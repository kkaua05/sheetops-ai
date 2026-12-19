import { describe, it, expect } from "vitest";
import { applyNormalizeDate } from "./normalize-date";
import { makeDataset } from "@/tests/fixtures";

const columns = [{ id: "c_date", name: "Data" }];

describe("applyNormalizeDate", () => {
  it("normalizes DD/MM/YYYY to YYYY-MM-DD", () => {
    const dataset = makeDataset(columns, [{ c_date: "15/03/2024" }]);
    const { dataset: result } = applyNormalizeDate(dataset, {
      type: "NORMALIZE_DATE",
      columns: [{ columnId: "c_date", columnName: "Data" }],
      format: "YYYY-MM-DD",
    });
    expect(result.rows[0].c_date).toBe("2024-03-15");
  });

  it("normalizes MM/DD/YYYY to DD/MM/YYYY", () => {
    const dataset = makeDataset(columns, [{ c_date: "03/15/2024" }]);
    const { dataset: result } = applyNormalizeDate(dataset, {
      type: "NORMALIZE_DATE",
      columns: [{ columnId: "c_date", columnName: "Data" }],
      format: "DD/MM/YYYY",
    });
    expect(result.rows[0].c_date).toBe("15/03/2024");
  });

  it("leaves unparseable values unchanged", () => {
    const dataset = makeDataset(columns, [{ c_date: "not-a-date" }]);
    const { dataset: result, changes } = applyNormalizeDate(dataset, {
      type: "NORMALIZE_DATE",
      columns: [{ columnId: "c_date", columnName: "Data" }],
      format: "YYYY-MM-DD",
    });
    expect(result.rows[0].c_date).toBe("not-a-date");
    expect(changes).toHaveLength(0);
  });

  it("keeps the time of day of date-times (what XLSX imports produce)", () => {
    const dataset = makeDataset(columns, [{ c_date: "2024-12-31 14:30:00" }, { c_date: "15/03/2024 9:05" }]);
    const { dataset: result, changes } = applyNormalizeDate(dataset, {
      type: "NORMALIZE_DATE",
      columns: [{ columnId: "c_date", columnName: "Data" }],
      format: "DD/MM/YYYY",
    });
    expect(result.rows.map((row) => row.c_date)).toEqual(["31/12/2024 14:30:00", "15/03/2024 09:05"]);
    expect(changes).toHaveLength(2);
  });
});
