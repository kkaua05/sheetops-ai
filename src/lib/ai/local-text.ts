/**
 * Text helpers of the local assistant: read a pt-BR instruction without
 * depending on accents, case or punctuation.
 *
 * Everything here is length-preserving on purpose. `fold` maps every character
 * to exactly one character, so a position found in the folded text is the same
 * position in what the user typed, and values (a replacement text, a fill
 * value) can be copied from the original with their own case and accents.
 */

import { LIMITS } from "@/config/limits";

/** Marks a character that belongs to a quoted value, so words inside quotes never act as keywords. */
export const QUOTED = "\u0001";
/** Marks text already claimed by a longer column name. */
const CLAIMED = "\u0002";

/** Lower case without accents, one character in, one character out. */
export function fold(text: string): string {
  let out = "";
  for (const char of text) {
    const base = char.normalize("NFD").charAt(0).toLowerCase();
    if (base.length === char.length) {
      out += base;
    } else {
      const lower = char.toLowerCase();
      out += lower.length === char.length ? lower : char;
    }
  }
  return out;
}

export interface Quote {
  /** Index of the opening quote in the original text. */
  start: number;
  /** Index just after the closing quote. */
  end: number;
  /** What is between the quotes, exactly as typed. */
  value: string;
}

const CLOSING: Record<string, string> = { '"': '"', "\u201c": "\u201d", "\u00ab": "\u00bb" };

/**
 * "double", “curly”, «guillemets» and 'single' quotes. A single quote only
 * opens a quoted value after a space or "(" and only closes before a space or
 * punctuation, so an apostrophe inside a word ("d'água") is left alone.
 */
export function findQuotes(text: string): Quote[] {
  const quotes: Quote[] = [];
  let index = 0;
  while (index < text.length) {
    const char = text[index];
    let close: string | undefined = CLOSING[char];
    if (!close && char === "'" && (index === 0 || /[\s(]/.test(text[index - 1]))) close = "'";
    if (close) {
      let end = text.indexOf(close, index + 1);
      if (close === "'") {
        while (end !== -1 && end + 1 < text.length && !/[\s).,;:!?]/.test(text[end + 1])) {
          end = text.indexOf("'", end + 1);
        }
      }
      if (end !== -1) {
        quotes.push({ start: index, end: end + 1, value: text.slice(index + 1, end) });
        index = end + 1;
        continue;
      }
    }
    index += 1;
  }
  return quotes;
}

/** `fold(text)` with every quoted span (quote marks included) replaced by `QUOTED`. */
export function maskQuotes(text: string, quotes: Quote[]): string {
  const chars = fold(text).split("");
  for (const quote of quotes) {
    for (let i = quote.start; i < quote.end; i++) chars[i] = QUOTED;
  }
  return chars.join("");
}

export interface Segment {
  start: number;
  end: number;
}

/**
 * Cut points between pieces of one instruction: sentence punctuation (a dot
 * between digits is a decimal, not a full stop), commas, "e", "depois"...
 */
const SEPARATOR = /[.;!?\n]+(?!\d)|,| e | depois | tambem | alem disso /g;

/**
 * Words that make a piece an instruction of its own. A piece without any
 * ("nome", "e cidade") only continues the previous one: it names columns.
 */
const INTENT_WORD = new RegExp(
  [
    "espaco", "\\btrim\\b", "aparar", "apare\\b",
    "maiuscul", "minuscul", "caixa (alta|baixa)", "capitaliz", "nomes? proprio", "primeira letra", "iniciais", "title ?case",
    "telefone", "celular", "\\bfones?\\b", "whatsapp", "\\bdatas?\\b", "\\bcpfs?\\b", "\\bcnpjs?\\b", "documento",
    "e-?mail", "duplic", "repetid", "\\blinhas? ", "registros? (vazi|em branco)", "\\bvazi", "em branco", "acento",
    "preench", "\\bcomplet", "substitu", "\\btroc", "\\btroqu", "exclu", "delet", "apag", "remov", "retir", "\\btire\\b", "elimin",
    "renome", "ordene", "ordenar", "classific", "filtr", "mantenh", "apenas", "somente", "\\btudo\\b", "planilha", "arquivo",
  ].join("|"),
);

export function hasIntentWord(foldedPiece: string): boolean {
  return INTENT_WORD.test(foldedPiece);
}

/**
 * Splits a (masked, folded) instruction into pieces, then glues the pieces
 * that carry no instruction but refer to something (`references`: a column, a
 * quoted value, "de A a Z"...) onto their neighbour.
 */
export function splitInstruction(masked: string, references: (foldedPiece: string) => boolean = () => true): Segment[] {
  const cuts: Segment[] = [];
  const pattern = new RegExp(SEPARATOR.source, "g");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(masked)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    cuts.push({ start: match.index, end: match.index + match[0].length });
  }

  const pieces: Segment[] = [];
  let from = 0;
  for (const cut of cuts) {
    if (cut.start > from) pieces.push({ start: from, end: cut.start });
    from = cut.end;
  }
  if (from < masked.length) pieces.push({ start: from, end: masked.length });

  const merged: Segment[] = [];
  let carry: number | null = null;
  for (const piece of pieces) {
    const text = masked.slice(piece.start, piece.end);
    if (text.trim().length === 0) continue;
    if (!hasIntentWord(text)) {
      // "e cidade" continues the previous piece; "xyz abc" is something else
      // and stays a piece of its own, so it can be reported as not understood.
      if (!references(text)) {
        merged.push({ start: carry ?? piece.start, end: piece.end });
        carry = null;
      } else if (merged.length > 0) merged[merged.length - 1].end = piece.end;
      else carry ??= piece.start;
      continue;
    }
    merged.push({ start: carry ?? piece.start, end: piece.end });
    carry = null;
  }
  return merged;
}

export interface NamedColumn {
  id: string;
  name: string;
}

/** Words that are never taken for a column name, even when a column is called that. */
const STOP_WORDS = new Set(["a", "o", "as", "os", "e", "de", "da", "do", "em", "na", "no", "um", "uma", "por", "com", "para", "ao", "ou", "se"]);

const isWordChar = (char: string | undefined): boolean => char !== undefined && /[a-z0-9_]/.test(char);

/**
 * The columns a piece of text names, longest names first and each stretch of
 * text used once ("Nome do Cliente" is not also "Nome"). Quoted text is
 * ignored: a value like "Rua" is not a reference to a column called Rua.
 */
export function findMentionedColumns(masked: string, columns: NamedColumn[]): string[] {
  const candidates = columns
    .map((column) => ({ id: column.id, name: fold(column.name).trim().replace(/\s+/g, " ") }))
    .filter((column) => column.name.length >= 2 && column.name.length <= LIMITS.MAX_COLUMN_NAME_LENGTH && !STOP_WORDS.has(column.name))
    .sort((a, b) => b.name.length - a.name.length);

  const chars = masked.split("");
  const found: Array<{ id: string; at: number }> = [];
  const seen = new Set<string>();
  for (const column of candidates) {
    if (seen.has(column.id)) continue;
    const text = chars.join("");
    let from = 0;
    for (;;) {
      const at = text.indexOf(column.name, from);
      if (at === -1) break;
      const before = at > 0 ? text[at - 1] : undefined;
      const after = text[at + column.name.length];
      if (!isWordChar(before) && !isWordChar(after)) {
        for (let i = at; i < at + column.name.length; i++) chars[i] = CLAIMED;
        found.push({ id: column.id, at });
        seen.add(column.id);
        break;
      }
      from = at + 1;
    }
  }
  return found.sort((a, b) => a.at - b.at).map((entry) => entry.id);
}
