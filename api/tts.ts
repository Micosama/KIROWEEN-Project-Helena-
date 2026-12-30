/**
 * POST /api/tts  { text: string, voice?: string }  ->  audio/wav
 *
 * Reads a passage aloud with Google's Gemini text-to-speech and returns a playable WAV.
 *
 * Sources (checked against Google's current docs and official SDK, December 2026):
 *  - model:    gemini-3.8-flash-tts (also available: gemini-3.8-flash-lite-tts), API version v1beta
 *  - endpoint: POST https://generativelanguage.googleapis.com/v1beta/interactions
 *  - auth:     header x-goog-api-key
 *  - request:  { model, input: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }],
 *                response_format: { type: "audio" }, generation_config: { speech_config: [{ voice }] }, store }
 *  - response: steps[] -> { type: "model_output", content: [{ type: "audio", data (base64), mime_type }] }
 *              unary calls return a complete WAV (24 kHz, 16-bit, mono). Raw PCM (audio/l16) is wrapped here.
 *  - The spoken `text` is synthesised verbatim, so the performance direction goes in `speech_metadata.style`,
 *    never in the text. `<short pause>` and `<long pause>` are documented inline tags.
 *  - The optional `tone` field picks one of the styles in TONE_STYLES below. An unknown tone means Scary.
 *
 * Rules for this file:
 *  - GEMINI_API_KEY comes from the environment only. It is never logged, returned or put in an error.
 *  - The passage text is never logged either. Only status numbers are.
 *  - It must stay SELF-CONTAINED (no relative imports). Vercel runs each file in api/ on its own, and a
 *    project with "type": "module" fails at runtime on imports it did not bundle. Tests and the
 *    pre-generation script import the helpers exported from here instead.
 *  - It must also compile with only the standard ES2022 + DOM types (no @types/node): this project
 *    limits its global types to vite/client, and Vercel type-checks api/. So no Buffer here: audio is a
 *    Uint8Array, and base64 is decoded with atob.
 */

// ------------------------------------------------------------------ config

export const MODEL = 'gemini-3.8-flash-tts';
export const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

/** Longest text accepted, about 170 words. Keeps each request small enough for the free tier. */
export const MAX_TEXT_CHARS = 1200;

/** The 30 prebuilt voices listed in Google's Gemini TTS documentation. */
export const VOICES = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe',
  'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia',
  'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix',
  'Sadachbia', 'Sadaltager', 'Sulafat',
] as const;

/** Algenib is described as "gravelly": the closest of the 30 to a low, ominous narrator. */
export const DEFAULT_VOICE = 'Algenib';

export type ToneId = 'scary' | 'normal' | 'projecting' | 'preaching';
export const DEFAULT_TONE: ToneId = 'scary';

const lines = (...l: string[]): string => l.join('\n');

/**
 * Performance directions, in the structure Google's docs recommend (audio profile, scene, director's notes).
 * This is a COPY of the styles in src/lib/tones.ts, which is the one source of truth. This file cannot
 * import it (it must stay self-contained), so a test fails if the two ever differ.
 */
export const TONE_STYLES: Record<ToneId, string> = {
  scary: lines(
    'AUDIO PROFILE: A low, slow, ominous narrator reading a gothic horror novel aloud.',
    'THE SCENE: A candle-lit study at midnight. Wind at the shutters. Everything is very quiet.',
    "DIRECTOR'S NOTES:",
    '- Style: low, hushed and grave, with quiet dread building. Never shouting, never hurried.',
    '- Pace: slow and deliberate, with real pauses at punctuation and a long pause between paragraphs.',
    '- Accent: British English.',
  ),
  normal: lines(
    'AUDIO PROFILE: A clear, natural audiobook narrator reading a novel aloud.',
    'THE SCENE: A quiet, comfortable room, with one listener close by.',
    "DIRECTOR'S NOTES:",
    '- Style: warm, natural and unforced. Let the story speak for itself.',
    '- Pace: an even, comfortable pace, with natural pauses at punctuation and a short pause between paragraphs.',
    '- Accent: British English.',
  ),
  projecting: lines(
    'AUDIO PROFILE: A confident speaker addressing a large hall, reading a passage aloud.',
    'THE SCENE: A big hall full of people. With no microphone, the voice must carry to the very back row.',
    "DIRECTOR'S NOTES:",
    '- Style: loud, clear and commanding, with crisp consonants and full breath support. Projected, not shouted and not harsh.',
    '- Pace: measured and steady, a little slower than conversation so every word lands, with clear pauses at punctuation.',
    '- Accent: British English.',
  ),
  preaching: lines(
    'AUDIO PROFILE: A solemn preacher delivering a sermon from a pulpit, reading a passage aloud.',
    'THE SCENE: A stone church, a hushed congregation, long echoes.',
    "DIRECTOR'S NOTES:",
    '- Style: solemn, resonant and heartfelt. The voice rises and falls in long, rolling waves, building to emphasis and then settling back into a hush.',
    '- Pace: deliberate, with dramatic pauses after sentences and a long pause between paragraphs.',
    '- Accent: British English.',
  ),
};

