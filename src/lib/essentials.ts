/**
 * Voice note essentials: tasks, dates, times and key facts, found with simple rules.
 * No AI, no network. The input is a transcript (typed, or from speech recognition).
 *
 * Plug-in point: anything that returns an `Essentials` can replace `extractEssentials`.
 *
 * Rules (see .kiro/steering/never-invent.md):
 *  - Every value is text taken from the transcript. Nothing is added or reworded.
 *  - Relative days ("tomorrow", "Tuesday morning") are shown as spoken and marked
 *    low confidence. They are never turned into calendar dates.
 *  - Anything uncertain is `confidence: 'low'`, which the UI shows as CHECK ORIGINAL.
 */

import { findEmails, findPhones, findUrls, maskText, phoneIsConfident, urlIsConfident } from './extraction/contacts.ts';
import { findDates } from './extraction/dates.ts';
import type { DateMention, Found } from './extraction/types.ts';

export interface Essentials {
  /** The transcript split into sentences, as used for the other fields. */
  sentences: string[];
  tasks: Found[];
  /** Dates written out in full or in part. `iso` is set only when unambiguous. */
  dates: DateMention[];
  /** "tomorrow", "next week", "Tuesday morning": shown as spoken, always low confidence. */
  relative: Found[];
  times: Found[];
  /** Other sentences that carry numbers (references, amounts, quantities). */
  facts: Found[];
  emails: Found[];
  phones: Found[];
  links: Found[];
}

// ------------------------------------------------------------- splitting

