/**
 * Runs the real pdf.js on small PDFs made right here, to check that pdfText.ts reads what the real
 * engine gives. It is opt-in, because it needs the pdfjs-dist package installed:
 *
 *     HELENA_REAL_PDFJS=1 npm test
 *
 * Without that variable, or without the package, these tests are skipped.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectChapters } from './chapters.ts';
import { PdfError, extractPdf } from './pdfText.ts';
import type { PdfjsLike } from './pdfText.ts';

const enabled = process.env.HELENA_REAL_PDFJS === '1';

async function load(): Promise<PdfjsLike | null> {
  if (!enabled) return null;
  try {
    const mod = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfjsLike & { default?: PdfjsLike };
    return mod.getDocument ? mod : (mod.default ?? null);
  } catch {
    return null;
  }
}

const escapePdf = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

/** A tiny PDF: each page is a list of lines, set in Helvetica. `outline` points at page numbers (1-based). */
function makePdf(pages: string[][], outline: Array<{ title: string; page: number }> = []): Uint8Array {
  const objects: string[] = [];
  const add = (body: string): number => objects.push(body);
  const pageNums = pages.map((_, i) => 4 + i * 2); // page object numbers; content streams follow each
  add(`<< /Type /Catalog /Pages 2 0 R${outline.length ? ` /Outlines ${4 + pages.length * 2} 0 R` : ''} >>`); // 1
  add(`<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`); // 2
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3
  pages.forEach((lines, i) => {
    const stream = lines.length
      ? `BT /F1 12 Tf 14 TL 50 740 Td ${lines.map((l) => `(${escapePdf(l)}) Tj T*`).join(' ')} ET`
      : '';
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageNums[i] + 1} 0 R >>`);
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  if (outline.length) {
    const first = 5 + pages.length * 2;
    add(`<< /Type /Outlines /First ${first} 0 R /Last ${first + outline.length - 1} 0 R /Count ${outline.length} >>`);
    outline.forEach((o, i) => {
      const prev = i > 0 ? ` /Prev ${first + i - 1} 0 R` : '';
      const next = i < outline.length - 1 ? ` /Next ${first + i + 1} 0 R` : '';
      add(`<< /Title (${escapePdf(o.title)}) /Parent ${4 + pages.length * 2} 0 R${prev}${next} /Dest [${pageNums[o.page - 1]} 0 R /Fit] >>`);
    });
  }
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

const WORD = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot'];
const lines = (n: number) => Array.from({ length: 6 }, (_, k) => `Words of the ${WORD[n]} page, line ${WORD[k]}, written out in full.`);

test('real pdf.js: pages, text, outline and chapters from a made-up PDF', async (t) => {
  const pdfjs = await load();
  if (!pdfjs) return t.skip('set HELENA_REAL_PDFJS=1 and install pdfjs-dist to run this');
  const bytes = makePdf(
    [['A SMALL TALE', 'by Nobody'], ['CHAPTER I.', ...lines(1)], lines(2), ['CHAPTER II.', ...lines(3)]],
    [{ title: 'Chapter 1', page: 2 }, { title: 'Chapter 2', page: 4 }],
  );
  const seen: number[] = [];
  const r = await extractPdf(bytes, { pdfjs, onProgress: (p) => seen.push(p) });
  assert.equal(r.pageCount, 4);
  assert.deepEqual(seen, [1, 2, 3, 4]);
  assert.ok(r.pages[1].startsWith('CHAPTER I.\n\nWords of the bravo page'), r.pages[1]);
  assert.deepEqual(r.outline.map((o) => [o.title, o.pageIndex]), [['Chapter 1', 1], ['Chapter 2', 3]]);

  const viaOutline = detectChapters({ text: r.text, pageStarts: r.pageStarts, outline: r.outline });
  assert.deepEqual(viaOutline.map((c) => c.startPage), [2, 4]);
  const viaText = detectChapters({ text: r.text, pageStarts: r.pageStarts });
  assert.deepEqual(viaText.map((c) => c.heading), ['CHAPTER I.', 'CHAPTER II.']);
});

test('real pdf.js: a PDF with no text is reported as a scan, and junk is reported as damaged', async (t) => {
  const pdfjs = await load();
  if (!pdfjs) return t.skip('set HELENA_REAL_PDFJS=1 and install pdfjs-dist to run this');
  await assert.rejects(extractPdf(makePdf([[], [], []]), { pdfjs }), (e: unknown) => e instanceof PdfError && e.problem === 'no-text');
  const junk = new TextEncoder().encode('%PDF-1.4\nthis is not really a pdf');
  await assert.rejects(extractPdf(junk, { pdfjs }), (e: unknown) => e instanceof PdfError && e.problem === 'damaged');
});
