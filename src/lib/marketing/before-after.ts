/**
 * The "before / after" examples shown on the landing page.
 *
 * They are taken from the built-in sample file (`lib/samples/sample-csv.ts`)
 * and each "after" is what the Quality tab's fix really produces:
 * `before-after.test.ts` runs the real engine on every row, so the page can
 * never promise a correction the product does not make.
 */

export interface BeforeAfterExample {
  /** Column header, as in the sample file. */
  column: string;
  before: string;
  after: string;
  /** What the fix is called on the page. */
  fix: string;
}

export const BEFORE_AFTER_EXAMPLES: readonly BeforeAfterExample[] = [
  { column: "Nome", before: "  maria da silva ", after: "Maria da Silva", fix: "Espaços e maiúsculas" },
  { column: "E-mail", before: "MARIA@EXEMPLO.COM", after: "maria@exemplo.com", fix: "Minúsculas" },
  { column: "Telefone", before: "11987654321", after: "(11) 98765-4321", fix: "Formato (DD) 99999-9999" },
  { column: "CPF", before: "52998224725", after: "529.982.247-25", fix: "Pontuação do CPF" },
  { column: "Data", before: "2024-03-07", after: "07/03/2024", fix: "Data DD/MM/AAAA" },
];
