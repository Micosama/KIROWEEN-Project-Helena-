import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_VOICE as SERVER_DEFAULT_VOICE,
  ENDPOINT,
  MAX_TEXT_CHARS,
  MODEL,
  NARRATOR_STYLE,
  VOICES,
  addPauseTags,
  buildInteraction,
  createHandler,
  extractAudio,
  pcmToWav,
  sameSite,
  synthesize,
  toWav,
  validateRequest,
} from '../../api/tts.ts';
import type { FetchLike } from '../../api/tts.ts';
import { FRANKENSTEIN_CHAPTERS } from '../demo/frankenstein.ts';
import { GeminiEngine } from './geminiEngine.ts';
import type { Player } from './geminiEngine.ts';
import { planSpeech } from './narration.ts';
import { cleanBookText, findTopPassage } from './tension.ts';
import {
  DEFAULT_VOICE,
  FALLBACK_NOTE,
  MAX_REQUESTS,
  MAX_REQUEST_CHARS,
  TtsFailure,
  cacheApiStore,
  cacheKey,
  chunkAtProgress,
  memoryStore,
  parseManifest,
  planRequests,
  requestAudio,
  sha256Hex,
} from './ttsClient.ts';
import type { FetchFn, Manifest, ResponseLike } from './ttsClient.ts';
import { createEngine } from './voiceEngine.ts';
import type { Narration, NarrationHandlers, SpeakOptions, VoiceEngine } from './voiceEngine.ts';

const KEY = 'test-key-SECRET-9f3a';
/** The server returns plain Uint8Arrays. Tests use Buffer for its helpers. */
const buf = (u: Uint8Array): Buffer => Buffer.from(u);
const SECRET_TEXT = 'The lamp guttered and the corpse of the fiend lay still in the zebra-striped dark.';

// ================================================================= server

test('the server and the client agree on the limits and the default voice', () => {
  assert.equal(MAX_TEXT_CHARS, MAX_REQUEST_CHARS);
  assert.equal(SERVER_DEFAULT_VOICE, DEFAULT_VOICE);
  assert.equal(MAX_REQUESTS, 2);
});

test('model, endpoint and voices come from Google docs, not guesses', () => {
  assert.equal(MODEL, 'gemini-3.8-flash-tts');
  assert.equal(ENDPOINT, 'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(VOICES.length, 30);
  assert.equal(new Set(VOICES).size, 30);
  for (const v of ['Kore', 'Puck', 'Charon', 'Enceladus', 'Algenib', 'Sulafat', 'Zubenelgenubi']) assert.ok(VOICES.includes(v as never), v);
  assert.ok(VOICES.includes(SERVER_DEFAULT_VOICE as never));
});

test('requests are validated with clear messages', () => {
  const ok = validateRequest({ text: '  Hello there.  ' });
  assert.deepEqual(ok, { ok: true, text: 'Hello there.', voice: SERVER_DEFAULT_VOICE, tone: 'scary' });
  assert.deepEqual(validateRequest({ text: 'Hi', voice: 'kore' }), { ok: true, text: 'Hi', voice: 'Kore', tone: 'scary' });

  for (const bad of [null, 'text', 42, {}, { text: '' }, { text: '   ' }, { text: 7 }]) {
    const r = validateRequest(bad);
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.status, 400);
      assert.equal(r.body.code, 'bad-request');
    }
  }
  const long = validateRequest({ text: 'a'.repeat(MAX_TEXT_CHARS + 1) });
  assert.equal(long.ok, false);
  if (!long.ok) {
    assert.equal(long.status, 413);
    assert.equal(long.body.code, 'too-long');
    assert.match(long.body.error, /too long/);
    assert.match(long.body.error, /1200/);
  }
  assert.equal(validateRequest({ text: 'a'.repeat(MAX_TEXT_CHARS) }).ok, true);
  const voice = validateRequest({ text: 'Hi', voice: 'NotAVoice' });
  assert.equal(voice.ok, false);
  if (!voice.ok) assert.equal(voice.body.code, 'bad-voice');
});

