import { describe, expect, it } from "vitest";
import { handleParseRequest, toParseFailure } from "./parse-core";
import { parseInWorker } from "./parse-in-worker";
import { SpreadsheetError } from "./errors";

const bytes = (text: string): ArrayBuffer => {
  const u8 = new TextEncoder().encode(text);
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength) as ArrayBuffer;
};

const csv = (text: string) => ({
  buffer: bytes(text),
  fileName: "a.csv",
  fileSizeBytes: text.length,
  kind: "csv" as const,
});

describe("handleParseRequest", () => {
  it("parses a CSV into a dataset", async () => {
    const res = await handleParseRequest(csv("nome,idade\nAna,30\nBia,25\n"));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.dataset.rows).toHaveLength(2);
      expect(res.dataset.columns.map((c) => c.name)).toEqual(["nome", "idade"]);
    }
  });

  it("treats the first line as data when the file has no header", async () => {
    const res = await handleParseRequest({ ...csv("Ana,30\nBia,25\n"), hasHeader: false });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.dataset.columns.map((c) => c.name)).toEqual(["Coluna 1", "Coluna 2"]);
      expect(res.dataset.rows).toHaveLength(2);
      expect(res.dataset.metadata.hasHeader).toBe(false);
    }
  });

  it("returns a typed failure instead of throwing", async () => {
    const res = await handleParseRequest({
      ...csv("x"),
      buffer: new ArrayBuffer(0),
      fileSizeBytes: 0,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBeTruthy();
  });

  it("reports an invalid XLSX with its code", async () => {
    const res = await handleParseRequest({
      buffer: bytes("this is not a zip"),
      fileName: "a.xlsx",
      fileSizeBytes: 16,
      kind: "xlsx",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("INVALID_XLSX");
  });
});

describe("toParseFailure", () => {
  it("keeps the code of a SpreadsheetError and survives structured clone", () => {
    const failure = toParseFailure(new SpreadsheetError("TOO_MANY_ROWS", "muitas linhas"));
    expect(structuredClone(failure)).toEqual({ code: "TOO_MANY_ROWS", message: "muitas linhas" });
  });

  it("maps unknown errors to PARSING_ERROR", () => {
    expect(toParseFailure(new Error("boom"))).toEqual({ code: "PARSING_ERROR", message: "boom" });
    expect(toParseFailure("x").code).toBe("PARSING_ERROR");
  });
});

describe("parseInWorker without Worker support", () => {
  it("falls back to the main thread", async () => {
    expect(typeof Worker).toBe("undefined"); // jsdom has no Worker
    const res = await parseInWorker(csv("a,b\n1,2\n"));
    expect(res.ok).toBe(true);
  });
});
