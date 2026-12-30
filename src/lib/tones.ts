/**
 * Reading tones: the one place that defines how a passage can be read aloud.
 *
 * Each tone has
 *  - a label and a short hint for the picker,
 *  - `geminiStyle`: the performance direction sent to Gemini in `speech_metadata.style`
 *    (the spoken text itself is never changed, so no stage directions leak into the speech),
 *  - `browser`: the rate, pitch and pause multiplier for the basic browser voice, which is what
 *    the app falls back to when the natural voice is off or fails.
 *
 * The server (api/tts.ts) must stay self-contained, so it keeps its own copy of the ids and the
 * Gemini styles. A test (src/lib/tones.test.ts) fails if the two copies ever differ, so this file
 * stays the one source of truth.
 */

export type ToneId = 'scary' | 'normal' | 'projecting' | 'preaching';

export interface BrowserTuning {
  /** SpeechSynthesis rate. 1 is normal speed. */
  rate: number;
  /** SpeechSynthesis pitch. 1 is the voice's normal pitch. */
  pitch: number;
  /** Multiplies the pause after every chunk. Above 1 is slower and more dramatic. */
  pauseScale: number;
  /** Optional slow rise and fall of the pitch across chunks (how far it swings, in pitch units). */
  pitchWave?: number;
}

export interface Tone {
  id: ToneId;
  label: string;
  hint: string;
  geminiStyle: string;
  browser: BrowserTuning;
}

export const DEFAULT_TONE: ToneId = 'scary';

const lines = (...l: string[]): string => l.join('\n');

export const TONES: readonly Tone[] = [
  {
    id: 'scary',
    label: 'Scary',
    hint: 'Low, slow and ominous',
    geminiStyle: lines(
      'AUDIO PROFILE: A low, slow, ominous narrator reading a gothic horror novel aloud.',
      'THE SCENE: A candle-lit study at midnight. Wind at the shutters. Everything is very quiet.',
      "DIRECTOR'S NOTES:",
      '- Style: low, hushed and grave, with quiet dread building. Never shouting, never hurried.',
      '- Pace: slow and deliberate, with real pauses at punctuation and a long pause between paragraphs.',
      '- Accent: British English.',
    ),
    browser: { rate: 0.9, pitch: 0.95, pauseScale: 1 },
  },
  {
    id: 'normal',
    label: 'Normal',
    hint: 'Clear and natural',
    geminiStyle: lines(
      'AUDIO PROFILE: A clear, natural audiobook narrator reading a novel aloud.',
      'THE SCENE: A quiet, comfortable room, with one listener close by.',
      "DIRECTOR'S NOTES:",
      '- Style: warm, natural and unforced. Let the story speak for itself.',
      '- Pace: an even, comfortable pace, with natural pauses at punctuation and a short pause between paragraphs.',
      '- Accent: British English.',
    ),
    browser: { rate: 1, pitch: 1, pauseScale: 0.8 },
  },
  {
    id: 'projecting',
    label: 'Projecting',
    hint: 'Loud and clear, to a hall',
    geminiStyle: lines(
      'AUDIO PROFILE: A confident speaker addressing a large hall, reading a passage aloud.',
      'THE SCENE: A big hall full of people. With no microphone, the voice must carry to the very back row.',
      "DIRECTOR'S NOTES:",
      '- Style: loud, clear and commanding, with crisp consonants and full breath support. Projected, not shouted and not harsh.',
      '- Pace: measured and steady, a little slower than conversation so every word lands, with clear pauses at punctuation.',
      '- Accent: British English.',
    ),
    browser: { rate: 0.95, pitch: 1.1, pauseScale: 0.9 },
  },
  {
    id: 'preaching',
    label: 'Preaching',
    hint: 'Solemn, rising and falling',
    geminiStyle: lines(
      'AUDIO PROFILE: A solemn preacher delivering a sermon from a pulpit, reading a passage aloud.',
      'THE SCENE: A stone church, a hushed congregation, long echoes.',
      "DIRECTOR'S NOTES:",
      '- Style: solemn, resonant and heartfelt. The voice rises and falls in long, rolling waves, building to emphasis and then settling back into a hush.',
      '- Pace: deliberate, with dramatic pauses after sentences and a long pause between paragraphs.',
      '- Accent: British English.',
    ),
    browser: { rate: 0.82, pitch: 0.9, pauseScale: 1.25, pitchWave: 0.14 },
  },
];

const BY_ID = new Map<string, Tone>(TONES.map((t) => [t.id, t]));

export function isToneId(value: unknown): value is ToneId {
  return typeof value === 'string' && BY_ID.has(value);
}

/** The tone for an id. Anything unknown gives the default (Scary). */
export function getTone(id: unknown): Tone {
  return (isToneId(id) ? BY_ID.get(id) : BY_ID.get(DEFAULT_TONE)) as Tone;
}

/** Pitch for one chunk: the tone's pitch, plus a slow wave when the tone has one (Preaching). */
export function pitchForChunk(tone: Tone, index: number): number {
  const { pitch, pitchWave } = tone.browser;
  if (!pitchWave) return pitch;
  const wave = Math.sin((index / 7) * Math.PI * 2) * pitchWave;
  return Math.round((pitch + wave) * 1000) / 1000;
}
