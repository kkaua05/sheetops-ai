/**
 * The local assistant: turns an instruction written in Portuguese into an
 * operation plan WITHOUT any AI and without leaving the browser.
 *
 * It produces the same `OperationPlan` the AI planner does, so the review
 * screen, the "apply" step and the saved recipes work identically. Unlike the
 * AI it only understands a fixed vocabulary (see `LOCAL_ASSISTANT_EXAMPLES`);
 * what it does not understand is reported back instead of guessed.
 *
 * How it works:
 * 1. the instruction is cut into pieces ("remova espaços", "padronize datas");
 * 2. each piece yields requests ("trim these columns", "deduplicate by CPF");
 * 3. requests are put in a safe order (normalize text, then remove rows, then
 *    sort, then delete columns) and turned into operations ONE AT A TIME on a
 *    working copy of the file, so every count in the plan is what the real run
 *    will change and an operation that would change nothing is left out.
 *
 * Pure: it never changes the dataset it receives.
 */

import type { Dataset, DatasetColumn } from "@/types/dataset";
import type { ColumnTarget, DateFormat, Operation, OperationPlan } from "@/types/operations";
import { operationSchema } from "@/schemas/operations";
import { LIMITS } from "@/config/limits";
import { applyOperation } from "@/lib/transformations/engine";
import { getDiagnosis, getProfile } from "@/lib/quality/analysis";
import { NAME_LIKE } from "@/lib/quality/diagnose";
import { effectiveColumnType } from "@/lib/profiler/column-type";
import { isEmptyValue } from "@/lib/utils";
import {
  fold,
  findMentionedColumns,
  findQuotes,
  maskQuotes,
  QUOTED,
  splitInstruction,
  type Quote,
} from "@/lib/ai/local-text";

/** Instructions the assistant understands: shown to the user and checked by tests. */
export const LOCAL_ASSISTANT_EXAMPLES: readonly string[] = [
  "Remova espaços extras de todas as colunas.",
  "Padronize os telefones e as datas.",
  "Converta as datas para o formato AAAA-MM-DD.",
  "Formate os CPFs e CNPJs com pontuação.",
  "Coloque os nomes em letras maiúsculas.",
  "Padronize os e-mails em letras minúsculas.",
  "Remova linhas duplicadas e linhas vazias.",
  "Remova os acentos.",
  'Substitua "SP" por "São Paulo" na coluna Estado.',
  'Preencha os vazios da coluna Cidade com "N/D".',
  "Ordene por Nome de A a Z.",
  "Exclua a coluna Observações.",
  "Limpe tudo.",
];

type Kind =
  | "fixAll"
  | "keepRule"
  | "spaces"
  | "case"
  | "phone"
  | "date"
  | "document"
  | "validateEmail"
  | "accents"
  | "replace"
  | "fill"
  | "rename"
  | "emptyRows"
  | "dedupe"
  | "filter"
  | "sort"
  | "deleteColumns"
  | "deleteEmptyColumns";

/** Which kind of column a word in the instruction points at ("telefones" -> phone columns). */
type Hint = "email" | "phone" | "date" | "document" | "name";

/** Order in which requests run, whatever order they were written in. */
const STAGE: Record<Kind, number> = {
  fixAll: 0,
  keepRule: 0,
  spaces: 0.5,
  accents: 1,
  case: 1,
  phone: 1,
  date: 1,
  document: 1,
  replace: 1,
  fill: 2,
  rename: 3,
  validateEmail: 4,
  emptyRows: 0.2,
  dedupe: 6,
  filter: 7,
  sort: 8,
  deleteColumns: 9,
  deleteEmptyColumns: 9,
};

interface Request {
  kind: Kind;
  /** Position in the instruction, to keep the written order inside one stage. */
  order: number;
  /** The words the user wrote for this request (for messages). */
  text: string;
  /** Columns named in the instruction (ids, in the order written). */
  mentions: string[];
  hints: Hint[];
  mode?: "edge" | "all" | "UPPER" | "LOWER" | "TITLE";
  format?: DateFormat;
  strategy?: "KEEP_FIRST" | "KEEP_LAST";
  direction?: "ASC" | "DESC";
  find?: string;
  value?: string;
  matchCase?: boolean;
  wholeCell?: boolean;
  /** Rename: the column to rename, when it was written between quotes. */
  columnRef?: string;
  validateOnly?: boolean;
  /** A column the user wrote ("coluna Estado") that the file does not have. */
  missingColumn?: string;
}

// ---------------------------------------------------------------------------
// Reading one piece of the instruction
// ---------------------------------------------------------------------------

const NORMALIZE_VERB = /(padroniz|normaliz|format|ajust|corrig|corrij|arrum|organiz|convert|transform|deix|coloc|mud|alter|conserte|limp|apliqu|usar?\b|valid)/;

