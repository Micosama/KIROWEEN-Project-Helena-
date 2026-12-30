import { DEFAULT_TONE, type ToneId } from './tones.ts';

/**
 * Browser side of the natural voice: how a passage is split into requests, how audio is cached,
 * how pre-generated demo audio is found, and how a request to /api/tts is made and judged.
 * Pure helpers and small classes, all with injectable pieces so they can be tested in Node.
 *
 * The matching server is api/tts.ts. The constants below must match it (a test checks that).
 */

export const MAX_REQUEST_CHARS = 1200;
/** At most this many requests per passage, to stay inside free-tier limits. */
export const MAX_REQUESTS = 2;
export const DEFAULT_VOICE = 'Algenib';

export const TTS_URL = '/api/tts';
export const MANIFEST_URL = '/audio/manifest.json';
export const CACHE_NAME = 'helena-tts-v1';
/** Bump to throw away every cached clip, for example after changing the narrator style. */
const CACHE_VERSION = 'v1';

/** The only wording shown to the user when the natural voice is not used. */
export const FALLBACK_NOTE = 'Using the basic voice.';

// ----------------------------------------------------------------- failures

export type FailureReason =
  | 'offline'
  | 'timeout'
  | 'rate-limited'
  | 'no-key'
  | 'server'
  | 'bad-audio'
  | 'too-long'
  | 'blocked'
  | 'playback';

export class TtsFailure extends Error {
  reason: FailureReason;
  constructor(reason: FailureReason) {
    super(reason);
    this.reason = reason;
  }
}

// ------------------------------------------------------ splitting a passage

export interface Part {
  text: string;
  /** Offsets of this part inside the original passage text. */
  start: number;
  end: number;
}

/**
 * Splits a passage into the requests to send: one if it fits, otherwise two, cut at a paragraph or
 * sentence end near the middle. Returns null when it would need more than MAX_REQUESTS.
 */
export function planRequests(text: string): Part[] | null {
  const lead = text.length - text.trimStart().length;
  const t = text.trim();
  if (t.length === 0) return [];
  if (t.length <= MAX_REQUEST_CHARS) return [{ text: t, start: lead, end: lead + t.length }];
  if (t.length > MAX_REQUEST_CHARS * MAX_REQUESTS) return null;

  const lowest = t.length - MAX_REQUEST_CHARS; // the second part must fit too
  const highest = MAX_REQUEST_CHARS;
  const middle = t.length / 2;
  let cut = -1;
  let bestScore = Infinity;
  for (const m of t.matchAll(/\n\s*\n|[.!?]["'”’)\]]*\s+/g)) {
    const at = (m.index ?? 0) + m[0].length;
    if (at < lowest || at > highest) continue;
    const score = Math.abs(at - middle) - (m[0].includes('\n') ? 200 : 0); // prefer a paragraph break
    if (score < bestScore) {
      bestScore = score;
      cut = at;
    }
  }
  if (cut < 0) {
    cut = t.lastIndexOf(' ', highest);
    if (cut < lowest) cut = highest;
  }
  const first = t.slice(0, cut).trim();
  const rest = t.slice(cut);
  const second = rest.trim();
  return [
    { text: first, start: lead, end: lead + first.length },
    { text: second, start: lead + cut + (rest.length - rest.trimStart().length), end: lead + t.length },
  ];
}

/** Which chunk (by cumulative weight) is being spoken when `fraction` of the audio has played. */
export function chunkAtProgress(weights: number[], from: number, to: number, fraction: number): number {
  const total = weights.slice(from, to).reduce((a, b) => a + b, 0);
  if (total <= 0 || to <= from) return from;
  const target = Math.min(Math.max(fraction, 0), 0.9999) * total;
  let sum = 0;
  for (let i = from; i < to; i += 1) {
    sum += weights[i];
    if (target < sum) return i;
  }
  return to - 1;
}

// ------------------------------------------------------------------ hashing

/** SHA-256 as hex. Falls back to a small non-cryptographic hash where crypto.subtle is missing. */
export async function sha256Hex(s: string): Promise<string> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (subtle) {
      const digest = await subtle.digest('SHA-256', new TextEncoder().encode(s));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    /* fall through */
  }
  // cyrb53: fine for telling cache entries apart
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `f${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16)}`;
}

/** The cache key for one request: the voice, the reading tone and the exact text. */
export function cacheKey(voice: string, tone: ToneId, text: string): Promise<string> {
  return sha256Hex(`${CACHE_VERSION}|${voice}|${tone}|${text}`);
}

// ------------------------------------------------------------------- caches

export interface AudioStore {
  get(key: string): Promise<Blob | null>;
  put(key: string, blob: Blob): Promise<void>;
}

/** Lives until the tab closes. Nothing is written to the device. */
export function memoryStore(): AudioStore {
  const map = new Map<string, Blob>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async put(key, blob) {
      map.set(key, blob);
    },
  };
}

