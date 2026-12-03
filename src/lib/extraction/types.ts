/**
 * Extraction contract.
 *
 * Any extractor (the built-in rule-based one, or a future LLM-backed one)
 * takes raw text and returns a NoticeExtraction. The UI only depends on
 * these types, so an extractor can be swapped without touching components.
 *
 * Rules every extractor must follow (see .kiro/steering/never-invent.md):
 *  - Only return text that is present in the input.
 *  - If unsure, return `null` (or confidence "low"). The UI then shows
 *    "CHECK ORIGINAL". Never guess.
 */

export type Confidence = 'high' | 'low';

/** A piece of text read from the input, with how sure we are about it. */
export interface Found {
  value: string;
  confidence: Confidence;
}

/** A date written in the input. `iso` is only set when the text is unambiguous. */
export interface DateMention {
  /** Exactly as written, e.g. "15 January 2027". */
  text: string;
  /** YYYY-MM-DD, or null when the text is incomplete or ambiguous. */
  iso: string | null;
  confidence: Confidence;
  /** True when nearby words (due, by, before, deadline...) suggest a deadline. */
  deadlineHint: boolean;
  /** 0-based index of the cleaned line it was found on. */
  line: number;
}

export interface NoticeExtraction {
  headline: Found | null;
  /** A few plain lines from the notice, copied as read. */
  summary: string[];
  dates: DateMention[];
  deadline: DateMention | null;
  requirements: Found[];
  links: Found[];
  emails: Found[];
  phones: Found[];
}

export interface ExtractOptions {
  /** Overall OCR confidence 0-100 if known. Used only for warnings in the UI. */
  ocrConfidence?: number;
}

export interface Extractor {
  id: string;
  extract(text: string, options?: ExtractOptions): NoticeExtraction;
}
