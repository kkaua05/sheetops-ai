// @vitest-environment node
import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { parseXlsx } from "./parse-xlsx";
import { SpreadsheetError } from "./errors";
import { LIMITS } from "@/config/limits";

type Build = (workbook: ExcelJS.Workbook) => void;

async function toBuffer(build: Build): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  build(workbook);
  return (await workbook.xlsx.writeBuffer()) as unknown as ArrayBuffer;
}

const options = { fileName: "t.xlsx", fileSizeBytes: 10 };

const valuesOf = (dataset: Awaited<ReturnType<typeof parseXlsx>>, columnName: string) => {
  const column = dataset.columns.find((c) => c.name === columnName);
  if (!column) throw new Error(`no column ${columnName}`);
  return dataset.rows.map((row) => row[column.id]);
};

describe("parseXlsx - hostile headers", () => {
  it("keeps the data of columns named like object internals", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["__proto__", "constructor", "ok"]);
      ws.addRow(["A", "B", "C"]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["__proto___", "constructor_", "ok"]);
    expect(Object.values(dataset.rows[0])).toEqual(["A", "B", "C"]);
  });
});

describe("parseXlsx - cell values", () => {
  it("reads the cached result of formula cells instead of [object Object]", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Item", "Total"]);
      ws.addRow(["a", { formula: "1+1", result: 2 }]);
      ws.addRow(["b", { formula: "A1&A2", result: "texto" }]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(valuesOf(dataset, "Total")).toEqual([2, "texto"]);
  });

  it("flattens rich text and hyperlinks to their visible text", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Descrição", "Site"]);
      ws.addRow([
        { richText: [{ text: "Olá " }, { text: "mundo", font: { bold: true } }] },
        { text: "meu site", hyperlink: "https://example.com" },
      ]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(valuesOf(dataset, "Descrição")).toEqual(["Olá mundo"]);
    expect(valuesOf(dataset, "Site")).toEqual(["meu site"]);
  });

  it("turns Excel dates into plain dates the date tools understand", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Quando"]);
      ws.addRow([new Date(Date.UTC(2024, 0, 15))]);
      ws.addRow([new Date(Date.UTC(2024, 11, 31, 10, 30, 5))]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(valuesOf(dataset, "Quando")).toEqual(["2024-01-15", "2024-12-31 10:30:05"]);
  });

  it("keeps numbers and booleans as their native types", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["N", "B"]);
      ws.addRow([10.5, true]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(valuesOf(dataset, "N")).toEqual([10.5]);
    expect(valuesOf(dataset, "B")).toEqual([true]);
  });
});

describe("parseXlsx - structure", () => {
  it("uses the first non-empty row as header even when earlier rows are blank", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.getRow(3).values = ["Nome", "Cidade"];
      ws.getRow(4).values = ["Ana", "SP"];
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["Nome", "Cidade"]);
    expect(dataset.rows).toHaveLength(1);
    expect(valuesOf(dataset, "Nome")).toEqual(["Ana"]);
  });

  it("keeps data of columns whose header repeats", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Nome", "Nome"]);
      ws.addRow(["Ana", "Bia"]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["Nome", "Nome (2)"]);
    expect(valuesOf(dataset, "Nome")).toEqual(["Ana"]);
    expect(valuesOf(dataset, "Nome (2)")).toEqual(["Bia"]);
  });

  it("names blank headers and does not crash on gaps in the header row", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.getRow(1).values = ["A", undefined, "C"];
      ws.getRow(2).values = [1, 2, 3];
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["A", "Coluna 2", "C"]);
    expect(valuesOf(dataset, "Coluna 2")).toEqual([2]);
  });

  it("skips an empty first sheet and reads the first sheet with data", async () => {
    const buffer = await toBuffer((wb) => {
      wb.addWorksheet("Vazia");
      const ws = wb.addWorksheet("Dados");
      ws.addRow(["X"]);
      ws.addRow(["1"]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.sheetName).toBe("Dados");
    expect(dataset.rows).toHaveLength(1);
  });
});

describe("parseXlsx - without a header row", () => {
  it("keeps the first row as data and names the columns", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Ana", "SP"]);
      ws.addRow(["Bia", "RJ"]);
    });
    const dataset = await parseXlsx(buffer, { ...options, hasHeader: false });
    expect(dataset.columns.map((c) => c.name)).toEqual(["Coluna 1", "Coluna 2"]);
    expect(valuesOf(dataset, "Coluna 1")).toEqual(["Ana", "Bia"]);
    expect(dataset.metadata.hasHeader).toBe(false);
  });

  it("a single row is a data row, not a header-only file", async () => {
    const buffer = await toBuffer((wb) => {
      wb.addWorksheet("S").addRow(["Ana", "SP"]);
    });
    const dataset = await parseXlsx(buffer, { ...options, hasHeader: false });
    expect(dataset.rows).toHaveLength(1);
  });

  it("still treats the first row as header by default", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["Nome"]);
      ws.addRow(["Ana"]);
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["Nome"]);
    expect(dataset.metadata.hasHeader).toBe(true);
  });
});

describe("parseXlsx - column limit", () => {
  it("rejects a sheet with data past the column limit instead of allocating every column", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.getCell(1, 1).value = "A";
      // A stray value in column XFD (16,384) of every row.
      for (let row = 2; row <= 200; row++) {
        ws.getCell(row, 1).value = String(row);
        ws.getCell(row, 16384).value = "x";
      }
    });
    await expect(parseXlsx(buffer, options)).rejects.toMatchObject({ code: "TOO_MANY_COLUMNS" });
  });

  it("does not count formatted-but-empty cells far to the right as columns", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(["A", "B"]);
      ws.addRow(["1", "2"]);
      ws.getCell(2, 16384).style = { font: { bold: true } };
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["A", "B"]);
  });

  it("accepts exactly the maximum number of columns", async () => {
    const buffer = await toBuffer((wb) => {
      const ws = wb.addWorksheet("S");
      ws.addRow(Array.from({ length: LIMITS.MAX_COLUMNS }, (_, i) => `c${i}`));
      ws.addRow(Array.from({ length: LIMITS.MAX_COLUMNS }, (_, i) => i));
    });
    const dataset = await parseXlsx(buffer, options);
    expect(dataset.columns).toHaveLength(LIMITS.MAX_COLUMNS);
  });
});

describe("parseXlsx - errors", () => {
  it("reports a missing header with a typed error", async () => {
    const buffer = await toBuffer((wb) => {
      wb.addWorksheet("S");
    });
    await expect(parseXlsx(buffer, options)).rejects.toMatchObject({ code: "NO_HEADER" });
  });

  it("reports a header-only file as empty", async () => {
    const buffer = await toBuffer((wb) => {
      wb.addWorksheet("S").addRow(["A", "B"]);
    });
    await expect(parseXlsx(buffer, options)).rejects.toMatchObject({ code: "EMPTY_FILE" });
  });

  it("reports corrupted files as INVALID_XLSX", async () => {
    const garbage = new TextEncoder().encode("isto não é um xlsx").buffer as ArrayBuffer;
    const error = await parseXlsx(garbage, options).catch((e) => e);
    expect(error).toBeInstanceOf(SpreadsheetError);
    expect(error.code).toBe("INVALID_XLSX");
  });
});