/** The Scary style, kept under its old name. */
export const NARRATOR_STYLE = TONE_STYLES.scary;

/** A tone from a request. Anything that is not one of the known tones is the default (Scary). */
export function resolveTone(value: unknown): ToneId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TONE_STYLES, value) ? (value as ToneId) : DEFAULT_TONE;
}

const REQUEST_TIMEOUT_MS = 55_000;
const SAMPLE_RATE = 24_000;
const MAX_BODY_BYTES = 8 * 1024;

/** Best-effort limit per visitor. Serverless instances do not share memory, so this only slows abuse down. */
const LIMIT_WINDOW_MS = 10 * 60 * 1000;
const LIMIT_REQUESTS = 12;

// ------------------------------------------------------------------- errors

export interface FailureBody {
  error: string;
  code: string;
}

export class TtsError extends Error {
  status: number;
  code: string;
  retryAfter?: string;
  constructor(status: number, code: string, message: string, retryAfter?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

// -------------------------------------------------------------- validation

export type Validation = { ok: true; text: string; voice: string; tone: ToneId } | { ok: false; status: number; body: FailureBody };

export function validateRequest(body: unknown): Validation {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, status: 400, body: { code: 'bad-request', error: 'Send a JSON body like {"text": "..."}.' } };
  }
  const { text, voice, tone } = body as { text?: unknown; voice?: unknown; tone?: unknown };
  if (typeof text !== 'string' || text.trim().length === 0) {
    return { ok: false, status: 400, body: { code: 'bad-request', error: 'The "text" field is required and cannot be empty.' } };
  }
  const trimmed = text.trim();
  if (trimmed.length > MAX_TEXT_CHARS) {
    return {
      ok: false,
      status: 413,
      body: { code: 'too-long', error: `That text is too long for one request (${trimmed.length} characters). The limit is ${MAX_TEXT_CHARS}.` },
    };
  }
  let chosen: string = DEFAULT_VOICE;
  if (voice !== undefined) {
    const match = typeof voice === 'string' ? VOICES.find((v) => v.toLowerCase() === voice.toLowerCase()) : undefined;
    if (!match) {
      return { ok: false, status: 400, body: { code: 'bad-voice', error: `Unknown voice. Choose one of: ${VOICES.join(', ')}.` } };
    }
    chosen = match;
  }
  return { ok: true, text: trimmed, voice: chosen, tone: resolveTone(tone) };
}

// ----------------------------------------------------------- request build

