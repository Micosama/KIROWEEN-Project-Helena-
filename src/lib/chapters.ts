/**
 * Chapter detection for the Book Room. Pure functions, no browser APIs, no network.
 *
 * What counts as a chapter start
 *  1. The PDF outline (bookmarks), when the PDF has one that yields at least two chapters.
 *  2. Otherwise, lines on their own (blank line before and after) that look like a heading:
 *     "Chapter 1", "CHAPTER I.", "Letter 4", "Part Two", "Book III", "Canto 5" and similar,
 *     or a bare numeral ("12" or "XII") or a numbered title ("3. The Storm") in a run that
 *     counts up from 1 or I.
 *
 * What does not count
 *  - A table of contents. Its entries are headings with almost no text after them, and the same
 *    series appears again later. Those runs are dropped. Lines ending in dot leaders or a page
 *    number are dropped too.
 *  - Sentences that begin with a heading word ("Chapter 3 shows that...").
 *
 * Nothing is invented. A chapter's `heading` is the text found in the book, character for
 * character. If there is none, it is null and the screen shows CHECK ORIGINAL. The chapter's
 * `text` is the body only, taken verbatim from the book.
 *
 * With fewer than two chapters found the result is an empty list, and the screen offers the
 * whole text or page ranges instead.
 */

export interface Chapter {
  /** 1-based position in the list. Used for the list and for download file names. */
  index: number;
  /** The heading exactly as found in the book, or null when there is none to show. */
  heading: string | null;
  /** The chapter text after its heading, verbatim. */
  text: string;
  /** Offsets of the heading start and the chapter end in the full text. */
  start: number;
  end: number;
  /** 1-based first and last page, when the text came from a PDF. */
  startPage: number | null;
  endPage: number | null;
  /** Low when the numbering looks odd (a gap, or a series that does not start at 1) or the outline had no chapter words. */
  confidence: 'high' | 'low';
}

export interface OutlineEntry {
  title: string;
  /** 0-based page index the entry points to, or null when it could not be resolved. */
  pageIndex: number | null;
  depth: number;
}

export interface DetectInput {
  text: string;
  /** Offsets in `text` where each page starts (see joinPages). */
  pageStarts?: number[];
  outline?: OutlineEntry[];
}

/** Shown wherever a chapter has no heading. */
export const NO_TITLE = 'CHECK ORIGINAL';

// ------------------------------------------------------------- joining pages

/** Joins page texts into one string and remembers where each page starts. */
export function joinPages(pages: string[]): { text: string; pageStarts: number[] } {
  let text = '';
  const pageStarts: number[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i].trim();
    if (i > 0 && text.length > 0 && page.length > 0) {
      // A page that ends a sentence also ends the paragraph. Otherwise the paragraph carries on.
      const firstLine = page.split('\n', 1)[0];
      text += /[.!?]["'”’)\]]*$/.test(text) || parseHeadingLine(firstLine) !== null ? '\n\n' : '\n';
    }
    pageStarts.push(text.length);
    text += page;
  }
  return { text, pageStarts };
}

/** 1-based page that holds this offset, or null when there are no page starts. */
export function pageAt(pageStarts: number[] | undefined, offset: number): number | null {
  if (!pageStarts || pageStarts.length === 0) return null;
  let page = 1;
  for (let i = 0; i < pageStarts.length; i += 1) {
    if (pageStarts[i] <= offset) page = i + 1;
    else break;
  }
  return page;
}

// ------------------------------------------------------------------ numbers

const ROMAN = /^(?=[IVXLCDM]+$)M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

function romanToNumber(s: string): number {
  const v: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  let total = 0;
  for (let i = 0; i < s.length; i += 1) {
    const a = v[s[i]];
    const b = v[s[i + 1]] ?? 0;
    total += a < b ? -a : a;
  }
  return total;
}

const WORDS = [
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty',
  'twenty-one', 'twenty-two', 'twenty-three', 'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine', 'thirty',
];

