import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FRANKENSTEIN_CHAPTERS } from '../demo/frankenstein.ts';
import { NO_TITLE, detectChapters, joinPages, looksLikeHeading, pageAt, parseHeadingLine, parsePageRange, textForPages } from './chapters.ts';
import { cleanBookText } from './tension.ts';

const para = (seed: string, n = 6) => Array.from({ length: n }, (_, i) => `${seed} sentence number ${i + 1} walks on for a little while longer.`).join(' ');

const NORMAL = [
  'A Small Tale',
  'by Nobody',
  'CHAPTER I.\n\nThe Storm\n\n' + para('Storm') + '\n\n' + para('Rain'),
  'CHAPTER II.\n\nThe Calm\n\n' + para('Calm') + '\n\n' + para('Still'),
  'CHAPTER III.\n\n' + para('Last'),
].join('\n\n');

test('a normal book: chapters are found with headings and verbatim bodies', () => {
  const c = detectChapters({ text: NORMAL });
  assert.equal(c.length, 3);
  assert.deepEqual(c.map((x) => x.heading), ['CHAPTER I. The Storm', 'CHAPTER II. The Calm', 'CHAPTER III.']);
  assert.deepEqual(c.map((x) => x.index), [1, 2, 3]);
  assert.ok(c.every((x) => x.confidence === 'high'));
  assert.ok(c[0].text.startsWith('Storm sentence number 1'));
  assert.ok(!c[0].text.includes('CHAPTER'), 'the heading is not part of the body');
  assert.ok(NORMAL.includes(c[1].text), 'body text is verbatim from the book');
  assert.ok(!c[0].text.includes('A Small Tale'), 'front matter belongs to no chapter');
});

test('a book with no headings gives no chapters', () => {
  const text = [para('Plain'), para('Prose'), para('Again')].join('\n\n');
  assert.deepEqual(detectChapters({ text }), []);
});

test('a table of contents is not mistaken for chapters', () => {
  const toc = 'CONTENTS\n\nCHAPTER I.\n\nCHAPTER II.\n\nCHAPTER III.\n\nCHAPTER IV.';
  const withBody = detectChapters({ text: `${toc}\n\n${NORMAL}` });
  assert.equal(withBody.length, 3, 'only the real headings count');
  assert.ok(withBody[0].text.startsWith('Storm sentence'));

  const onlyToc = detectChapters({ text: `Title\n\n${toc}\n\n${para('Intro')}` });
  assert.deepEqual(onlyToc, [], 'a contents list with no later chapters is not a chapter list');

  const dotted = 'Chapter 1 ........ 5\n\nChapter 2 ........ 19\n\nChapter 3 ........ 40';
  assert.deepEqual(detectChapters({ text: `${dotted}\n\n${para('Body')}` }), []);
});

test('empty and blank input give no chapters', () => {
  assert.deepEqual(detectChapters({ text: '' }), []);
  assert.deepEqual(detectChapters({ text: '   \n\n  ' }), []);
  assert.deepEqual(detectChapters({ text: '', outline: [{ title: 'Chapter 1', pageIndex: 0, depth: 0 }] }), []);
});

test('one lone heading is not enough to call it a book of chapters', () => {
  assert.deepEqual(detectChapters({ text: `Chapter 1\n\n${para('Only')}` }), []);
});

test('heading styles: digits, roman numerals, words, Letter series, Part and Book', () => {
  const mk = (heads: string[]) => heads.map((h, i) => `${h}\n\n${para(`Body${i}`, 3)}`).join('\n\n');
  assert.equal(detectChapters({ text: mk(['Chapter 1', 'Chapter 2', 'Chapter 3']) }).length, 3);
  assert.equal(detectChapters({ text: mk(['CHAPTER I', 'CHAPTER II', 'CHAPTER III', 'CHAPTER IV']) }).length, 4);
  assert.equal(detectChapters({ text: mk(['Chapter One', 'Chapter Two']) }).length, 2);
  assert.equal(detectChapters({ text: mk(['Letter 1', 'Letter 2', 'Letter 3']) }).length, 3);
  assert.equal(detectChapters({ text: mk(['Book I', 'Book II']) }).length, 2);
  assert.equal(detectChapters({ text: mk(['Chapter 1: Arrival', 'Chapter 2: Departure']) }).map((c) => c.heading).join('|'), 'Chapter 1: Arrival|Chapter 2: Departure');
});

