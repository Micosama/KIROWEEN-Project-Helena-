import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectChapters } from './chapters.ts';
import {
  MAX_PDF_BYTES,
  PdfError,
  checkPdfFile,
  describePdfProblem,
  extractPdf,
  hasPdfHeader,
  itemsToLines,
  linesToText,
  stripRunningHeads,
} from './pdfText.ts';
import type { PdfDocumentLike, PdfLine, PdfProblem, PdfjsLike, TextItemLike } from './pdfText.ts';

const it = (str: string, x: number, y: number, width = str.length * 5, height = 10): TextItemLike => ({ str, transform: [10, 0, 0, 10, x, y], width, height });

/** One line per string, 12 units apart, with an extra 14 before any string that starts with "¶". */
function pageItems(lines: string[]): TextItemLike[] {
  let y = 700;
  return lines.map((l, i) => {
    if (i > 0) y -= l.startsWith('¶') ? 26 : 12;
    return it(l.replace(/^¶/, ''), 50, y);
  });
}

const BYTES = new TextEncoder().encode('%PDF-1.7\nfake');

function fakePdfjs(pages: TextItemLike[][], extra: Partial<PdfDocumentLike> = {}, failWith?: Error): PdfjsLike {
  return {
    getDocument: () => ({
      promise: failWith
        ? Promise.reject(failWith)
        : Promise.resolve({
            numPages: pages.length,
            getPage: async (n: number) => ({ getTextContent: async () => ({ items: pages[n - 1] }), cleanup() {} }),
            destroy: async () => {},
            ...extra,
          }),
      destroy: async () => {},
    }),
  };
}

const problemOf = async (p: Promise<unknown>): Promise<PdfProblem | 'none'> => {
  try {
    await p;
    return 'none';
  } catch (e) {
    return e instanceof PdfError ? e.problem : 'none';
  }
};

// --------------------------------------------------------------------- lines

test('items on one baseline become one line, with spaces from gaps', () => {
  const lines = itemsToLines([it('Hello', 50, 700, 25), it('world', 80, 700, 25), it('ag', 110, 700, 10), it('ain', 120, 700, 15)]);
  assert.deepEqual(lines.map((l) => l.text), ['Hello world again'], 'a gap makes a space, touching pieces join');
});

test('a larger line gap marks a paragraph break', () => {
  const lines = itemsToLines(pageItems(['one a', 'one b', 'one c', '¶two a', 'two b']));
  assert.deepEqual(lines.map((l) => l.gapBefore), [false, false, false, true, false]);
});

test('empty, whitespace and odd items are ignored without error', () => {
  assert.deepEqual(itemsToLines([]), []);
  assert.deepEqual(itemsToLines([it('  ', 0, 100), { str: '' }, { str: 'Bare' }] as TextItemLike[]).map((l) => l.text), ['Bare']);
  assert.deepEqual(itemsToLines([{ type: 'beginMarkedContent' } as unknown as TextItemLike]), []);
});

test('lines to text: paragraphs, mended hyphens, headings set apart', () => {
  const lines: PdfLine[] = [
    { text: 'The to-', gapBefore: false },
    { text: 'gether they went.', gapBefore: false },
    { text: 'A second paragraph.', gapBefore: true },
    { text: 'CHAPTER II.', gapBefore: false },
    { text: 'Rest of it.', gapBefore: false },
    { text: 'A well-known fact', gapBefore: false },
    { text: 'Ends here.', gapBefore: false },
  ];
  assert.equal(
    linesToText(lines),
    'The together they went.\n\nA second paragraph.\n\nCHAPTER II.\n\nRest of it.\nA well-known fact\nEnds here.',
  );
});

test('a hyphen before a capital is kept (a real compound)', () => {
  const lines: PdfLine[] = [{ text: 'the Jean-', gapBefore: false }, { text: 'Paul story', gapBefore: false }];
  assert.equal(linesToText(lines), 'the Jean-\nPaul story');
});

// -------------------------------------------------------------- running heads

const L = (text: string): PdfLine => ({ text, gapBefore: false });
/** Six distinct body lines for page i. */
const WORD = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet'];
const body = (i: number): PdfLine[] => Array.from({ length: 6 }, (_, k) => L(`The ${WORD[i % 10]} page keeps ${WORD[k]} in its line.`));

test('running heads and page numbers are removed, body lines kept', () => {
  const pages = Array.from({ length: 8 }, (_, i) => [L('A SMALL TALE'), ...body(i), L(`${i + 1}`)]);
  const out = stripRunningHeads(pages).map((p) => p.map((l) => l.text));
  assert.deepEqual(out[0], body(0).map((l) => l.text));
  assert.ok(out.every((p) => p.length === 6));
});

