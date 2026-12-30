import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Chapter } from './chapters.ts';
import { MAX_BULK_FILES, bookSlug, canDownloadAll, chapterFileName, chapterFileText, saveAllChapters, slug, textFileName } from './download.ts';

const ch = (index: number, heading: string | null, text = 'Some body text.'): Chapter => ({
  index,
  heading,
  text,
  start: 0,
  end: text.length,
  startPage: null,
  endPage: null,
  confidence: 'high',
});

test('slugs are safe file name pieces', () => {
  assert.equal(slug('CHAPTER III. The Storm!'), 'chapter-iii-the-storm');
  assert.equal(slug('Café Noël'), 'cafe-noel');
  assert.equal(slug('../../etc/passwd'), 'etc-passwd');
  assert.equal(slug('a'.repeat(100), 10), 'aaaaaaaaaa');
  assert.equal(slug('word-word-word', 9), 'word-word');
  assert.equal(slug('???'), 'book');
  assert.equal(slug('', 5, 'x'), 'x');
  assert.equal(slug('日本語'), 'book');
});

test('the book name comes from the file name without its extension', () => {
  assert.equal(bookSlug('Frankenstein.pdf'), 'frankenstein');
  assert.equal(bookSlug('My Book (1).PDF'), 'my-book-1');
  assert.equal(bookSlug('no extension'), 'no-extension');
  assert.equal(bookSlug('.pdf'), 'book');
});

test('chapter file names use the book and the chapter number, and the heading when there is one', () => {
  assert.equal(chapterFileName('Frankenstein.pdf', ch(3, 'Chapter 3')), 'frankenstein-03-chapter-3.txt');
  assert.equal(chapterFileName('Frankenstein.pdf', ch(12, null)), 'frankenstein-12.txt');
  assert.equal(chapterFileName('Frankenstein.pdf', ch(4, '???')), 'frankenstein-04.txt');
  assert.equal(chapterFileName('x.pdf', ch(120, 'Long heading '.repeat(10))).length < 60, true);
  assert.ok(/^[a-z0-9.-]+$/.test(chapterFileName('Ünï côde.pdf', ch(1, 'Ünï côde'))));
});

test('file text is the heading as found, a blank line, and the text; no heading line when there is none', () => {
  assert.equal(chapterFileText(ch(1, 'CHAPTER I.', 'Body.\r\nMore.')), 'CHAPTER I.\n\nBody.\nMore.\n');
  assert.equal(chapterFileText(ch(1, null, '  Body.  ')), 'Body.\n');
  assert.ok(!chapterFileText(ch(1, null)).includes('CHECK ORIGINAL'), 'the placeholder is for the screen, not the file');
});

test('other text files are named from the book and a label', () => {
  assert.equal(textFileName('Frankenstein.pdf', 'pages 5 to 12'), 'frankenstein-pages-5-to-12.txt');
});

test('download all is offered only for a small, clean list', () => {
  const some = (n: number) => Array.from({ length: n }, (_, i) => ch(i + 1, `Chapter ${i + 1}`));
  assert.equal(canDownloadAll(some(1)), false);
  assert.equal(canDownloadAll(some(2)), true);
  assert.equal(canDownloadAll(some(MAX_BULK_FILES)), true);
  assert.equal(canDownloadAll(some(MAX_BULK_FILES + 1)), false);
});

test('download all saves each chapter once, in order, with a pause between', async () => {
  const saved: string[] = [];
  const waits: number[] = [];
  const n = await saveAllChapters('Book.pdf', [ch(1, 'Chapter 1'), ch(2, 'Chapter 2'), ch(3, null)], (name) => saved.push(name), async (ms) => void waits.push(ms));
  assert.equal(n, 3);
  assert.deepEqual(saved, ['book-01-chapter-1.txt', 'book-02-chapter-2.txt', 'book-03.txt']);
  assert.equal(waits.length, 2);
  assert.equal(new Set(saved).size, saved.length, 'no two files share a name');
  assert.equal(await saveAllChapters('Book.pdf', [ch(1, 'Only one')], (name) => saved.push(name)), 0);
});