test('the request follows the current Gemini 3.8 TTS format', () => {
  const body = buildInteraction('First paragraph.\n\nSecond one -- with a dash.', 'Algenib') as {
    model: string;
    input: Array<{ type: string; text: string; annotations: Array<{ type: string; style: string }> }>;
    response_format: { type: string };
    generation_config: { speech_config: Array<{ voice: string }> };
    store: boolean;
  };
  assert.equal(body.model, 'gemini-3.8-flash-tts');
  assert.deepEqual(body.response_format, { type: 'audio' });
  assert.deepEqual(body.generation_config.speech_config, [{ voice: 'Algenib' }]);
  assert.equal(body.store, false, 'asks Google not to keep it');
  const part = body.input[0];
  assert.equal(part.type, 'text');
  // the direction is in speech_metadata, never in the spoken text
  assert.equal(part.annotations[0].type, 'speech_metadata');
  assert.equal(part.annotations[0].style, NARRATOR_STYLE);
  assert.match(NARRATOR_STYLE, /low, slow, ominous/);
  assert.match(NARRATOR_STYLE, /pause/);
  assert.ok(!part.text.includes('ominous') && !part.text.includes('narrator'), 'style words are not spoken');
  assert.equal(part.text, 'First paragraph. <long pause> Second one <short pause> with a dash.');
});

test('pause tags only go where the passage has paragraph breaks or dashes', () => {
  assert.equal(addPauseTags('One. Two!'), 'One. Two!');
  assert.equal(addPauseTags('A\n\n\nB'), 'A <long pause> B');
  assert.equal(addPauseTags('wait\u2014what'), 'wait <short pause> what');
});

// A WAV is a complete audio file. Raw PCM needs a header before a browser can play it.
const pcm = Buffer.from(Array.from({ length: 4800 }, (_, i) => (i * 7) % 256));

test('raw PCM is wrapped in a correct WAV header', () => {
  const wav = buf(pcmToWav(pcm, 24000));
  assert.equal(wav.length, 44 + pcm.length);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.readUInt32LE(4), 36 + pcm.length);
  assert.equal(wav.toString('ascii', 8, 16), 'WAVEfmt ');
  assert.equal(wav.readUInt16LE(20), 1, 'PCM');
  assert.equal(wav.readUInt16LE(22), 1, 'mono');
  assert.equal(wav.readUInt32LE(24), 24000);
  assert.equal(wav.readUInt32LE(28), 48000, 'byte rate');
  assert.equal(wav.readUInt16LE(34), 16, 'bits');
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(40), pcm.length);
  assert.ok(wav.subarray(44).equals(pcm));
});

const stepsWith = (part: Record<string, unknown>) => ({
  id: 'x',
  status: 'completed',
  steps: [
    { type: 'user_input', content: [{ type: 'text', text: 'hi' }] },
    { type: 'model_output', content: [{ type: 'text', text: 'a note' }, { type: 'audio', ...part }] },
  ],
});

test('audio is found in steps, whether the API sends a WAV or raw PCM', () => {
  const wav = buf(pcmToWav(pcm));
  const a = extractAudio(stepsWith({ data: wav.toString('base64'), mime_type: 'audio/wav' }));
  assert.ok(a);
  assert.ok(buf(toWav(a)).equals(wav), 'a complete WAV passes through unchanged');

  const b = extractAudio(stepsWith({ data: pcm.toString('base64'), mime_type: 'audio/l16;codec=pcm;rate=16000' }));
  assert.ok(b);
  assert.equal(b.sampleRate, 16000, 'the rate is read from the mime type');
  const wrapped = buf(toWav(b));
  assert.equal(wrapped.readUInt32LE(24), 16000);
  assert.equal(wrapped.length, 44 + pcm.length);

  const c = extractAudio(stepsWith({ data: pcm.toString('base64'), mime_type: 'audio/l16', sample_rate: 22050 }));
  assert.equal(c?.sampleRate, 22050);
  const d = extractAudio(stepsWith({ data: pcm.toString('base64') }));
  assert.equal(d?.sampleRate, 24000, 'defaults to 24 kHz');
  assert.equal(extractAudio({ output_audio: { type: 'audio', data: pcm.toString('base64') } })?.data.length, pcm.length);
});

test('a response with no audio is recognised as such', () => {
  for (const json of [null, 'x', {}, { steps: [] }, { steps: [{ type: 'model_output', content: [{ type: 'text', text: 'no' }] }] }, stepsWith({ data: '' })]) {
    assert.equal(extractAudio(json), null);
  }
});

// ------------------------------------------------------------- the handler

interface FakeRes {
  statusCode: number;
  headers: Record<string, string | number>;
  body: string | Uint8Array;
  setHeader(n: string, v: string | number): void;
  end(b?: string | Uint8Array): void;
}
function fakeRes(): FakeRes {
  const r: FakeRes = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(n, v) {
      r.headers[n.toLowerCase()] = v;
    },
    end(b) {
      r.body = b ?? '';
    },
  };
  return r;
}
const req = (over: Record<string, unknown> = {}) => ({
  method: 'POST',
  headers: { host: 'helena.example', origin: 'https://helena.example', 'sec-fetch-site': 'same-origin', 'x-forwarded-for': '1.2.3.4' } as Record<string, string>,
  body: { text: SECRET_TEXT },
  ...over,
});

