import { describe, it, expect } from "vitest";
import { computeColumnStats, computeRowStats, sampleRows } from "./column-stats";
import { AiPrivacyError, sanitizeDatasetProfiles } from "./sanitize-ai-context";
import { profileDataset } from "@/lib/profiler/profile-dataset";
import { aiPlanRequestSchema } from "@/schemas/ai-plan";
import { makeDataset } from "@/tests/fixtures";
import { LIMITS } from "@/config/limits";

const rowsOf = (column: string, values: Array<string | number | null>) =>
  values.map((value) => ({ [column]: value }));

describe("computeColumnStats", () => {
  it("counts whitespace problems", () => {
    const stats = computeColumnStats(rowsOf("c", [" a", "b ", "c  d", "ok", null]), "c");
    expect(stats.edgeWhitespace).toBe(2);
    expect(stats.multipleSpaces).toBe(1);
  });

  it("classifies letter case, ignoring values without letters", () => {
    const stats = computeColumnStats(rowsOf("c", ["ANA", "bia", "Carla", "123", "ÁLVARO"]), "c");
    expect(stats.allUpper).toBe(2);
    expect(stats.allLower).toBe(1);
    expect(stats.mixedCase).toBe(1);
  });

  it("counts valid emails, documents and phones", () => {
    const stats = computeColumnStats(
      rowsOf("c", ["a@b.com", "invalido", "529.982.247-25", "11.222.333/0001-81", "(11) 98888-7777", 11988887777]),
      "c",
    );
    expect(stats.validEmail).toBe(1);
    expect(stats.validCpf).toBe(1);
    expect(stats.validCnpj).toBe(1);
    expect(stats.validPhone).toBe(2);
  });

  it("tells date formats apart", () => {
    const stats = computeColumnStats(
      rowsOf("c", ["15/01/2024", "2024-01-15", "12/31/2024", "31/12/2024", "32/13/2024"]),
      "c",
    );
    expect(stats.dateBr).toBe(2);
    expect(stats.dateIso).toBe(1);
    expect(stats.dateUs).toBe(1);
  });

  it("counts numeric-looking values", () => {
    const stats = computeColumnStats(rowsOf("c", ["10", "-3,5", "1.5", "abc", 7]), "c");
    expect(stats.numeric).toBe(4);
  });
});

describe("computeRowStats", () => {
  it("counts empty and repeated rows", () => {
    const rows = [
      { a: "1", b: "x" },
      { a: "1", b: "x" },
      { a: null, b: "" },
      { a: "2", b: "y" },
    ];
    expect(computeRowStats(rows, ["a", "b"])).toEqual({ emptyRows: 1, duplicateRows: 1 });
  });
});

describe("sampleRows", () => {
  it("returns every row for small datasets and a bounded, even sample for big ones", () => {
    const small = makeDataset([{ id: "c", name: "C" }], rowsOf("c", ["a", "b"]));
    expect(sampleRows(small)).toBe(small.rows);

    const total = LIMITS.MAX_AI_STATS_ROWS * 3;
    const big = makeDataset([{ id: "c", name: "C" }], rowsOf("c", Array.from({ length: total }, (_, i) => String(i))));
    const sample = sampleRows(big);
    expect(sample).toHaveLength(LIMITS.MAX_AI_STATS_ROWS);
    expect(sample[0].c).toBe("0");
    expect(Number(sample[sample.length - 1].c)).toBeGreaterThan(total * 0.9);
  });
});

