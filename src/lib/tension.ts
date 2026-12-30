/**
 * Book Room: a rule-based "tension score" that finds the most tense passage in a chapter.
 * No AI, no network. Public-domain texts only (the UI says so).
 *
 * How it scores. Each sentence earns points:
 *   +2 for every intense word (horror, shriek, corpse, tremble...), at most 4 words counted per sentence
 *   +2 for every exclamation mark, at most 3 per sentence
 *   +1 if it is a short sentence (2 to 7 words), because short sentences read fast and sharp
 *   +1 if it is dialogue (inside or containing quotation marks)
 * A passage is a run of whole sentences of roughly 90 to 170 words (about a minute read aloud).
 * Its tension score is its points per 100 words, so long and short passages compare fairly.
 * The top passage is the one with the highest score (the earliest wins a tie).
 *
 * Nothing is invented: the passage is a verbatim stretch of the chapter, and the breakdown
 * only counts what is actually in it.
 *
 * Plug-in point: anything that returns a `Passage` can replace `findTopPassage`.
 */

// -------------------------------------------------------------- the words

/** Whole words that count as intense. */
const EXACT = new Set([
  'fear', 'fears', 'feared', 'afraid', 'dead', 'death', 'died', 'dying', 'die', 'dies',
  'blood', 'bloody', 'wild', 'wildly', 'dark', 'darkness', 'pale',
  'grave', 'graves', 'doom', 'doomed', 'curse', 'cursed', 'woe', 'tears', 'sob', 'sobs',
  'lifeless', 'livid', 'decay', 'gloomy', 'dismal', 'dreary', 'ghost', 'mad', 'rage', 'killed', 'kill',
]);

/** Word beginnings (at least 4 letters) that count as intense, so "tremble", "trembling" and "trembled" all match. */
const STEMS = [
  'horror', 'horrib', 'horrid', 'terror', 'terrif', 'terrib', 'dread', 'fright', 'agon', 'anguish',
  'despair', 'wretch', 'miser', 'deadly', 'corps', 'murder', 'tomb', 'shriek', 'scream', 'tremb',
  'shudder', 'convuls', 'gasp', 'monster', 'demon', 'fiend', 'devil', 'vengeance', 'revenge',
  'fury', 'furious', 'frantic', 'ghastly', 'hideous', 'gloom', 'spectre', 'phantom', 'torment',
  'tortur', 'destroy', 'destruct', 'abhor', 'loath', 'detest', 'agitat', 'breathless', 'madness',
  'maddened', 'nightmare', 'sinister', 'ominous', 'perish', 'slaughter', 'victim', 'groan', 'charnel',
  'putre', 'sepulchr', 'ruin', 'haunt', 'curs', 'abomin', 'disgust', 'aghast', 'convuls',
];

export function isIntense(word: string): boolean {
  const w = word.toLowerCase();
  return EXACT.has(w) || STEMS.some((s) => w.startsWith(s));
}

// -------------------------------------------------------------- cleaning

const MAX_CHARS = 2_000_000;

/**
 * Tidies pasted or bundled book text: removes a Project Gutenberg header and footer if present,
 * joins hard-wrapped lines into paragraphs, drops _italic_ markers, and keeps paragraph breaks.
 */
export function cleanBookText(raw: string): string {
  let t = raw.replace(/\r/g, '').slice(0, MAX_CHARS * 2);
  const start = t.indexOf('*** START OF');
  if (start >= 0) t = t.slice(t.indexOf('\n', start) + 1);
  const end = t.indexOf('*** END OF');
  if (end >= 0) t = t.slice(0, end);
  const paragraphs = t
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .map((p) => p.replace(/_([^_\n]+)_/g, '$1'))
    .filter((p) => p.length > 0);
  return paragraphs.join('\n\n').slice(0, MAX_CHARS);
}

// ------------------------------------------------------------- sentences

export interface Sentence {
  text: string;
  start: number;
  end: number;
}

const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Mme|Messrs|Rev|Esq|No|vs)\.$/;