interface Upstream {
  status?: number;
  json?: unknown;
  retryAfter?: string;
  throws?: Error;
}
function fakeUpstream(u: Upstream = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) as Record<string, unknown> });
    if (u.throws) throw u.throws;
    const status = u.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (n: string) => (n.toLowerCase() === 'retry-after' ? u.retryAfter ?? null : null) },
      json: async () => u.json ?? stepsWith({ data: buf(pcmToWav(pcm)).toString('base64'), mime_type: 'audio/wav' }),
    };
  };
  return { fn, calls };
}

/** Records everything written to the console while `run` executes. */
async function withLogs<T>(run: () => Promise<T>): Promise<{ result: T; logs: string }> {
  const lines: string[] = [];
  const saved = { log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug };
  for (const k of Object.keys(saved) as Array<keyof typeof saved>) console[k] = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
  try {
    return { result: await run(), logs: lines.join('\n') };
  } finally {
    Object.assign(console, saved);
  }
}

/** `key` is the server's GEMINI_API_KEY. Pass null for "not set" (undefined would pick the default). */
function makeHandler(u: Upstream = {}, key: string | null = KEY) {
  const up = fakeUpstream(u);
  let t = 1_000_000;
  const handler = createHandler({ fetchFn: up.fn, getKey: () => key ?? undefined, now: () => (t += 10) });
  return { handler, up };
}

test('a good request returns a playable WAV and sends the key only in the header', async () => {
  const { handler, up } = makeHandler();
  const res = fakeRes();
  await handler(req(), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'audio/wav');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.ok(res.body instanceof Uint8Array);
  assert.equal(buf(res.body as Uint8Array).toString('ascii', 0, 4), 'RIFF');
  assert.equal(res.headers['content-length'], (res.body as Uint8Array).byteLength);

  assert.equal(up.calls.length, 1);
  assert.equal(up.calls[0].url, ENDPOINT);
  assert.equal(up.calls[0].headers['x-goog-api-key'], KEY);
  assert.ok(!JSON.stringify(up.calls[0].body).includes(KEY), 'the key is not in the body');
  assert.equal(up.calls[0].body.model, MODEL);
});

test('the key and the text never reach a log or a response body', async () => {
  const cases: Array<[string, Upstream, string | null]> = [
    ['ok', {}, KEY],
    ['rate limit', { status: 429, retryAfter: '30' }, KEY],
    ['bad key', { status: 401 }, KEY],
    ['server error', { status: 500 }, KEY],
    ['no audio', { json: { steps: [] } }, KEY],
    ['network error', { throws: new Error(`boom ${KEY} ${SECRET_TEXT}`) }, KEY],
    ['no key', {}, null],
  ];
  for (const [name, upstream, key] of cases) {
    const { handler } = makeHandler(upstream, key);
    const res = fakeRes();
    const { logs } = await withLogs(() => handler(req(), res));
    const out = typeof res.body === 'string' ? res.body : '';
    for (const secret of [KEY, SECRET_TEXT, 'zebra-striped']) {
      assert.ok(!logs.includes(secret), `${name}: logged "${secret}"`);
      assert.ok(!out.includes(secret), `${name}: returned "${secret}"`);
    }
  }
});

test('every failure gives a clear status and a code the page can act on', async () => {
  const run = async (u: Upstream, key: string | null = KEY, r = req()) => {
    const { handler } = makeHandler(u, key);
    const res = fakeRes();
    await withLogs(() => handler(r, res));
    return { status: res.statusCode, body: JSON.parse(String(res.body)) as { code: string; error: string }, headers: res.headers };
  };

  const noKey = await run({}, null);
  assert.equal(noKey.status, 503);
  assert.equal(noKey.body.code, 'no-key');

  const limited = await run({ status: 429, retryAfter: '42' });
  assert.equal(limited.status, 429);
  assert.equal(limited.body.code, 'rate-limited');
  assert.equal(limited.headers['retry-after'], '42');

  assert.deepEqual((await run({ status: 403 })).body.code, 'bad-key');
  assert.deepEqual((await run({ status: 500 })).body.code, 'upstream');
  assert.deepEqual((await run({ json: {} })).body.code, 'no-audio');
  assert.deepEqual((await run({ throws: new Error('down') })).body.code, 'upstream');
  const abort = new Error('aborted');
  abort.name = 'AbortError';
  const timed = await run({ throws: abort });
  assert.equal(timed.status, 504);
  assert.equal(timed.body.code, 'timeout');

  const get = await run({}, KEY, req({ method: 'GET' }));
  assert.equal(get.status, 405);
  const long = await run({}, KEY, req({ body: { text: 'a'.repeat(1201) } }));
  assert.equal(long.status, 413);
  assert.equal(long.body.code, 'too-long');
  const empty = await run({}, KEY, req({ body: {} }));
  assert.equal(empty.status, 400);
  for (const r of [noKey, limited, long, empty]) assert.ok(r.body.error.length > 10);
});

