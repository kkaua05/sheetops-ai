/**
 * Prompt suggestions for the planning panel, derived from what the dataset
 * actually contains (column types), so users see relevant one-click ideas
 * instead of a blank text box.
 */

import type { DatasetProfile } from "@/lib/profiler/profile-dataset";

const MAX_SUGGESTIONS = 4;

export function buildPromptSuggestions(profile: DatasetProfile): string[] {
  const types = new Set(profile.columns.map((column) => column.inferredType));
  const suggestions: string[] = [];

  suggestions.push("Remova espaços extras de todas as colunas de texto.");
  if (types.has("phone")) suggestions.push("Padronize os telefones no formato (DD) 99999-9999.");
  if (types.has("date")) suggestions.push("Converta as datas para o formato DD/MM/YYYY.");
  if (types.has("document")) suggestions.push("Formate os CPFs e CNPJs com pontuação.");
  if (types.has("email")) suggestions.push("Padronize os e-mails em letras minúsculas.");

  const hasRepeatedValues = profile.columns.some((column) => column.unique < column.nonEmpty);
  if (hasRepeatedValues) suggestions.push("Remova linhas duplicadas e linhas totalmente vazias.");

  return suggestions.slice(0, MAX_SUGGESTIONS);
}