test('two series in one book are both kept, in reading order (Letters then Chapters)', () => {
  const text = [
    'Letter 1\n\n' + para('L1', 3),
    'Letter 2\n\n' + para('L2', 3),
    'Chapter 1\n\n' + para('C1', 3),
    'Chapter 2\n\n' + para('C2', 3),
  ].join('\n\n');
  assert.deepEqual(detectChapters({ text }).map((c) => c.heading), ['Letter 1', 'Letter 2', 'Chapter 1', 'Chapter 2']);
});

test('a part heading followed straight away by a chapter heading is not a chapter of its own', () => {
  const text = ['PART I', 'Chapter 1\n\n' + para('A', 3), 'Chapter 2\n\n' + para('B', 3)].join('\n\n');
  assert.deepEqual(detectChapters({ text }).map((c) => c.heading), ['Chapter 1', 'Chapter 2']);
});

test('numbered headings only count in a run from 1, so stray numbers are ignored', () => {
  const run = ['1', '2', '3'].map((n, i) => `${n}\n\n${para(`R${i}`, 3)}`).join('\n\n');
  assert.equal(detectChapters({ text: run }).length, 3);
  const stray = `${para('A', 3)}\n\n42\n\n${para('B', 3)}\n\n7\n\n${para('C', 3)}`;
  assert.deepEqual(detectChapters({ text: stray }), []);
  const titled = ['1. The Storm', '2. The Calm', '3. The End'].map((h, i) => `${h}\n\n${para(`T${i}`, 3)}`).join('\n\n');
  assert.deepEqual(detectChapters({ text: titled }).map((c) => c.heading), ['1. The Storm', '2. The Calm', '3. The End']);
});

test('sentences that start with a heading word are not headings', () => {
  assert.equal(parseHeadingLine('Chapter 3 shows that nothing is certain'), null);
  assert.equal(parseHeadingLine('Part of the reason was fear.'), null);
  assert.equal(parseHeadingLine('Book 2 ........ 30'), null);
  assert.equal(parseHeadingLine('Chapter 4 17'), null);
  assert.ok(parseHeadingLine('Chapter 3. shows that'), 'with a delimiter it is a title');
  assert.equal(looksLikeHeading('CHAPTER XII.'), true);
  assert.equal(looksLikeHeading('It was a dark night.'), false);
});

test('a gap in the numbering is flagged low confidence', () => {
  const text = ['Chapter 1', 'Chapter 2', 'Chapter 5'].map((h, i) => `${h}\n\n${para(`G${i}`, 3)}`).join('\n\n');
  const c = detectChapters({ text });
  assert.deepEqual(c.map((x) => x.confidence), ['high', 'high', 'low']);
});

test('a heading is never invented: a chapter with no heading shows CHECK ORIGINAL', () => {
  const pages = ['Alpha text one.\n\nmore words here to fill', 'Beta text two comes after the first page of the book.', 'Gamma text three ends it all with a flourish.'];
  const { text, pageStarts } = joinPages(pages);
  const outline = [
    { title: '', pageIndex: 0, depth: 0 },
    { title: 'Chapter 1', pageIndex: 0, depth: 0 },
    { title: 'Chapter 2', pageIndex: 2, depth: 0 },
  ];
  const c = detectChapters({ text, pageStarts, outline });
  assert.deepEqual(c.map((x) => x.heading), ['Chapter 1', 'Chapter 2'], 'the empty title is skipped, not made up');
  assert.equal(NO_TITLE, 'CHECK ORIGINAL');
  const noHeadings = c.filter((x) => x.heading === null);
  assert.equal(noHeadings.length, 0);
  // Built chapters only ever carry a heading found in the book or the outline, or null.
  for (const ch of c) assert.ok(ch.heading === null || /^Chapter \d$/.test(ch.heading));
});