test('another website cannot use the function', () => {
  assert.equal(sameSite(req()), true);
  assert.equal(sameSite(req({ headers: { host: 'helena.example' } })), true, 'no Origin header: a tool, not a browser');
  assert.equal(sameSite(req({ headers: { host: 'helena.example', origin: 'https://evil.example' } })), false);
  assert.equal(sameSite(req({ headers: { host: 'helena.example', 'sec-fetch-site': 'cross-site' } })), false);
});

test('one visitor is limited, so the free quota cannot be drained', async () => {
  const { handler, up } = makeHandler();
  let last = 0;
  for (let i = 0; i < 14; i += 1) {
    const res = fakeRes();
    await handler(req(), res);
    last = res.statusCode;
  }
  assert.equal(last, 429);
  assert.equal(up.calls.length, 12, 'only 12 reached Google');
  const other = fakeRes();
  await handler(req({ headers: { host: 'helena.example', origin: 'https://helena.example', 'x-forwarded-for': '9.9.9.9' } }), other);
  assert.equal(other.statusCode, 200, 'a different visitor is unaffected');
});

test('synthesize can be called directly, as the pre-generation script does', async () => {
  const up = fakeUpstream();
  const wav = await synthesize('Hello there.', 'Kore', KEY, up.fn);
  assert.equal(buf(wav).toString('ascii', 0, 4), 'RIFF');
  assert.equal(up.calls.length, 1);
});

// ================================================================= client

test('a passage is split into one or two requests, never more', () => {
  const sentence = 'The night was dark and the wind was loud over the moor. ';
  const one = sentence.repeat(10);
  assert.deepEqual(planRequests(one)?.map((p) => p.text), [one.trim()]);

  const two = sentence.repeat(25);
  assert.ok(two.length > 1200 && two.length < 2400);
  const parts = planRequests(two);
  assert.equal(parts?.length, 2);
  for (const p of parts ?? []) {
    assert.ok(p.text.length <= MAX_REQUEST_CHARS, `${p.text.length}`);
    assert.equal(two.slice(p.start, p.end), p.text, 'offsets point back into the passage');
  }
  assert.match(parts?.[0].text ?? '', /\.$/, 'the first part ends at a full stop');
  assert.equal(`${parts?.[0].text} ${parts?.[1].text}`, two.trim());

  assert.equal(planRequests(sentence.repeat(50)), null, 'too long for two requests');
  assert.deepEqual(planRequests('   '), []);
});

test('a paragraph break is the preferred place to split', () => {
  const a = 'First paragraph sentence one. '.repeat(21).trim();
  const b = 'Second paragraph sentence two. '.repeat(21).trim();
  const text = `${a}\n\n${b}`;
  const parts = planRequests(text);
  assert.equal(parts?.length, 2);
  assert.equal(parts?.[0].text, a);
  assert.equal(parts?.[1].text, b);
});

test('the real demo passages need one or two requests', () => {
  for (const ch of FRANKENSTEIN_CHAPTERS) {
    const passage = findTopPassage(cleanBookText(ch.text));
    assert.ok(passage);
    const parts = planRequests(passage.text);
    assert.ok(parts && parts.length >= 1 && parts.length <= MAX_REQUESTS, `${ch.id}: ${parts?.length}`);
    for (const p of parts) assert.ok(p.text.length <= MAX_TEXT_CHARS, `${ch.id}: ${p.text.length} chars`);
  }
});

test('highlighting follows the audio: the chunk is chosen by how much has played', () => {
  const weights = [10, 10, 20, 10];
  assert.equal(chunkAtProgress(weights, 0, 4, 0), 0);
  assert.equal(chunkAtProgress(weights, 0, 4, 0.19), 0);
  assert.equal(chunkAtProgress(weights, 0, 4, 0.21), 1);
  assert.equal(chunkAtProgress(weights, 0, 4, 0.5), 2);
  assert.equal(chunkAtProgress(weights, 0, 4, 0.99), 3);
  assert.equal(chunkAtProgress(weights, 0, 4, 5), 3, 'clamped');
  assert.equal(chunkAtProgress(weights, 2, 4, 0), 2, 'works for the second half');
  assert.equal(chunkAtProgress(weights, 2, 4, 0.7), 3);
});

