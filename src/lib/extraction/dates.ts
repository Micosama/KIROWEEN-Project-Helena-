/**
 * Date finding. Only reports dates that are literally written in the text.
 * Relative dates ("next Friday", "tomorrow") are ignored on purpose.
 */

const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const MONTH_INDEX: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DMY = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\b\\.?,?\\s+(\\d{4})\\b`, 'gi');
const MDY = new RegExp(`\\b(${MONTH})\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b,?\\s+(\\d{4})\\b`, 'gi');
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const NUM = /\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g;
const DM = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\b`, 'gi');
const MD = new RegExp(`\\b(${MONTH})\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'gi');

export interface DateSpan {
  start: number;
  end: number;
  text: string;
  /** YYYY-MM-DD or null when incomplete, impossible or ambiguous. */
  iso: string | null;
  hasYear: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toIso(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysIn(year, month)) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

function monthNumber(name: string): number {
  return MONTH_INDEX[name.toLowerCase().slice(0, 3)] ?? 0;
}

/** 12/03/2027 is ambiguous (12 March or 3 December). Only resolve if it cannot be the other way. */
function numericDate(a: number, b: number, year: number): string | null {
  if (a === b) return toIso(year, a, b);
  if (a > 12 && b <= 12) return toIso(year, b, a);
  if (b > 12 && a <= 12) return toIso(year, a, b);
  return null;
}

export function findDates(line: string): DateSpan[] {
  const spans: DateSpan[] = [];

  const add = (m: RegExpMatchArray, iso: string | null, hasYear: boolean): void => {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (spans.some((s) => start < s.end && end > s.start)) return;
    spans.push({ start, end, text: m[0], iso, hasYear });
  };

  for (const m of line.matchAll(DMY)) add(m, toIso(Number(m[3]), monthNumber(m[2]), Number(m[1])), true);
  for (const m of line.matchAll(MDY)) add(m, toIso(Number(m[3]), monthNumber(m[1]), Number(m[2])), true);
  for (const m of line.matchAll(ISO)) add(m, toIso(Number(m[1]), Number(m[2]), Number(m[3])), true);
  for (const m of line.matchAll(NUM)) add(m, numericDate(Number(m[1]), Number(m[2]), Number(m[3])), true);
  // Dates without a year are real mentions but never get an ISO value.
  for (const m of line.matchAll(DM)) add(m, null, false);
  for (const m of line.matchAll(MD)) add(m, null, false);

  return spans.sort((a, b) => a.start - b.start);
}
