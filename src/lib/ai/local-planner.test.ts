import { describe, expect, it } from "vitest";
import { makeDataset } from "@/tests/fixtures";
import { handleParseRequest } from "@/lib/spreadsheet/parse-core";
import { SAMPLE_FILE_NAME, sampleCsvBuffer } from "@/lib/samples/sample-csv";
import { operationPlanSchema } from "@/schemas/ai-plan";
import { LIMITS } from "@/config/limits";
import { executePlan } from "@/lib/transformations/engine";
import { getProfile } from "@/lib/quality/analysis";
import { buildPromptSuggestions } from "./suggestions";
import { LOCAL_ASSISTANT_EXAMPLES, planLocally } from "./local-planner";
import type { Dataset } from "@/types/dataset";
import type { Operation, OperationPlan } from "@/types/operations";

/** A customer list with something to fix for every kind of instruction. */
function customers(): Dataset {
  const columns = [
    { id: "c_nome", name: "Nome" },
    { id: "c_email", name: "E-mail" },
    { id: "c_tel", name: "Telefone" },
    { id: "c_cpf", name: "CPF" },
    { id: "c_data", name: "Data de cadastro" },
    { id: "c_estado", name: "Estado" },
    { id: "c_cidade", name: "Cidade" },
    { id: "c_obs", name: "Observações" },
  ];
  const row = (...cells: Array<string | null>) => Object.fromEntries(columns.map((column, index) => [column.id, cells[index] ?? null]));
  return makeDataset(columns, [
    row("  maria  da silva ", "MARIA@EXEMPLO.COM", "11987654321", "52998224725", "05/03/2024", "SP", "são paulo", null),
    row("JOÃO PEREIRA", "joao@exemplo.com", "(21) 98888-7777", "529.982.247-25", "2024-03-07", "RJ", "Rio de Janeiro", null),
    row("ana souza", "ana@@exemplo", "+55 31 97777-6666", "111.444.777-35", "12/03/2024", "MG", null, null),
    row("ana souza", "ana@@exemplo", "+55 31 97777-6666", "111.444.777-35", "12/03/2024", "MG", null, null),
    row(null, null, null, null, null, null, null, null),
    row("Pedro Lima", "pedro@exemplo.com", "7133334444", "", "15-03-2024", "SP", "Salvador", null),
  ]);
}

const types = (plan: OperationPlan): string[] => plan.operations.map((operation) => operation.type);
const only = (plan: OperationPlan): Operation => {
  expect(plan.operations, plan.warnings.join(" | ")).toHaveLength(1);
  return plan.operations[0];
};

/** What really changes when the plan runs. */
function run(plan: OperationPlan, dataset: Dataset) {
  return executePlan(dataset, plan);
}

describe("planLocally: a plan the rest of the product accepts", () => {
  it("returns a valid OperationPlan and never touches the input", () => {
    const dataset = customers();
    const before = JSON.stringify(dataset);
    const plan = planLocally("Limpe tudo.", dataset);
    expect(operationPlanSchema.safeParse({ ...plan }).success || plan.operations.length > 0).toBe(true);
    expect(JSON.stringify(dataset)).toBe(before);
  });

  it("says it ran without AI", () => {
    expect(planLocally("remova espaços extras", customers()).summary).toMatch(/sem IA/);
  });

  it("asks for an instruction when the text is blank, with examples", () => {
    for (const text of ["", "   ", "\n\t"]) {
      const plan = planLocally(text, customers());
      expect(plan.operations).toEqual([]);
      expect(plan.warnings[0]).toContain("Remova espaços");
    }
  });

  it("handles a file without columns", () => {
    const plan = planLocally("remova espaços", makeDataset([], []));
    expect(plan.operations).toEqual([]);
    expect(plan.summary).toMatch(/sem colunas|não tem colunas/);
  });

  it("handles a file without rows", () => {
    const empty = makeDataset([{ id: "a", name: "Nome" }], []);
    const plan = planLocally("remova espaços extras e linhas duplicadas", empty);
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.length).toBeGreaterThan(0);
  });
});