/** Adds Gemini's documented pause tags: a long pause between paragraphs, a short one at a dash. */
export function addPauseTags(text: string): string {
  return text
    .replace(/\s*\n\s*\n\s*/g, ' <long pause> ')
    .replace(/\s*(?:--+|\u2014)\s*/g, ' <short pause> ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildInteraction(text: string, voice: string, tone: ToneId = DEFAULT_TONE): Record<string, unknown> {
  return {
    model: MODEL,
    input: [
      {
        type: 'text',
        text: addPauseTags(text),
        annotations: [{ type: 'speech_metadata', style: TONE_STYLES[resolveTone(tone)] }],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: { speech_config: [{ voice }] },
    // Ask Google not to keep the interaction. Helena does not store what users read.
    store: false,
  };
}

// ----------------------------------------------------------------- response

export interface Audio {
  data: Uint8Array;
  mimeType: string;
  sampleRate: number;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

const ascii = (bytes: Uint8Array, start: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(start, start + length));

interface AudioPart {
  type?: string;
  data?: string;
  mime_type?: string;
  sample_rate?: number;
}

function audioFromContent(content: unknown): AudioPart | null {
  if (!Array.isArray(content)) return null;
  for (const c of content) {
    const part = c as AudioPart;
    if (part && part.type === 'audio' && typeof part.data === 'string' && part.data.length > 0) return part;
  }
  return null;
}

/** Finds the audio in an interaction response (steps[] -> model_output -> content[]). */
export function extractAudio(json: unknown): Audio | null {
  if (typeof json !== 'object' || json === null) return null;
  const root = json as { steps?: unknown; output_audio?: AudioPart };
  let part: AudioPart | null = null;
  if (Array.isArray(root.steps)) {
    for (const step of root.steps) {
      const s = step as { type?: string; content?: unknown };
      if (s && s.type === 'model_output') {
        part = audioFromContent(s.content);
        if (part) break;
      }
    }
  }
  if (!part && root.output_audio && typeof root.output_audio.data === 'string') part = root.output_audio;
  if (!part || typeof part.data !== 'string') return null;

  let data: Uint8Array;
  try {
    data = base64ToBytes(part.data);
  } catch {
    return null;
  }
  if (data.length === 0) return null;
  const mimeType = (part.mime_type ?? '').toLowerCase();
  const fromMime = /rate=(\d{4,6})/.exec(mimeType);
  const sampleRate = part.sample_rate ?? (fromMime ? Number(fromMime[1]) : SAMPLE_RATE);
  return { data, mimeType, sampleRate };
}

/** Wraps raw 16-bit PCM in a WAV header so any browser can play it. */
export function pcmToWav(pcm: Uint8Array, sampleRate = SAMPLE_RATE, channels = 1, bitsPerSample = 16): Uint8Array {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const out = new Uint8Array(44 + pcm.length);
  const view = new DataView(out.buffer);
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) out[at + i] = value.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  text(36, 'data');
  view.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

/** A complete WAV is passed through. Anything else is treated as raw PCM and wrapped. */
export function toWav(audio: Audio): Uint8Array {
  const isRiff = audio.data.length > 12 && ascii(audio.data, 0, 4) === 'RIFF' && ascii(audio.data, 8, 4) === 'WAVE';
  return isRiff ? audio.data : pcmToWav(audio.data, audio.sampleRate);
}

// ---------------------------------------------------------------- upstream

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  json(): Promise<unknown>;
}>;

/** Asks Gemini for the audio and returns it as a WAV. Never logs the key or the text. */
export async function synthesize(
  text: string,
  voice: string,
  apiKey: string,
  fetchFn: FetchLike = fetch as unknown as FetchLike,
  tone: ToneId = DEFAULT_TONE,
): Promise<Uint8Array> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(buildInteraction(text, voice, tone)),
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = e instanceof Error && e.name === 'AbortError';
    throw new TtsError(aborted ? 504 : 502, aborted ? 'timeout' : 'upstream', aborted ? 'The voice took too long to answer.' : 'Could not reach the voice service.');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const retryAfter = res.headers.get('retry-after') ?? undefined;
    if (res.status === 429) throw new TtsError(429, 'rate-limited', 'The voice service is busy right now (rate limit). Try again in a minute.', retryAfter);
    if (res.status === 401 || res.status === 403) throw new TtsError(502, 'bad-key', 'The voice service rejected the key set on the server.');
    if (res.status === 400) throw new TtsError(502, 'upstream-rejected', 'The voice service could not use that text.');
    throw new TtsError(502, 'upstream', 'The voice service had a problem.');
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new TtsError(502, 'no-audio', 'The voice service sent something unreadable.');
  }
  const audio = extractAudio(json);
  if (!audio) throw new TtsError(502, 'no-audio', 'The voice service did not send any audio.');
  return toWav(audio);
}

// ------------------------------------------------------------------ handler

interface Req {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
  on?(event: string, fn: (arg?: unknown) => void): void;
}
interface Res {
  statusCode: number;
  setHeader(name: string, value: string | number): void;
  end(body?: string | Uint8Array): void;
}

const header = (req: Req, name: string): string => {
  const v = req.headers[name];
  return Array.isArray(v) ? v[0] ?? '' : v ?? '';
};

function send(res: Res, status: number, body: FailureBody, extra: Record<string, string> = {}): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  res.end(JSON.stringify(body));
}

