import test from 'node:test';
import assert from 'node:assert/strict';
import { FRANKENSTEIN_CHAPTERS, FRANKENSTEIN_SOURCE } from '../demo/frankenstein.ts';
import { PAUSE_MS, pickBestVoice, planSpeech } from './narration.ts';
import type { VoiceInfo } from './narration.ts';
import { cleanBookText, findTopPassage, isIntense, scoreSentences, splitBookSentences } from './tension.ts';

// ------------------------------------------------------------- the text

test('bundled demo chapters are clean public-domain text', () => {
  assert.equal(FRANKENSTEIN_CHAPTERS.length, 3);
  assert.match(FRANKENSTEIN_SOURCE.url, /gutenberg\.org\/ebooks\/84$/);
  for (const ch of FRANKENSTEIN_CHAPTERS) {
    assert.ok(ch.text.length > 10000, ch.id);
    const odd = [...ch.text].filter((c) => !(c === '\n' || c === '\t' || (c >= ' ' && c <= '~')));
    assert.equal(odd.length, 0, `${ch.id} has odd characters: ${odd.slice(0, 5).join('')}`);
    assert.ok(!ch.text.includes('***'), `${ch.id} still has Gutenberg markers`);
    assert.ok(!ch.text.includes('_'), `${ch.id} still has italic markers`);
    assert.ok(!/^Chapter \d+/m.test(ch.text), `${ch.id} still has its heading`);
    assert.ok(ch.text.includes('\n\n'), `${ch.id} has paragraphs`);
  }
  assert.match(FRANKENSTEIN_CHAPTERS[1].text, /^It was on a dreary night of November that I beheld the accomplishment of my toils\./);
});

test('cleanBookText strips a Gutenberg wrapper, joins wrapped lines and drops italics markers', () => {
  const raw = [
    'Project Gutenberg header',
    '*** START OF THIS PROJECT GUTENBERG EBOOK TEST ***',
    '',
    'It was a _dark_ night and the wind',
    'blew hard across the moor.',
    '',
    '',
    'He ran.',
    '*** END OF THIS PROJECT GUTENBERG EBOOK TEST ***',
    'license text',
  ].join('\n');
  assert.equal(cleanBookText(raw), 'It was a dark night and the wind blew hard across the moor.\n\nHe ran.');
});

// ------------------------------------------------------------ sentences

test('sentences split on . ! ? but not on Mr., Dr. or lowercase continuations', () => {
  const s = splitBookSentences('Mr. Clerval came in. "Come here!" cried Dr. Waldman. Why? Because I said so.\n\nA new paragraph begins');
  assert.deepEqual(
    s.map((x) => x.text),
    ['Mr. Clerval came in.', '"Come here!" cried Dr. Waldman.', 'Why?', 'Because I said so.', 'A new paragraph begins'],
  );
  for (const x of s) assert.equal('Mr. Clerval came in. "Come here!" cried Dr. Waldman. Why? Because I said so.\n\nA new paragraph begins'.slice(x.start, x.end), x.text);
});

// -------------------------------------------------------------- scoring

test('intense words match their forms, ordinary words do not', () => {
  for (const w of ['horror', 'Horrors', 'trembled', 'trembling', 'shrieked', 'corpse', 'murdered', 'blood', 'fiend', 'despair']) {
    assert.equal(isIntense(w), true, w);
  }
  for (const w of ['table', 'walked', 'said', 'cried', 'garden', 'morning', 'wilderness', 'darkly', 'the']) {
    assert.equal(isIntense(w), false, w);
  }
});

test('each signal is counted once with its own points', () => {
  const sentences = splitBookSentences('The horror was dreadful. He walked home slowly through the long quiet evening. "Run!" she screamed! Go now.');
  const [a, b, c, d] = scoreSentences(sentences);
  assert.equal(a.intense.length, 2); // horror, dreadful
  assert.equal(a.points, 2 * 2 + 1, 'two intense words + a short sentence');
  assert.equal(b.points, 0, 'a calm long sentence earns nothing');
  assert.equal(c.exclamations, 2);
  assert.equal(c.dialogue, true);
  assert.equal(c.points, 1 * 2 + 2 * 2 + 1 + 1, 'screamed + two ! + short + dialogue');
  assert.equal(d.short, true);
});

