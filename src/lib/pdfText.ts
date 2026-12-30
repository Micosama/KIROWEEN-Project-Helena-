/**
 * Reads the text of a PDF inside the browser. Nothing is uploaded and nothing is stored.
 *
 * The PDF engine (pdf.js) is passed in as `pdfjs`, so everything here can be tested in Node with a
 * small stand-in, and the real engine is only loaded in the browser (see pdfjsLoader.ts).
 *
 * What it produces: the text of every page, the pages joined into one text with page offsets, and
 * the PDF outline (bookmarks) if the file has one. Repeated page headers, footers and page numbers
 * are removed, lines of a paragraph are joined, and words split by a hyphen at a line end are
 * mended. Text is never reworded.
 */

import { joinPages, looksLikeHeading, looksLikeNumberedHeading } from './chapters.ts';
import type { OutlineEntry } from './chapters.ts';

/** Largest file accepted. Bigger PDFs are usually scans, and they could exhaust a phone's memory. */
export const MAX_PDF_BYTES = 30 * 1024 * 1024;
/** Most pages read. */
export const MAX_PDF_PAGES = 1500;
/** Fewer letters than this per page, on average, means the PDF is a scan with no text layer. */
export const MIN_CHARS_PER_PAGE = 20;
const MAX_OUTLINE_ENTRIES = 600;

// ------------------------------------------------------------------ problems

export type PdfProblem = 'too-large' | 'not-pdf' | 'encrypted' | 'damaged' | 'no-text' | 'too-many-pages' | 'cancelled';

export class PdfError extends Error {
  problem: PdfProblem;
  /** The engine's own message, for the developer console only. Never shown on screen. */
  detail: string;
  constructor(problem: PdfProblem, detail = '') {
    super(detail ? `${problem}: ${detail}` : problem);
    this.problem = problem;
    this.detail = detail;
  }
}

/** Friendly wording for the screen. */
export function describePdfProblem(problem: PdfProblem): string {
  switch (problem) {
    case 'too-large':
      return `That file is too big. Helena reads PDFs up to ${Math.round(MAX_PDF_BYTES / 1024 / 1024)} MB. Try a smaller file, or paste the chapter as text.`;
    case 'not-pdf':
      return 'That does not look like a PDF. Pick a file that ends in .pdf.';
    case 'encrypted':
      return 'This PDF is locked with a password, so I cannot read it. Open it somewhere you can unlock it, save an unlocked copy, and try again.';
    case 'damaged':
      return 'I could not open this PDF. The file may be damaged. Try another copy, or paste the text instead.';
    case 'no-text':
      return 'This PDF has no text I can read. It is probably a scan, which is a picture of each page. Look for a text version of the book, or paste the chapter as text.';
    case 'too-many-pages':
      return `That PDF has more than ${MAX_PDF_PAGES} pages, which is too many for this phone-friendly reader. Try a shorter file.`;
    case 'cancelled':
      return 'Cancelled. Nothing was kept.';
  }
}

/** Quick checks on a picked file, before reading it. Returns null if it looks fine. */
export function checkPdfFile(file: { name: string; size: number; type?: string }): PdfProblem | null {
  if (file.size > MAX_PDF_BYTES) return 'too-large';
  const named = /\.pdf$/i.test(file.name);
  const typed = file.type === 'application/pdf';
  if (!named && !typed) return 'not-pdf';
  if (file.size === 0) return 'damaged';
  return null;
}

/** Every PDF starts with "%PDF-" (allowing a little junk before it). */
export function hasPdfHeader(bytes: Uint8Array): boolean {
  const head = bytes.subarray(0, 1024);
  const marker = [0x25, 0x50, 0x44, 0x46, 0x2d];
  for (let i = 0; i + marker.length <= head.length; i += 1) {
    if (marker.every((b, j) => head[i + j] === b)) return true;
  }
  return false;
}

// ---------------------------------------------------------- text items to lines

/** The parts of a pdf.js text item that are used. */
export interface TextItemLike {
  str: string;
  hasEOL?: boolean;
  /** [a, b, c, d, x, y]: x is transform[4] and y is transform[5]. */
  transform?: number[];
  width?: number;
  height?: number;
}