test('hashes are stable and depend on the voice and the text', async () => {
  assert.equal(await sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  const a = await cacheKey('Algenib', 'scary', 'Hello');
  assert.equal(a, await cacheKey('Algenib', 'scary', 'Hello'));
  assert.notEqual(a, await cacheKey('Kore', 'scary', 'Hello'));
  assert.notEqual(a, await cacheKey('Algenib', 'scary', 'Hello!'));
  assert.notEqual(a, await cacheKey('Algenib', 'preaching', 'Hello'), 'the tone is part of the key');
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('the audio stores work, and a blocked Cache API never throws', async () => {
  const mem = memoryStore();
  assert.equal(await mem.get('k'), null);
  const blob = new Blob([new Uint8Array(10)]);
  await mem.put('k', blob);
  assert.equal(await mem.get('k'), blob);

  // no `caches` at all, as in Node or some private modes
  const none = cacheApiStore();
  assert.equal(await none.get('k'), null);
  await none.put('k', blob);

  // a Cache API that throws on every call
  (globalThis as unknown as { caches: unknown }).caches = { open: async () => { throw new Error('blocked'); } };
  try {
    assert.equal(await cacheApiStore().get('k'), null);
    await cacheApiStore().put('k', blob);
  } finally {
    delete (globalThis as unknown as { caches?: unknown }).caches;
  }
});

test('the pre-generated manifest is checked before it is trusted', () => {
  const good = { version: 1, model: MODEL, voice: 'Algenib', items: { abc: ['/audio/ch05-1.wav'] } };
  assert.deepEqual(parseManifest(good)?.items, good.items);
  for (const bad of [null, [], {}, { version: 2, items: {} }, { version: 1 }, { version: 1, items: { a: [] } }, { version: 1, items: { a: ['https://evil.example/x.wav'] } }, { version: 1, items: { a: [3] } }]) {
    assert.equal(parseManifest(bad), null);
  }
});

// ------------------------------------------------------------ requestAudio

const BIG = () => new Blob([new Uint8Array(5000)], { type: 'audio/wav' });
function response(over: Partial<ResponseLike> & { code?: string } = {}): ResponseLike {
  return {
    ok: over.ok ?? true,
    status: over.status ?? 200,
    json: over.json ?? (async () => ({ code: over.code })),
    blob: over.blob ?? (async () => BIG()),
  };
}
const reasonOf = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return 'no failure';
  } catch (e) {
    return e instanceof TtsFailure ? e.reason : `other: ${String(e)}`;
  }
};

test('each way the request can fail is named, so the page can fall back', async () => {
  assert.equal((await requestAudio('Hi', 'Algenib', async () => response())).size, 5000);
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ ok: false, status: 429, code: 'rate-limited' }))), 'rate-limited');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ ok: false, status: 503, code: 'no-key' }))), 'no-key');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ ok: false, status: 404, json: async () => { throw new Error('html'); } }))), 'no-key', 'no server function deployed');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ ok: false, status: 413, code: 'too-long' }))), 'too-long');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ ok: false, status: 502, code: 'upstream' }))), 'server');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => response({ blob: async () => new Blob([new Uint8Array(10)]) }))), 'bad-audio');
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', async () => { throw new TypeError('Failed to fetch'); })), 'offline');

  const never: FetchFn = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    });
  assert.equal(await reasonOf(requestAudio('Hi', 'Algenib', never, 20)), 'timeout');
});

test('the request body and URL are what the server expects', async () => {
  let seen: { url: string; body: unknown; method?: string } | null = null;
  await requestAudio('Hello there.', 'Kore', async (url, init) => {
    seen = { url, body: JSON.parse(init?.body ?? '{}'), method: init?.method };
    return response();
  });
  assert.deepEqual(seen, { url: '/api/tts', body: { text: 'Hello there.', voice: 'Kore', tone: 'scary' }, method: 'POST' });
});

// ================================================================== engine

class FakePlayer implements Player {
  src = '';
  currentTime = 0;
  duration = 8;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  ontimeupdate: (() => void) | null = null;
  played: string[] = [];
  mode: 'ok' | 'blocked' | 'error-on-second' = 'ok';
  paused = false;
  async play() {
    const src = this.src;
    if (src.startsWith('data:')) return; // the silent unlock clip
    this.played.push(src);
    if (this.mode === 'blocked') throw Object.assign(new Error('blocked'), { name: 'NotAllowedError' });
    if (this.mode === 'error-on-second' && this.played.length === 2) {
      setTimeout(() => this.onerror?.(), 0);
      return;
    }
    setTimeout(() => {
      this.currentTime = this.duration * 0.5;
      this.ontimeupdate?.();
      this.currentTime = this.duration;
      this.ontimeupdate?.();
      this.onended?.();
    }, 0);
  }
  pause() {
    this.paused = true;
  }
}