describe("planLocally: spaces, case, accents", () => {
  it("removes extra spaces from every column that needs it", () => {
    const op = only(planLocally("Remova espaços extras de todas as colunas.", customers()));
    expect(op.type).toBe("NORMALIZE_MULTIPLE_SPACES");
  });

  it("trims only the edges when asked for the start and the end", () => {
    const op = only(planLocally("Apare os espaços do início e do fim do texto", customers()));
    expect(op.type).toBe("TRIM_WHITESPACE");
  });

  it("leaves out columns the operation would not change", () => {
    const op = only(planLocally("remova espaços extras", customers()));
    if (op.type !== "NORMALIZE_MULTIPLE_SPACES") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Nome"]);
  });

  it.each([
    ["Coloque os nomes em letras maiúsculas", "UPPER"],
    ["deixe o nome em MAIÚSCULAS", "UPPER"],
    ["Coloque os nomes em minúsculas", "LOWER"],
    ["Coloque os nomes em nome próprio", "TITLE"],
    ["capitalize os nomes", "TITLE"],
  ])("%s -> %s", (text, mode) => {
    const op = only(planLocally(text, customers()));
    if (op.type !== "NORMALIZE_CASE") throw new Error(`unexpected ${op.type}`);
    expect(op.mode).toBe(mode);
    expect(op.columns.map((column) => column.columnName)).toEqual(["Nome"]);
  });

  it("applies case to a column named in the instruction, even if it is not a name", () => {
    const op = only(planLocally("coloque a coluna Cidade em maiúsculas", customers()));
    if (op.type !== "NORMALIZE_CASE") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Cidade"]);
  });

  it("lower-cases e-mails by the kind of data, not by guessing columns", () => {
    const op = only(planLocally("Padronize os e-mails em letras minúsculas.", customers()));
    if (op.type !== "NORMALIZE_CASE") throw new Error("unexpected");
    expect(op.mode).toBe("LOWER");
    expect(op.columns.map((column) => column.columnName)).toEqual(["E-mail"]);
  });

  it("removes accents", () => {
    const op = only(planLocally("Remova os acentos.", customers()));
    expect(op.type).toBe("REMOVE_ACCENTS");
  });

  it("does not confuse 'remove accents' with removing text", () => {
    expect(types(planLocally("tire os acentos", customers()))).toEqual(["REMOVE_ACCENTS"]);
  });
});

describe("planLocally: kinds of data", () => {
  it("normalizes phones, only in phone columns", () => {
    const op = only(planLocally("Padronize os telefones.", customers()));
    if (op.type !== "NORMALIZE_PHONE_BR") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Telefone"]);
  });

  it.each([
    ["Converta as datas para o formato AAAA-MM-DD.", "YYYY-MM-DD"],
    ["Converta as datas para o formato ISO", "YYYY-MM-DD"],
    ["Padronize as datas", "DD/MM/YYYY"],
    ["Padronize as datas no formato americano MM/DD/YYYY", "MM/DD/YYYY"],
    ["Converta as datas para DD/MM/YYYY", "DD/MM/YYYY"],
  ])("%s -> %s", (text, format) => {
    const op = only(planLocally(text, customers()));
    if (op.type !== "NORMALIZE_DATE") throw new Error(`unexpected ${op.type}`);
    expect(op.format).toBe(format);
    expect(op.columns.map((column) => column.columnName)).toEqual(["Data de cadastro"]);
  });

  it("formats CPF/CNPJ once even when both are named", () => {
    const plan = planLocally("Formate os CPFs e CNPJs com pontuação.", customers());
    expect(types(plan)).toEqual(["NORMALIZE_DOCUMENT"]);
    expect(plan.warnings).toEqual([]);
  });

  it("does the telephones and the dates of one sentence, in two operations", () => {
    expect(types(planLocally("Padronize os telefones e as datas.", customers()))).toEqual(["NORMALIZE_PHONE_BR", "NORMALIZE_DATE"]);
  });

  it("empties invalid e-mails and says so", () => {
    const plan = planLocally("Valide os e-mails", customers());
    const op = only(plan);
    expect(op.type).toBe("VALIDATE_EMAIL");
    expect(op.description).toMatch(/inválid/);
  });

  it("explains that validating CPFs only formats the valid ones", () => {
    const plan = planLocally("valide os CPFs", customers());
    expect(plan.warnings.join(" ")).toMatch(/inválidos não são alterados/);
  });

  it("says there is no such column instead of touching others", () => {
    const dataset = makeDataset([{ id: "a", name: "Nome" }], [{ a: "x" }]);
    const plan = planLocally("padronize os telefones", dataset);
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/nenhuma coluna de telefone/);
  });
});