const HINT_PATTERNS: Array<{ hint: Hint; pattern: RegExp }> = [
  { hint: "email", pattern: /\be-?mails?\b/ },
  { hint: "phone", pattern: /\b(telefones?|celulares?|fones?|whatsapp)\b/ },
  { hint: "date", pattern: /\b(datas?|nascimento|vencimento|aniversario)\b/ },
  { hint: "document", pattern: /\b(cpfs?|cnpjs?|documentos?)\b/ },
  { hint: "name", pattern: /\bnomes?\b/ },
];

/** Pieces with no instruction that still continue the previous one: "de A a Z", "em ordem crescente"... */
const CONTINUATION = new RegExp(`${QUOTED}|\\d|\\ba a z\\b|\\bz a a\\b|crescente|decrescente|recente|antig|\\b(todas?|todos?|nomes?|valores?)\\b|ocorrencia|primeir|ultim`);

function readHints(piece: string): Hint[] {
  return HINT_PATTERNS.filter(({ pattern }) => pattern.test(piece)).map(({ hint }) => hint);
}

function readDateFormat(piece: string): DateFormat {
  if (/(aaaa|yyyy)-?\/?mm-?\/?dd|\biso\b/.test(piece)) return "YYYY-MM-DD";
  if (/mm\/dd|americano|\beua\b|estados unidos/.test(piece)) return "MM/DD/YYYY";
  return "DD/MM/YYYY";
}

/** Quotes that sit inside the piece [start, end) of the original text. */
const quotesIn = (quotes: Quote[], start: number, end: number): Quote[] =>
  quotes.filter((quote) => quote.start >= start && quote.end <= end);

/**
 * What follows `marker` up to the end of the piece, as typed: the value of
 * "preencha os vazios com N/D" when it is not between quotes.
 */
function tailAfter(original: string, masked: string, start: number, end: number, marker: RegExp): string | null {
  const piece = masked.slice(start, end);
  const match = marker.exec(piece);
  if (!match) return null;
  const from = start + match.index + match[0].length;
  const text = original.slice(from, end).trim();
  return text.length > 0 && !text.includes(QUOTED) ? text : null;
}

/** Words after "coluna" that are not a column name. */
const NOT_A_COLUMN_NAME = new Set([
  "vazia", "vazias", "vazio", "vazios", "em", "de", "da", "do", "com", "que", "chamada", "chamado", "inteira", "inteiras",
  "duplicada", "duplicadas", "repetida", "repetidas", "toda", "todas", "todo", "todos", "a", "o", "as", "os", "por", "para",
  "e", "ou", "numero", "texto", "primeira", "ultima", "seguinte", "seguintes", "abaixo", "acima",
]);

/**
 * "coluna Estado" when the file has no such column. A name that is part of
 * exactly one column ("Data" for "Data de cadastro") counts as that column and
 * is added to `mentions`; otherwise the word is returned so the plan can say so.
 */
function findMissingColumn(original: string, piece: string, start: number, columns: DatasetColumn[], mentions: string[]): string | undefined {
  const match = /\b(?:coluna|colunas|campo|campos)\s+(?:d[aeo]s?\s+)?([a-z0-9_][a-z0-9_-]*)/.exec(piece);
  if (!match || NOT_A_COLUMN_NAME.has(match[1])) return undefined;
  const word = match[1];
  const candidates = columns.filter((column) => {
    const name = fold(column.name).trim();
    return name === word || name.startsWith(`${word} `) || name.endsWith(` ${word}`) || name.includes(` ${word} `);
  });
  if (candidates.length === 1) {
    mentions.push(candidates[0].id);
    return undefined;
  }
  const at = start + match.index + match[0].length - word.length;
  return original.slice(at, at + word.length);
}