/** A chapter number written as digits, a Roman numeral (any case after a keyword), or a word up to thirty. Null if it is none. */
function parseNumber(token: string, allowLowerRoman: boolean): number | null {
  if (/^\d{1,4}$/.test(token)) return Number(token);
  const upper = token.toUpperCase();
  if ((allowLowerRoman || token === upper) && ROMAN.test(upper)) return romanToNumber(upper);
  const w = WORDS.indexOf(token.toLowerCase().replace(/\s+/g, '-'));
  return w >= 0 ? w + 1 : null;
}

// ------------------------------------------------------------ heading lines

const KEYWORDS = ['chapter', 'letter', 'part', 'book', 'canto', 'section', 'stave', 'act', 'scene', 'volume'];
const KEYWORD_LINE = new RegExp(
  `^(${KEYWORDS.join('|')})\\s+(\\d{1,4}|[ivxlcdm]+|${WORDS.join('|')})\\b\\s*([.:;\\-–—)]*)\\s*(.*)$`,
  'i',
);

const SMALL_WORDS = new Set(['a', 'an', 'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'but', 'with', 'from', 'by', 'as', 'is', 'his', 'her', 'its', 'their', 'my', 'our', 'your', 'into', 'upon', 'after', 'before', 'over']);

/** True for a short phrase written like a title: every word capitalised, or a small word. */
function titleLike(s: string): boolean {
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.length > 8) return false;
  return words.every((w) => /^[^a-z]/.test(w) || SMALL_WORDS.has(w.toLowerCase().replace(/[^a-z]/g, '')));
}

const TOC_TAIL = /(\.{2,}|…|(\s\.){2,}|\s{2,}\d{1,4}$|\s\d{1,4}$)/;

export type HeadingKind = `kw:${string}` | 'num' | 'numtitle';

export interface HeadingLine {
  kind: HeadingKind;
  number: number;
  /** The line as found, trimmed. */
  text: string;
  /** True when a bare "Chapter 4" style line may take the next short title line as its subtitle. */
  wantsSubtitle: boolean;
}

/** Looks at one line only. Says whether it has the shape of a chapter heading. Sequence checks happen later. */
export function parseHeadingLine(line: string): HeadingLine | null {
  const t = line.trim().replace(/\s+/g, ' ');
  if (t.length === 0 || t.length > 70) return null;

  const m = KEYWORD_LINE.exec(t);
  if (m) {
    const [, keyword, token, delim, rest] = m;
    const n = parseNumber(token, true);
    if (n === null) return null;
    if (rest.length > 0) {
      if (TOC_TAIL.test(rest) || /^\d{1,4}$/.test(rest)) return null; // a page number follows
      if (rest.length > 60 || /[,;]$/.test(rest)) return null;
      if (delim.length === 0 && !titleLike(rest)) return null; // "Chapter 3 shows that ..." is a sentence
    }
    if (delim.replace(/[^.]/g, '').length >= 3) return null; // dot leader
    return { kind: `kw:${keyword.toLowerCase()}`, number: n, text: t, wantsSubtitle: rest.length === 0 };
  }

  const bare = /^(\d{1,3}|[IVXLCDM]+)\.?$/.exec(t);
  if (bare) {
    const n = /^\d/.test(bare[1]) ? Number(bare[1]) : ROMAN.test(bare[1]) ? romanToNumber(bare[1]) : null;
    return n === null ? null : { kind: 'num', number: n, text: t, wantsSubtitle: true };
  }

  const titled = /^(\d{1,3}|[IVXLCDM]+)[.)]\s+(\S.*)$/.exec(t);
  if (titled && titled[2].length <= 50 && /^[A-Z"“'‘]/.test(titled[2]) && !TOC_TAIL.test(titled[2]) && !/[,;]$/.test(titled[2])) {
    const n = /^\d/.test(titled[1]) ? Number(titled[1]) : ROMAN.test(titled[1]) ? romanToNumber(titled[1]) : null;
    if (n !== null && titleLike(titled[2])) return { kind: 'numtitle', number: n, text: t, wantsSubtitle: false };
  }
  return null;
}

/** For the PDF text builder: should this line be set apart on its own? Only the clear keyword form. */
export function looksLikeHeading(line: string): boolean {
  const h = parseHeadingLine(line);
  return h !== null && h.kind.startsWith('kw:');
}

/** For the PDF text builder: numbered forms, which are only headings when they follow a paragraph gap. */
export function looksLikeNumberedHeading(line: string): boolean {
  const h = parseHeadingLine(line);
  return h !== null && !h.kind.startsWith('kw:');
}

// ----------------------------------------------------------- finding candidates

interface Line {
  text: string;
  start: number;
  end: number;
}

function toLines(text: string): Line[] {
  const lines: Line[] = [];
  let pos = 0;
  while (pos <= text.length) {
    let nl = text.indexOf('\n', pos);
    if (nl < 0) nl = text.length;
    lines.push({ text: text.slice(pos, nl), start: pos, end: nl });
    pos = nl + 1;
  }
  return lines;
}

const blank = (l: Line | undefined): boolean => l === undefined || l.text.trim() === '';

interface Candidate extends HeadingLine {
  /** Offset where the heading begins. */
  start: number;
  /** Offset where the body begins (after the heading and any subtitle). */
  bodyStart: number;
  /** Heading text including a subtitle line, as found. */
  heading: string;
}

function subtitleAt(lines: Line[], at: number): { line: Line; next: number } | null {
  const l = lines[at];
  if (!l) return null;
  const s = l.text.trim();
  if (s.length === 0 || s.length > 60 || /[!?;:,]$/.test(s) || /^["“'‘]/.test(s)) return null;
  if (!blank(lines[at + 1])) return null;
  if (parseHeadingLine(s)) return null;
  if (!titleLike(s.replace(/\.$/, ''))) return null;
  return { line: l, next: at + 1 };
}

function findCandidates(text: string): Candidate[] {
  const lines = toLines(text);
  const out: Candidate[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    if (l.text.trim() === '' || !blank(lines[i - 1])) continue;
    const h = parseHeadingLine(l.text);
    if (!h) continue;

    let bodyStart = l.end;
    let heading = h.text;
    if (!blank(lines[i + 1])) {
      // No blank line after: allowed only when the next line is a short title for this heading.
      if (!h.wantsSubtitle) continue;
      const sub = lines[i + 1];
      const s = sub.text.trim();
      if (s.length > 60 || !titleLike(s.replace(/\.$/, '')) || /[!?;:,]$/.test(s) || !blank(lines[i + 2]) || parseHeadingLine(s)) continue;
      heading = `${h.text} ${s}`;
      bodyStart = sub.end;
    } else if (h.wantsSubtitle) {
      const sub = subtitleAt(lines, i + 2);
      if (sub) {
        heading = `${h.text} ${sub.line.text.trim()}`;
        bodyStart = sub.line.end;
      }
    }
    out.push({ ...h, start: l.start, bodyStart, heading });
  }
  return out;
}

// ----------------------------------------------------------------- sequences

const TOC_BODY_MAX = 200;
const TOC_BODY_MAX_SINGLE = 100;
const MIN_BODY_CHARS = 20;

/** Splits candidates of one kind into runs of increasing numbers. A reset (for example back to 1) starts a new run. */
function splitRuns(items: Candidate[]): Candidate[][] {
  const runs: Candidate[][] = [];
  let run: Candidate[] = [];
  for (const c of items) {
    if (run.length > 0 && c.number <= run[run.length - 1].number) {
      runs.push(run);
      run = [];
    }
    run.push(c);
  }
  if (run.length > 0) runs.push(run);
  return runs;
}

function chosenFromText(text: string): { candidate: Candidate; low: boolean }[] {
  const all = findCandidates(text);
  const bodyLen = new Map<Candidate, number>();
  all.forEach((c, i) => bodyLen.set(c, (i + 1 < all.length ? all[i + 1].start : text.length) - c.bodyStart));

  const kinds = [...new Set(all.map((c) => c.kind))];
  const chosen: { candidate: Candidate; low: boolean }[] = [];

  for (const kind of kinds) {
    const runs = splitRuns(all.filter((c) => c.kind === kind));
    const numbered = kind === 'num' || kind === 'numtitle';
    runs.forEach((run, ri) => {
      const laterRun = ri + 1 < runs.length;
      // A table of contents: entries with almost nothing after them.
      const short = run.slice(0, -1).every((c) => (bodyLen.get(c) ?? 0) < (laterRun ? TOC_BODY_MAX : TOC_BODY_MAX_SINGLE));
      const tocLike = run.length >= 3 ? short : run.length === 2 && laterRun ? short : false;
      if (tocLike) return;
      if (numbered) {
        const startsAtOne = run[0].number === 1;
        const consecutive = run.every((c, i) => i === 0 || c.number === run[i - 1].number + 1);
        if (!startsAtOne || !consecutive || run.length < 3 || run.length > 200) return;
      }
      run.forEach((c, i) => {
        const odd = (i === 0 && c.number !== 1) || (i > 0 && c.number !== run[i - 1].number + 1);
        chosen.push({ candidate: c, low: odd });
      });
    });
  }
  chosen.sort((a, b) => a.candidate.start - b.candidate.start);
  return chosen;
}

// ------------------------------------------------------------------- outline

const OUTLINE_SKIP = /^(cover|title page|half[- ]?title|copyright|contents|table of contents|index|about|acknowledg|dedication|colophon|preface|foreword|introduction|bibliography|notes|appendix|glossary)\b/i;

function normalise(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Picks which outline entries to treat as chapters. Returns null when they do not give at least two. */
function outlineChapters(outline: OutlineEntry[]): { entries: OutlineEntry[]; low: boolean } | null {
  const usable = outline.filter((o) => o.pageIndex !== null && o.title.trim() !== '' && !OUTLINE_SKIP.test(o.title.trim()));
  const worded = usable.filter((o) => parseHeadingLine(o.title) !== null);
  if (worded.length >= 2) return { entries: worded, low: false };
  const depths = [...new Set(usable.map((o) => o.depth))].sort((a, b) => a - b);
  for (const d of depths) {
    const at = usable.filter((o) => o.depth === d);
    if (at.length >= 3) return { entries: at, low: true };
  }
  return null;
}

function fromOutline(input: DetectInput, picked: { entries: OutlineEntry[]; low: boolean }): Chapter[] | null {
  const { text, pageStarts } = input;
  if (!pageStarts || pageStarts.length === 0) return null;
  const lines = toLines(text);
  const marks: { start: number; bodyStart: number; heading: string }[] = [];

  for (const entry of picked.entries) {
    const pi = Math.min(Math.max(entry.pageIndex ?? 0, 0), pageStarts.length - 1);
    const pageStart = pageStarts[pi];
    const pageEnd = pi + 1 < pageStarts.length ? pageStarts[pi + 1] : text.length;
    const want = normalise(entry.title);
    // Find the heading line on that page. Fall back to the page start with the outline's own title.
    const hit = lines.find((l) => l.start >= pageStart && l.start < pageEnd && l.text.trim() !== '' && want !== '' && normalise(l.text) === want);
    if (hit) marks.push({ start: hit.start, bodyStart: hit.end, heading: entry.title.trim() });
    else marks.push({ start: pageStart, bodyStart: pageStart, heading: entry.title.trim() });
  }
  marks.sort((a, b) => a.start - b.start);
  const unique = marks.filter((m, i) => i === 0 || m.start !== marks[i - 1].start);
  if (unique.length < 2) return null;
  return build(text, pageStarts, unique.map((m) => ({ ...m, low: picked.low })));
}

// -------------------------------------------------------------------- result

function build(text: string, pageStarts: number[] | undefined, marks: { start: number; bodyStart: number; heading: string; low: boolean }[]): Chapter[] {
  const chapters: Chapter[] = [];
  for (let i = 0; i < marks.length; i += 1) {
    const end = i + 1 < marks.length ? marks[i + 1].start : text.length;
    const body = text.slice(marks[i].bodyStart, end).trim();
    if (body.length < MIN_BODY_CHARS) continue; // a part or book heading that is followed straight away by a chapter heading
    const heading = marks[i].heading.trim();
    chapters.push({
      index: 0,
      heading: heading === '' ? null : heading,
      text: body,
      start: marks[i].start,
      end,
      startPage: pageAt(pageStarts, marks[i].start),
      endPage: pageAt(pageStarts, Math.max(marks[i].start, end - 1)),
      confidence: marks[i].low ? 'low' : 'high',
    });
  }
  chapters.forEach((c, i) => (c.index = i + 1));
  return chapters;
}

/**
 * Finds the chapters in a book. Returns an empty list when fewer than two are found
 * (and for empty input), so the caller can offer the whole text or page ranges.
 */
export function detectChapters(input: DetectInput): Chapter[] {
  const text = input.text;
  if (text.trim().length === 0) return [];

  if (input.outline && input.outline.length > 0) {
    const picked = outlineChapters(input.outline);
    if (picked) {
      const viaOutline = fromOutline(input, picked);
      if (viaOutline && viaOutline.length >= 2) return viaOutline;
    }
  }

  const chosen = chosenFromText(text);
  if (chosen.length < 2) return [];
  const chapters = build(
    text,
    input.pageStarts,
    chosen.map(({ candidate, low }) => ({ start: candidate.start, bodyStart: candidate.bodyStart, heading: candidate.heading, low })),
  );
  return chapters.length >= 2 ? chapters : [];
}

// --------------------------------------------------------------- page ranges

export type PageRangeResult = { ok: true; ranges: Array<[number, number]> } | { ok: false; message: string };

/** Reads "5", "5-12", "5 to 12" or a comma list such as "1-3, 7". Page numbers start at 1. */
export function parsePageRange(input: string, pageCount: number): PageRangeResult {
  const cleaned = input.trim().replace(/[–—]/g, '-').replace(/\s+to\s+/gi, '-');
  if (cleaned === '') return { ok: false, message: 'Type a page or a range, for example 5-12.' };
  if (!Number.isInteger(pageCount) || pageCount < 1) return { ok: false, message: 'This book has no pages to choose from.' };
  const ranges: Array<[number, number]> = [];
  for (const piece of cleaned.split(/[,;]+/)) {
    const p = piece.trim();
    if (p === '') continue;
    const m = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/.exec(p);
    if (!m) return { ok: false, message: `I could not read "${p}". Use numbers like 5 or 5-12.` };
    const a = Number(m[1]);
    const b = m[2] === undefined ? a : Number(m[2]);
    if (a < 1 || b < 1) return { ok: false, message: 'Page numbers start at 1.' };
    if (b < a) return { ok: false, message: `"${p}" goes backwards. Put the smaller page first.` };
    if (a > pageCount || b > pageCount) return { ok: false, message: `This book has ${pageCount} page${pageCount === 1 ? '' : 's'}. Pick pages up to ${pageCount}.` };
    ranges.push([a, b]);
  }
  if (ranges.length === 0) return { ok: false, message: 'Type a page or a range, for example 5-12.' };
  return { ok: true, ranges };
}

/** The text of the chosen pages (1-based, inclusive), in the order given, joined with blank lines. */
export function textForPages(pages: string[], ranges: Array<[number, number]>): string {
  const parts: string[] = [];
  for (const [a, b] of ranges) {
    for (let p = a; p <= b && p <= pages.length; p += 1) {
      const t = pages[p - 1]?.trim();
      if (t) parts.push(t);
    }
  }
  return parts.join('\n\n');
}

/** A label such as "pages 5 to 12" for a source line. */
export function describeRanges(ranges: Array<[number, number]>): string {
  const bits = ranges.map(([a, b]) => (a === b ? `${a}` : `${a} to ${b}`));
  return `page${ranges.length === 1 && ranges[0][0] === ranges[0][1] ? '' : 's'} ${bits.join(', ')}`;
}