class FakeBasic implements VoiceEngine {
  id = 'basic';
  label = 'Basic';
  spoken: Array<{ text: string; options?: SpeakOptions; handlers: NarrationHandlers }> = [];
  unlocks = 0;
  stopped = 0;
  available() {
    return true;
  }
  async prepare() {
    return { voice: 'basic' };
  }
  plan(text: string) {
    return planSpeech(text);
  }
  unlock() {
    this.unlocks += 1;
  }
  speak(text: string, handlers: NarrationHandlers, options?: SpeakOptions): Narration {
    this.spoken.push({ text, options, handlers });
    return { stop: () => void (this.stopped += 1) };
  }
}

interface Rig {
  engine: GeminiEngine;
  basic: FakeBasic;
  player: FakePlayer;
  calls: Array<{ url: string; body: { text: string; voice: string } }>;
  session: ReturnType<typeof memoryStore>;
  persistent: ReturnType<typeof memoryStore>;
  setOnline(v: boolean): void;
  setServer(r: (n: number) => ResponseLike | Error): void;
  statics: string[];
}

function rig(opts: { manifest?: Manifest | null } = {}): Rig {
  const basic = new FakeBasic();
  const player = new FakePlayer();
  const calls: Rig['calls'] = [];
  const statics: string[] = [];
  const session = memoryStore();
  const persistent = memoryStore();
  let online = true;
  let server: (n: number) => ResponseLike | Error = () => response();
  const fetchFn: FetchFn = async (url, init) => {
    calls.push({ url, body: JSON.parse(init?.body ?? '{}') });
    const r = server(calls.length);
    if (r instanceof Error) throw r;
    return r;
  };
  let n = 0;
  const engine = new GeminiEngine(basic, {
    fetchFn,
    session,
    persistent,
    createPlayer: () => player,
    createUrl: () => `blob:fake-${(n += 1)}`,
    revokeUrl: () => undefined,
    online: () => online,
    manifest: async () => opts.manifest ?? null,
    loadStatic: async (url) => {
      statics.push(url);
      return BIG();
    },
  });
  return {
    engine,
    basic,
    player,
    calls,
    session,
    persistent,
    statics,
    setOnline: (v) => void (online = v),
    setServer: (f) => void (server = f),
  };
}

interface Events {
  log: string[];
  fallbackNote?: string;
  fallbackReason?: string;
  done: Promise<void>;
  handlers: NarrationHandlers;
}
function events(): Events {
  const log: string[] = [];
  let finish!: () => void;
  const done = new Promise<void>((r) => (finish = r));
  const ev: Events = {
    log,
    done,
    handlers: {
      onChunk: (i) => log.push(`chunk:${i}`),
      onEnd: () => {
        log.push('end');
        finish();
      },
      onError: (m) => {
        log.push(`error:${m}`);
        finish();
      },
      onPreparing: () => log.push('preparing'),
      onFallback: (note, reason) => {
        ev.fallbackNote = note;
        ev.fallbackReason = reason;
        log.push(`fallback:${reason}`);
        finish();
      },
    },
  };
  return ev;
}

const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const PASSAGE = 'It was night. Who goes there? Stop!';

test('natural voice: prepares, requests once, plays the audio and never touches the basic voice', async () => {
  const r = rig();
  const ev = events();
  r.engine.speak(PASSAGE, ev.handlers);
  await ev.done;

  assert.equal(r.calls.length, 1);
  assert.deepEqual(r.calls[0].body, { text: PASSAGE, voice: 'Algenib', tone: 'scary' });
  assert.equal(ev.log[0], 'preparing');
  assert.ok(ev.log.includes('chunk:0'));
  assert.equal(ev.log[ev.log.length - 1], 'end');
  assert.deepEqual(r.player.played, ['blob:fake-1']);
  assert.equal(r.basic.spoken.length, 0, 'the basic voice stayed quiet');
  assert.equal(r.basic.unlocks, 1, 'the basic voice was unlocked inside the tap, just in case');
  assert.equal(ev.fallbackNote, undefined);
});

test('the highlight moves through the passage as the audio plays', async () => {
  const r = rig();
  const ev = events();
  r.engine.speak(PASSAGE, ev.handlers);
  await ev.done;
  const chunks = ev.log.filter((l) => l.startsWith('chunk')).map((l) => Number(l.split(':')[1]));
  assert.equal(chunks[0], 0);
  assert.equal(chunks[chunks.length - 1], planSpeech(PASSAGE).length - 1);
  assert.deepEqual(chunks, [...chunks].sort((a, b) => a - b), 'only moves forward');
});

