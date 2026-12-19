// @vitest-environment node
import { beforeAll, describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { assertSafeXlsxArchive } from "./zip-guard";
import { parseXlsx } from "./parse-xlsx";
import { SpreadsheetError } from "./errors";
import { LIMITS } from "@/config/limits";

async function validXlsx(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("S").addRows([["Nome"], ["Ana"]]);
  const out = await workbook.xlsx.writeBuffer();
  const copy = new Uint8Array(out.byteLength);
  copy.set(new Uint8Array(out as ArrayBuffer));
  return copy.buffer;
}

const codeOf = (fn: () => void): string | undefined => {
  try {
    fn();
  } catch (error) {
    return error instanceof SpreadsheetError ? error.code : "OTHER";
  }
  return undefined;
};

/** Offset of the first central-directory entry. */
function firstCentralEntry(buffer: ArrayBuffer): number {
  const view = new DataView(buffer);
  for (let i = 0; i < view.byteLength - 4; i++) if (view.getUint32(i, true) === 0x02014b50) return i;
  throw new Error("no central entry");
}

let awaitedBuffer: ArrayBuffer;
beforeAll(async () => {
  awaitedBuffer = await validXlsx();
});

describe("assertSafeXlsxArchive", () => {
  it("accepts a real workbook", () => {
    expect(codeOf(() => assertSafeXlsxArchive(awaitedBuffer))).toBeUndefined();
  });

  it("rejects files that are not zip archives (renamed or garbage)", () => {
    const text = new TextEncoder().encode("Nome,Cidade\nAna,SP\n").buffer as ArrayBuffer;
    expect(codeOf(() => assertSafeXlsxArchive(text))).toBe("INVALID_XLSX");
    expect(codeOf(() => assertSafeXlsxArchive(new ArrayBuffer(0)))).toBe("INVALID_XLSX");
    expect(codeOf(() => assertSafeXlsxArchive(new ArrayBuffer(100)))).toBe("INVALID_XLSX");
  });

  it("rejects a truncated archive", () => {
    expect(codeOf(() => assertSafeXlsxArchive(awaitedBuffer.slice(0, Math.floor(awaitedBuffer.byteLength / 2))))).toBe("INVALID_XLSX");
  });

  it("rejects an archive that declares an absurd uncompressed size (zip bomb)", () => {
    const bomb = awaitedBuffer.slice(0);
    new DataView(bomb).setUint32(firstCentralEntry(bomb) + 24, 0xfffffff0, true);
    expect(codeOf(() => assertSafeXlsxArchive(bomb))).toBe("FILE_TOO_LARGE");
  });

  it("counts the SUM of entries, not just the biggest one", () => {
    const bomb = awaitedBuffer.slice(0);
    const view = new DataView(bomb);
    // Every entry declares just under the cap: no single one is over it.
    let cursor = firstCentralEntry(bomb);
    const each = Math.floor((LIMITS.MAX_XLSX_UNCOMPRESSED_MB * 1024 * 1024) / 2) + 1;
    for (let i = 0; i < 3; i++) {
      if (view.getUint32(cursor, true) !== 0x02014b50) break;
      view.setUint32(cursor + 24, each, true);
      cursor += 46 + view.getUint16(cursor + 28, true) + view.getUint16(cursor + 30, true) + view.getUint16(cursor + 32, true);
    }
    expect(codeOf(() => assertSafeXlsxArchive(bomb))).toBe("FILE_TOO_LARGE");
  });

  it("is enforced by parseXlsx before any parsing happens", async () => {
    const bomb = awaitedBuffer.slice(0);
    new DataView(bomb).setUint32(firstCentralEntry(bomb) + 24, 0xfffffff0, true);
    await expect(parseXlsx(bomb, { fileName: "b.xlsx", fileSizeBytes: bomb.byteLength })).rejects.toMatchObject({ code: "FILE_TOO_LARGE" });
  });
});
