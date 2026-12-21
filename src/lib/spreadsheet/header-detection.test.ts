import { describe, expect, it } from "vitest";
import { headerLooksLikeData, isPersonalDataValue, personalDataNames } from "./header-detection";

describe("isPersonalDataValue", () => {
  it("recognizes e-mails, CPFs, CNPJs and Brazilian phones in any usual format", () => {
    for (const value of [
      "maria@exemplo.com",
      " joao.pereira@exemplo.com ",
      "529.982.247-25",
      "52998224725",
      "11.222.333/0001-81",
      "11987654321",
      "(21) 98888-7777",
      "+55 31 97777-6666",
      "(41) 3333-2222",
    ]) {
      expect(isPersonalDataValue(value), value).toBe(true);
    }
  });

  it("does not mistake ordinary column names for personal data", () => {
    for (const value of [
      "Nome",
      "E-mail",
      "CPF",
      "Telefone",
      "Data de cadastro",
      "Valor (R$)",
      "2024",
      "Q1 2024",
      "Coluna 3",
      "Vendas 12/2024",
      "",
      "   ",
    ]) {
      expect(isPersonalDataValue(value), value).toBe(false);
    }
  });

  it("requires valid check digits, so arbitrary 11/14-digit numbers are not documents", () => {
    expect(isPersonalDataValue("12345678901")).toBe(false);
    expect(isPersonalDataValue("11111111111")).toBe(false);
    expect(isPersonalDataValue("123.456.789-00")).toBe(false);
  });
});

describe("personalDataNames", () => {
  it("returns only the names that are personal data", () => {
    expect(personalDataNames(["Nome", "maria@exemplo.com", "529.982.247-25", "Cidade"])).toEqual([
      "maria@exemplo.com",
      "529.982.247-25",
    ]);
  });
});

describe("headerLooksLikeData", () => {
  it("accepts a normal header row", () => {
    expect(headerLooksLikeData(["Nome", "E-mail", "Telefone", "CPF", "Data de cadastro", "Cidade", "Valor"])).toEqual({
      suspicious: false,
      examples: [],
    });
  });

  it("flags a row holding a single e-mail, CPF or phone", () => {
    const result = headerLooksLikeData(["Maria da Silva", "maria@exemplo.com", "São Paulo"]);
    expect(result.suspicious).toBe(true);
    expect(result.examples).toEqual(["maria@exemplo.com"]);
  });

  it("flags a row that is mostly dates and decimal numbers", () => {
    expect(headerLooksLikeData(["Loja", "05/03/2024", "1250,50", "980.00"]).suspicious).toBe(true);
  });

  it("does not flag a pivot header with a single date or year columns", () => {
    expect(headerLooksLikeData(["Produto", "2022", "2023", "2024"]).suspicious).toBe(false);
    expect(headerLooksLikeData(["Produto", "05/03/2024", "Total"]).suspicious).toBe(false);
  });

  it("ignores empty cells and handles an empty row", () => {
    expect(headerLooksLikeData([]).suspicious).toBe(false);
    expect(headerLooksLikeData(["", "  ", "Nome"]).suspicious).toBe(false);
  });
});