test('a replay uses the cache and makes no new request', async () => {
  const r = rig();
  const first = events();
  r.engine.speak(PASSAGE, first.handlers);
  await first.done;
  assert.equal(r.calls.length, 1);

  const second = events();
  r.engine.speak(PASSAGE, second.handlers);
  await second.done;
  assert.equal(r.calls.length, 1, 'no second request');
  assert.equal(second.log[second.log.length - 1], 'end');
  assert.equal(r.player.played.length, 2);

  // even with no connection at all
  r.setOnline(false);
  const third = events();
  r.engine.speak(PASSAGE, third.handlers);
  await third.done;
  assert.equal(third.fallbackNote, undefined, 'cached audio needs no network');
  assert.equal(r.basic.spoken.length, 0);
});

test('audio is kept on the device only for built-in demo text, never for pasted text', async () => {
  const pasted = rig();
  const a = events();
  pasted.engine.speak(PASSAGE, a.handlers, { persist: false });
  await a.done;
  const key = await cacheKey('Algenib', 'scary', PASSAGE);
  assert.ok(await pasted.session.get(key), 'kept for this visit');
  assert.equal(await pasted.persistent.get(key), null, 'not written to the device');

  const demo = rig();
  const b = events();
  demo.engine.speak(PASSAGE, b.handlers, { persist: true });
  await b.done;
  assert.ok(await demo.persistent.get(key), 'demo text is kept on the device');
});

test('pre-generated demo audio is used first, so the demo works with no quota', async () => {
  const manifest: Manifest = { version: 1, model: MODEL, voice: 'Algenib', items: { [await sha256Hex(PASSAGE)]: ['/audio/demo-1.wav'] } };
  const r = rig({ manifest });
  const ev = events();
  r.engine.speak(PASSAGE, ev.handlers);
  await ev.done;
  assert.deepEqual(r.statics, ['/audio/demo-1.wav']);
  assert.equal(r.calls.length, 0, 'no request to /api/tts');
  assert.equal(ev.log[ev.log.length - 1], 'end');

  // text that is not in the manifest still goes to the server
  const other = events();
  r.engine.speak('A different passage entirely, with other words.', other.handlers);
  await other.done;
  assert.equal(r.calls.length, 1);
});

test('ANY failure falls back to the basic voice with the note "Using the basic voice."', async () => {
  const failures: Array<[string, string, (r: Rig) => void]> = [
    ['no key on the server', 'no-key', (r) => r.setServer(() => response({ ok: false, status: 503, code: 'no-key' }))],
    ['rate limit', 'rate-limited', (r) => r.setServer(() => response({ ok: false, status: 429, code: 'rate-limited' }))],
    ['server error', 'server', (r) => r.setServer(() => response({ ok: false, status: 502, code: 'upstream' }))],
    ['no server function (404)', 'no-key', (r) => r.setServer(() => response({ ok: false, status: 404, json: async () => { throw new Error('html'); } }))],
    ['network error', 'offline', (r) => r.setServer(() => new TypeError('Failed to fetch'))],
    ['offline', 'offline', (r) => r.setOnline(false)],
    ['unusable audio', 'bad-audio', (r) => r.setServer(() => response({ blob: async () => new Blob([new Uint8Array(5)]) }))],
  ];
  for (const [name, reason, setup] of failures) {
    const r = rig();
    setup(r);
    const ev = events();
    r.engine.speak(PASSAGE, ev.handlers, { persist: true });
    await ev.done;
    assert.equal(ev.fallbackNote, FALLBACK_NOTE, name);
    assert.equal(FALLBACK_NOTE, 'Using the basic voice.');
    assert.equal(ev.fallbackReason, reason, name);
    assert.equal(r.basic.spoken.length, 1, `${name}: basic voice took over`);
    assert.equal(r.basic.spoken[0].text, PASSAGE, `${name}: reads the whole passage`);
    assert.equal(r.basic.spoken[0].options?.persist, true);
    assert.equal(r.player.played.length, 0, `${name}: nothing played`);
  }
});

test('a passage that is too long for two requests goes straight to the basic voice', async () => {
  const r = rig();
  const ev = events();
  r.engine.speak('The night was dark and the wind was loud over the moor. '.repeat(50), ev.handlers);
  await ev.done;
  assert.equal(r.calls.length, 0, 'no request is made');
  assert.equal(ev.fallbackReason, 'too-long');
  assert.equal(r.basic.spoken.length, 1);
});