function readPiece(
  original: string,
  masked: string,
  quotes: Quote[],
  columns: DatasetColumn[],
  start: number,
  end: number,
  inherited: { verb: boolean },
  firstOrder: number,
): Request[] {
  const piece = masked.slice(start, end);
  const text = original.slice(start, end).trim();
  const mentions = findMentionedColumns(piece, columns);
  const hints = readHints(piece);

  // A quote right after "coluna" names a column ('da coluna "Cidade"'); any other
  // quote is a value. Column names in quotes count as mentions, in written order.
  const own: Quote[] = [];
  for (const quote of quotesIn(quotes, start, end)) {
    const column = /(coluna|colunas|campo|campos)\s*(d[aeo]s?\s*)?$/.test(masked.slice(start, quote.start))
      ? columns.find((candidate) => fold(candidate.name).trim() === fold(quote.value).trim())
      : undefined;
    if (column) {
      if (!mentions.includes(column.id)) mentions.push(column.id);
    } else {
      own.push(quote);
    }
  }
  const missingColumn = mentions.length === 0 && hints.length === 0 ? findMissingColumn(original, piece, start, columns, mentions) : undefined;
  const requests: Request[] = [];
  let order = firstOrder;
  const add = (kind: Kind, extra: Partial<Request> = {}) =>
    requests.push({ kind, order: order++, text, mentions, hints, missingColumn, ...extra });

  const hasVerb = NORMALIZE_VERB.test(piece);
  if (hasVerb) inherited.verb = true;

  // --- Operations that need a column or a value written by the user -----------
  const deleting = /\b(exclu\w*|delet\w*|apag\w*|remov\w*|retir\w*|tire|elimin\w*)\s+(a\s+|as\s+|o\s+|os\s+)?(coluna|colunas|campo|campos)\b/.test(piece);
  const renaming = /\brenome\w*/.test(piece);
  const sorting = /\b(orden\w*|classific\w*)\b/.test(piece);
  const filtering = /\b(mantenh\w*|filtr\w*|fique\w*|deixe\w*|apenas|somente)\b/.test(piece) && (/\b(onde|em que|igual|for|seja)\b|=/.test(piece) || own.length > 0);
  const filling = /\b(preench\w*|complet\w*)\b/.test(piece) && /\b(vazi\w*|em branco|nulo\w*|faltante\w*|ausente\w*)/.test(piece);
  const replacing = /\b(substitu\w*|troc\w*|troqu\w*)\b/.test(piece) && own.length > 0;
  const stripping = own.length > 0 && /\b(remov\w*|apag\w*|tire|retir\w*|elimin\w*)\b/.test(piece) && !deleting && !/\b(linhas?|duplic\w*|repetid\w*|acentos?|espacos?)\b/.test(piece);
  const dedupe = /\b(duplic\w*|repetid\w*)/.test(piece) && /\b(linhas?|registros?|dados?|valores?|clientes?|itens?|duplicad\w*|duplicat\w*|repetid\w*)\b/.test(piece);
  const emptyRows = /\b(linhas?|registros?)\s+(totalmente\s+|completamente\s+)?(vazi\w*|em branco)/.test(piece);
  const emptyColumns = /\bcolunas?\s+(totalmente\s+|completamente\s+)?(vazi\w*|em branco)/.test(piece);
  // "mantenha a última ocorrência": says which duplicate stays, wherever it is written.
  const keepRule =
    !deleting && !filtering && !filling && !replacing &&
    /\b(manten\w*|manter|fique\w*|deixe\w*|preserv\w*)\b/.test(piece) &&
    /\b(ultim\w*|mais recente|primeir\w*|mais antig\w*)\b/.test(piece) &&
    /(ocorrencia|registro|linha|duplicad|repetid|\bvez\b|versao)/.test(piece);
  if (keepRule) add("keepRule", { strategy: /\b(ultim\w*|mais recente)\b/.test(piece) ? "KEEP_LAST" : "KEEP_FIRST" });
  const primary = keepRule || deleting || renaming || sorting || filtering || filling || replacing || stripping || dedupe || emptyRows;

  if (deleting && emptyColumns) add("deleteEmptyColumns");
  else if (deleting) add("deleteColumns");

  if (renaming) {
    const names = own.map((quote) => quote.value.trim()).filter(Boolean);
    const target = names.length >= 2 ? names[names.length - 1] : names[0] ?? tailAfter(original, masked, start, end, /\b(para|como)\s+/);
    add("rename", { value: target ?? undefined, columnRef: names.length >= 2 ? names[0] : undefined });
  }

  if (sorting) {
    const descending = /decrescente|descendente|\bz\s?(a|-|ate)\s?a\b|maior para (o )?menor|mais recentes?|mais novos?|\bdesc\b/.test(piece);
    add("sort", { direction: descending ? "DESC" : "ASC" });
  }

  if (filtering && !deleting && !filling && !replacing) {
    let value = own.at(-1)?.value;
    if (value === undefined) value = tailAfter(original, masked, start, end, /\b(igual a|igual|for|seja)\s+|=\s*/) ?? undefined;
    add("filter", { value });
  }

  if (filling) {
    const value = own.at(-1)?.value ?? tailAfter(original, masked, start, end, /\b(com|usando|por|=)\s+/) ?? undefined;
    add("fill", { value });
  }

  if (replacing || stripping) {
    const find = own[0]?.value;
    let replacement = own.length >= 2 ? own[1].value : undefined;
    if (replacement === undefined && replacing) {
      replacement = tailAfter(original, masked, start, end, new RegExp(`${QUOTED}\\s*(por|para|com|->)\\s+`)) ?? undefined;
    }
    add("replace", {
      find,
      value: stripping ? "" : replacement,
      matchCase: /diferenc\w*|sensivel|maiuscul\w* e minuscul\w*/.test(piece),
      wholeCell: /(celula|valor|campo)s?\s+(inteir\w*|exat\w*)|exatamente|somente se for igual/.test(piece),
    });
  }

  if (dedupe) add("dedupe", { strategy: /\b(ultim\w*|mais recente)\b/.test(piece) && /manter|mantenha|fique|deixe|preserve/.test(piece) ? "KEEP_LAST" : "KEEP_FIRST" });
  if (emptyRows) add("emptyRows");

  // --- Operations a word is enough for -----------------------------------------
  const casing = /(nomes? proprio|capitaliz\w*|primeira letra|iniciais?|title ?case)/.test(piece)
    ? "TITLE"
    : /(maiuscul\w*|caixa alta|\bupper\b)/.test(piece) && !/(minuscul\w*|caixa baixa)/.test(piece)
      ? "UPPER"
      : /(minuscul\w*|caixa baixa|\blower\b)/.test(piece) && !/(maiuscul\w*|caixa alta)/.test(piece)
        ? "LOWER"
        : null;
  if (casing) add("case", { mode: casing });

  if (/\bespacos?\b/.test(piece) && !emptyRows && !/em branco/.test(piece)) {
    const edgeOnly = /\b(inicio|fim|bordas?|pontas?|extremidades?|trim)\b|aparar/.test(piece);
    add("spaces", { mode: edgeOnly ? "edge" : "all" });
  } else if (/\btrim\b|\bapare\b|\baparar\b/.test(piece)) {
    add("spaces", { mode: "edge" });
  }

  if (/\bacent\w*|\bdiacritic\w*/.test(piece) && /(remov\w*|tire|tirar|retir\w*|elimin\w*|apag\w*|sem\b|limp\w*)/.test(piece)) add("accents");

  // --- Normalizing a kind of data: a verb (written here or before) plus the kind ---
  const canNormalize = !primary && (hasVerb || inherited.verb);
  if (canNormalize) {
    if (hints.includes("phone")) add("phone");
    if (hints.includes("date") && !/\bnascimento\b.*\bidade\b/.test(piece)) add("date", { format: readDateFormat(piece) });
    if (hints.includes("document")) add("document", { validateOnly: /\bvalid\w*/.test(piece) });
  }
  if (!primary && hints.includes("email") && /\b(valid\w*|invalid\w*|verifiq\w*)/.test(piece) && !casing) add("validateEmail");

  // --- "clean everything" -------------------------------------------------------
  if (
    requests.length === 0 &&
    /\b(limp\w*|corrig\w*|corrij\w*|arrum\w*|organiz\w*|padroniz\w*|ajust\w*|trat\w*)/.test(piece) &&
    /\b(tudo|toda a planilha|todo o arquivo|planilha|arquivo|geral|completa|automatic\w*)\b/.test(piece)
  ) {
    add("fixAll");
  }

  return requests;
}

