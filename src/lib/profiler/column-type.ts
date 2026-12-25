/**
 * The type a column should be treated (and labelled) as: what the profiler
 * inferred from the values, unless the values are too dirty for it and the
 * header says more.
 *
 * `inferColumnType` needs 80% of the values to be valid before it commits to a
 * semantic type, so a phone column full of typos is reported as plain text or
 * numbers. Those are exactly the columns that need cleaning, so the header
 * ("Telefone", "CPF", "Data de cadastro") is used as a second opinion.
 *
 * The Quality tab's fixes, the table header and the column summary all go
 * through here, so they never disagree about what a column is.
 */

import type { InferredType } from "@/types/dataset";

type HintedType = "phone" | "document" | "date" | "email";

/**
 * Header hints. Anchored on word boundaries so "Dados" is not read as a date
 * column and "Estelar" is not read as a phone ("tel").
 */
const TYPE_HINTS: Array<{ type: HintedType; pattern: RegExp }> = [
  { type: "email", pattern: /(^|[^a-z])e-?mail([^a-z]|$)/i },
  { type: "phone", pattern: /(^|[^a-z])(telefone|celular|fone|whatsapp|phone|tel)([^a-z]|$)/i },
  { type: "document", pattern: /(^|[^a-z])(cpf|cnpj|documento)([^a-z]|$)/i },
  { type: "date", pattern: /(^|[^a-z])(data|date|dt)([^a-z]|$)|nascimento|vencimento|emiss[aã]o|cadastro/i },
];

const SEMANTIC_TYPES: ReadonlySet<InferredType> = new Set<InferredType>(["phone", "document", "date", "email"]);

export function effectiveColumnType(name: string, inferred: InferredType): InferredType {
  // Only a confident SEMANTIC type wins over the header ("number" or "string"
  // say little: a phone column full of digits is inferred as "number").
  if (SEMANTIC_TYPES.has(inferred)) return inferred;
  return TYPE_HINTS.find((hint) => hint.pattern.test(name))?.type ?? inferred;
}
