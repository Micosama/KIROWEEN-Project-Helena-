/**
 * Pure helpers for reading a passage aloud: where to pause, and which voice to use.
 * The voice engines that speak the plan are in voiceEngine.ts.
 */

// ---------------------------------------------------------------- pauses

export interface Chunk {
  /** The text as it appears in the passage (for highlighting). */
  text: string;
  /** What is sent to the voice. */
  spoken: string;
  /** Offsets of `text` inside the passage. */
  start: number;
  end: number;
  /** Silence after this chunk, in milliseconds, before the next one is spoken. */
  pauseMs: number;
}

export const PAUSE_MS = {
  sentence: 560,
  question: 620,
  exclamation: 620,
  ellipsis: 520,
  colon: 380,
  semicolon: 340,
  dash: 300,
  comma: 170,
  paragraph: 980,
} as const;

/** A comma only becomes a pause when the clause before it is long enough to need a breath. */
const COMMA_MIN_WORDS = 6;
/** Speech engines can cut off a very long utterance, so never send more than this in one go. */
const MAX_CHUNK_CHARS = 220;

const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Mme|Messrs|Rev|Esq|No|vs)\.$/;

const wordCount = (s: string): number => (s.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? []).length;

/**
 * Splits a passage into chunks to speak one at a time, each with the pause that follows it.
 * Sentence ends, question and exclamation marks, colons, semicolons, dashes, long-clause commas,
 * ellipses and paragraph breaks all get their own pause length.
 */
export function planSpeech(text: string): Chunk[] {
  const bounds: Array<{ end: number; next: number; pauseMs: number }> = [];
  const n = text.length;
  let chunkStart = 0;

  for (let i = 0; i < n; i += 1) {
    const c = text[i];

    // paragraph break
    if (c === '\n') {
      let j = i;
      while (j < n && /\s/.test(text[j])) j += 1;
      if (text.slice(i, j).split('\n').length > 2) {
        bounds.push({ end: i, next: j, pauseMs: PAUSE_MS.paragraph });
        chunkStart = j;
        i = j - 1;
      }
      continue;
    }

    // . ! ? and runs of them, with closing quotes or brackets
    if (c === '.' || c === '!' || c === '?') {
      let j = i;
      while (j + 1 < n && /[.!?]/.test(text[j + 1])) j += 1;
      const marks = text.slice(i, j + 1);
      while (j + 1 < n && /["'”’)\]]/.test(text[j + 1])) j += 1;
      const atEnd = j + 1 >= n || /\s/.test(text[j + 1]);
      const abbreviation = marks === '.' && ABBREVIATION.test(text.slice(Math.max(chunkStart, i - 6), i + 1));
      if (atEnd && !abbreviation) {
        const pauseMs =
          marks.length >= 3 && marks.startsWith('.') ? PAUSE_MS.ellipsis : marks.includes('?') ? PAUSE_MS.question : marks.includes('!') ? PAUSE_MS.exclamation : PAUSE_MS.sentence;
        let k = j + 1;
        while (k < n && /[ \t]/.test(text[k])) k += 1;
        bounds.push({ end: j + 1, next: k, pauseMs });
        chunkStart = k;
      }
      i = j;
      continue;
    }

    if (c === ';' || c === ':') {
      let k = i + 1;
      while (k < n && /[ \t]/.test(text[k])) k += 1;
      bounds.push({ end: i + 1, next: k, pauseMs: c === ';' ? PAUSE_MS.semicolon : PAUSE_MS.colon });
      chunkStart = k;
      continue;
    }

    if ((c === '-' && text[i + 1] === '-') || c === '\u2014') {
      let j = i;
      while (j < n && (text[j] === '-' || text[j] === '\u2014')) j += 1;
      let k = j;
      while (k < n && /[ \t]/.test(text[k])) k += 1;
      bounds.push({ end: i, next: k, pauseMs: PAUSE_MS.dash });
      chunkStart = k;
      i = j - 1;
      continue;
    }

    if (c === ',' && wordCount(text.slice(chunkStart, i)) >= COMMA_MIN_WORDS) {
      let k = i + 1;
      while (k < n && /[ \t]/.test(text[k])) k += 1;
      bounds.push({ end: i + 1, next: k, pauseMs: PAUSE_MS.comma });
      chunkStart = k;
    }
  }

  // turn boundaries into chunks
  const chunks: Chunk[] = [];
  let start = 0;
  const add = (from: number, to: number, pauseMs: number) => {
    const raw = text.slice(from, to);
    const lead = raw.length - raw.trimStart().length;
    const t = raw.trim();
    if (!/[A-Za-z0-9]/.test(t)) {
      // only punctuation: fold its pause into the chunk before it
      if (chunks.length > 0) chunks[chunks.length - 1].pauseMs = Math.max(chunks[chunks.length - 1].pauseMs, pauseMs);
      return;
    }
    const s0 = from + lead;
    // very long run with no punctuation: split at a space so no utterance is too long
    let cursor = 0;
    while (t.length - cursor > MAX_CHUNK_CHARS) {
      let cut = t.lastIndexOf(' ', cursor + MAX_CHUNK_CHARS);
      if (cut <= cursor) cut = cursor + MAX_CHUNK_CHARS;
      const piece = t.slice(cursor, cut);
      chunks.push({ text: piece, spoken: speak(piece), start: s0 + cursor, end: s0 + cut, pauseMs: 0 });
      cursor = cut + 1;
    }
    const piece = t.slice(cursor);
    chunks.push({ text: piece, spoken: speak(piece), start: s0 + cursor, end: s0 + t.length, pauseMs });
  };

  for (const b of bounds) {
    add(start, b.end, b.pauseMs);
    start = b.next;
  }
  add(start, n, 0);
  if (chunks.length > 0) chunks[chunks.length - 1].pauseMs = 0;
  return chunks;
}

/** What the voice is given: dashes become a comma so they are not read out. */
function speak(s: string): string {
  return s.replace(/\s*(?:--+|\u2014)\s*/g, ', ').replace(/[“”]/g, '"').trim();
}

// ----------------------------------------------------------------- voices

export interface VoiceInfo {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

const QUALITY = /natural|neural|enhanced|premium|studio|wavenet|siri|online/i;
const POOR = /compact|espeak|festival|\bpico\b|robot/i;
/** macOS novelty voices that sound like jokes, not narration. */
const NOVELTY = /\b(?:albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|trinoids|whisper|zarvox|fred|junior|kathy|ralph|superstar|wobble)\b/i;

const norm = (lang: string): string => lang.replace('_', '-').toLowerCase();

/**
 * Picks the best English voice available. Prefers natural-sounding voices, then the user's own
 * English region (en-US or en-GB), and avoids robotic and novelty voices. Returns null if the
 * device has no English voice (the engine then uses the browser default).
 */
export function pickBestVoice<T extends VoiceInfo>(voices: T[], preferredLang = 'en-GB'): T | null {
  const prefer = norm(preferredLang);
  let best: T | null = null;
  let bestScore = -Infinity;
  for (const v of voices) {
    const lang = norm(v.lang);
    if (!lang.startsWith('en')) continue;
    let score = 100;
    if (lang === prefer) score += 20;
    if (QUALITY.test(v.name)) score += 30;
    if (/google/i.test(v.name)) score += 10;
    if (POOR.test(v.name)) score -= 40;
    if (NOVELTY.test(v.name)) score -= 80;
    if (v.default) score += 5;
    if (score > bestScore || (score === bestScore && best !== null && v.name < best.name)) {
      best = v;
      bestScore = score;
    }
  }
  return best;
}