test('a running head with a changing page number is still removed', () => {
  const pages = Array.from({ length: 6 }, (_, i) => [L(`Frankenstein ${i + 10}`), ...body(i)]);
  assert.ok(stripRunningHeads(pages).every((p) => p.length === 6));
});

test('a few repeated words in the body are not stripped, and numbers on few pages stay', () => {
  const pages = [
    [L('Intro line.'), L('Body.'), L('More body.'), L('12')],
    [L('Next.'), L('Body two.'), L('More.'), L('End.')],
    [L('Third.'), L('Body three.'), L('More three.'), L('End three.')],
    [L('Fourth.'), L('Body four.'), L('More four.'), L('End four.')],
  ];
  assert.equal(stripRunningHeads(pages)[0].length, 4);
});

test('chapter headings survive even when the heading text repeats as a running head', () => {
  const pages = Array.from({ length: 6 }, (_, i) => [L('CHAPTER III.'), ...body(i)]);
  const out = stripRunningHeads(pages).map((p) => p.map((l) => l.text));
  assert.equal(out[0][0], 'CHAPTER III.', 'the first appearance is kept');
  assert.ok(out.slice(1).every((p) => p[0] !== 'CHAPTER III.'));
});

test('distinct chapter headings on short chapters are all kept', () => {
  const pages = ['I', 'II', 'III', 'IV', 'V', 'VI'].map((r) => [L(`CHAPTER ${r}.`), ...body(r.length)]);
  const out = stripRunningHeads(pages).map((p) => p[0].text);
  assert.deepEqual(out, ['CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.', 'CHAPTER IV.', 'CHAPTER V.', 'CHAPTER VI.']);
});

// ---------------------------------------------------------------- file checks

test('file checks: size, type, header', () => {
  assert.equal(checkPdfFile({ name: 'a.pdf', size: 1000 }), null);
  assert.equal(checkPdfFile({ name: 'A.PDF', size: 1000 }), null);
  assert.equal(checkPdfFile({ name: 'noext', size: 1000, type: 'application/pdf' }), null);
  assert.equal(checkPdfFile({ name: 'a.pdf', size: MAX_PDF_BYTES + 1 }), 'too-large');
  assert.equal(checkPdfFile({ name: 'a.txt', size: 10, type: 'text/plain' }), 'not-pdf');
  assert.equal(checkPdfFile({ name: 'a.pdf', size: 0 }), 'damaged');
  assert.equal(hasPdfHeader(BYTES), true);
  assert.equal(hasPdfHeader(new TextEncoder().encode('PK\u0003\u0004 zip')), false);
  assert.equal(hasPdfHeader(new Uint8Array(0)), false);
});

test('every problem has friendly wording', () => {
  for (const p of ['too-large', 'not-pdf', 'encrypted', 'damaged', 'no-text', 'too-many-pages', 'cancelled'] as const) {
    const m = describePdfProblem(p);
    assert.ok(m.length > 20 && !/exception|undefined|\[object/i.test(m), p);
  }
  assert.match(describePdfProblem('no-text'), /scan/);
  assert.match(describePdfProblem('encrypted'), /password/);
});

// --------------------------------------------------------------- the whole read

const BODY = 'It was a dark and stormy night and the wind howled around the old house.';
const uniq = (n: number) => [`Page ${WORD[n]} opens with a quiet line.`, `${BODY} ${WORD[n]}`, `Page ${WORD[n]} closes with a quiet line.`, `Another line for page ${WORD[n]} to be safe.`, `And one more line on page ${WORD[n]}.`];

test('extractPdf reads pages, reports progress and joins the text', async () => {
  const pages = [1, 2, 3].map((n) => pageItems(uniq(n)));
  const progress: Array<[number, number]> = [];
  const r = await extractPdf(BYTES, { pdfjs: fakePdfjs(pages), onProgress: (p, t) => progress.push([p, t]) });
  assert.equal(r.pageCount, 3);
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
  assert.equal(r.pages[1], uniq(2).join('\n'));
  assert.equal(r.pageStarts.length, 3);
  assert.ok(r.text.includes('Page delta opens'));
  assert.deepEqual(r.outline, []);
});

test('a scanned PDF (no text) is reported as no-text', async () => {
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs: fakePdfjs([[], [], []]) })), 'no-text');
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs: fakePdfjs([[it('12', 0, 0)], [], []]) })), 'no-text');
});