/**
 * Keeps clips on this device with the Cache API so a replay makes no request, even in a later visit.
 * Every call is wrapped in try/catch: if the browser blocks it, it quietly does nothing.
 */
export function cacheApiStore(name = CACHE_NAME): AudioStore {
  const url = (key: string) => `/__helena-tts/${key}`;
  return {
    async get(key) {
      try {
        if (typeof caches === 'undefined') return null;
        const cache = await caches.open(name);
        const hit = await cache.match(url(key));
        return hit ? await hit.blob() : null;
      } catch {
        return null;
      }
    },
    async put(key, blob) {
      try {
        if (typeof caches === 'undefined') return;
        const cache = await caches.open(name);
        await cache.put(url(key), new Response(blob, { headers: { 'content-type': 'audio/wav' } }));
      } catch {
        /* storage blocked or full: ignore */
      }
    },
  };
}

// --------------------------------------------- pre-generated demo audio

/** public/audio/manifest.json, written by scripts/prewarm-tts.ts. Maps a passage's hash to its audio files. */
export interface Manifest {
  version: 1;
  model: string;
  voice: string;
  items: Record<string, string[]>;
}

export function parseManifest(json: unknown): Manifest | null {
  if (typeof json !== 'object' || json === null) return null;
  const m = json as Partial<Manifest>;
  if (m.version !== 1 || typeof m.items !== 'object' || m.items === null) return null;
  for (const files of Object.values(m.items)) {
    if (!Array.isArray(files) || files.length === 0 || files.some((f) => typeof f !== 'string' || !f.startsWith('/audio/'))) return null;
  }
  return { version: 1, model: String(m.model ?? ''), voice: String(m.voice ?? ''), items: m.items };
}

// -------------------------------------------------------- calling the server

export interface ResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  blob(): Promise<Blob>;
}
export type FetchFn = (input: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<ResponseLike>;

const REQUEST_TIMEOUT_MS = 60_000;

/** Asks /api/tts for one clip. Throws a TtsFailure that says why, so the screen can fall back. */
export async function requestAudio(text: string, voice: string, fetchFn: FetchFn, timeoutMs = REQUEST_TIMEOUT_MS, tone: ToneId = DEFAULT_TONE): Promise<Blob> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res: ResponseLike;
  try {
    res = await fetchFn(TTS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, voice, tone }),
      signal: controller.signal,
    });
  } catch (e) {
    throw new TtsFailure(e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'offline');
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    let code = '';
    try {
      code = String(((await res.json()) as { code?: unknown }).code ?? '');
    } catch {
      /* not JSON, for example a 404 page when there is no server function */
    }
    if (res.status === 429 || code === 'rate-limited') throw new TtsFailure('rate-limited');
    if (code === 'no-key' || res.status === 404) throw new TtsFailure('no-key');
    if (res.status === 413 || code === 'too-long') throw new TtsFailure('too-long');
    throw new TtsFailure('server');
  }

  const blob = await res.blob();
  if (blob.size < 1000) throw new TtsFailure('bad-audio');
  return blob;
}
