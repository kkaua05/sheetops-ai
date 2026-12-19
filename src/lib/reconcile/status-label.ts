import type { ReconciliationResult } from "@/types/results";

type Row = ReconciliationResult["rows"][number];

const LABELS: Record<Row["status"], string> = {
  matched: "Conciliado",
  only_in_a: "Somente em A",
  only_in_b: "Somente em B",
  difference: "Diferença",
  ambiguous: "Chave repetida",
};

/** Situation of a reconciled record, in pt-BR (shared by the screen and the XLSX report). */
export function reconcileStatusLabel(row: Pick<Row, "status" | "countA" | "countB">): string {
  if (row.status === "ambiguous") {
    return `${LABELS.ambiguous} (${row.countA ?? 0} em A, ${row.countB ?? 0} em B)`;
  }
  return LABELS[row.status];
}
