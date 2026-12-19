import { describe, it, expect } from "vitest";
import { applyClean } from "./clean";
import { makeDataset } from "@/tests/fixtures";

const columns = [
  { id: "c_name", name: "Nome" },
  { id: "c_email", name: "Email" },
  { id: "c_cpf", name: "CPF" },
  { id: "c_cnpj", name: "CNPJ" },
  { id: "c_tags", name: "Tags" },
];

describe("applyClean - TRIM_WHITESPACE", () => {
  it("trims leading/trailing whitespace", () => {
    const dataset = makeDataset(columns, [
      { c_name: "  João  ", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result, changes } = applyClean(dataset, {
      type: "TRIM_WHITESPACE",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(result.rows[0].c_name).toBe("João");
    expect(changes).toHaveLength(1);
    expect(changes[0].before).toBe("  João  ");
    expect(changes[0].after).toBe("João");
  });

  it("leaves already-trimmed values unchanged", () => {
    const dataset = makeDataset(columns, [
      { c_name: "João", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { changes } = applyClean(dataset, {
      type: "TRIM_WHITESPACE",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(changes).toHaveLength(0);
  });
});

describe("applyClean - NORMALIZE_MULTIPLE_SPACES", () => {
  it("collapses multiple spaces", () => {
    const dataset = makeDataset(columns, [
      { c_name: "João   da   Silva", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_MULTIPLE_SPACES",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(result.rows[0].c_name).toBe("João da Silva");
  });
});

describe("applyClean - NORMALIZE_CASE", () => {
  it("uppercases", () => {
    const dataset = makeDataset(columns, [
      { c_name: "joão", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_CASE",
      mode: "UPPER",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(result.rows[0].c_name).toBe("JOÃO");
  });

  it("lowercases", () => {
    const dataset = makeDataset(columns, [
      { c_name: "JOÃO", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_CASE",
      mode: "LOWER",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(result.rows[0].c_name).toBe("joão");
  });

  it("title-cases", () => {
    const dataset = makeDataset(columns, [
      { c_name: "joão da silva", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_CASE",
      mode: "TITLE",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    });
    expect(result.rows[0].c_name).toBe("João da Silva");
  });
});

describe("applyClean - NORMALIZE_DOCUMENT", () => {
  it("normalizes a CPF", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "", c_cpf: "52998224725", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_DOCUMENT",
      columns: [{ columnId: "c_cpf", columnName: "CPF" }],
    });
    expect(result.rows[0].c_cpf).toBe("529.982.247-25");
  });

  it("normalizes a CNPJ", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "", c_cpf: "", c_cnpj: "11222333000181", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "NORMALIZE_DOCUMENT",
      columns: [{ columnId: "c_cnpj", columnName: "CNPJ" }],
    });
    expect(result.rows[0].c_cnpj).toBe("11.222.333/0001-81");
  });
});

describe("applyClean - VALIDATE_EMAIL", () => {
  it("nulls out an invalid email", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "not-an-email", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "VALIDATE_EMAIL",
      columns: [{ columnId: "c_email", columnName: "Email" }],
    });
    expect(result.rows[0].c_email).toBeNull();
  });

  it("keeps a valid email", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "user@example.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "VALIDATE_EMAIL",
      columns: [{ columnId: "c_email", columnName: "Email" }],
    });
    expect(result.rows[0].c_email).toBe("user@example.com");
  });
});

describe("applyClean - RENAME_COLUMN", () => {
  it("renames a column", () => {
    const dataset = makeDataset(columns, []);
    const { dataset: result } = applyClean(dataset, {
      type: "RENAME_COLUMN",
      columnId: "c_name",
      from: "Nome",
      to: "Nome Completo",
    });
    expect(result.columns.find((c) => c.id === "c_name")?.name).toBe("Nome Completo");
  });

  it("refuses a name another column already has (lookups by name would become ambiguous)", () => {
    const dataset = makeDataset(columns, []);
    expect(() =>
      applyClean(dataset, { type: "RENAME_COLUMN", columnId: "c_name", from: "Nome", to: " email " }),
    ).toThrow(/Já existe uma coluna chamada/);
  });

  it("refuses a blank name but allows changing only the capitalization of its own name", () => {
    const dataset = makeDataset(columns, []);
    expect(() =>
      applyClean(dataset, { type: "RENAME_COLUMN", columnId: "c_name", from: "Nome", to: "   " }),
    ).toThrow(/não pode ser vazio/);
    const { dataset: result } = applyClean(dataset, { type: "RENAME_COLUMN", columnId: "c_name", from: "Nome", to: "NOME" });
    expect(result.columns.find((c) => c.id === "c_name")?.name).toBe("NOME");
  });
});

describe("applyClean - DROP_FULLY_EMPTY_ROWS", () => {
  it("drops rows where every cell is empty", () => {
    const dataset = makeDataset(columns, [
      { c_name: "João", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
      { c_name: "", c_email: "", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, { type: "DROP_FULLY_EMPTY_ROWS" });
    expect(result.rows).toHaveLength(1);
  });
});

describe("applyClean - FILTER_ROWS", () => {
  it("keeps only rows matching the value", () => {
    const dataset = makeDataset(columns, [
      { c_name: "João", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
      { c_name: "Maria", c_email: "c@d.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "FILTER_ROWS",
      columnId: "c_name",
      columnName: "Nome",
      equals: "João",
    });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].c_name).toBe("João");
  });
});

describe("applyClean - NORMALIZE_DOCUMENT with numeric cells", () => {
  it("restores the leading zero of a CPF stored as a number and formats it", () => {
    const dataset = makeDataset([{ id: "doc", name: "CPF" }], [{ doc: 4252011043 }, { doc: 52998224725 }, { doc: 1234567891 }]);
    const { dataset: result, changes } = applyClean(dataset, {
      type: "NORMALIZE_DOCUMENT",
      columns: [{ columnId: "doc", columnName: "CPF" }],
    });
    expect(result.rows.map((row) => row.doc)).toEqual(["042.520.110-43", "529.982.247-25", 1234567891]);
    expect(changes).toHaveLength(2);
  });
});

describe("applyClean - SORT_ROWS", () => {
  it("sorts ascending", () => {
    const dataset = makeDataset(columns, [
      { c_name: "Maria", c_email: "c@d.com", c_cpf: "", c_cnpj: "", c_tags: "" },
      { c_name: "João", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "SORT_ROWS",
      columnId: "c_name",
      columnName: "Nome",
      direction: "ASC",
    });
    expect(result.rows[0].c_name).toBe("João");
    expect(result.rows[1].c_name).toBe("Maria");
  });

  it("sorts descending", () => {
    const dataset = makeDataset(columns, [
      { c_name: "João", c_email: "a@b.com", c_cpf: "", c_cnpj: "", c_tags: "" },
      { c_name: "Maria", c_email: "c@d.com", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "SORT_ROWS",
      columnId: "c_name",
      columnName: "Nome",
      direction: "DESC",
    });
    expect(result.rows[0].c_name).toBe("Maria");
  });
});

describe("applyClean - SORT_ROWS by value", () => {
  const sortBy = (values: Array<string | number | null>, direction: "ASC" | "DESC" = "ASC") => {
    const dataset = makeDataset([{ id: "v", name: "V" }], values.map((v) => ({ v })));
    const { dataset: result } = applyClean(dataset, { type: "SORT_ROWS", columnId: "v", columnName: "V", direction });
    return result.rows.map((row) => row.v);
  };

  it("orders numbers by value, including negatives and decimal commas", () => {
    expect(sortBy(["-5", "3", "-10", "2,5", "10"])).toEqual(["-10", "-5", "2,5", "3", "10"]);
    expect(sortBy([10, 2, "1,5"])).toEqual(["1,5", 2, 10]);
  });

  it("orders dates chronologically, not alphabetically", () => {
    expect(sortBy(["01/02/2024", "31/01/2024", "15/12/2023"])).toEqual(["15/12/2023", "31/01/2024", "01/02/2024"]);
  });

  it("orders date-times by day and then by time of day", () => {
    expect(sortBy(["2024-01-02 09:00:00", "2024-01-01 23:59:59", "2024-01-02 08:30:00"])).toEqual([
      "2024-01-01 23:59:59",
      "2024-01-02 08:30:00",
      "2024-01-02 09:00:00",
    ]);
  });

  it("puts empty cells first when ascending and last when descending", () => {
    expect(sortBy(["b", null, "a"])).toEqual([null, "a", "b"]);
    expect(sortBy(["b", null, "a"], "DESC")).toEqual(["b", "a", null]);
  });

  it("is stable for equal keys", () => {
    const dataset = makeDataset(
      [{ id: "k", name: "K" }, { id: "n", name: "N" }],
      [{ k: "x", n: 1 }, { k: "x", n: 2 }, { k: "a", n: 3 }],
    );
    const { dataset: result } = applyClean(dataset, { type: "SORT_ROWS", columnId: "k", columnName: "K", direction: "ASC" });
    expect(result.rows.map((row) => row.n)).toEqual([3, 1, 2]);
  });

  it("sorts 50,000 rows well within a second or two", () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => ({ v: `Cliente ${(i * 7919) % 50_000}` }));
    const dataset = makeDataset([{ id: "v", name: "V" }], rows);
    const started = performance.now();
    applyClean(dataset, { type: "SORT_ROWS", columnId: "v", columnName: "V", direction: "ASC" });
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("applyClean - SPLIT_BY_VALUE", () => {
  it("splits a delimited value into a comma-separated list", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "", c_cpf: "", c_cnpj: "", c_tags: "a;b;c" },
    ]);
    const { dataset: result } = applyClean(dataset, {
      type: "SPLIT_BY_VALUE",
      columnId: "c_tags",
      columnName: "Tags",
      delimiter: ";",
    });
    expect(result.rows[0].c_tags).toBe("a, b, c");
  });
});
describe("applyClean - TITLE case with accents", () => {
  const run = (value: string) => {
    const dataset = makeDataset(columns, [
      { c_name: value, c_email: "", c_cpf: "", c_cnpj: "", c_tags: "" },
    ]);
    return applyClean(dataset, {
      type: "NORMALIZE_CASE",
      mode: "TITLE",
      columns: [{ columnId: "c_name", columnName: "Nome" }],
    }).dataset.rows[0].c_name;
  };

  it("capitalizes names that start with an accented letter", () => {
    expect(run("ÁLVARO ÉRICA")).toBe("Álvaro Érica");
    expect(run("érica ângela")).toBe("Érica Ângela");
  });

  it("capitalizes after hyphens and keeps apostrophes inside a word", () => {
    expect(run("ana-maria")).toBe("Ana-Maria");
    expect(run("o'brien")).toBe("O'brien");
  });
});

describe("applyClean - NORMALIZE_DOCUMENT with numeric cells", () => {
  it("formats a CPF stored as a number", () => {
    const dataset = makeDataset(columns, [
      { c_name: "", c_email: "", c_cpf: 52998224725, c_cnpj: "", c_tags: "" },
    ]);
    const { dataset: result, changes } = applyClean(dataset, {
      type: "NORMALIZE_DOCUMENT",
      columns: [{ columnId: "c_cpf", columnName: "CPF" }],
    });
    expect(result.rows[0].c_cpf).toBe("529.982.247-25");
    expect(changes).toHaveLength(1);
    expect(changes[0].before).toBe(52998224725);
  });
});

describe("applyClean - TITLE case keeps Portuguese particles lower case", () => {
  const run = (value: string) =>
    applyClean(
      makeDataset(columns, [{ c_name: value, c_email: "", c_cpf: "", c_cnpj: "", c_tags: "" }]),
      { type: "NORMALIZE_CASE", mode: "TITLE", columns: [{ columnId: "c_name", columnName: "Nome" }] },
    ).dataset.rows[0].c_name;

  it("keeps da/de/do/das/dos/e lower case inside a name", () => {
    expect(run("MARIA DA SILVA")).toBe("Maria da Silva");
    expect(run("josé dos santos e souza")).toBe("José dos Santos e Souza");
    expect(run("ana de oliveira")).toBe("Ana de Oliveira");
  });

  it("capitalizes a particle that opens the text, and leaves other words alone", () => {
    expect(run("DE LUCA")).toBe("De Luca");
    expect(run("deivid")).toBe("Deivid");
    expect(run("edna")).toBe("Edna");
  });

  it("does not change a name that is already right", () => {
    expect(run("Maria da Silva")).toBe("Maria da Silva");
  });
});