test('points are capped per sentence', () => {
  const [s] = scoreSentences(splitBookSentences('Horror terror dread agony despair misery death murder blood corpse!!!!!!'));
  assert.equal(s.points, 4 * 2 + 3 * 2);
});

test('dialogue that runs across sentences stays dialogue until the quote closes', () => {
  const scores = scoreSentences(splitBookSentences('He said, "I came here. I saw the thing. I left." Then he slept.'));
  assert.deepEqual(scores.map((s) => s.dialogue), [true, true, true, false]);
});

// ------------------------------------------------------- the top passage

const CALM =
  'The village lay quiet beneath a clear sky and the farmers walked to market along the old road, talking of the weather and the price of grain. ';
const TENSE =
  'A shriek tore through the dark! "Run!" he screamed. The corpse lay still, covered in blood. Terror seized me. I trembled with horror and despair. "Fiend!" I cried! The monster turned on me in a rage. ';

test('the tense scene is found in a calm chapter, and it is verbatim text', () => {
  const chapter = CALM.repeat(10) + '\n\n' + TENSE + CALM.repeat(4) + 'It ended.';
  const p = findTopPassage(chapter);
  assert.ok(p);
  assert.ok(chapter.includes(p.text), 'passage is copied exactly from the chapter');
  assert.ok(p.text.includes('shriek tore through the dark'));
  assert.ok(p.text.includes('monster turned on me'));
  assert.ok(p.breakdown.intenseCount >= 8, `intense words: ${p.breakdown.intenseCount}`);
  assert.ok(p.breakdown.exclamations >= 3);
  assert.ok(p.breakdown.dialoguePercent > 0);
  assert.ok(p.breakdown.words >= 30 && p.breakdown.words <= 200, `words: ${p.breakdown.words}`);
  assert.equal(p.score, Math.round(((p.points / p.breakdown.words) * 100) * 10) / 10);
});

test('the same text always gives the same passage', () => {
  const chapter = CALM.repeat(8) + TENSE + CALM.repeat(8);
  assert.deepEqual(findTopPassage(chapter), findTopPassage(chapter));
});

test('too little text gives no passage instead of an invented one', () => {
  assert.equal(findTopPassage(''), null);
  assert.equal(findTopPassage('Short.'), null);
  assert.equal(findTopPassage('x'.repeat(100)), null);
});

test('every bundled chapter gives a passage that comes straight from it', () => {
  for (const ch of FRANKENSTEIN_CHAPTERS) {
    const text = cleanBookText(ch.text);
    const p = findTopPassage(text);
    assert.ok(p, ch.id);
    assert.ok(text.includes(p.text), `${ch.id}: passage must be verbatim`);
    assert.ok(p.breakdown.words >= 60 && p.breakdown.words <= 200, `${ch.id}: ${p.breakdown.words} words`);
    assert.ok(p.score > 10, `${ch.id}: score ${p.score}`);
  }
  // the cached demo passage (Chapter 5)
  const demo = findTopPassage(cleanBookText(FRANKENSTEIN_CHAPTERS[1].text));
  assert.ok(demo);
  assert.match(demo.text, /^"My dear Victor," cried he/);
});

// ------------------------------------------------------- pauses and voices

test('punctuation gets its own pause, and chunks point back into the passage', () => {
  const text = 'It was night. Who goes there? Stop!\n\nThe door opened; a shadow fell: it was him -- at last.';
  const chunks = planSpeech(text);
  assert.deepEqual(
    chunks.map((c) => c.text),
    ['It was night.', 'Who goes there?', 'Stop!', 'The door opened;', 'a shadow fell:', 'it was him', 'at last.'],
  );
  assert.deepEqual(
    chunks.map((c) => c.pauseMs),
    [PAUSE_MS.sentence, PAUSE_MS.question, PAUSE_MS.paragraph, PAUSE_MS.semicolon, PAUSE_MS.colon, PAUSE_MS.dash, 0],
  );
  for (const c of chunks) assert.equal(text.slice(c.start, c.end), c.text, c.text);
  assert.equal(chunks[5].spoken, 'it was him', 'dashes are not read out');
});

