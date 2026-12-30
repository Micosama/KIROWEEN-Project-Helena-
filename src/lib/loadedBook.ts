import type { Chapter } from './chapters.ts';

/**
 * A book opened from a PDF. It lives in memory only (React state in App) and is dropped when the
 * user taps "Remove book" or closes the tab. It is never written to localStorage or anywhere else.
 */
export interface LoadedBook {
  /** The PDF's file name, for display and for naming downloads. */
  name: string;
  pageCount: number;
  /** Text of each page. */
  pages: string[];
  chapters: Chapter[];
}

/** "3,400 words" for a chapter list. */
export function wordCount(text: string): number {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}

/** "p. 12" or "pp. 12 to 18" when the pages are known, else an empty string. */
export function pageLabel(c: Pick<Chapter, 'startPage' | 'endPage'>): string {
  if (c.startPage === null || c.endPage === null) return '';
  return c.startPage === c.endPage ? `p. ${c.startPage}` : `pp. ${c.startPage} to ${c.endPage}`;
}