export interface PdfLine {
  text: string;
  /** True when a paragraph break comes before this line. */
  gapBefore: boolean;
}

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Groups the text items of one page into lines, and marks the paragraph breaks. */
export function itemsToLines(items: TextItemLike[]): PdfLine[] {
  interface Raw {
    text: string;
    y: number;
  }
  const raw: Raw[] = [];
  let cur: Raw | null = null;
  let lastX = 0;
  let lastWidth = 0;
  let lastHeight = 0;

  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    const x = it.transform?.[4] ?? 0;
    const y = it.transform?.[5] ?? 0;
    const height = it.height && it.height > 0 ? it.height : lastHeight || 10;
    const sameLine = cur !== null && Math.abs(y - cur.y) <= Math.max(1.5, height * 0.5);
    if (!cur || !sameLine) {
      if (it.str.trim() === '') continue; // a stray space item between lines
      cur = { text: it.str, y };
      raw.push(cur);
    } else {
      const gap = x - (lastX + lastWidth);
      const needsSpace = gap > height * 0.15 && !/\s$/.test(cur.text) && !/^\s/.test(it.str);
      cur.text += (needsSpace ? ' ' : '') + it.str;
    }
    lastX = x;
    lastWidth = it.width ?? 0;
    lastHeight = height;
    if (it.hasEOL) cur = null;
  }

  const lines = raw.map((r) => ({ text: r.text.replace(/\s+/g, ' ').trim(), y: r.y })).filter((l) => l.text.length > 0);
  const steps: number[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const d = lines[i - 1].y - lines[i].y;
    if (d > 0) steps.push(d);
  }
  const typical = median(steps);
  return lines.map((l, i) => ({
    text: l.text,
    gapBefore: i > 0 && typical > 0 && lines[i - 1].y - l.y > typical * 1.6,
  }));
}

// ------------------------------------------------- running heads and page numbers

const keyOf = (text: string): string => text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();

/**
 * Removes lines that repeat at the top or bottom of many pages (running heads, footers) and bare
 * page numbers. Chapter headings are kept: a heading-shaped line is only removed when it repeats
 * exactly, and its first appearance is always kept.
 */