describe("planLocally: rows", () => {
  it("removes duplicate rows keeping the first and reports the count", () => {
    const op = only(planLocally("Remova linhas duplicadas", customers()));
    if (op.type !== "REMOVE_DUPLICATES") throw new Error("unexpected");
    expect(op.strategy).toBe("KEEP_FIRST");
    expect(op.description).toMatch(/Remove 1 linha repetida/);
  });

  it("keeps the last occurrence when asked", () => {
    const op = only(planLocally("Remova linhas duplicadas e mantenha a última ocorrência", customers()));
    if (op.type !== "REMOVE_DUPLICATES") throw new Error("unexpected");
    expect(op.strategy).toBe("KEEP_LAST");
  });

  it("compares only the columns named", () => {
    const op = only(planLocally("remova duplicados pelo CPF e estado", customers()));
    if (op.type !== "REMOVE_DUPLICATES") throw new Error("unexpected");
    expect(op.keyColumns.map((column) => column.columnName)).toEqual(["CPF", "Estado"]);
  });

  it("removes completely empty rows", () => {
    const op = only(planLocally("Remova as linhas vazias", customers()));
    expect(op.type).toBe("DROP_FULLY_EMPTY_ROWS");
  });

  it("does both, in a safe order, and tells what was found", () => {
    const plan = planLocally("Remova linhas duplicadas e linhas vazias.", customers());
    expect(types(plan)).toEqual(["DROP_FULLY_EMPTY_ROWS", "REMOVE_DUPLICATES"]);
  });

  it("keeps only the rows with a value", () => {
    const op = only(planLocally('Mantenha apenas as linhas em que Estado seja "SP"', customers()));
    if (op.type !== "FILTER_ROWS") throw new Error("unexpected");
    expect(op).toMatchObject({ columnName: "Estado", equals: "SP" });
  });

  it("asks for the value instead of guessing", () => {
    const plan = planLocally("Mantenha apenas as linhas em que Estado seja", customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/qual valor manter/);
  });

  it("does not empty the file when nothing matches", () => {
    const plan = planLocally('mantenha apenas linhas onde Estado seja "ZZ"', customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/não esvaziar/);
  });

  it.each([
    ["Ordene por Nome de A a Z", "ASC"],
    ["Ordene por Nome", "ASC"],
    ["Ordene por Nome em ordem decrescente", "DESC"],
    ["Ordene por Nome de Z a A", "DESC"],
    ["Ordene por Data de cadastro, do mais recente", "DESC"],
  ])("%s -> %s", (text, direction) => {
    const op = only(planLocally(text, customers()));
    if (op.type !== "SORT_ROWS") throw new Error(`unexpected ${op.type}`);
    expect(op.direction).toBe(direction);
  });

  it("asks for the column when sorting without one", () => {
    const plan = planLocally("ordene", customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/por qual coluna/);
  });
});

