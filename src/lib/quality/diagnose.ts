/**
 * Data-quality diagnosis with one-click fixes.
 *
 * Turns what the profiler knows into an actionable list:
 * - `fixes`: problems the engine can correct deterministically, each carrying
 *   the exact operation to run. Fixes are split into SAFE ones (they only
 *   reformat values) and DESTRUCTIVE ones (they remove rows or blank cells).
 * - `attention`: problems that need a human decision (invalid phones, mostly
 *   empty columns, ...).
 *
 * The count shown for a typed fix is obtained by RUNNING the operation, so the
 * number the user sees is exactly what clicking "Corrigir" will change.
 */

import type { Dataset, DatasetColumn } from "@/types/dataset";
import type { ColumnTarget, Operation } from "@/types/operations";
import type { DatasetProfile } from "@/lib/profiler/profile-dataset";
import { applyOperation } from "@/lib/transformations/engine";
import { computeRowStats } from "@/lib/ai/column-stats";
import { isEmptyValue, toText } from "@/lib/utils";
import { isValidEmail } from "@/lib/validation/email";
import { isValidCpf } from "@/lib/validation/cpf";
import { isValidCnpj } from "@/lib/validation/cnpj";
import { isValidPhoneBr } from "@/lib/validation/phone";
import { parseDate } from "@/lib/validation/dates";
import { restoreNumericDocument } from "@/lib/validation/document";

export interface FixSuggestion {
  /** Stable identifier, e.g. `phone`. One fix per kind per dataset. */
  id: string;
  title: string;
  /** What will change, in pt-BR (counts and column names). */
  description: string;
  /** How many cells (or rows, for row-level fixes) the fix will change. */
  count: number;
  /** Display names of the affected columns (empty for row-level fixes). */
  columns: string[];
  /** Removes rows or blanks cells: shown separately and never run in bulk. */
  destructive: boolean;
  operation: Operation;
}

export interface AttentionItem {
  id: string;
  title: string;
  detail: string;
  severity: "info" | "warning" | "error";
  count: number;
}

export interface QualityDiagnosis {
  fixes: FixSuggestion[];
  attention: AttentionItem[];
}

/** Columns whose header suggests a person/place name, for title-casing. */
const NAME_LIKE = /^(nome|name|cliente|contato|respons|cidade|city|munic|bairro|rua|logradouro|endere|estado)/i;

/**
 * Header hints, used when the VALUES are too dirty for the profiler to infer a
 * type (it needs 80% valid values) — which is exactly when cleaning matters.
 * Anchored on word boundaries so "Dados" is not read as a date column.
 */
const TYPE_HINTS: Array<{ type: "phone" | "document" | "date" | "email"; pattern: RegExp }> = [
  { type: "email", pattern: /(^|[^a-z])e-?mail([^a-z]|$)/i },
  { type: "phone", pattern: /(^|[^a-z])(telefone|celular|fone|whatsapp|phone|tel)([^a-z]|$)/i },
  { type: "document", pattern: /(^|[^a-z])(cpf|cnpj|documento)([^a-z]|$)/i },
  { type: "date", pattern: /(^|[^a-z])(data|date|dt)([^a-z]|$)|nascimento|vencimento|emiss[aã]o|cadastro/i },
];

/** A column is "mostly empty" when more than this share of rows is blank. */
const MOSTLY_EMPTY_RATIO = 0.2;

const target = (column: DatasetColumn): ColumnTarget => ({ columnId: column.id, columnName: column.name });