export function stripRunningHeads(pages: PdfLine[][]): PdfLine[][] {
  const n = pages.length;
  if (n < 3) return pages;
  const edge = (lines: PdfLine[], i: number) => i < 2 || i >= lines.length - 2;
  const keyFor = (text: string): string => (looksLikeHeading(text) ? `=${text.toLowerCase().trim()}` : keyOf(text));

  const counts = new Map<string, number>();
  for (const lines of pages) {
    const seen = new Set<string>();
    lines.forEach((l, i) => {
      if (edge(lines, i)) seen.add(keyFor(l.text));
    });
    for (const k of seen) counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  const needed = Math.max(3, Math.ceil(n * 0.25));
  const numberNeeded = Math.max(3, Math.ceil(n * 0.5));
  const keptHeading = new Set<string>();
  return pages.map((lines) =>
    lines.filter((l, i) => {
      if (!edge(lines, i)) return true;
      const k = keyFor(l.text);
      const isPageNumber = /^\d{1,4}$/.test(l.text.trim());
      const count = counts.get(k) ?? 0;
      if (isPageNumber) return count < numberNeeded;
      if (count < needed) return true;
      if (k.startsWith('=')) {
        if (!keptHeading.has(k)) {
          keptHeading.add(k);
          return true;
        }
      }
      return false;
    }),
  );
}

// ------------------------------------------------------------- lines to text

/** Builds the text of one page. Headings are set apart by blank lines, and hyphenated words are mended. */
export function linesToText(lines: PdfLine[]): string {
  let out = '';
  let prevHead = false;
  lines.forEach((l, i) => {
    const head = looksLikeHeading(l.text) || (l.gapBefore && looksLikeNumberedHeading(l.text));
    if (i === 0) {
      out = l.text;
    } else if (head || prevHead || l.gapBefore) {
      out += `\n\n${l.text}`;
    } else if (/[a-z]-$/.test(out) && /^[a-z]/.test(l.text)) {
      out = out.slice(0, -1) + l.text; // "to-" + "gether" is "together"
    } else {
      out += `\n${l.text}`;
    }
    prevHead = head;
  });
  return out;
}

// -------------------------------------------------------------- the PDF engine

export interface PdfPageLike {
  getTextContent(): Promise<{ items: unknown[] }>;
  cleanup?(): void;
}
export interface OutlineNodeLike {
  title?: string;
  dest?: string | unknown[] | null;
  items?: OutlineNodeLike[];
}
export interface PdfDocumentLike {
  numPages: number;
  getPage(n: number): Promise<PdfPageLike>;
  getOutline?(): Promise<OutlineNodeLike[] | null>;
  getDestination?(name: string): Promise<unknown[] | null>;
  getPageIndex?(ref: unknown): Promise<number>;
  destroy?(): Promise<void> | void;
}
export interface PdfjsLike {
  getDocument(source: { data: Uint8Array; verbosity?: number; disableFontFace?: boolean }): {
    promise: Promise<PdfDocumentLike>;
    destroy?(): Promise<void> | void;
  };
}

export interface ExtractedPdf {
  pageCount: number;
  /** Cleaned text of each page. */
  pages: string[];
  /** All pages joined, with the offset where each page starts. */
  text: string;
  pageStarts: number[];
  outline: OutlineEntry[];
}

export interface ExtractOptions {
  pdfjs: PdfjsLike;
  onProgress?: (page: number, total: number) => void;
  signal?: { aborted: boolean };
}

function toProblem(e: unknown): PdfProblem {
  const name = e instanceof Error ? e.name : '';
  if (e instanceof PdfError) return e.problem;
  if (name === 'PasswordException') return 'encrypted';
  return 'damaged';
}

async function readOutline(doc: PdfDocumentLike): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  try {
    const tree = (await doc.getOutline?.()) ?? null;
    if (!tree) return entries;
    const visit = async (nodes: OutlineNodeLike[], depth: number): Promise<void> => {
      for (const node of nodes) {
        if (entries.length >= MAX_OUTLINE_ENTRIES) return;
        let pageIndex: number | null = null;
        try {
          let dest: unknown = node.dest ?? null;
          if (typeof dest === 'string') dest = (await doc.getDestination?.(dest)) ?? null;
          if (Array.isArray(dest) && dest.length > 0) {
            const target = dest[0];
            if (typeof target === 'number') pageIndex = target;
            else if (target && doc.getPageIndex) pageIndex = await doc.getPageIndex(target);
          }
        } catch {
          pageIndex = null;
        }
        const title = typeof node.title === 'string' ? node.title.replace(/\s+/g, ' ').trim() : '';
        if (title) entries.push({ title, pageIndex: Number.isInteger(pageIndex) ? pageIndex : null, depth });
        if (node.items && node.items.length > 0 && depth < 3) await visit(node.items, depth + 1);
      }
    };
    await visit(tree, 0);
  } catch {
    return [];
  }
  return entries;
}

/** Reads a PDF from its bytes. Throws a PdfError that says what went wrong. */
export async function extractPdf(data: Uint8Array, opts: ExtractOptions): Promise<ExtractedPdf> {
  if (data.byteLength > MAX_PDF_BYTES) throw new PdfError('too-large');
  if (!hasPdfHeader(data)) throw new PdfError('not-pdf');
  const cancelled = () => {
    if (opts.signal?.aborted) throw new PdfError('cancelled');
  };

  let task: ReturnType<PdfjsLike['getDocument']> | null = null;
  let doc: PdfDocumentLike | null = null;
  try {
    task = opts.pdfjs.getDocument({ data, verbosity: 0, disableFontFace: true });
    doc = await task.promise;
    cancelled();
    const total = doc.numPages;
    if (!(total >= 1)) throw new PdfError('damaged');
    if (total > MAX_PDF_PAGES) throw new PdfError('too-many-pages');

    const perPage: PdfLine[][] = [];
    for (let p = 1; p <= total; p += 1) {
      cancelled();
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      perPage.push(itemsToLines(content.items as TextItemLike[]));
      page.cleanup?.();
      opts.onProgress?.(p, total);
    }
    cancelled();

    const outline = await readOutline(doc);
    const pages = stripRunningHeads(perPage).map(linesToText);
    const letters = pages.reduce((sum, t) => sum + t.replace(/\s+/g, '').length, 0);
    if (letters < MIN_CHARS_PER_PAGE * total) throw new PdfError('no-text');

    const { text, pageStarts } = joinPages(pages);
    return { pageCount: total, pages, text, pageStarts, outline };
  } catch (e) {
    throw new PdfError(toProblem(e), e instanceof PdfError ? e.detail : e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  } finally {
    try {
      await doc?.destroy?.();
      await task?.destroy?.();
    } catch {
      /* closing is best effort */
    }
  }
}
