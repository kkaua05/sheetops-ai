import { describe, expect, it } from "vitest";
import { effectiveColumnType } from "./column-type";

describe("effectiveColumnType", () => {
  it("keeps a confident semantic type whatever the header says", () => {
    expect(effectiveColumnType("Contato", "email")).toBe("email");
    expect(effectiveColumnType("E-mail", "phone")).toBe("phone");
  });

  it("falls back to the header when the values were too dirty to infer a type", () => {
    expect(effectiveColumnType("Telefone", "string")).toBe("phone");
    expect(effectiveColumnType("Celular (WhatsApp)", "number")).toBe("phone");
    expect(effectiveColumnType("CPF", "string")).toBe("document");
    expect(effectiveColumnType("E-mail", "unknown")).toBe("email");
    expect(effectiveColumnType("Data de cadastro", "string")).toBe("date");
    expect(effectiveColumnType("Vencimento", "string")).toBe("date");
  });

  it("does not read hints into unrelated words", () => {
    expect(effectiveColumnType("Dados", "string")).toBe("string");
    expect(effectiveColumnType("Estelar", "string")).toBe("string");
    expect(effectiveColumnType("Cidade", "string")).toBe("string");
  });

  it("leaves a plain column as inferred", () => {
    expect(effectiveColumnType("Valor", "number")).toBe("number");
    expect(effectiveColumnType("Coluna 3", "unknown")).toBe("unknown");
  });
});