/** Speech recognition often returns one long run with no punctuation, so also break before task cues. */
const CUE_SPLIT =
  /\s+(?=(?:and then|then|remember to|don'?t forget|do not forget|make sure|i need to|i have to|i must|i should|we need to|we have to|please)\b)/i;
const LONG_RUN = 110;

export function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split(/(?<=[.!?])\s+|\n+|;/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length > 0)
    .flatMap((s) => (s.length > LONG_RUN ? s.split(CUE_SPLIT) : [s]))
    .map((s) => s.trim())
    .filter((s) => (s.match(/[A-Za-z0-9]/g) ?? []).length >= 3);
}

// ----------------------------------------------------------------- tasks

const FILLERS = /^(?:(?:um+|uh+|er+|erm|ok(?:ay)?|so|well|right|and|then|also|yeah|oh)\b[\s,.-]*)+/i;

/** Phrases that mean "this is something to do". */
const MODAL_CUE =
  /\b(?:need to|needs to|have to|has to|got to|gotta|must|should|remember to|don'?t forget|do not forget|make sure|i'?ll|we'?ll|i will|we will|to do|please)\b/i;

/** Action verbs that make a sentence a task when it starts with one ("Call the council"). */
const ACTION_START =
  /^(?:call|phone|email|e-?mail|text|message|send|book|buy|pick up|collect|submit|pay|renew|cancel|ask|bring|check|find out|arrange|schedule|reply|return|post|fill in|fill out|sign|apply|order|confirm|remind|tell|write|print|upload|download)\b/i;

function cleanTask(sentence: string): string {
  return sentence
    .replace(FILLERS, '')
    .replace(/[\s.,;!?-]+$/, '')
    .replace(/(?:\s+(?:and|then|also|so|but))+$/i, '') // a split can leave a dangling connector
    .trim();
}

// ----------------------------------------------------- relative and times

const DAY = '(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const RELATIVE_RE = new RegExp(
  `\\b(?:today|tonight|tomorrow|yesterday|(?:this|next|last)\\s+${DAY}|${DAY}(?:\\s+(?:morning|afternoon|evening|night))?|next week|this week|next month|this weekend|end of (?:the )?(?:week|month)|in \\d+ (?:days?|weeks?|months?))\\b`,
  'gi',
);

/** 3pm, 3 pm, 15:30, 3:30pm. A bare "3.30" is accepted but only with low confidence. */
const TIME_RE = /\b(?:(?:[01]?\d|2[0-3]):[0-5]\d\s?(?:am|pm)?|(?:1[0-2]|[1-9])\s?(?:am|pm)|(?:[01]?\d|2[0-3])\.[0-5]\d)\b/gi;

interface Span {
  start: number;
  end: number;
}

function overlaps(a: Span, spans: Span[]): boolean {
  return spans.some((s) => a.start < s.end && a.end > s.start);
}

function blank(line: string, spans: Span[]): string {
  let out = line;
  for (const s of spans) out = out.slice(0, s.start) + ' '.repeat(s.end - s.start) + out.slice(s.end);
  return out;
}

const WEAK_DEADLINE = /\b(?:by|before|until|till|no later than)\W+(?:\w+\W+){0,2}$/i;
const STRONG_DEADLINE = /\b(?:deadline|due|closes|closing|last day|expires?|no later than)\b/i;

function uniqueFound(items: Found[]): Found[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = i.value.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// ------------------------------------------------------------------ main

export function extractEssentials(transcript: string): Essentials {
  const sentences = splitSentences(transcript);

  const tasks: Found[] = [];
  const dates: DateMention[] = [];
  const relative: Found[] = [];
  const times: Found[] = [];
  const facts: Found[] = [];
  const emails: Found[] = [];
  const phones: Found[] = [];
  const links: Found[] = [];

  sentences.forEach((sentence, line) => {
    const emailSpans = findEmails(sentence);
    const urlSpans = findUrls(sentence);
    const phoneSpans = findPhones(sentence);
    const dateSpans = findDates(sentence);
    const contactSpans: Span[] = [...emailSpans, ...urlSpans, ...phoneSpans];

    for (const s of emailSpans) emails.push({ value: s.text, confidence: 'high' });
    for (const s of urlSpans) links.push({ value: s.text, confidence: urlIsConfident(s.text) ? 'high' : 'low' });
    for (const s of phoneSpans) phones.push({ value: s.text.trim(), confidence: phoneIsConfident(s.text) ? 'high' : 'low' });

    const strong = STRONG_DEADLINE.test(sentence);
    for (const d of dateSpans) {
      dates.push({
        text: d.text,
        iso: d.iso,
        confidence: d.iso ? 'high' : 'low',
        deadlineHint: strong || WEAK_DEADLINE.test(sentence.slice(Math.max(0, d.start - 30), d.start)),
        line,
      });
    }

    const taken: Span[] = [...contactSpans, ...dateSpans];

    for (const m of sentence.matchAll(RELATIVE_RE)) {
      const span = { start: m.index ?? 0, end: (m.index ?? 0) + m[0].length };
      if (!overlaps(span, taken)) relative.push({ value: m[0], confidence: 'low' });
    }

    for (const m of sentence.matchAll(TIME_RE)) {
      const span = { start: m.index ?? 0, end: (m.index ?? 0) + m[0].length };
      if (overlaps(span, taken)) continue;
      times.push({ value: m[0], confidence: /am|pm|:/i.test(m[0]) ? 'high' : 'low' });
    }

    // task?
    const cleaned = cleanTask(sentence);
    const modal = MODAL_CUE.test(cleaned);
    const verbFirst = ACTION_START.test(cleaned);
    const isTask = (modal || verbFirst) && cleaned.split(' ').length >= 2;
    if (isTask) {
      tasks.push({ value: cleaned, confidence: modal ? 'high' : 'low' });
      return;
    }

    // fact? A non-task sentence that still carries a number once dates, times and contacts are removed.
    const timeSpans = [...sentence.matchAll(TIME_RE)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length }));
    const rest = blank(sentence, [...contactSpans, ...dateSpans, ...timeSpans]);
    if (/\d/.test(rest) || /[£$€]/.test(rest)) {
      facts.push({ value: cleaned, confidence: 'high' });
    }
  });

  return {
    sentences,
    tasks: uniqueFound(tasks),
    dates,
    relative: uniqueFound(relative),
    times: uniqueFound(times),
    facts: uniqueFound(facts),
    emails: uniqueFound(emails),
    phones: uniqueFound(phones),
    links: uniqueFound(links),
  };
}

// ------------------------------------------------------------- sharing

const CHECK = 'CHECK ORIGINAL';

function line(f: Found): string {
  return f.confidence === 'low' ? `${f.value} [${CHECK}]` : f.value;
}

/** Plain-text summary for sharing. Passes through maskText, so emails and phones are masked. */
export function buildEssentialsShareText(es: Essentials): string {
  const list = (title: string, items: string[]): string[] => [title, ...(items.length > 0 ? items.map((i) => `- ${i}`) : [`- ${CHECK}`]), ''];
  const dateLine = (d: DateMention) => `${d.text}${d.iso ? ` (${d.iso})` : ''}${d.iso ? '' : ` [${CHECK}]`}`;
  const lines = [
    'HELENA VOICE NOTE (contacts masked)',
    '',
    ...list('P201 TASKS', es.tasks.map(line)),
    ...list('DATES', [...es.dates.map(dateLine), ...es.relative.map(line)]),
    ...list('TIMES', es.times.map(line)),
    ...list('KEY FACTS', es.facts.map(line)),
    ...list('CONTACTS', [...es.emails, ...es.phones, ...es.links].map(line)),
    'Machine-read, check the original.',
  ];
  return maskText(lines.join('\n'));
}