test('a long clause gets a breath at its comma, a short one does not', () => {
  const long = planSpeech('When the moon rose over the silent hills, I heard it.');
  assert.deepEqual(long.map((c) => c.text), ['When the moon rose over the silent hills,', 'I heard it.']);
  assert.equal(long[0].pauseMs, PAUSE_MS.comma);
  const short = planSpeech('Yes, I heard it.');
  assert.equal(short.length, 1);
});

test('Mr. and Dr. do not end a chunk, and ellipses get their own pause', () => {
  assert.deepEqual(planSpeech('Mr. Clerval met Dr. Waldman.').map((c) => c.text), ['Mr. Clerval met Dr. Waldman.']);
  assert.equal(planSpeech('He waited... Nothing came.')[0].pauseMs, PAUSE_MS.ellipsis);
});

test('a very long unpunctuated run is split so no utterance is too long', () => {
  const run = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ');
  const chunks = planSpeech(run);
  assert.ok(chunks.length >= 3);
  for (const c of chunks) assert.ok(c.text.length <= 221, `${c.text.length}`);
  assert.equal(chunks.map((c) => c.text).join(' '), run);
});

test('the real passages plan cleanly: full coverage, last pause is zero', () => {
  for (const ch of FRANKENSTEIN_CHAPTERS) {
    const p = findTopPassage(cleanBookText(ch.text));
    assert.ok(p);
    const chunks = planSpeech(p.text);
    assert.ok(chunks.length > 4);
    assert.equal(chunks[chunks.length - 1].pauseMs, 0);
    for (const c of chunks) assert.equal(p.text.slice(c.start, c.end), c.text);
    const spoken = chunks.map((c) => c.text).join(' ').replace(/\s+/g, ' ');
    assert.equal(spoken.replace(/[^A-Za-z]/g, '').toLowerCase(), p.text.replace(/[^A-Za-z]/g, '').toLowerCase(), `${ch.id}: nothing dropped`);
  }
});

const v = (name: string, lang: string, extra: Partial<VoiceInfo> = {}): VoiceInfo => ({ name, lang, localService: true, default: false, ...extra });

test('the best English voice is chosen', () => {
  const voices = [
    v('Google Deutsch', 'de-DE'),
    v('Microsoft Zira', 'en-US'),
    v('Microsoft Sonia Online (Natural)', 'en-GB'),
    v('eSpeak English', 'en'),
    v('Zarvox', 'en-US'),
  ];
  assert.equal(pickBestVoice(voices, 'en-GB')?.name, 'Microsoft Sonia Online (Natural)');
  assert.equal(pickBestVoice(voices, 'en-US')?.name, 'Microsoft Sonia Online (Natural)', 'natural beats region');
});

test('region and default break ties, novelty and robot voices are avoided', () => {
  const voices = [v('Alex', 'en-US'), v('Daniel', 'en-GB'), v('Zarvox', 'en-US', { default: true }), v('eSpeak', 'en-GB')];
  assert.equal(pickBestVoice(voices, 'en-GB')?.name, 'Daniel');
  assert.equal(pickBestVoice(voices, 'en-US')?.name, 'Alex');
  assert.equal(pickBestVoice([v('Zarvox', 'en-US')], 'en-US')?.name, 'Zarvox', 'better than nothing');
});

test('no English voice means null, so the browser default is used', () => {
  assert.equal(pickBestVoice([v('Thomas', 'fr-FR'), v('Anna', 'de-DE')]), null);
  assert.equal(pickBestVoice([]), null);
});
