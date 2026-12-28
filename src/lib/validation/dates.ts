/**
 * Controlled date parsing and normalization.
 *
 * Dates are parsed deterministically from a fixed set of supported formats.
 * No `new Date(string)` is used for ambiguous input, avoiding silent
 * timezone/format misinterpretation.
 */

import type { DateFormat } from "@/types/operations";

export type { DateFormat };

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(month: number, year: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return MONTH_DAYS[month - 1];
}

/** Validate that a day/month/year triple is a real calendar date. */
export function isValidDateParts(day: number, month: number, year: number): boolean {
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > daysInMonth(month, year)) return false;
  return true;
}

export interface ParsedDate {
  day: number;
  month: number;
  year: number;
}

/** 15/03/2024, 15-03-2024, 15.03.2024: two numbers, then the year; one separator throughout. */
const DAY_FIRST = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/;
/** 2024-03-15, 2024/03/15, 2024.03.15. */
const YEAR_FIRST = /^(\d{4})([/.-])(\d{1,2})\2(\d{1,2})$/;

/** A date followed by a time of day, as spreadsheets export it ("2024-12-31 14:30:00"). */
const DATE_TIME = /^(.+?)[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Split an optional time of day off a date string. The time is only taken when
 * it is a real time (00:00-23:59:59); otherwise the whole text is the date
 * part, which then fails to parse like any other junk. The time comes back
 * normalized as `HH:mm` or `HH:mm:ss`.
 */
export function splitTime(value: string): { date: string; time: string | null } {
  const trimmed = value.trim();
  const match = DATE_TIME.exec(trimmed);
  if (!match) return { date: trimmed, time: null };
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  const seconds = match[4] === undefined ? null : Number(match[4]);
  if (hours > 23 || minutes > 59 || (seconds !== null && seconds > 59)) return { date: trimmed, time: null };
  const pad = (n: number) => String(n).padStart(2, "0");
  const time = `${pad(hours)}:${pad(minutes)}${seconds === null ? "" : `:${pad(seconds)}`}`;
  return { date: match[1].trim(), time };
}

/**
 * Parse a date string using an explicit format. A trailing time of day is
 * accepted and ignored here (see `splitTime` to keep it).
 * Returns null when the string does not match the format or is not a real date.
 */
export function parseDate(value: string, format: DateFormat): ParsedDate | null {
  const trimmed = splitTime(value).date;
  let day: number;
  let month: number;
  let year: number;

  // The separator may be "/", "-" or "." (all common in Brazilian files), but it
  // must be the same in both places: "15/03-2024" is not a date.
  if (format === "DD/MM/YYYY") {
    const match = DAY_FIRST.exec(trimmed);
    if (!match) return null;
    day = Number(match[1]);
    month = Number(match[3]);
    year = Number(match[4]);
  } else if (format === "MM/DD/YYYY") {
    const match = DAY_FIRST.exec(trimmed);
    if (!match) return null;
    month = Number(match[1]);
    day = Number(match[3]);
    year = Number(match[4]);
  } else {
    const match = YEAR_FIRST.exec(trimmed);
    if (!match) return null;
    year = Number(match[1]);
    month = Number(match[3]);
    day = Number(match[4]);
  }

  if (!isValidDateParts(day, month, year)) return null;
  return { day, month, year };
}

/** Format a parsed date into the requested output format. */
export function formatDate(parsed: ParsedDate, format: DateFormat): string {
  const dd = String(parsed.day).padStart(2, "0");
  const mm = String(parsed.month).padStart(2, "0");
  const yyyy = String(parsed.year).padStart(4, "0");

  if (format === "DD/MM/YYYY") return `${dd}/${mm}/${yyyy}`;
  if (format === "MM/DD/YYYY") return `${mm}/${dd}/${yyyy}`;
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Normalize a date string from `from` format to `to` format.
 * Returns the original value when parsing fails.
 */
export function normalizeDate(
  value: string,
  from: DateFormat,
  to: DateFormat,
): string {
  return reformatDate(value, from, to) ?? value;
}

/**
 * Rewrite a date from `from` to `to`, keeping its time of day when it has one
 * ("2024-12-31 14:30:00" -> "31/12/2024 14:30:00"). Returns null when `value`
 * is not a valid date in the `from` format.
 */
export function reformatDate(value: string, from: DateFormat, to: DateFormat): string | null {
  const parsed = parseDate(value, from);
  if (!parsed) return null;
  const { time } = splitTime(value);
  return time ? `${formatDate(parsed, to)} ${time}` : formatDate(parsed, to);
}

/** Check whether a string is a valid date in the given format. */
export function isValidDate(value: string, format: DateFormat): boolean {
  return parseDate(value, format) !== null;
}