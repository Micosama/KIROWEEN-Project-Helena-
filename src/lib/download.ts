/**
 * Saving chapters as .txt files. Files are made in the browser with a Blob. Nothing is sent anywhere.
 *
 * The naming helpers are pure so they can be tested. `saveTextFile` is the only part that needs a browser.
 */

import type { Chapter } from './chapters.ts';

/** Most chapter files saved by one "Download all" tap. */
export const MAX_BULK_FILES = 30;
/** Pause between files so browsers do not drop the later ones. */
export const BULK_GAP_MS = 250;

/** Lower-case letters, digits and single hyphens only, cut to `max` characters. Never empty. */
export function slug(text: string, max = 40, fallback = 'book'): string {
  const s = text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return s || fallback;
}

/** A file name stem from the book's file name: "My Book (1).pdf" gives "my-book-1". */
export function bookSlug(fileName: string): string {
  return slug(fileName.replace(/\.[a-z0-9]{1,5}$/i, ''), 40, 'book');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "frankenstein-03-chapter-3.txt". The heading part is left out when the chapter has no heading. */
export function chapterFileName(book: string, chapter: Pick<Chapter, 'index' | 'heading'>): string {
  const head = chapter.heading ? `-${slug(chapter.heading, 30, '')}` : '';
  return `${bookSlug(book)}-${pad(chapter.index)}${head === '-' ? '' : head}.txt`;
}

/** What goes in the file: the heading as found (if any), a blank line, then the text. */
export function chapterFileText(chapter: Pick<Chapter, 'heading' | 'text'>): string {
  const body = chapter.text.replace(/\r\n?/g, '\n').trim();
  return chapter.heading ? `${chapter.heading}\n\n${body}\n` : `${body}\n`;
}

/** File name for a page range or the whole text. */
export function textFileName(book: string, label: string): string {
  return `${bookSlug(book)}-${slug(label, 30, 'text')}.txt`;
}

/** Whether "Download all" is offered: a handful of chapters, so a phone is not flooded with files. */
export function canDownloadAll(chapters: Chapter[]): boolean {
  return chapters.length >= 2 && chapters.length <= MAX_BULK_FILES;
}

/** Saves text as a file by making a temporary link to an in-memory Blob. Browser only. */
export function saveTextFile(name: string, text: string): void {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Saves every chapter, one after another. `save` is injectable for tests. */
export async function saveAllChapters(
  book: string,
  chapters: Chapter[],
  save: (name: string, text: string) => void = saveTextFile,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<number> {
  if (!canDownloadAll(chapters)) return 0;
  let n = 0;
  for (const c of chapters) {
    if (n > 0) await wait(BULK_GAP_MS);
    save(chapterFileName(book, c), chapterFileText(c));
    n += 1;
  }
  return n;
}