// ---------------------------------------------------------------------------
// Turning requests into operations
// ---------------------------------------------------------------------------

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

function listNames(names: string[]): string {
  const shown = names.slice(0, 3).map((name) => `"${name}"`);
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} e mais ${rest}` : shown.join(", ");
}

const target = (column: DatasetColumn): ColumnTarget => ({ columnId: column.id, columnName: column.name });

const KIND_LABEL: Record<Kind, string> = {
  fixAll: "a limpeza geral",
  keepRule: "escolher qual duplicada manter",
  spaces: "remover espaços",
  case: "ajustar maiúsculas e minúsculas",
  phone: "padronizar telefones",
  date: "padronizar datas",
  document: "formatar CPF/CNPJ",
  validateEmail: "validar e-mails",
  accents: "remover acentos",
  replace: "localizar e substituir",
  fill: "preencher vazios",
  rename: "renomear a coluna",
  emptyRows: "remover linhas vazias",
  dedupe: "remover duplicadas",
  filter: "filtrar linhas",
  sort: "ordenar",
  deleteColumns: "excluir colunas",
  deleteEmptyColumns: "excluir colunas vazias",
};

const HINT_LABEL: Record<Hint, string> = {
  email: "e-mail",
  phone: "telefone",
  date: "data",
  document: "CPF/CNPJ",
  name: "nome",
};

interface Step {
  operation: Operation;
  dataset: Dataset;
}

interface Outcome {
  steps: Step[];
  warnings: string[];
}

interface Context {
  /** Type of each column as the Quality tab sees it (inferred type, else the header). */
  typeOf: (column: DatasetColumn) => string;
}

function buildContext(original: Dataset): Context {
  const inferred = new Map(getProfile(original).columns.map((column) => [column.columnId, column.inferredType]));
  return {
    typeOf: (column) => effectiveColumnType(column.name, inferred.get(column.id) ?? "unknown"),
  };
}

/** "nomes" means the columns that hold people's names, not every place-like column. */
const PERSON_NAME = /^(nome|name|cliente|contato|respons)/i;

/** Columns by kind of data a hint points at. */
function columnsForHint(hint: Hint, working: Dataset, context: Context): DatasetColumn[] {
  if (hint === "name") return working.columns.filter((column) => context.typeOf(column) === "string" && PERSON_NAME.test(column.name.trim()));
  return working.columns.filter((column) => context.typeOf(column) === hint);
}

const unique = (columns: DatasetColumn[]): DatasetColumn[] => [...new Map(columns.map((column) => [column.id, column])).values()];

/** Columns of `working` named by the user, in the order written. */
function mentioned(request: Request, working: Dataset): DatasetColumn[] {
  const byId = new Map(working.columns.map((column) => [column.id, column]));
  return request.mentions.flatMap((id) => byId.get(id) ?? []);
}

interface Resolved {
  columns: DatasetColumn[];
  /** The user pointed at these columns (by name or by kind of data). */
  explicit: boolean;
}

function resolveColumns(
  request: Request,
  working: Dataset,
  context: Context,
  defaults: () => DatasetColumn[],
  ownHint?: Hint,
): Resolved {
  const named = mentioned(request, working);
  if (ownHint) {
    // "padronize telefones" means phone columns, unless the user named columns.
    return named.length > 0 ? { columns: named, explicit: true } : { columns: columnsForHint(ownHint, working, context), explicit: true };
  }
  const hinted = request.hints.flatMap((hint) => columnsForHint(hint, working, context));
  const explicitColumns = unique([...named, ...hinted]);
  if (explicitColumns.length > 0) return { columns: explicitColumns, explicit: true };
  // A kind of data was named but the file has none: do not fall back to "everything".
  if (request.hints.length > 0 && !request.hints.includes("name")) return { columns: [], explicit: true };
  return { columns: defaults(), explicit: false };
}

/** Run `build` on `columns` and keep only the columns it really changes. */
function measureCells(
  working: Dataset,
  columns: DatasetColumn[],
  build: (targets: ColumnTarget[]) => Operation,
): { step: Step; count: number; names: string[] } | null {
  if (columns.length === 0) return null;
  const { dataset, changes } = applyOperation(working, build(columns.map(target)));
  if (changes.length === 0) return null;
  const touched = new Set(changes.map((change) => change.columnId));
  const affected = columns.filter((column) => touched.has(column.id));
  return {
    // Same result as running the narrower operation: the untouched columns do not change.
    step: { operation: build(affected.map(target)), dataset },
    count: changes.length,
    names: affected.map((column) => column.name),
  };
}

const textColumns = (working: Dataset, context: Context): DatasetColumn[] =>
  working.columns.filter((column) => ["string", "unknown"].includes(context.typeOf(column)));

function nothingToDo(request: Request, resolved: Resolved, hint?: Hint): string {
  const label = KIND_LABEL[request.kind];
  if (resolved.columns.length === 0 && (hint || request.hints.length > 0)) {
    const wanted = HINT_LABEL[hint ?? request.hints[0]];
    return `Não encontrei nenhuma coluna de ${wanted} neste arquivo para ${label}. Cite a coluna pelo nome, por exemplo: coluna "Contato".`;
  }
  if (resolved.explicit && resolved.columns.length > 0) {
    return `Nada a fazer para ${label} em ${listNames(resolved.columns.map((column) => column.name))}: os valores já estão assim.`;
  }
  return `Nada a fazer para ${label}: nenhuma célula precisa disso.`;
}

function describeCells(prefix: string, names: string[], count: number): string {
  return `${prefix} em ${listNames(names)} (${count} ${plural(count, "valor", "valores")})`;
}

function runRequest(request: Request, working: Dataset, context: Context): Outcome {
  const none: Outcome = { steps: [], warnings: [] };
  const warn = (message: string): Outcome => ({ steps: [], warnings: [message] });
  const done = (step: Step | null, message: string): Outcome => (step ? { steps: [step], warnings: [] } : warn(message));

  switch (request.kind) {
    case "fixAll": {
      const steps: Step[] = [];
      let current = working;
      for (const fix of getDiagnosis(current).fixes.filter((candidate) => !candidate.destructive)) {
        const { dataset, changes } = applyOperation(current, fix.operation);
        if (changes.length === 0) continue;
        steps.push({ operation: { ...fix.operation, description: `${fix.title}: ${fix.description}` }, dataset });
        current = dataset;
      }
      return steps.length > 0 ? { steps, warnings: [] } : warn("Nada a fazer na limpeza geral: nenhuma correção de formatação está pendente.");
    }

    case "keepRule":
      return none;

    case "spaces": {
      const resolved = resolveColumns(request, working, context, () => working.columns);
      const edge = request.mode === "edge";
      const measured = measureCells(working, resolved.columns, (columns) => ({
        type: edge ? "TRIM_WHITESPACE" : "NORMALIZE_MULTIPLE_SPACES",
        columns,
      }));
      if (!measured) return warn(nothingToDo(request, resolved));
      const prefix = edge ? "Remove espaços no início e no fim" : "Remove espaços extras";
      return done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells(prefix, measured.names, measured.count) } }, "");
    }

    case "case": {
      const mode = request.mode as "UPPER" | "LOWER" | "TITLE";
      const resolved = resolveColumns(request, working, context, () =>
        mode === "TITLE"
          ? textColumns(working, context).filter((column) => NAME_LIKE.test(column.name.trim()))
          : textColumns(working, context),
      );
      const fallback = mode === "TITLE" && !resolved.explicit && resolved.columns.length === 0 ? textColumns(working, context) : resolved.columns;
      const measured = measureCells(working, fallback, (columns) => ({ type: "NORMALIZE_CASE", columns, mode }));
      if (!measured) return warn(nothingToDo(request, { ...resolved, columns: fallback }));
      const label = mode === "UPPER" ? "Coloca em MAIÚSCULAS" : mode === "LOWER" ? "Coloca em minúsculas" : "Coloca em Nome Próprio";
      return done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells(label, measured.names, measured.count) } }, "");
    }

    case "phone":
    case "date":
    case "document": {
      const hint: Hint = request.kind === "phone" ? "phone" : request.kind === "date" ? "date" : "document";
      const resolved = resolveColumns(request, working, context, () => [], hint);
      const format = request.format ?? "DD/MM/YYYY";
      const measured = measureCells(working, resolved.columns, (columns): Operation =>
        request.kind === "phone"
          ? { type: "NORMALIZE_PHONE_BR", columns }
          : request.kind === "date"
            ? { type: "NORMALIZE_DATE", columns, format }
            : { type: "NORMALIZE_DOCUMENT", columns },
      );
      if (!measured) return warn(nothingToDo(request, resolved, hint));
      const prefix =
        request.kind === "phone"
          ? "Padroniza telefones como (DD) 99999-9999"
          : request.kind === "date"
            ? `Padroniza datas como ${format}`
            : "Formata CPF/CNPJ com pontuação";
      const outcome = done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells(prefix, measured.names, measured.count) } }, "");
      if (request.kind === "document" && request.validateOnly) {
        outcome.warnings.push("O assistente formata CPF/CNPJ válidos; os inválidos não são alterados. Veja-os na aba Qualidade, em “Para revisar manualmente”.");
      }
      return outcome;
    }

    case "validateEmail": {
      const resolved = resolveColumns(request, working, context, () => [], "email");
      const measured = measureCells(working, resolved.columns, (columns) => ({ type: "VALIDATE_EMAIL", columns }));
      if (!measured) return warn(nothingToDo(request, resolved, "email"));
      const text = `Esvazia ${measured.count} ${plural(measured.count, "e-mail inválido", "e-mails inválidos")} em ${listNames(measured.names)}`;
      return done({ ...measured.step, operation: { ...measured.step.operation, description: text } }, "");
    }

    case "accents": {
      const resolved = resolveColumns(request, working, context, () => working.columns);
      const measured = measureCells(working, resolved.columns, (columns) => ({ type: "REMOVE_ACCENTS", columns }));
      if (!measured) return warn(nothingToDo(request, resolved));
      return done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells("Remove acentos", measured.names, measured.count) } }, "");
    }

    case "replace": {
      if (!request.find || request.find.trim().length === 0) {
        return warn('Para substituir, escreva o texto entre aspas. Exemplo: substitua "SP" por "São Paulo".');
      }
      if (request.value === undefined) {
        return warn(`Diga por qual texto substituir "${request.find}". Exemplo: substitua "${request.find}" por "novo texto".`);
      }
      const resolved = resolveColumns(request, working, context, () => working.columns);
      const find = request.find;
      const replaceWith = request.value;
      const measured = measureCells(working, resolved.columns, (columns) => ({
        type: "FIND_REPLACE",
        columns,
        find,
        replaceWith,
        matchCase: request.matchCase ?? false,
        wholeCell: request.wholeCell ?? false,
      }));
      if (!measured) return warn(`Não encontrei "${find}" ${resolved.explicit ? `em ${listNames(resolved.columns.map((column) => column.name))}` : "no arquivo"}.`);
      const what = replaceWith === "" ? `Remove "${find}"` : `Troca "${find}" por "${replaceWith}"`;
      return done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells(what, measured.names, measured.count) } }, "");
    }

    case "fill": {
      if (!request.value || request.value.trim().length === 0) {
        return warn('Diga com que valor preencher os vazios, entre aspas. Exemplo: preencha os vazios com "N/D".');
      }
      const value = request.value;
      const resolved = resolveColumns(request, working, context, () => working.columns);
      const measured = measureCells(working, resolved.columns, (columns) => ({ type: "FILL_EMPTY", columns, value }));
      if (!measured) return warn("Nada a fazer para preencher vazios: não há células vazias" + (resolved.explicit ? ` em ${listNames(resolved.columns.map((column) => column.name))}.` : "."));
      return done({ ...measured.step, operation: { ...measured.step.operation, description: describeCells(`Preenche vazios com "${value}"`, measured.names, measured.count) } }, "");
    }

    case "rename": {
      let column: DatasetColumn | undefined = mentioned(request, working)[0];
      if (request.columnRef) {
        const wanted = fold(request.columnRef).trim();
        column = working.columns.find((candidate) => fold(candidate.name).trim() === wanted) ?? column;
      }
      if (!column) return warn('Diga qual coluna renomear. Exemplo: renomeie a coluna "Tel" para "Telefone".');
      const to = request.value?.trim();
      if (!to) return warn(`Diga o novo nome da coluna "${column.name}". Exemplo: renomeie a coluna "${column.name}" para "Novo nome".`);
      const operation: Operation = { type: "RENAME_COLUMN", columnId: column.id, from: column.name, to, description: `Renomeia "${column.name}" para "${to}"` };
      return done({ operation, dataset: applyOperation(working, operation).dataset }, "");
    }

    case "emptyRows": {
      const operation: Operation = { type: "DROP_FULLY_EMPTY_ROWS" };
      const { dataset } = applyOperation(working, operation);
      const removed = working.rows.length - dataset.rows.length;
      if (removed === 0) return warn("Nada a fazer para remover linhas vazias: não há linhas totalmente vazias.");
      return done({ operation: { ...operation, description: `Remove ${removed} ${plural(removed, "linha totalmente vazia", "linhas totalmente vazias")}` }, dataset }, "");
    }

    case "dedupe": {
      const resolved = resolveColumns(request, working, context, () => working.columns);
      if (resolved.columns.length === 0) return warn(nothingToDo(request, resolved));
      const operation: Operation = { type: "REMOVE_DUPLICATES", keyColumns: resolved.columns.map(target), strategy: request.strategy ?? "KEEP_FIRST" };
      const { dataset } = applyOperation(working, operation);
      const removed = working.rows.length - dataset.rows.length;
      if (removed === 0) return warn("Nada a fazer para remover duplicadas: não há linhas repetidas" + (resolved.explicit ? ` por ${listNames(resolved.columns.map((column) => column.name))}.` : "."));
      const by = resolved.explicit ? `, comparando ${listNames(resolved.columns.map((column) => column.name))}` : " (todas as colunas iguais)";
      const keep = request.strategy === "KEEP_LAST" ? "mantém a última ocorrência" : "mantém a primeira ocorrência";
      return done({ operation: { ...operation, description: `Remove ${removed} ${plural(removed, "linha repetida", "linhas repetidas")}${by}; ${keep}` }, dataset }, "");
    }

    case "filter": {
      const column = mentioned(request, working)[0] ?? request.hints.flatMap((hint) => columnsForHint(hint, working, context))[0];
      if (!column) return warn('Diga em qual coluna filtrar. Exemplo: mantenha apenas linhas em que a coluna Estado seja "SP".');
      if (request.value === undefined || request.value.trim().length === 0) {
        return warn(`Diga qual valor manter em "${column.name}", entre aspas. Exemplo: mantenha apenas linhas em que ${column.name} seja "SP".`);
      }
      const operation: Operation = { type: "FILTER_ROWS", columnId: column.id, columnName: column.name, equals: request.value };
      const { dataset } = applyOperation(working, operation);
      const removed = working.rows.length - dataset.rows.length;
      if (dataset.rows.length === 0) return warn(`Nenhuma linha tem "${request.value}" em "${column.name}": para não esvaziar o arquivo, o filtro foi ignorado.`);
      if (removed === 0) return warn(`Todas as linhas já têm "${request.value}" em "${column.name}": nada a filtrar.`);
      return done({ operation: { ...operation, description: `Mantém só as linhas com "${request.value}" em "${column.name}" (remove ${removed})` }, dataset }, "");
    }

    case "sort": {
      const column = mentioned(request, working)[0] ?? request.hints.flatMap((hint) => columnsForHint(hint, working, context))[0];
      if (!column) return warn('Diga por qual coluna ordenar. Exemplo: ordene por Nome de A a Z.');
      const direction = request.direction ?? "ASC";
      const operation: Operation = {
        type: "SORT_ROWS",
        columnId: column.id,
        columnName: column.name,
        direction,
        description: `Ordena por "${column.name}" (${direction === "ASC" ? "crescente" : "decrescente"})`,
      };
      return done({ operation, dataset: applyOperation(working, operation).dataset }, "");
    }

    case "deleteColumns": {
      const columns = mentioned(request, working);
      if (columns.length === 0) return warn('Diga qual coluna excluir. Exemplo: exclua a coluna "Observações".');
      const operation: Operation = { type: "DELETE_COLUMNS", columns: columns.map(target), description: `Exclui ${columns.length === 1 ? "a coluna" : "as colunas"} ${listNames(columns.map((column) => column.name))}` };
      return done({ operation, dataset: applyOperation(working, operation).dataset }, "");
    }

    case "deleteEmptyColumns": {
      const empty = working.columns.filter((column) => working.rows.every((row) => isEmptyValue(row[column.id])));
      if (empty.length === 0) return warn("Nada a fazer para excluir colunas vazias: todas as colunas têm algum valor.");
      const operation: Operation = { type: "DELETE_COLUMNS", columns: empty.map(target), description: `Exclui ${empty.length} ${plural(empty.length, "coluna vazia", "colunas vazias")}: ${listNames(empty.map((column) => column.name))}` };
      return done({ operation, dataset: applyOperation(working, operation).dataset }, "");
    }
  }
  return none;
}

// ---------------------------------------------------------------------------
// The public entry point
// ---------------------------------------------------------------------------

/** Most unrecognized pieces quoted back to the user. */
const MAX_UNRECOGNIZED_SHOWN = 3;

const shorten = (text: string): string => (text.length > 60 ? `${text.slice(0, 57)}...` : text);

export function planLocally(prompt: string, dataset: Dataset): OperationPlan {
  const text = prompt.slice(0, LIMITS.MAX_PROMPT_LENGTH);
  const warnings: string[] = [];

  if (text.trim().length === 0) {
    return { version: 1, summary: "Assistente local: escreva o que deseja fazer.", operations: [], warnings: [examplesHint()] };
  }
  if (dataset.columns.length === 0) {
    return { version: 1, summary: "Assistente local: o arquivo não tem colunas.", operations: [], warnings: [] };
  }

  const quotes = findQuotes(text);
  const masked = maskQuotes(text, quotes);
  const segments = splitInstruction(masked, (piece) => CONTINUATION.test(piece) || findMentionedColumns(piece, dataset.columns).length > 0);

  const requests: Request[] = [];
  const unrecognized: string[] = [];
  const inherited = { verb: false };
  const seenRequests = new Set<string>();
  let order = 0;
  for (const segment of segments) {
    const found = readPiece(text, masked, quotes, dataset.columns, segment.start, segment.end, inherited, order);
    order += found.length;
    if (found.length === 0) unrecognized.push(text.slice(segment.start, segment.end).trim());
    for (const request of found) {
      // "CPFs e CNPJs" are two pieces asking for the same thing.
      const key = JSON.stringify([request.kind, request.mode, request.format, request.strategy, request.direction, request.find, request.value, request.mentions, request.hints, request.missingColumn]);
      if (seenRequests.has(key)) continue;
      seenRequests.add(key);
      requests.push(request);
    }
  }
  if (segments.length === 0) unrecognized.push(text.trim());

  const context = buildContext(dataset);
  const keepStrategy = requests.find((request) => request.kind === "keepRule")?.strategy;
  if (keepStrategy) for (const request of requests) if (request.kind === "dedupe") request.strategy = keepStrategy;
  const ordered = [...requests].sort((a, b) => STAGE[a.kind] - STAGE[b.kind] || a.order - b.order);

  const operations: Operation[] = [];
  let working = dataset;
  for (const request of ordered) {
    if (request.missingColumn) {
      warnings.push(`Não encontrei a coluna "${request.missingColumn}" neste arquivo. Colunas disponíveis: ${listNames(dataset.columns.map((column) => column.name))}.`);
      continue;
    }
    let outcome: Outcome;
    try {
      outcome = runRequest(request, working, context);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "erro inesperado";
      warnings.push(`Não foi possível ${KIND_LABEL[request.kind]}: ${reason}`);
      continue;
    }
    warnings.push(...outcome.warnings);
    for (const step of outcome.steps) {
      const checked = operationSchema.safeParse(step.operation);
      if (!checked.success) {
        warnings.push(`Uma operação de ${KIND_LABEL[request.kind]} foi descartada por não passar na validação.`);
        continue;
      }
      if (operations.length >= LIMITS.MAX_OPERATIONS_PER_PLAN) {
        warnings.push(`O plano foi limitado a ${LIMITS.MAX_OPERATIONS_PER_PLAN} operações; faça o restante em outra instrução.`);
        break;
      }
      operations.push(step.operation);
      working = step.dataset;
    }
  }

  if (unrecognized.length > 0) {
    const shown = unrecognized.slice(0, MAX_UNRECOGNIZED_SHOWN).map((piece) => `“${shorten(piece)}”`).join(", ");
    const more = unrecognized.length > MAX_UNRECOGNIZED_SHOWN ? ` e mais ${unrecognized.length - MAX_UNRECOGNIZED_SHOWN}` : "";
    warnings.push(`Não entendi: ${shown}${more}. ${examplesHint()}`);
  }

  const summary =
    operations.length === 0
      ? "Assistente local: não há nada para fazer com esta instrução."
      : `Assistente local: ${operations.length} ${plural(operations.length, "operação", "operações")} (sem IA, tudo no seu navegador).`;

  return { version: 1, summary, operations, warnings: warnings.map((warning) => warning.slice(0, 500)).slice(0, 50) };
}

function examplesHint(): string {
  return `O assistente local entende pedidos como: ${LOCAL_ASSISTANT_EXAMPLES.slice(0, 4).map((example) => `“${example}”`).join(" ")}`;
}
