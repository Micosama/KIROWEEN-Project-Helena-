/**
 * Rule-based notice extractor. No AI, no network.
 *
 * Plug-in point: implement the `Extractor` interface in types.ts (for example
 * with an LLM) and pass it to the UI instead of `ruleExtractor`.
 */

import {
  findEmails,
  findPhones,
  findUrls,
  phoneIsConfident,
  urlIsConfident,
} from './contacts.ts';
import { findDates } from './dates.ts';
import type { DateMention, ExtractOptions, Extractor, Found, NoticeExtraction } from './types.ts';

const MAX_REQUIREMENTS = 12;
const MAX_SUMMARY = 3;

const BULLET_RE = /^\s*(?:[-*•·▪■□☐☑✓✔>]|\[[ xX]?\]|\(?\d{1,2}[.)])\s+(\S.*)$/;
const REQUIREMENT_WORDS =
  /\b(must|required|requires?|needed|need to|you will need|bring|submit|provide|include|attach|ensure|make sure|mandatory|remember to|please (?:send|return|complete|hand|fill))\b/i;
const STRONG_DEADLINE =
  /\b(deadline|due|closes|closing|last day|expires?|expiry|apply by|register by|submit by|must be received|no later than|cut-?off)\b/i;
const WEAK_DEADLINE_BEFORE = /\b(?:by|before|until|till|no later than)\W+(?:\w+\W+){0,2}$/i;

/** Splits OCR output into trimmed lines and drops lines with almost no letters or digits. */
export function cleanLines(text: string): string[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => (l.match(/[A-Za-z0-9]/g) ?? []).length >= 2);
}

function letters(s: string): string {
  return s.replace(/[^A-Za-z]/g, '');
}

function alphaRatio(s: string): number {
  return s.length === 0 ? 0 : (s.match(/[A-Za-z0-9\s]/g) ?? []).length / s.length;
}

function hasContact(line: string): boolean {
  return findEmails(line).length > 0 || findUrls(line).length > 0 || findPhones(line).length > 0;
}

/** A short line that ends in ":" introduces a list ("Please bring:"). It is not content itself. */
function isLeadIn(line: string): boolean {
  return /:$/.test(line) && line.split(' ').length <= 5;
}

function pickHeadline(lines: string[]): Found | null {
  let best: { line: string; score: number } | null = null;
  lines.slice(0, 6).forEach((line, idx) => {
    const l = letters(line);
    if (l.length < 3 || hasContact(line)) return;
    if (findDates(line).length > 0 && line.length < 25) return;
    let score = 0;
    score += line.length <= 70 ? 1 : -1;
    if (l === l.toUpperCase()) score += 2;
    if (idx === 0) score += 2;
    else if (idx === 1) score += 1;
    if (alphaRatio(line) >= 0.85) score += 1;
    if (/[.!?]$/.test(line)) score -= 1;
    if (!best || score > best.score) best = { line, score };
  });
  if (!best) return null;
  const { line, score } = best as { line: string; score: number };
  return { value: line, confidence: score >= 4 ? 'high' : 'low' };
}

function dedupe(items: Found[]): Found[] {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = i.value.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function pickDeadline(dates: DateMention[]): DateMention | null {
  const cands = dates.filter((d) => d.deadlineHint);
  if (cands.length === 0) return null;
  const withIso = cands.filter((c) => c.iso !== null);
  if (withIso.length === 0) return { ...cands[0], confidence: 'low' };
  const distinct = new Set(withIso.map((c) => c.iso));
  const sure = distinct.size === 1 && withIso.length === cands.length;
  return { ...withIso[0], confidence: sure ? 'high' : 'low' };
}

export function extractNotice(rawText: string, _options: ExtractOptions = {}): NoticeExtraction {
  const lines = cleanLines(rawText);

  const headline = pickHeadline(lines);

  // Dates
  const dates: DateMention[] = [];
  lines.forEach((line, lineIdx) => {
    const strong = STRONG_DEADLINE.test(line);
    for (const span of findDates(line)) {
      const before = line.slice(Math.max(0, span.start - 30), span.start);
      dates.push({
        text: span.text,
        iso: span.iso,
        confidence: span.iso ? 'high' : 'low',
        deadlineHint: strong || WEAK_DEADLINE_BEFORE.test(before),
        line: lineIdx,
      });
    }
  });
  const deadline = pickDeadline(dates);

  // Contacts
  const emails: Found[] = [];
  const links: Found[] = [];
  const phones: Found[] = [];
  for (const line of lines) {
    for (const s of findEmails(line)) emails.push({ value: s.text, confidence: 'high' });
    for (const s of findUrls(line)) {
      links.push({ value: s.text, confidence: urlIsConfident(s.text) ? 'high' : 'low' });
    }
    for (const s of findPhones(line)) {
      phones.push({ value: s.text.trim(), confidence: phoneIsConfident(s.text) ? 'high' : 'low' });
    }
  }

  // Requirements
  const requirements: Found[] = [];
  const requirementLines = new Set<string>();
  for (const line of lines) {
    if (headline && line === headline.value) continue;
    if (isLeadIn(line)) continue;
    const bullet = BULLET_RE.exec(line);
    const keyword = REQUIREMENT_WORDS.test(line);
    if (!bullet && !keyword) continue;
    const text = (bullet ? bullet[1] : line).trim();
    requirementLines.add(line);
    requirements.push({ value: text, confidence: alphaRatio(text) >= 0.8 ? 'high' : 'low' });
    if (requirements.length >= MAX_REQUIREMENTS) break;
  }

  // Summary: plain sentences that are not already shown elsewhere.
  const summary = lines
    .filter(
      (l) =>
        l !== headline?.value &&
        !requirementLines.has(l) &&
        !isLeadIn(l) &&
        !hasContact(l) &&
        l.split(' ').length >= 3,
    )
    .slice(0, MAX_SUMMARY);

  return {
    headline,
    summary,
    dates,
    deadline,
    requirements: dedupe(requirements),
    links: dedupe(links),
    emails: dedupe(emails),
    phones: dedupe(phones),
  };
}

export const ruleExtractor: Extractor = {
  id: 'rules-v1',
  extract: extractNotice,
};
