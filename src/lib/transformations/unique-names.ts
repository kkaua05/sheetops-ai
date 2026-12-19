import type { DatasetColumn } from "@/types/dataset";

const nameKey = (name: string): string => name.trim().toLowerCase();

/**
 * Check the columns that were just renamed against the final column list.
 *
 * Columns are found by name in several places (recipes replayed on another
 * file, compare/reconcile keys, name-based repair of AI plans). Two columns
 * with the same name make that lookup ambiguous, so a rename that would
 * create a duplicate is refused instead of silently producing one.
 */
export function assertRenamedColumnsAreUnique(columns: DatasetColumn[], renamedIds: Set<string>): void {
  const owners = new Map<string, string>();
  for (const column of columns) {
    const key = nameKey(column.name);
    if (renamedIds.has(column.id) && key.length === 0) {
      throw new Error("O novo nome da coluna não pode ser vazio.");
    }
    const owner = owners.get(key);
    if (owner !== undefined && (renamedIds.has(column.id) || renamedIds.has(owner))) {
      throw new Error(`Já existe uma coluna chamada "${column.name.trim()}". Escolha um nome diferente.`);
    }
    if (owner === undefined) owners.set(key, column.id);
  }
}
