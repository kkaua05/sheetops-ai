import { describe, expect, it } from "vitest";
import { joinDatasets, type JoinOptions } from "./join-datasets";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";

const clientes = makeDataset(
  [
    { id: "a_cpf", name: "CPF" },
    { id: "a_nome", name: "Nome" },
  ],
  [
    { a_cpf: "529.982.247-25", a_nome: "Ana" },
    { a_cpf: "111.444.777-35", a_nome: "Bruno" },
    { a_cpf: "390.533.447-05", a_nome: "Carla" },
    { a_cpf: null, a_nome: "Sem CPF" },
  ],
  { name: "clientes.csv" },
);

const pedidos = makeDataset(
  [
    { id: "b_doc", name: "Documento" },
    { id: "b_valor", name: "Valor" },
    { id: "b_nome", name: "Nome" },
  ],
  [
    { b_doc: "52998224725", b_valor: "100", b_nome: "pedido-1" },
    { b_doc: "11144477735", b_valor: "250", b_nome: "pedido-2" },
    { b_doc: "11144477735", b_valor: "300", b_nome: "pedido-3" },
    { b_doc: "99999999999", b_valor: "1", b_nome: "orfao" },
    { b_doc: null, b_valor: "7", b_nome: "sem-doc" },
  ],
  { name: "pedidos.csv" },
);

const base: JoinOptions = {
  leftKeys: ["CPF"],
  rightKeys: ["Documento"],
  type: "left",
  onMultiple: "first",
  normalize: { trim: true, caseInsensitive: true, normalizeDocuments: true },
};

const col = (result: ReturnType<typeof joinDatasets>, name: string) =>
  result.dataset.columns.find((column) => column.name === name)!.id;