test('when the browser blocks audio, the basic voice takes over', async () => {
  const r = rig();
  r.player.mode = 'blocked';
  const ev = events();
  r.engine.speak(PASSAGE, ev.handlers);
  await ev.done;
  assert.equal(ev.fallbackReason, 'blocked');
  assert.equal(ev.fallbackNote, FALLBACK_NOTE);
  assert.equal(r.basic.spoken.length, 1);
});

test('a longer passage is two requests, played in order', async () => {
  const text = 'The night was dark and the wind was loud over the moor. '.repeat(25).trim();
  const r = rig();
  const ev = events();
  r.engine.speak(text, ev.handlers);
  await ev.done;
  assert.equal(r.calls.length, 2, 'at most two requests');
  assert.ok(r.calls.every((c) => c.body.text.length <= 1200));
  assert.equal(r.player.played.length, 2);
  assert.equal(ev.log[ev.log.length - 1], 'end');
});

test('if the audio breaks half way, the basic voice carries on from where it got to', async () => {
  const text = 'The night was dark and the wind was loud over the moor. '.repeat(25).trim();
  const r = rig();
  r.player.mode = 'error-on-second';
  const ev = events();
  r.engine.speak(text, ev.handlers);
  await ev.done;
  assert.equal(ev.fallbackReason, 'playback');
  assert.equal(r.basic.spoken.length, 1);
  const rest = r.basic.spoken[0].text;
  assert.ok(rest.length < text.length, 'only the unread part is spoken again');
  assert.ok(text.endsWith(rest), 'it is the end of the passage');
  // chunk numbers are shifted so the highlight stays in the right place
  r.basic.spoken[0].handlers.onChunk(0);
  const last = ev.log.filter((l) => l.startsWith('chunk')).pop();
  assert.ok(Number(last?.split(':')[1]) > 0);
});

test('stop() ends everything, even before the audio is ready', async () => {
  const r = rig();
  r.setServer(() => response());
  const ev = events();
  const narration = r.engine.speak(PASSAGE, ev.handlers);
  narration.stop();
  await wait(40);
  assert.equal(r.player.played.length, 0);
  assert.equal(r.basic.spoken.length, 0);
  assert.ok(!ev.log.includes('end'));
  assert.equal(r.player.paused, true);
});

test('createEngine: natural gives the Gemini voice, otherwise the basic one', () => {
  assert.equal(createEngine({ natural: true }).id, 'gemini-tts');
  assert.equal(createEngine().id, 'speech-synthesis');
  assert.equal(createEngine({ natural: false }).id, 'speech-synthesis');
});

test('tones: the tone is sent and cached separately, and demo audio is used for Scary only', async () => {
  const manifest: Manifest = { version: 1, model: MODEL, voice: 'Algenib', items: { [await sha256Hex(PASSAGE)]: ['/audio/demo-1.wav'] } };

  const scary = rig({ manifest });
  const a = events();
  scary.engine.speak(PASSAGE, a.handlers, { persist: true, tone: 'scary' });
  await a.done;
  assert.equal(scary.calls.length, 0, 'Scary uses the pre-generated clip');
  assert.equal(scary.statics.length, 1);

  const preach = rig({ manifest });
  const b = events();
  preach.engine.speak(PASSAGE, b.handlers, { persist: true, tone: 'preaching' });
  await b.done;
  assert.equal(preach.statics.length, 0, 'demo audio is Scary, so it is not used for another tone');
  assert.equal(preach.calls.length, 1);
  assert.deepEqual(preach.calls[0].body, { text: PASSAGE, voice: 'Algenib', tone: 'preaching' });
  assert.ok(await preach.session.get(await cacheKey('Algenib', 'preaching', PASSAGE)));
  assert.equal(await preach.session.get(await cacheKey('Algenib', 'scary', PASSAGE)), null);

  // replay in the same tone makes no new request; another tone does
  const c = events();
  preach.engine.speak(PASSAGE, c.handlers, { tone: 'preaching' });
  await c.done;
  assert.equal(preach.calls.length, 1);
  const d = events();
  preach.engine.speak(PASSAGE, d.handlers, { tone: 'normal' });
  await d.done;
  assert.equal(preach.calls.length, 2);
});

test('tones: when the natural voice fails, the basic voice is asked for the same tone', async () => {
  const r = rig();
  r.setServer(() => response({ ok: false, status: 503, code: 'no-key' }));
  const ev = events();
  r.engine.speak(PASSAGE, ev.handlers, { tone: 'projecting' });
  await ev.done;
  assert.equal(ev.fallbackNote, 'Using the basic voice.');
  assert.equal(r.basic.spoken[0].options?.tone, 'projecting');
});
