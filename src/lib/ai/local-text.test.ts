import { describe, expect, it } from "vitest";
import { findMentionedColumns, findQuotes, fold, hasIntentWord, maskQuotes, QUOTED, splitInstruction } from "./local-text";

describe("fold", () => {
  it("lowers case and strips accents, one character in and one out", () => {
    expect(fold("São PAULO — Ação")).toBe("sao paulo — acao");
    for (const text of ["çãõéÀÜ", "İstanbul", "ǅ", "e\u0301", "😀 ok", "ß", "ﬃ"]) {
      expect(fold(text).length, text).toBe(text.length);
    }
  });

  it("keeps positions aligned with the original text", () => {
    const text = "Remova ação de São Paulo";
    expect(fold(text).indexOf("sao")).toBe(text.indexOf("São"));
  });
});

describe("findQuotes", () => {
  it("reads double, curly and guillemet quotes with their exact content", () => {
    const text = 'a "um" b “dois” c «três» d';
    expect(findQuotes(text).map((q) => q.value)).toEqual(["um", "dois", "três"]);
  });

  it("opens a single quote only after a space and ignores apostrophes inside words", () => {
    expect(findQuotes("troque 'SP' por 'RJ'.").map((q) => q.value)).toEqual(["SP", "RJ"]);
    expect(findQuotes("gota d'água e o'brien").map((q) => q.value)).toEqual([]);
  });

  it("ignores an unclosed quote instead of swallowing the rest", () => {
    expect(findQuotes('substitua "SP por RJ')).toEqual([]);
  });

  it("keeps a single quote that sits inside a single-quoted value", () => {
    expect(findQuotes("use 'd'água' aqui").map((q) => q.value)).toEqual(["d'água"]);
  });
});

describe("maskQuotes", () => {
  it("hides quoted text so its words are never read as instructions", () => {
    const text = 'preencha com "remova tudo" e pronto';
    const masked = maskQuotes(text, findQuotes(text));
    expect(masked).not.toContain("remova");
    expect(masked).toContain(QUOTED);
    expect(masked.length).toBe(text.length);
  });
});

describe("splitInstruction", () => {
  const split = (text: string) => {
    const masked = maskQuotes(text, findQuotes(text));
    return splitInstruction(masked).map((s) => masked.slice(s.start, s.end).trim());
  };

  it("cuts on punctuation, commas and connectors", () => {
    expect(split("remova espaços, padronize telefones e ordene por nome. exclua duplicadas")).toEqual([
      "remova espacos",
      "padronize telefones",
      "ordene por nome",
      "exclua duplicadas",
    ]);
  });

  it("does not cut a decimal number", () => {
    expect(split("substitua 1.5 por 2.5 nos espaços")).toHaveLength(1);
  });

  it("glues pieces without an instruction onto the previous one", () => {
    expect(split("remova duplicadas por nome e cidade")).toEqual(["remova duplicadas por nome e cidade"]);
  });

  it("returns nothing for blank text", () => {
    expect(split("   ")).toEqual([]);
    expect(split("")).toEqual([]);
  });
});

describe("hasIntentWord", () => {
  it("recognizes instruction words without accents", () => {
    expect(hasIntentWord("remova")).toBe(true);
    expect(hasIntentWord("padronize os telefones")).toBe(true);
    expect(hasIntentWord("bla bla")).toBe(false);
  });
});

describe("findMentionedColumns", () => {
  const columns = [
    { id: "a", name: "Nome" },
    { id: "b", name: "Nome do Cliente" },
    { id: "c", name: "Cidade" },
    { id: "d", name: "de" },
    { id: "e", name: "X" },
  ];

  it("prefers the longest name and uses each stretch of text once", () => {
    expect(findMentionedColumns("ordene por nome do cliente", columns)).toEqual(["b"]);
    expect(findMentionedColumns("ordene por nome e cidade", columns)).toEqual(["a", "c"]);
  });

  it("returns columns in the order they were written", () => {
    expect(findMentionedColumns("cidade depois nome", columns)).toEqual(["c", "a"]);
  });

  it("needs whole words, never part of another word", () => {
    expect(findMentionedColumns("nomeado cidadezinha", columns)).toEqual([]);
  });

  it("is blind to accents and case", () => {
    expect(findMentionedColumns(fold("CIDADE"), [{ id: "c", name: "Cidáde" }])).toEqual(["c"]);
  });

  it("never takes stop words or one-letter names for a column", () => {
    expect(findMentionedColumns("remova de x", columns)).toEqual([]);
  });

  it("does not look inside quoted values", () => {
    const text = 'troque "cidade" por "nome"';
    expect(findMentionedColumns(maskQuotes(text, findQuotes(text)), columns)).toEqual([]);
  });
});
