/** Display labels shared across the workspace screens. */

export const TYPE_LABELS: Record<string, string> = {
  string: "Texto",
  number: "Número",
  date: "Data",
  boolean: "Booleano",
  email: "E-mail",
  phone: "Telefone",
  document: "Documento",
  unknown: "Desconhecido",
};

export const HEALTH_LABELS: Record<string, string> = {
  excellent: "Excelente",
  good: "Boa",
  fair: "Regular",
  poor: "Ruim",
};

export const HEALTH_VARIANTS: Record<string, "success" | "info" | "warning" | "error"> = {
  excellent: "success",
  good: "info",
  fair: "warning",
  poor: "error",
};