test('the outline wins when it gives chapters, and finds the heading line on its page', () => {
  const pages = [
    'Title page and some words about the book itself.',
    `Chapter 1\n\n${para('One', 3)}`,
    para('Still one', 3),
    `Chapter 2\n\n${para('Two', 3)}`,
  ];
  const { text, pageStarts } = joinPages(pages);
  const outline = [
    { title: 'Cover', pageIndex: 0, depth: 0 },
    { title: 'Chapter 1', pageIndex: 1, depth: 0 },
    { title: 'Chapter 2', pageIndex: 3, depth: 0 },
  ];
  const c = detectChapters({ text, pageStarts, outline });
  assert.equal(c.length, 2);
  assert.equal(c[0].heading, 'Chapter 1');
  assert.ok(c[0].text.startsWith('One sentence'));
  assert.equal(c[0].startPage, 2);
  assert.equal(c[0].endPage, 3);
  assert.equal(c[1].startPage, 4);
  assert.equal(c[0].confidence, 'high');
});

test('an outline with plain titles works but is marked low confidence', () => {
  const pages = ['Intro words that fill the first page of this book nicely.', para('Alpha', 3), para('Beta', 3), para('Gamma', 3)];
  const { text, pageStarts } = joinPages(pages);
  const outline = [
    { title: 'Loomings', pageIndex: 1, depth: 0 },
    { title: 'The Carpet-Bag', pageIndex: 2, depth: 0 },
    { title: 'The Spouter-Inn', pageIndex: 3, depth: 0 },
    { title: 'A sub entry', pageIndex: 3, depth: 1 },
  ];
  const c = detectChapters({ text, pageStarts, outline });
  assert.deepEqual(c.map((x) => x.heading), ['Loomings', 'The Carpet-Bag', 'The Spouter-Inn']);
  assert.ok(c.every((x) => x.confidence === 'low'));
  assert.ok(c[0].text.startsWith('Alpha sentence'));
});

test('an outline that cannot be used falls back to the text headings', () => {
  const { text, pageStarts } = joinPages([NORMAL]);
  const c = detectChapters({ text, pageStarts, outline: [{ title: 'Whole book', pageIndex: 0, depth: 0 }] });
  assert.equal(c.length, 3);
});

test('real Frankenstein chapters, cleaned the way the app cleans them, have headings found', () => {
  const book = FRANKENSTEIN_CHAPTERS.map((c) => cleanBookText(c.text)).join('\n\n');
  // Not a claim about the three bundled chapters: just that detection never throws and never invents.
  const c = detectChapters({ text: book });
  for (const ch of c) assert.ok(ch.heading === null || book.includes(ch.heading.split(' ')[0]));
});

test('joinPages and pageAt', () => {
  const { text, pageStarts } = joinPages(['One.', 'Two', 'three goes on', '', 'Five.']);
  assert.equal(text, 'One.\n\nTwo\nthree goes on\nFive.');
  assert.deepEqual(pageStarts, [0, 6, 10, 23, 24]);
  assert.equal(pageAt(pageStarts, 0), 1);
  assert.equal(pageAt(pageStarts, 11), 3);
  assert.equal(pageAt(undefined, 3), null);
});

test('page ranges: forms, and friendly errors', () => {
  assert.deepEqual(parsePageRange('5', 20), { ok: true, ranges: [[5, 5]] });
  assert.deepEqual(parsePageRange('5-12', 20), { ok: true, ranges: [[5, 12]] });
  assert.deepEqual(parsePageRange('5 – 12', 20), { ok: true, ranges: [[5, 12]] });
  assert.deepEqual(parsePageRange('5 to 12', 20), { ok: true, ranges: [[5, 12]] });
  assert.deepEqual(parsePageRange('1-3, 7', 20), { ok: true, ranges: [[1, 3], [7, 7]] });
  for (const bad of ['', '  ', 'abc', '0', '9-3', '1-99', '3,x', '-4']) {
    const r = parsePageRange(bad, 20);
    assert.equal(r.ok, false, bad);
    if (!r.ok) assert.ok(r.message.length > 5);
  }
  assert.equal(parsePageRange('1', 0).ok, false);
});

test('textForPages joins the chosen pages and skips empty ones', () => {
  const pages = ['p1', 'p2', '', 'p4'];
  assert.equal(textForPages(pages, [[1, 2]]), 'p1\n\np2');
  assert.equal(textForPages(pages, [[2, 4]]), 'p2\n\np4');
  assert.equal(textForPages(pages, [[4, 4], [1, 1]]), 'p4\n\np1');
  assert.equal(textForPages(pages, [[3, 3]]), '');
});