/** Browsers only: refuse requests that come from another website. Tools without an Origin are allowed. */
export function sameSite(req: Req): boolean {
  const site = header(req, 'sec-fetch-site');
  if (site && !['same-origin', 'same-site', 'none'].includes(site)) return false;
  const origin = header(req, 'origin');
  if (origin) {
    try {
      return new URL(origin).host === header(req, 'host');
    } catch {
      return false;
    }
  }
  return true;
}

async function readBody(req: Req): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body);
      } catch {
        return undefined;
      }
    }
    return req.body;
  }
  if (!req.on) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  await new Promise<void>((resolve) => {
    req.on?.('data', (c) => {
      const b = typeof c === 'string' ? new TextEncoder().encode(c) : (c as Uint8Array);
      size += b.length;
      if (size <= MAX_BODY_BYTES) chunks.push(b);
    });
    req.on?.('end', () => resolve());
    req.on?.('error', () => resolve());
  });
  if (size > MAX_BODY_BYTES) return undefined;
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.length;
  }
  try {
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return undefined;
  }
}

export interface Deps {
  fetchFn: FetchLike;
  getKey: () => string | undefined;
  now: () => number;
}

export function createHandler(deps: Deps) {
  const hits = new Map<string, number[]>();

  const limited = (ip: string): boolean => {
    const now = deps.now();
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < LIMIT_WINDOW_MS);
    recent.push(now);
    hits.set(ip, recent);
    if (hits.size > 500) for (const [k, v] of hits) if (v.every((t) => now - t >= LIMIT_WINDOW_MS)) hits.delete(k);
    return recent.length > LIMIT_REQUESTS;
  };

  return async function handler(req: Req, res: Res): Promise<void> {
    if (req.method !== 'POST') {
      send(res, 405, { code: 'method', error: 'Use POST.' }, { allow: 'POST' });
      return;
    }
    if (!sameSite(req)) {
      send(res, 403, { code: 'forbidden', error: 'This voice is only for the Helena site.' });
      return;
    }
    const key = deps.getKey();
    if (!key) {
      send(res, 503, { code: 'no-key', error: 'The natural voice is not set up on this server yet.' });
      return;
    }
    const forwarded = header(req, 'x-forwarded-for').split(',')[0].trim();
    if (limited(forwarded || req.socket?.remoteAddress || 'unknown')) {
      send(res, 429, { code: 'rate-limited', error: 'Too many requests. Try again in a few minutes.' }, { 'retry-after': '600' });
      return;
    }
    const checked = validateRequest(await readBody(req));
    if (!checked.ok) {
      send(res, checked.status, checked.body);
      return;
    }
    try {
      const wav = await synthesize(checked.text, checked.voice, key, deps.fetchFn, checked.tone);
      res.statusCode = 200;
      res.setHeader('content-type', 'audio/wav');
      res.setHeader('content-length', wav.byteLength);
      res.setHeader('cache-control', 'no-store');
      res.end(wav);
    } catch (e) {
      const err = e instanceof TtsError ? e : new TtsError(502, 'upstream', 'The voice service had a problem.');
      // Only the status number is logged: never the key, never the text.
      console.error(`tts failed: ${err.status} ${err.code}`);
      send(res, err.status, { code: err.code, error: err.message }, err.retryAfter ? { 'retry-after': err.retryAfter } : {});
    }
  };
}

declare const process: { env: Record<string, string | undefined> };

export default createHandler({
  fetchFn: (url, init) => fetch(url, init),
  getKey: () => process.env.GEMINI_API_KEY,
  now: () => Date.now(),
});