/** Splits book text into sentences. Keeps "Mr." and "Dr." together and ends a sentence at a paragraph break. */
export function splitBookSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  let start = 0;
  const push = (from: number, to: number) => {
    const slice = text.slice(from, to);
    const lead = slice.length - slice.trimStart().length;
    const trimmed = slice.trim();
    if (trimmed.length > 0) out.push({ text: trimmed, start: from + lead, end: from + lead + trimmed.length });
  };

  const re = /([.!?]+["'”’)\]]*)(\s+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const paragraphBreak = /\n\s*\n/.test(m[2]);
    const next = text[m.index + m[0].length];
    if (!paragraphBreak) {
      const upToHere = text.slice(Math.max(start, m.index - 6), m.index + 1);
      if (m[1] === '.' && ABBREVIATION.test(upToHere)) continue;
      if (next !== undefined && !/[A-Z"“'‘([0-9]/.test(next)) continue;
    }
    push(start, m.index + m[1].length);
    start = m.index + m[0].length;
  }
  push(start, text.length);
  return out;
}

// -------------------------------------------------------------- scoring

export interface SentenceScore {
  words: number;
  points: number;
  intense: string[];
  exclamations: number;
  short: boolean;
  dialogue: boolean;
}

const wordsOf = (s: string): string[] => s.match(/[A-Za-z][A-Za-z'’-]*/g) ?? [];

export const POINTS = { intenseWord: 2, intensePerSentence: 4, exclamation: 2, exclamationsPerSentence: 3, shortSentence: 1, dialogue: 1 };

/** Scores every sentence. Tracks whether a quotation is still open from the previous sentence. */
export function scoreSentences(sentences: Sentence[]): SentenceScore[] {
  let inQuote = false;
  return sentences.map((s) => {
    const words = wordsOf(s.text);
    const intense = words.filter(isIntense).map((w) => w.toLowerCase());
    const exclamations = (s.text.match(/!/g) ?? []).length;
    const quotes = (s.text.match(/["“”]/g) ?? []).length;
    const dialogue = inQuote || quotes > 0;
    if (quotes % 2 === 1) inQuote = !inQuote;
    const short = words.length >= 2 && words.length <= 7;
    const points =
      Math.min(intense.length, POINTS.intensePerSentence) * POINTS.intenseWord +
      Math.min(exclamations, POINTS.exclamationsPerSentence) * POINTS.exclamation +
      (short ? POINTS.shortSentence : 0) +
      (dialogue ? POINTS.dialogue : 0);
    return { words: words.length, points, intense, exclamations, short, dialogue };
  });
}

// ---------------------------------------------------------------- passage

export interface Breakdown {
  sentences: number;
  words: number;
  intenseCount: number;
  /** The intense words that appear, most frequent first. */
  intenseWords: Array<{ word: string; count: number }>;
  exclamations: number;
  shortSentences: number;
  /** Share of sentences that are dialogue, 0 to 100. */
  dialoguePercent: number;
}

export interface Passage {
  /** Verbatim text of the passage, paragraph breaks kept. */
  text: string;
  /** Points per 100 words. */
  score: number;
  points: number;
  firstSentence: number;
  lastSentence: number;
  breakdown: Breakdown;
}

export interface Options {
  minWords?: number;
  maxWords?: number;
}

const MIN_CHARS = 200;

export function findTopPassage(text: string, options: Options = {}): Passage | null {
  const minWords = options.minWords ?? 90;
  const maxWords = options.maxWords ?? 170;
  const cleaned = text.trim();
  if (cleaned.length < MIN_CHARS) return null;

  const sentences = splitBookSentences(cleaned);
  if (sentences.length === 0) return null;
  const scores = scoreSentences(sentences);

  let best: { score: number; points: number; i: number; j: number } | null = null;
  for (let i = 0; i < sentences.length; i += 1) {
    let total = 0;
    let points = 0;
    let j = i;
    while (j < sentences.length) {
      const w = scores[j].words;
      if (j > i && total + w > maxWords && total >= minWords * 0.5) break;
      total += w;
      points += scores[j].points;
      j += 1;
      if (total >= minWords) break;
    }
    if (total < Math.min(30, minWords)) continue; // too short to be a scene
    const score = (points / total) * 100;
    if (!best || score > best.score) best = { score, points, i, j: j - 1 };
  }
  if (!best) return null;

  const picked = scores.slice(best.i, best.j + 1);
  const counts = new Map<string, number>();
  for (const s of picked) for (const w of s.intense) counts.set(w, (counts.get(w) ?? 0) + 1);
  const intenseWords = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([word, count]) => ({ word, count }));

  return {
    text: cleaned.slice(sentences[best.i].start, sentences[best.j].end),
    score: Math.round(best.score * 10) / 10,
    points: best.points,
    firstSentence: best.i,
    lastSentence: best.j,
    breakdown: {
      sentences: picked.length,
      words: picked.reduce((n, s) => n + s.words, 0),
      intenseCount: picked.reduce((n, s) => n + s.intense.length, 0),
      intenseWords,
      exclamations: picked.reduce((n, s) => n + s.exclamations, 0),
      shortSentences: picked.filter((s) => s.short).length,
      dialoguePercent: Math.round((picked.filter((s) => s.dialogue).length / picked.length) * 100),
    },
  };
}
