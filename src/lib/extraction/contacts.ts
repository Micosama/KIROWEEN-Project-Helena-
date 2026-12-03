/** Finding emails, links and phone numbers, and masking them for sharing. */

import { findDates } from './dates.ts';

export interface Span {
  start: number;
  end: number;
  text: string;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;

const URL_RE = new RegExp(
  '\\b(?:https?:\\/\\/|www\\.)[^\\s<>"\'`]+' +
    '|\\b[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.(?:com|org|net|gov|edu|info|io|co\\.uk|org\\.uk|ac\\.uk|gov\\.uk|uk|ie|eu|ca|au|us|de|fr|app|dev)(?:\\/[^\\s<>"\'`]*)?(?![a-z0-9@-])',
  'gi',
);

const PHONE_RE = /(?<!\w)\+?\d[\d\s().-]{5,}\d(?!\w)/g;

/** Replace the given spans with spaces so later searches ignore them but indexes stay valid. */
function blank(line: string, spans: Span[]): string {
  let out = line;
  for (const s of spans) {
    out = out.slice(0, s.start) + ' '.repeat(s.end - s.start) + out.slice(s.end);
  }
  return out;
}

function digitCount(s: string): number {
  return (s.match(/\d/g) ?? []).length;
}

export function findEmails(line: string): Span[] {
  return [...line.matchAll(EMAIL_RE)].map((m) => ({
    start: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
    text: m[0],
  }));
}

export function findUrls(line: string): Span[] {
  const rest = blank(line, findEmails(line));
  const spans: Span[] = [];
  for (const m of rest.matchAll(URL_RE)) {
    const start = m.index ?? 0;
    const text = m[0].replace(/[.,;:!?)\]]+$/, '');
    spans.push({ start, end: start + text.length, text });
  }
  return spans;
}

export function findPhones(line: string): Span[] {
  const dateSpans = findDates(line).map((d) => ({ start: d.start, end: d.end, text: d.text }));
  const rest = blank(line, [...dateSpans, ...findEmails(line), ...findUrls(line)]);
  const spans: Span[] = [];
  for (const m of rest.matchAll(PHONE_RE)) {
    const digits = digitCount(m[0]);
    if (digits < 7 || digits > 15) continue;
    const start = m.index ?? 0;
    spans.push({ start, end: start + m[0].length, text: m[0] });
  }
  return spans;
}

/** A phone number with 10+ digits or a leading "+" is trusted. Short ones need a human check. */
export function phoneIsConfident(phone: string): boolean {
  return phone.trim().startsWith('+') || digitCount(phone) >= 10;
}

/** A link with a scheme or "www." is trusted. A bare "name.tld" needs a human check. */
export function urlIsConfident(url: string): boolean {
  return /^(https?:\/\/|www\.)/i.test(url);
}

// ---------------------------------------------------------------- masking

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** Keeps the last two digits and the original spacing: "01632 960 123" -> "***** *** *23". */
export function maskPhone(phone: string): string {
  const total = digitCount(phone);
  let seen = 0;
  return phone.replace(/\d/g, (d) => {
    seen += 1;
    return seen > total - 2 ? d : '*';
  });
}

/** Masks every email and phone number found inside free text. */
export function maskText(text: string): string {
  return text
    .split('\n')
    .map((line) => {
      const edits = [
        ...findEmails(line).map((s) => ({ ...s, masked: maskEmail(s.text) })),
        ...findPhones(line).map((s) => ({ ...s, masked: maskPhone(s.text) })),
      ].sort((a, b) => b.start - a.start);
      let out = line;
      for (const e of edits) out = out.slice(0, e.start) + e.masked + out.slice(e.end);
      return out;
    })
    .join('\n');
}