describe("sanitizeDatasetProfiles - privacy", () => {
  const SECRETS = ["Maria Segredo", "segredo@example.com", "529.982.247-25", "(11) 98888-7777"];
  const dataset = makeDataset(
    [
      { id: "col_nome_0", name: "Nome" },
      { id: "col_email_1", name: "Email" },
      { id: "col_cpf_2", name: "CPF" },
      { id: "col_tel_3", name: "Telefone" },
    ],
    [
      { col_nome_0: SECRETS[0], col_email_1: SECRETS[1], col_cpf_2: SECRETS[2], col_tel_3: SECRETS[3] },
      { col_nome_0: "  Outro Nome ", col_email_1: "x@y.com", col_cpf_2: "111.444.777-35", col_tel_3: "1133334444" },
      { col_nome_0: "Terceiro", col_email_1: "z@y.com", col_cpf_2: "52998224725", col_tel_3: "11999998888" },
    ],
  );

  const [profile] = sanitizeDatasetProfiles([{ profile: profileDataset(dataset), dataset }]);
  const payload = JSON.stringify(profile);

  it("never includes any cell value", () => {
    for (const secret of SECRETS) expect(payload).not.toContain(secret);
    for (const value of ["Outro Nome", "x@y.com", "111.444.777-35", "1133334444", "Terceiro"]) {
      expect(payload).not.toContain(value);
    }
  });

  it("never includes the file name, which often carries people or company names", () => {
    const named = makeDataset([{ id: "c", name: "Nome" }], [{ c: "a" }], { name: "clientes_joao_silva.xlsx" });
    const [named_profile] = sanitizeDatasetProfiles([{ profile: profileDataset(named), dataset: named }]);
    expect(JSON.stringify(named_profile)).not.toContain("joao");
    expect(JSON.stringify(named_profile)).not.toContain(".xlsx");
  });

  it("describes the data through counts only", () => {
    const email = profile.columns.find((c) => c.name === "Email");
    expect(email?.stats?.validEmail).toBe(3);
    const nome = profile.columns.find((c) => c.name === "Nome");
    expect(nome?.stats?.edgeWhitespace).toBe(1);
    expect(profile.sampleSize).toBe(3);
    expect(profile.duplicateRows).toBe(0);
  });

  it("refuses to describe a file whose 'column names' are really a data row", () => {
    // A headerless file: the first record became the header.
    const headerless = makeDataset(
      [
        { id: "col_maria_0", name: "Maria Segredo" },
        { id: "col_email_1", name: "segredo@example.com" },
        { id: "col_cpf_2", name: "529.982.247-25" },
      ],
      [{ col_maria_0: "Ana", col_email_1: "ana@example.com", col_cpf_2: "111.444.777-35" }],
    );
    const attempt = () => sanitizeDatasetProfiles([{ profile: profileDataset(headerless), dataset: headerless }]);

    expect(attempt).toThrowError(AiPrivacyError);
    // The message explains the fix and never repeats what it is protecting.
    try {
      attempt();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("Primeira linha é cabeçalho");
      for (const secret of ["segredo@example.com", "529.982.247-25", "Maria Segredo"]) {
        expect(message).not.toContain(secret);
      }
      expect((error as AiPrivacyError).columnCount).toBe(2);
    }
  });

  it("still accepts ordinary headers, including ones that mention e-mail, CPF and phone", () => {
    expect(() => sanitizeDatasetProfiles([{ profile: profileDataset(dataset), dataset }])).not.toThrow();
  });

  it("makes the request schema refuse such a column name too (server side)", () => {
    const withLeak = { ...profile, columns: [{ ...profile.columns[0], name: "segredo@example.com" }] };
    expect(aiPlanRequestSchema.safeParse({ prompt: "x", datasets: [withLeak] }).success).toBe(false);
  });

  it("produces a profile the request schema accepts", () => {
    const parsed = aiPlanRequestSchema.safeParse({ prompt: "x", datasets: [profile] });
    expect(parsed.success).toBe(true);
  });

  it("stays compatible with clients that send no stats", () => {
    const legacy = {
      datasetId: "d",
      name: "a.csv",
      rowCount: 1,
      columnCount: 1,
      columns: [{ columnId: "c", name: "C", inferredType: "string", nonEmpty: 1, empty: 0, unique: 1 }],
    };
    expect(aiPlanRequestSchema.safeParse({ prompt: "x", datasets: [legacy] }).success).toBe(true);
  });
});