describe("joinDatasets", () => {
  it("adds the right file's columns to every left row (a left join), keeping order", () => {
    const result = joinDatasets(clientes, pedidos, base);
    expect(result.rows).toBe(4);
    expect(result.dataset.rows.map((row) => row.a_nome)).toEqual(["Ana", "Bruno", "Carla", "Sem CPF"]);
    const valor = col(result, "Valor");
    expect(result.dataset.rows.map((row) => row[valor])).toEqual(["100", "250", null, null]);
    expect(result.matched).toBe(2);
    expect(result.unmatchedLeft).toBe(2);
  });

  it("matches keys across punctuation only when asked to", () => {
    const exact = joinDatasets(clientes, pedidos, { ...base, normalize: undefined });
    expect(exact.matched).toBe(0);
    const digits = joinDatasets(clientes, pedidos, base);
    expect(digits.matched).toBe(2);
  });

  it("an inner join keeps only the rows that found a match", () => {
    const result = joinDatasets(clientes, pedidos, { ...base, type: "inner" });
    expect(result.rows).toBe(2);
    expect(result.dataset.rows.map((row) => row.a_nome)).toEqual(["Ana", "Bruno"]);
    expect(result.warnings.join(" ")).toContain("deixadas de fora");
  });

  it("uses the first match by default and says it did, instead of guessing silently", () => {
    const result = joinDatasets(clientes, pedidos, base);
    const valor = col(result, "Valor");
    expect(result.dataset.rows[1][valor]).toBe("250");
    expect(result.multiple).toBe(1);
    expect(result.warnings.some((w) => w.includes("foi usada a primeira"))).toBe(true);
  });

  it("can repeat the left row once per match", () => {
    const result = joinDatasets(clientes, pedidos, { ...base, onMultiple: "all" });
    expect(result.rows).toBe(5);
    const valor = col(result, "Valor");
    const bruno = result.dataset.rows.filter((row) => row.a_nome === "Bruno");
    expect(bruno.map((row) => row[valor])).toEqual(["250", "300"]);
    expect(result.multiple).toBe(1);
  });

  it("never matches rows whose key is empty, on either side", () => {
    const left = makeDataset([{ id: "k", name: "Chave" }], [{ k: null }, { k: "  " }, { k: "x" }]);
    const right = makeDataset(
      [
        { id: "k", name: "Chave" },
        { id: "v", name: "Valor" },
      ],
      [
        { k: null, v: "vazio" },
        { k: "x", v: "ok" },
      ],
    );
    const result = joinDatasets(left, right, { leftKeys: ["Chave"], rightKeys: ["Chave"], type: "left", onMultiple: "first" });
    const v = col(result, "Valor");
    expect(result.dataset.rows.map((row) => row[v])).toEqual([null, null, "ok"]);
    expect(result.matched).toBe(1);
    // Blank keys are not "a key that was not found".
    expect(result.unmatchedLeftSamples).toEqual([]);
  });

  it("reports the right rows nobody used and a sample of the keys that were not found", () => {
    const result = joinDatasets(clientes, pedidos, base);
    expect(result.unmatchedRight).toBe(2);
    expect(result.unmatchedLeftSamples).toEqual(["390.533.447-05"]);
  });

  it("pairs differently named and composite keys by position", () => {
    const left = makeDataset(
      [
        { id: "c", name: "Cliente" },
        { id: "m", name: "Mês" },
      ],
      [
        { c: "Ana", m: "01" },
        { c: "Ana", m: "02" },
      ],
    );
    const right = makeDataset(
      [
        { id: "x", name: "Nome" },
        { id: "y", name: "Periodo" },
        { id: "z", name: "Total" },
      ],
      [
        { x: "ana", y: "02", z: "20" },
        { x: "ana", y: "01", z: "10" },
      ],
    );
    const result = joinDatasets(left, right, {
      leftKeys: ["Cliente", "Mês"],
      rightKeys: ["Nome", "Periodo"],
      type: "left",
      onMultiple: "first",
      normalize: { trim: true, caseInsensitive: true },
    });
    const total = col(result, "Total");
    expect(result.dataset.rows.map((row) => row[total])).toEqual(["10", "20"]);
    expect(result.addedColumns).toEqual(["Total"]);
  });

  it("keeps column names unique when both files have the same one", () => {
    const result = joinDatasets(clientes, pedidos, base);
    expect(result.dataset.columns.map((column) => column.name)).toEqual(["CPF", "Nome", "Valor", "Nome (pedidos)"]);
    const again = joinDatasets(result.dataset, pedidos, {
      ...base,
      leftKeys: ["CPF"],
    });
    const names = again.dataset.columns.map((column) => column.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(again.addedColumns).toEqual(["Valor (pedidos)", "Nome (pedidos) 2"]);
  });

  it("brings only the chosen columns", () => {
    const result = joinDatasets(clientes, pedidos, { ...base, bringColumns: ["Valor"] });
    expect(result.addedColumns).toEqual(["Valor"]);
    expect(result.dataset.columns).toHaveLength(3);
  });

  it("does not modify its inputs and gives new column ids", () => {
    const before = JSON.stringify([clientes, pedidos]);
    const result = joinDatasets(clientes, pedidos, base);
    expect(JSON.stringify([clientes, pedidos])).toBe(before);
    expect(result.dataset.id).not.toBe(clientes.id);
    const ids = result.dataset.columns.map((column) => column.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(result.dataset.name).toBe("clientes + pedidos");
  });

  describe("refuses bad requests with a clear message", () => {
    it("missing, mismatched or unknown keys", () => {
      expect(() => joinDatasets(clientes, pedidos, { ...base, leftKeys: [], rightKeys: [] })).toThrow(/ao menos uma coluna-chave/);
      expect(() => joinDatasets(clientes, pedidos, { ...base, leftKeys: ["CPF", "Nome"] })).toThrow(/correspondente/);
      expect(() => joinDatasets(clientes, pedidos, { ...base, rightKeys: ["Fantasma"] })).toThrow(/"Fantasma" não existe/);
      expect(() => joinDatasets(clientes, pedidos, { ...base, leftKeys: ["Fantasma"] })).toThrow(/arquivo A/);
    });

    it("nothing to bring", () => {
      expect(() => joinDatasets(clientes, makeDataset([{ id: "d", name: "Documento" }], []), base)).toThrow(/Não há colunas/);
    });

    it("a result over the row limit, before building anything", () => {
      const big = makeDataset(
        [{ id: "k", name: "K" }],
        Array.from({ length: LIMITS.MAX_ROWS / 2 + 1 }, () => ({ k: "same" })),
      );
      const twins = makeDataset(
        [
          { id: "k", name: "K" },
          { id: "v", name: "V" },
        ],
        [
          { k: "same", v: "1" },
          { k: "same", v: "2" },
        ],
      );
      const options: JoinOptions = { leftKeys: ["K"], rightKeys: ["K"], type: "left", onMultiple: "all" };
      expect(() => joinDatasets(big, twins, options)).toThrow(/limite é/);
      // The same join is fine when only the first match is used.
      expect(joinDatasets(big, twins, { ...options, onMultiple: "first" }).rows).toBe(big.rows.length);
    });

    it("a result over the column limit", () => {
      const wide = makeDataset(
        Array.from({ length: LIMITS.MAX_COLUMNS }, (_, i) => ({ id: `c${i}`, name: `C${i}` })),
        [{}],
      );
      expect(() =>
        joinDatasets(wide, pedidos, { leftKeys: ["C0"], rightKeys: ["Documento"], type: "left", onMultiple: "first" }),
      ).toThrow(/colunas e o limite/);
    });
  });
});
