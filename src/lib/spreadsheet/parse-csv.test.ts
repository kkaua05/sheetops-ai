// @vitest-environment node
import { describe, it, expect } from "vitest";
import { decodeCsvBuffer, parseCsv } from "./parse-csv";
import { LIMITS } from "@/config/limits";

const options = { fileName: "t.csv", fileSizeBytes: 10, hasHeader: true };
const bytes = (...values: number[]) => Uint8Array.from(values).buffer as ArrayBuffer;

describe("decodeCsvBuffer", () => {
  it("decodes UTF-8 and strips a BOM", () => {
    const utf8 = new TextEncoder().encode("﻿Nome;Cidade\nJoão;São Paulo");
    expect(decodeCsvBuffer(utf8.buffer as ArrayBuffer)).toBe("Nome;Cidade\nJoão;São Paulo");
  });

  it("falls back to Windows-1252 when the bytes are not valid UTF-8", () => {
    // "João;São" encoded as Windows-1252 (ã = 0xE3), invalid as UTF-8.
    const cp1252 = bytes(0x4a, 0x6f, 0xe3, 0x6f, 0x3b, 0x53, 0xe3, 0x6f);
    expect(decodeCsvBuffer(cp1252)).toBe("João;São");
  });
});

describe("parseCsv - hostile headers", () => {
  it("keeps the data of columns named like object internals", () => {
    const dataset = parseCsv("__proto__,constructor,prototype,ok\nA,B,C,D\n", options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["__proto___", "constructor_", "prototype_", "ok"]);
    expect(Object.values(dataset.rows[0])).toEqual(["A", "B", "C", "D"]);
    // Nothing leaked onto the shared prototype.
    expect(({} as Record<string, unknown>).A).toBeUndefined();
    expect(Object.getPrototypeOf(dataset.rows[0])).toBe(Object.prototype);
  });

  it("stops reading once the row limit is exceeded instead of parsing the whole file", () => {
    const rows = Array.from({ length: LIMITS.MAX_ROWS + 500 }, (_, i) => `${i},x`).join("\n");
    expect(() => parseCsv(`id,v\n${rows}`, options)).toThrowError(expect.objectContaining({ code: "TOO_MANY_ROWS" }));
  });
});

describe("parseCsv", () => {
  it("auto-detects semicolon delimiters", () => {
    const dataset = parseCsv("Nome;Cidade\nAna;SP\n", options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["Nome", "Cidade"]);
    expect(dataset.rows).toHaveLength(1);
  });

  it("keeps the data of columns with a blank header", () => {
    const dataset = parseCsv("a,,c\n1,2,3\n", options);
    expect(dataset.columns.map((c) => c.name)).toEqual(["a", "Coluna 2", "c"]);
    const second = dataset.columns[1];
    expect(dataset.rows[0][second.id]).toBe("2");
  });

  describe("without a header line", () => {
    const headerless = { ...options, hasHeader: false };

    it("keeps the first line as data and names the columns", () => {
      const dataset = parseCsv("Ana,SP,30\nBia,RJ,25\n", headerless);
      expect(dataset.columns.map((c) => c.name)).toEqual(["Coluna 1", "Coluna 2", "Coluna 3"]);
      expect(dataset.rows).toHaveLength(2);
      expect(dataset.rows.map((row) => row[dataset.columns[0].id])).toEqual(["Ana", "Bia"]);
      expect(dataset.metadata.hasHeader).toBe(false);
    });

    it("pads short lines with empty cells and sizes columns by the widest line", () => {
      const dataset = parseCsv("a,b,c\nd\n", headerless);
      expect(dataset.columns).toHaveLength(3);
      expect(dataset.rows[1][dataset.columns[1].id]).toBeNull();
    });

    it("a single line is one data row, not a header-only file", () => {
      const dataset = parseCsv("Ana,SP\n", headerless);
      expect(dataset.rows).toHaveLength(1);
    });

    it("rejects an empty file and too many columns with typed errors", () => {
      expect(() => parseCsv("\n\n", headerless)).toThrowError(expect.objectContaining({ code: "EMPTY_FILE" }));
      const wide = Array.from({ length: LIMITS.MAX_COLUMNS + 1 }, (_, i) => i).join(",");
      expect(() => parseCsv(wide, headerless)).toThrowError(expect.objectContaining({ code: "TOO_MANY_COLUMNS" }));
    });

    it("reports a quote error on the right line (no header line to skip)", () => {
      expect(() => parseCsv('a,b\n"aberta,1\n', headerless)).toThrowError(
        expect.objectContaining({ code: "INVALID_CSV", message: expect.stringContaining("linha 2") }),
      );
    });

    it("enforces the row limit", () => {
      const lines = Array.from({ length: LIMITS.MAX_ROWS + 1 }, (_, i) => `${i},x`).join("\n");
      expect(() => parseCsv(lines, headerless)).toThrowError(expect.objectContaining({ code: "TOO_MANY_ROWS" }));
    });
  });

  it("rejects a header-only file as empty", () => {
    expect(() => parseCsv("Nome,Cidade\n", options)).toThrowError(
      expect.objectContaining({ code: "EMPTY_FILE" }),
    );
  });

  it("enforces the row limit with a typed error", () => {
    const lines = ["id", ...Array.from({ length: LIMITS.MAX_ROWS + 1 }, (_, i) => String(i))];
    expect(() => parseCsv(lines.join("\n"), options)).toThrowError(
      expect.objectContaining({ code: "TOO_MANY_ROWS" }),
    );
  });

  it("reports unbalanced quotes as INVALID_CSV", () => {
    expect(() => parseCsv('a,b\n"aberta,1\n', options)).toThrowError(
      expect.objectContaining({ code: "INVALID_CSV" }),
    );
  });
});