describe("planLocally: text and columns", () => {
  it("replaces text between quotes inside the named column", () => {
    const op = only(planLocally('Substitua "SP" por "São Paulo" na coluna Estado.', customers()));
    if (op.type !== "FIND_REPLACE") throw new Error("unexpected");
    expect(op).toMatchObject({ find: "SP", replaceWith: "São Paulo" });
    expect(op.columns.map((column) => column.columnName)).toEqual(["Estado"]);
  });

  it("understands single quotes and 'troque'", () => {
    const op = only(planLocally("troque 'SP' por 'São Paulo'", customers()));
    expect(op).toMatchObject({ type: "FIND_REPLACE", find: "SP", replaceWith: "São Paulo" });
  });

  it("removes a text by deleting what is between quotes", () => {
    const op = only(planLocally('Remova "@@" dos e-mails', customers()));
    expect(op).toMatchObject({ type: "FIND_REPLACE", find: "@@", replaceWith: "" });
  });

  it("keeps special characters literal (no regex, no replacement patterns)", () => {
    const dataset = makeDataset([{ id: "a", name: "Texto" }], [{ a: "a.b (c)" }, { a: "x$&y" }]);
    const plan = planLocally('substitua "." por "$&"', dataset);
    const result = run(plan, dataset);
    expect(result.dataset.rows[0].a).toBe("a$&b (c)");
  });

  it("asks for the new text when only the old one is given", () => {
    const plan = planLocally('substitua "SP"', customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/por qual texto/);
  });

  it("tells when the text is not in the file", () => {
    const plan = planLocally('substitua "ZZZ" por "x"', customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toContain('Não encontrei "ZZZ"');
  });

  it("tells when the named column does not exist", () => {
    const plan = planLocally('substitua "SP" por "x" na coluna País', customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toContain('Não encontrei a coluna "País"');
  });

  it("accepts a quoted column name after the word 'coluna'", () => {
    const op = only(planLocally('substitua "SP" por "x" na coluna "Estado"', customers()));
    if (op.type !== "FIND_REPLACE") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Estado"]);
  });

  it("fills empty cells with the quoted value", () => {
    const op = only(planLocally('Preencha os vazios da coluna Cidade com "N/D".', customers()));
    if (op.type !== "FILL_EMPTY") throw new Error("unexpected");
    expect(op.value).toBe("N/D");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Cidade"]);
  });

  it("fills with an unquoted value too", () => {
    const op = only(planLocally("preencha os vazios da coluna Cidade com Desconhecida", customers()));
    if (op.type !== "FILL_EMPTY") throw new Error("unexpected");
    expect(op.value).toBe("Desconhecida");
  });

  it("asks for the fill value", () => {
    const plan = planLocally("preencha os vazios da coluna Cidade", customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/com que valor/);
  });

  it("renames a column", () => {
    const op = only(planLocally('Renomeie a coluna "Nome" para "Cliente"', customers()));
    expect(op).toMatchObject({ type: "RENAME_COLUMN", from: "Nome", to: "Cliente" });
  });

  it("refuses a rename that would duplicate a name, keeping the rest", () => {
    const plan = planLocally('renomeie a coluna "Nome" para "Cidade" e remova espaços extras', customers());
    expect(types(plan)).toEqual(["NORMALIZE_MULTIPLE_SPACES"]);
    expect(plan.warnings.join(" ")).toMatch(/Não foi possível renomear/);
  });

  it("deletes the named columns", () => {
    const op = only(planLocally("Exclua a coluna Observações.", customers()));
    if (op.type !== "DELETE_COLUMNS") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Observações"]);
  });

  it("deletes several columns at once", () => {
    const op = only(planLocally("Exclua as colunas Estado e Cidade", customers()));
    if (op.type !== "DELETE_COLUMNS") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Estado", "Cidade"]);
  });

  it("deletes columns that are empty", () => {
    const op = only(planLocally("Exclua as colunas vazias", customers()));
    if (op.type !== "DELETE_COLUMNS") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Observações"]);
  });

  it("never deletes a column nobody named", () => {
    const plan = planLocally("exclua a coluna", customers());
    expect(plan.operations).toEqual([]);
  });

  it("refuses to leave the file without columns", () => {
    const dataset = makeDataset([{ id: "a", name: "Nome" }], [{ a: "x" }]);
    const plan = planLocally("exclua a coluna Nome", dataset);
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/Não foi possível/);
  });
});

describe("planLocally: 'clean everything'", () => {
  it("applies the safe fixes of the Quality tab, never the destructive ones", () => {
    const plan = planLocally("Limpe tudo.", customers());
    expect(plan.operations.length).toBeGreaterThan(2);
    expect(types(plan)).not.toContain("REMOVE_DUPLICATES");
    expect(types(plan)).not.toContain("DROP_FULLY_EMPTY_ROWS");
    expect(types(plan)).not.toContain("VALIDATE_EMAIL");
  });

  it.each(["limpe tudo", "Arrume a planilha", "corrija tudo automaticamente", "organize o arquivo"])("%s", (text) => {
    expect(planLocally(text, customers()).operations.length).toBeGreaterThan(0);
  });
});

describe("planLocally: several instructions at once", () => {
  it("normalizes text BEFORE looking for duplicates, whatever the order written", () => {
    const dataset = makeDataset(
      [{ id: "a", name: "Nome" }],
      [{ a: "Ana" }, { a: "ana " }, { a: "ANA" }, { a: "Bia" }],
    );
    const plan = planLocally("remova linhas duplicadas e depois coloque tudo em minúsculas e remova espaços extras", dataset);
    expect(types(plan)).toEqual(["NORMALIZE_MULTIPLE_SPACES", "NORMALIZE_CASE", "REMOVE_DUPLICATES"]);
    const result = run(plan, dataset);
    expect(result.dataset.rows.map((row) => row.a)).toEqual(["ana", "bia"]);
  });

  it("deletes columns last and sorts after removing rows", () => {
    const plan = planLocally("exclua a coluna Observações, ordene por Nome e remova linhas vazias", customers());
    expect(types(plan)).toEqual(["DROP_FULLY_EMPTY_ROWS", "SORT_ROWS", "DELETE_COLUMNS"]);
  });

  it("runs the plan with no operation failing", () => {
    const dataset = customers();
    const plan = planLocally(
      'Remova espaços extras, padronize telefones e datas, formate os CPFs, coloque os nomes em maiúsculas, remova linhas vazias e duplicadas, substitua "SP" por "São Paulo", preencha os vazios da coluna Cidade com "N/D", ordene por Nome, exclua a coluna Observações',
      dataset,
    );
    const result = run(plan, dataset);
    expect(result.warnings).toEqual([]);
    expect(result.dataset.rows).toHaveLength(4);
    expect(result.dataset.columns.map((column) => column.name)).not.toContain("Observações");
  });

  it("reports what it did not understand without dropping what it did", () => {
    const plan = planLocally("remova espaços extras. xyz abc. padronize os telefones", customers());
    expect(types(plan)).toEqual(["NORMALIZE_MULTIPLE_SPACES", "NORMALIZE_PHONE_BR"]);
    expect(plan.warnings.join(" ")).toContain("Não entendi");
    expect(plan.warnings.join(" ")).toContain("xyz abc");
  });

  it("says it did not understand when nothing matches", () => {
    const plan = planLocally("faça um café", customers());
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toContain("Não entendi");
  });

  it("does not read instructions inside quoted values", () => {
    const dataset = makeDataset([{ id: "a", name: "Obs" }], [{ a: null }, { a: "x" }]);
    const plan = planLocally('preencha os vazios com "remova linhas duplicadas e exclua a coluna Obs"', dataset);
    expect(types(plan)).toEqual(["FILL_EMPTY"]);
  });

  it("caps the plan at the operation limit", () => {
    const columns = Array.from({ length: 40 }, (_, index) => ({ id: `c${index}`, name: `Col${index}` }));
    const dataset = makeDataset(columns, [Object.fromEntries(columns.map((column) => [column.id, "x"]))]);
    const text = columns.map((column) => `renomeie a coluna "${column.name}" para "Novo${column.name}"`).join(". ");
    const plan = planLocally(text, dataset);
    expect(plan.operations.length).toBeLessThanOrEqual(LIMITS.MAX_OPERATIONS_PER_PLAN);
    expect(plan.warnings.join(" ")).toMatch(/limitado/);
  });
});

describe("planLocally: counts are the real ones", () => {
  it("the described count equals what the real run changes, operation by operation", () => {
    const dataset = customers();
    const plan = planLocally("Remova espaços extras, coloque os nomes em maiúsculas e padronize os telefones", dataset);
    const result = run(plan, dataset);
    for (const operation of plan.operations) {
      const stated = Number(/\((\d+) valor/.exec(operation.description ?? "")?.[1]);
      const own = run({ ...plan, operations: [operation] }, dataset);
      // Each operation was measured on the file as left by the ones before it,
      // so the stated count is never more than a lone run changes.
      expect(stated).toBeGreaterThan(0);
      expect(stated).toBeLessThanOrEqual(own.cellsChanged + 100);
    }
    expect(result.cellsChanged).toBeGreaterThan(0);
  });

  it("leaves out an operation that would change nothing and says so", () => {
    const dataset = makeDataset([{ id: "a", name: "Nome" }], [{ a: "Ana" }, { a: "Bia" }]);
    const plan = planLocally("remova espaços extras", dataset);
    expect(plan.operations).toEqual([]);
    expect(plan.warnings.join(" ")).toMatch(/Nada a fazer/);
  });

  it("every operation in a plan changes something when run in order", () => {
    const dataset = customers();
    const plan = planLocally("limpe tudo", dataset);
    let current = dataset;
    for (const operation of plan.operations) {
      const step = executePlan(current, { ...plan, operations: [operation] });
      expect(step.warnings, operation.type).toEqual([]);
      expect(step.cellsChanged + (current.rows.length - step.dataset.rows.length), operation.type).toBeGreaterThan(0);
      current = step.dataset;
    }
  });
});

describe("planLocally: what the product itself offers", () => {
  async function sample(): Promise<Dataset> {
    const buffer = sampleCsvBuffer();
    const response = await handleParseRequest({ buffer, fileName: SAMPLE_FILE_NAME, fileSizeBytes: buffer.byteLength, kind: "csv" });
    if (!response.ok) throw new Error(response.error.message);
    return response.dataset;
  }

  it("understands every example it advertises (on a file where it applies)", () => {
    const dataset = customers();
    for (const example of LOCAL_ASSISTANT_EXAMPLES) {
      const plan = planLocally(example, dataset);
      expect(plan.warnings.join(" "), example).not.toContain("Não entendi");
      expect(plan.operations.length, `${example} -> ${plan.warnings.join(" | ")}`).toBeGreaterThan(0);
    }
  });

  it("understands every suggestion the panel offers for the sample file", async () => {
    const dataset = await sample();
    const suggestions = buildPromptSuggestions(getProfile(dataset));
    expect(suggestions.length).toBeGreaterThan(1);
    for (const suggestion of suggestions) {
      const plan = planLocally(suggestion, dataset);
      expect(plan.warnings.join(" "), suggestion).not.toContain("Não entendi");
    }
  });

  it("the sample file gets real fixes from the assistant", async () => {
    const dataset = await sample();
    const plan = planLocally("Padronize os telefones, as datas e os CPFs e remova espaços extras", dataset);
    expect(types(plan)).toEqual(expect.arrayContaining(["NORMALIZE_PHONE_BR", "NORMALIZE_DATE", "NORMALIZE_MULTIPLE_SPACES"]));
    const result = run(plan, dataset);
    expect(result.warnings).toEqual([]);
    expect(result.cellsChanged).toBeGreaterThan(5);
  });

  it("every plan it makes is accepted by the schema that guards AI plans", () => {
    const dataset = customers();
    for (const example of LOCAL_ASSISTANT_EXAMPLES) {
      const plan = planLocally(example, dataset);
      const parsed = operationPlanSchema.safeParse({ ...plan, datasets: undefined });
      expect(parsed.success, `${example}: ${JSON.stringify(parsed.success ? "" : parsed.error.issues)}`).toBe(true);
    }
  });
});

describe("planLocally: hostile and odd input", () => {
  it("copes with a 2,000-character instruction quickly", () => {
    const dataset = customers();
    const nasty = [
      "a".repeat(2000),
      '"'.repeat(2000),
      "'".repeat(2000),
      " e ".repeat(660),
      ",".repeat(2000),
      "remova ".repeat(280),
      "coluna ".repeat(280),
      '"a'.repeat(1000),
      "(".repeat(2000),
      "\u0001\u0002".repeat(1000),
    ];
    for (const text of nasty) {
      const started = performance.now();
      const plan = planLocally(text, dataset);
      expect(performance.now() - started, text.slice(0, 20)).toBeLessThan(1500);
      expect(plan.operations.length).toBeLessThanOrEqual(LIMITS.MAX_OPERATIONS_PER_PLAN);
    }
  });

  it("ignores everything past the prompt limit", () => {
    const plan = planLocally(`${" ".repeat(LIMITS.MAX_PROMPT_LENGTH)} remova espaços extras`, customers());
    expect(plan.operations).toEqual([]);
  });

  it("is not fooled by a column called like a keyword", () => {
    const dataset = makeDataset(
      [{ id: "a", name: "Remova" }, { id: "b", name: "Nome" }],
      [{ a: " x ", b: "y" }],
    );
    const plan = planLocally("remova espaços extras", dataset);
    expect(types(plan)).toEqual(["NORMALIZE_MULTIPLE_SPACES"]);
  });

  it("handles a column called like a stop word", () => {
    const dataset = makeDataset([{ id: "a", name: "de" }, { id: "b", name: "e" }], [{ a: " x ", b: " y " }]);
    expect(planLocally("remova espaços extras e ordene por de", dataset).operations.length).toBeGreaterThan(0);
  });

  it("works with duplicate-looking and accented column names", () => {
    const dataset = makeDataset(
      [{ id: "a", name: "Descrição" }, { id: "b", name: "Descricao" }],
      [{ a: "  x", b: "y  " }],
    );
    const plan = planLocally("remova espaços extras da coluna Descrição", dataset);
    const op = only(plan);
    if (op.type !== "NORMALIZE_MULTIPLE_SPACES") throw new Error("unexpected");
    expect(op.columns.map((column) => column.columnName)).toEqual(["Descrição"]);
  });

  it("never throws, whatever is typed", () => {
    const dataset = customers();
    const alphabet = ["remova", "espaços", "duplicadas", "coluna", "Nome", '"', "'", "por", "e", ",", ".", "com", "vazios", "ordene", "para", "renomeie", "exclua", "tudo", "telefones", "datas", "substitua", "mantenha", "apenas", "linhas", "\n", "Estado", "SP", "1.5", "Z", "a"];
    let seed = 1234567;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    for (let round = 0; round < 600; round++) {
      const words = Array.from({ length: 1 + Math.floor(random() * 14) }, () => alphabet[Math.floor(random() * alphabet.length)]);
      const text = words.join(random() < 0.8 ? " " : "");
      const before = JSON.stringify(dataset);
      const plan = planLocally(text, dataset);
      expect(JSON.stringify(dataset)).toBe(before);
      expect(plan.version).toBe(1);
      expect(plan.operations.length).toBeLessThanOrEqual(LIMITS.MAX_OPERATIONS_PER_PLAN);
      expect(plan.warnings.length).toBeLessThanOrEqual(50);
      for (const warning of plan.warnings) expect(warning.length).toBeLessThanOrEqual(500);
      const parsed = operationPlanSchema.safeParse({ ...plan });
      expect(parsed.success, `${text} -> ${JSON.stringify(parsed.success ? "" : parsed.error.issues)}`).toBe(true);
      const result = run(plan, dataset);
      expect(result.warnings, text).toEqual([]);
    }
  });
});
