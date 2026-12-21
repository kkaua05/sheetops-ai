// @vitest-environment node
import { describe, it, expect, afterEach, vi } from "vitest";
import { exportCsv } from "./export-csv";
import { makeDataset } from "@/tests/fixtures";

let captured: Blob | null = null;

function stubObjectUrl() {
  captured = null;
  vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
    captured = blob as Blob;
    return "blob:test";
  });
}

afterEach(() => vi.restoreAllMocks());

describe("exportCsv", () => {
  it("starts with a UTF-8 BOM so Excel shows accents correctly", async () => {
    stubObjectUrl();
    exportCsv(makeDataset([{ id: "c", name: "Nome" }], [{ c: "João" }]), { baseName: "x" });

    const raw = new Uint8Array(await captured!.arrayBuffer());
    expect(Array.from(raw.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(raw)).toContain("João");
  });

  it("neutralizes formula prefixes, including tab and carriage return, and reports them", () => {
    stubObjectUrl();
    const dataset = makeDataset(
      [{ id: "c", name: "Valor" }],
      [{ c: "=1+1" }, { c: "\t=cmd" }, { c: "\r@x" }, { c: "normal" }],
    );
    const result = exportCsv(dataset, { baseName: "x" });

    expect(result.protectedCells.map((cell) => cell.original)).toEqual(["=1+1", "\t=cmd", "\r@x"]);
    expect(result.rowCount).toBe(4);
  });

  it("keeps negative amounts and +country-code phones intact (no quote, not reported)", async () => {
    stubObjectUrl();
    const dataset = makeDataset(
      [{ id: "v", name: "Valor" }, { id: "t", name: "Telefone" }],
      [
        { v: "-149.90", t: "+55 (11) 99999-8888" },
        { v: "-1.234,56", t: "+5511999998888" },
        { v: "-2+3", t: "+1+1" },
      ],
    );
    const result = exportCsv(dataset, { baseName: "x" });

    const lines = new TextDecoder().decode(await captured!.arrayBuffer()).replace(/^\uFEFF/, "").split("\r\n");
    expect(lines[1]).toBe("-149.90,+55 (11) 99999-8888");
    expect(lines[2]).toBe('"-1.234,56",+5511999998888');
    // Real arithmetic is still neutralized, and only that is reported.
    expect(lines[3]).toBe("'-2+3,'+1+1");
    expect(result.protectedCells.map((cell) => cell.original)).toEqual(["-2+3", "+1+1"]);
  });

  it("neutralizes formulas in column headers too, reporting them as row -1", async () => {
    stubObjectUrl();
    const dataset = makeDataset([{ id: "c", name: '=HYPERLINK("http://x")' }, { id: "d", name: "Nome" }], [{ c: "1", d: "Ana" }]);
    const result = exportCsv(dataset, { baseName: "x" });

    const text = new TextDecoder().decode(await captured!.arrayBuffer());
    expect(text.split("\r\n")[0]).toBe(`"'=HYPERLINK(""http://x"")",Nome`);
    expect(result.protectedCells).toHaveLength(1);
    expect(result.protectedCells[0]).toMatchObject({ rowIndex: -1, columnId: "c" });
  });

  it("quotes fields containing the delimiter, quotes or line breaks", async () => {
    stubObjectUrl();
    exportCsv(makeDataset([{ id: "c", name: "Texto" }], [{ c: 'a,"b"\nc' }]), { baseName: "x" });

    const text = new TextDecoder().decode(await captured!.arrayBuffer());
    expect(text).toContain('"a,""b""\nc"');
  });
});