test('an encrypted PDF, a damaged PDF, a non-PDF and a huge PDF each give their own problem', async () => {
  const pw = Object.assign(new Error('No password given'), { name: 'PasswordException' });
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs: fakePdfjs([], {}, pw) })), 'encrypted');
  const bad = Object.assign(new Error('Invalid PDF structure'), { name: 'InvalidPDFException' });
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs: fakePdfjs([], {}, bad) })), 'damaged');
  assert.equal(await problemOf(extractPdf(new TextEncoder().encode('hello'), { pdfjs: fakePdfjs([]) })), 'not-pdf');
  assert.equal(await problemOf(extractPdf({ byteLength: MAX_PDF_BYTES + 1 } as Uint8Array, { pdfjs: fakePdfjs([]) })), 'too-large');
  const many = fakePdfjs([], { numPages: 5000 });
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs: many })), 'too-many-pages');
});

test('a page that fails to read gives a damaged problem, not a crash', async () => {
  const pdfjs = fakePdfjs([[], []], { getPage: async () => { throw new Error('boom'); } });
  assert.equal(await problemOf(extractPdf(BYTES, { pdfjs })), 'damaged');
});

test('cancelling stops the read and says so', async () => {
  const signal = { aborted: false };
  const pages = [pageItems([BODY]), pageItems([BODY]), pageItems([BODY])];
  const p = extractPdf(BYTES, { pdfjs: fakePdfjs(pages), signal, onProgress: () => void (signal.aborted = true) });
  assert.equal(await problemOf(p), 'cancelled');
});

test('the document is always closed, even on failure', async () => {
  let closed = 0;
  const pdfjs = fakePdfjs([[], []], { destroy: async () => void (closed += 1) });
  await problemOf(extractPdf(BYTES, { pdfjs }));
  assert.equal(closed, 1);
});

test('the outline is read, with named destinations resolved and bad ones set to null', async () => {
  const pages = [1, 2, 3].map((n) => pageItems(uniq(n)));
  const refs = [{ num: 5, gen: 0 }, { num: 9, gen: 0 }];
  const pdfjs = fakePdfjs(pages, {
    getOutline: async () => [
      { title: 'Chapter 1', dest: [refs[0], { name: 'XYZ' }], items: [{ title: 'Sub', dest: 'named' }] },
      { title: ' Chapter 2 ', dest: [1] },
      { title: 'Web link', dest: null },
      { title: 'Broken', dest: [{ num: 77, gen: 0 }] },
    ],
    getDestination: async (name: string) => (name === 'named' ? [refs[1]] : null),
    getPageIndex: async (ref: unknown) => {
      const num = (ref as { num: number }).num;
      if (num === 5) return 0;
      if (num === 9) return 2;
      throw new Error('missing');
    },
  });
  const r = await extractPdf(BYTES, { pdfjs });
  assert.deepEqual(r.outline, [
    { title: 'Chapter 1', pageIndex: 0, depth: 0 },
    { title: 'Sub', pageIndex: 2, depth: 1 },
    { title: 'Chapter 2', pageIndex: 1, depth: 0 },
    { title: 'Web link', pageIndex: null, depth: 0 },
    { title: 'Broken', pageIndex: null, depth: 0 },
  ]);
});

test('a PDF whose outline fails to load still opens', async () => {
  const pdfjs = fakePdfjs([1, 2, 3].map((n) => pageItems(uniq(n))), { getOutline: async () => { throw new Error('no outline'); } });
  assert.deepEqual((await extractPdf(BYTES, { pdfjs })).outline, []);
});

test('end to end: a PDF with chapter headings goes through extraction and chapter detection', async () => {
  const body = (n: number) => Array.from({ length: 5 }, (_, i) => `Words from chapter ${WORD[n]} line ${WORD[i]} are written here today.`);
  const pages = [
    pageItems(['A SMALL TALE', 'by Nobody']),
    pageItems(['CHAPTER I.', ...body(1)]),
    pageItems(body(1)),
    pageItems(['CHAPTER II.', ...body(2)]),
    pageItems(['CHAPTER III.', ...body(3)]),
  ];
  const r = await extractPdf(BYTES, { pdfjs: fakePdfjs(pages) });
  const chapters = detectChapters({ text: r.text, pageStarts: r.pageStarts, outline: r.outline });
  assert.deepEqual(chapters.map((c) => c.heading), ['CHAPTER I.', 'CHAPTER II.', 'CHAPTER III.']);
  assert.deepEqual(chapters.map((c) => c.startPage), [2, 4, 5]);
  assert.ok(chapters[1].text.startsWith('Words from chapter charlie line alpha'));
});