function describeColumns(names: string[]): string {
  const shown = names.slice(0, 3).map((name) => `"${name}"`);
  const rest = names.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} e mais ${rest}` : shown.join(", ");
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/**
 * Run `build(columns)` on the dataset and keep only the columns it actually
 * changes. Returns null when nothing would change.
 */
function measure(
  dataset: Dataset,
  columns: DatasetColumn[],
  build: (targets: ColumnTarget[]) => Operation,
): { operation: Operation; count: number; names: string[] } | null {
  if (columns.length === 0) return null;
  const { changes } = applyOperation(dataset, build(columns.map(target)));
  if (changes.length === 0) return null;

  const touched = new Set(changes.map((change) => change.columnId));
  const affected = columns.filter((column) => touched.has(column.id));
  return {
    operation: build(affected.map(target)),
    count: changes.length,
    names: affected.map((column) => column.name),
  };
}

/**
 * Cells of a column whose text satisfies `predicate`. Integer numbers count as
 * their digit string, since phones and documents are often stored as numbers.
 */
function countStrings(
  dataset: Dataset,
  column: DatasetColumn,
  predicate: (text: string) => boolean,
  textOf: (value: unknown) => string | null = toText,
): number {
  let count = 0;
  for (const row of dataset.rows) {
    const text = textOf(row[column.id]);
    if (text !== null && predicate(text)) count += 1;
  }
  return count;
}

function columnsWith(
  dataset: Dataset,
  columns: DatasetColumn[],
  predicate: (text: string) => boolean,
  textOf?: (value: unknown) => string | null,
): { columns: DatasetColumn[]; count: number } {
  const affected: DatasetColumn[] = [];
  let count = 0;
  for (const column of columns) {
    const found = countStrings(dataset, column, predicate, textOf);
    if (found > 0) {
      affected.push(column);
      count += found;
    }
  }
  return { columns: affected, count };
}

export function diagnoseDataset(dataset: Dataset, profile: DatasetProfile): QualityDiagnosis {
  const inferred = new Map(profile.columns.map((column) => [column.columnId, column.inferredType]));

  /** Inferred type when the profiler is sure; otherwise a hint from the header. */
  const typeOf = (column: DatasetColumn): string => {
    const type = inferred.get(column.id) ?? "unknown";
    // Only a confident SEMANTIC type wins over the header ("number" or "string"
    // say little: a phone column full of digits is inferred as "number").
    if (type === "phone" || type === "document" || type === "date" || type === "email") return type;
    return TYPE_HINTS.find((hint) => hint.pattern.test(column.name))?.type ?? type;
  };
  const ofType = (...types: string[]) => dataset.columns.filter((column) => types.includes(typeOf(column)));

  const safe: FixSuggestion[] = [];
  const destructive: FixSuggestion[] = [];
  const attention: AttentionItem[] = [];

  // --- Whitespace ---------------------------------------------------------
  const edge = columnsWith(dataset, dataset.columns, (text) => text !== text.trim());
  if (edge.count > 0) {
    safe.push({
      id: "trim",
      title: "Remover espaços no início e no fim",
      description: `${edge.count} ${plural(edge.count, "valor", "valores")} em ${describeColumns(edge.columns.map((c) => c.name))}`,
      count: edge.count,
      columns: edge.columns.map((c) => c.name),
      destructive: false,
      operation: { type: "TRIM_WHITESPACE", columns: edge.columns.map(target) },
    });
  }

  // Mirrors NORMALIZE_MULTIPLE_SPACES exactly (it collapses runs AND trims), so
  // the count equals what the fix changes when clicked on its own.
  const repeated = columnsWith(dataset, dataset.columns, (text) => text.replace(/\s+/g, " ").trim() !== text);
  if (repeated.count > 0) {
    safe.push({
      id: "multiple-spaces",
      title: "Reduzir espaços repetidos",
      description: `${repeated.count} ${plural(repeated.count, "valor", "valores")} em ${describeColumns(repeated.columns.map((c) => c.name))}`,
      count: repeated.count,
      columns: repeated.columns.map((c) => c.name),
      destructive: false,
      operation: { type: "NORMALIZE_MULTIPLE_SPACES", columns: repeated.columns.map(target) },
    });
  }

  // --- Typed formatting fixes (counted by running the operation) -----------
  const nameColumns = ofType("string").filter((column) => NAME_LIKE.test(column.name.trim()));
  const casing = measure(dataset, nameColumns, (columns) => ({ type: "NORMALIZE_CASE", columns, mode: "TITLE" }));
  if (casing) {
    safe.push({
      id: "title-case",
      title: "Padronizar maiúsculas e minúsculas em nomes",
      description: `${casing.count} ${plural(casing.count, "valor", "valores")} em ${describeColumns(casing.names)} (ex.: JOÃO DA SILVA → João da Silva)`,
      count: casing.count,
      columns: casing.names,
      destructive: false,
      operation: casing.operation,
    });
  }

  const lowerEmail = measure(dataset, ofType("email"), (columns) => ({ type: "NORMALIZE_CASE", columns, mode: "LOWER" }));
  if (lowerEmail) {
    safe.push({
      id: "email-lowercase",
      title: "Padronizar e-mails em minúsculas",
      description: `${lowerEmail.count} ${plural(lowerEmail.count, "valor", "valores")} em ${describeColumns(lowerEmail.names)}`,
      count: lowerEmail.count,
      columns: lowerEmail.names,
      destructive: false,
      operation: lowerEmail.operation,
    });
  }

  const phones = measure(dataset, ofType("phone"), (columns) => ({ type: "NORMALIZE_PHONE_BR", columns }));
  if (phones) {
    safe.push({
      id: "phone",
      title: "Padronizar telefones como (DD) 99999-9999",
      description: `${phones.count} ${plural(phones.count, "valor", "valores")} em ${describeColumns(phones.names)}`,
      count: phones.count,
      columns: phones.names,
      destructive: false,
      operation: phones.operation,
    });
  }

  const dates = measure(dataset, ofType("date"), (columns) => ({ type: "NORMALIZE_DATE", columns, format: "DD/MM/YYYY" }));
  if (dates) {
    safe.push({
      id: "date",
      title: "Padronizar datas como DD/MM/AAAA",
      description: `${dates.count} ${plural(dates.count, "valor", "valores")} em ${describeColumns(dates.names)}`,
      count: dates.count,
      columns: dates.names,
      destructive: false,
      operation: dates.operation,
    });
  }

  const documents = measure(dataset, ofType("document"), (columns) => ({ type: "NORMALIZE_DOCUMENT", columns }));
  if (documents) {
    safe.push({
      id: "document",
      title: "Formatar CPF/CNPJ com pontuação",
      description: `${documents.count} ${plural(documents.count, "valor", "valores")} em ${describeColumns(documents.names)}`,
      count: documents.count,
      columns: documents.names,
      destructive: false,
      operation: documents.operation,
    });
  }

  // --- Destructive fixes ---------------------------------------------------
  const emailColumns = ofType("email");
  const invalidEmails = columnsWith(dataset, emailColumns, (text) => text.trim() !== "" && !isValidEmail(text));
  if (invalidEmails.count > 0) {
    destructive.push({
      id: "invalid-email",
      title: "Limpar e-mails inválidos",
      description: `${invalidEmails.count} ${plural(invalidEmails.count, "e-mail inválido será esvaziado", "e-mails inválidos serão esvaziados")} em ${describeColumns(invalidEmails.columns.map((c) => c.name))}`,
      count: invalidEmails.count,
      columns: invalidEmails.columns.map((c) => c.name),
      destructive: true,
      operation: { type: "VALIDATE_EMAIL", columns: invalidEmails.columns.map(target) },
    });
  }

  const { emptyRows, duplicateRows } = computeRowStats(
    dataset.rows,
    dataset.columns.map((column) => column.id),
  );

  if (emptyRows > 0) {
    destructive.push({
      id: "empty-rows",
      title: "Remover linhas totalmente vazias",
      description: `${emptyRows} ${plural(emptyRows, "linha", "linhas")} sem nenhum valor`,
      count: emptyRows,
      columns: [],
      destructive: true,
      operation: { type: "DROP_FULLY_EMPTY_ROWS" },
    });
  }

  if (duplicateRows > 0 && dataset.columns.length > 0) {
    destructive.push({
      id: "duplicate-rows",
      title: "Remover linhas duplicadas",
      description: `${duplicateRows} ${plural(duplicateRows, "linha repetida", "linhas repetidas")} (todas as colunas iguais); mantém a primeira ocorrência`,
      count: duplicateRows,
      columns: [],
      destructive: true,
      operation: {
        type: "REMOVE_DUPLICATES",
        keyColumns: dataset.columns.map(target),
        strategy: "KEEP_FIRST",
      },
    });
  }

  // --- Needs a human -------------------------------------------------------
  const invalidPhones = columnsWith(dataset, ofType("phone"), (text) => text.trim() !== "" && !isValidPhoneBr(text));
  const phoneTotal = invalidPhones.count;
  if (phoneTotal > 0) {
    attention.push({
      id: "invalid-phone",
      title: "Telefones inválidos",
      detail: `${phoneTotal} ${plural(phoneTotal, "valor não é", "valores não são")} um telefone brasileiro válido em ${describeColumns(ofType("phone").map((c) => c.name))}.`,
      severity: "warning",
      count: phoneTotal,
    });
  }

  const invalidDocs = columnsWith(
    dataset,
    ofType("document"),
    (text) => text.trim() !== "" && !isValidCpf(text) && !isValidCnpj(text),
    // A number that only lacks its leading zeros is a valid document (and gets fixed).
    (value) => restoreNumericDocument(value) ?? toText(value),
  );
  if (invalidDocs.count > 0) {
    attention.push({
      id: "invalid-document",
      title: "CPF/CNPJ inválidos",
      detail: `${invalidDocs.count} ${plural(invalidDocs.count, "documento falha", "documentos falham")} na validação dos dígitos verificadores em ${describeColumns(invalidDocs.columns.map((c) => c.name))}.`,
      severity: "error",
      count: invalidDocs.count,
    });
  }

  const invalidDates = columnsWith(dataset, ofType("date"), (text) => {
    const value = text.trim();
    return (
      value !== "" &&
      parseDate(value, "DD/MM/YYYY") === null &&
      parseDate(value, "MM/DD/YYYY") === null &&
      parseDate(value, "YYYY-MM-DD") === null
    );
  });
  if (invalidDates.count > 0) {
    attention.push({
      id: "invalid-date",
      title: "Datas inválidas",
      detail: `${invalidDates.count} ${plural(invalidDates.count, "valor não é", "valores não são")} uma data reconhecível em ${describeColumns(invalidDates.columns.map((c) => c.name))}.`,
      severity: "error",
      count: invalidDates.count,
    });
  }

  const total = dataset.rows.length;
  if (total > 0) {
    for (const column of dataset.columns) {
      const empty = dataset.rows.filter((row) => isEmptyValue(row[column.id])).length;
      if (empty === 0 || empty / total <= MOSTLY_EMPTY_RATIO) continue;
      const percent = Math.round((empty / total) * 100);
      attention.push({
        id: `empty-${column.id}`,
        title: empty === total ? "Coluna totalmente vazia" : "Coluna com muitos campos vazios",
        detail: `"${column.name}" está vazia em ${percent}% das linhas (${empty} de ${total}).`,
        severity: empty === total ? "warning" : "info",
        count: empty,
      });
    }
  }

  return { fixes: [...safe, ...destructive], attention };
}
