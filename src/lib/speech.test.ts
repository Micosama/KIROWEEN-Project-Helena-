import test from 'node:test';
import assert from 'node:assert/strict';

// A stand-in for the browser's speech recognition that the tests can drive by hand.
interface Fired {
  [index: number]: { transcript: string };
  isFinal: boolean;
}

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  static throwOnStart = false;
  continuous = false;
  interimResults = false;
  lang = '';
  starts = 0;
  stops = 0;
  neverEnds = false;
  onstart: (() => void) | null = null;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Fired> }) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;

  constructor() {
    FakeRecognition.instances.push(this);
  }
  start() {
    if (FakeRecognition.throwOnStart) throw new Error('InvalidStateError');
    this.starts += 1;
    setTimeout(() => this.onstart?.(), 0);
  }
  stop() {
    this.stops += 1;
    if (!this.neverEnds) setTimeout(() => this.onend?.(), 0);
  }
  abort() {}

  // helpers for the tests
  say(...items: Array<[string, boolean]>) {
    const results = items.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }) as unknown as Fired);
    this.onresult?.({ resultIndex: 0, results: Object.assign(results, { length: results.length }) });
  }
}

function install(withSpeech: boolean) {
  FakeRecognition.instances = [];
  FakeRecognition.throwOnStart = false;
  (globalThis as unknown as { window: unknown }).window = withSpeech
    ? { webkitSpeechRecognition: FakeRecognition, setTimeout, clearTimeout }
    : { setTimeout, clearTimeout };
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'en-GB' }, configurable: true });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// The module reads `window` when called, so one import is enough.
const { speechSupported, startDictation } = await import('./speech.ts');

function spy() {
  const log: string[] = [];
  return {
    log,
    handlers: {
      onStart: () => log.push('start'),
      onFinal: (t: string) => log.push(`final:${t}`),
      onInterim: (t: string) => log.push(`interim:${t}`),
      onError: (c: string) => log.push(`error:${c}`),
      onEnd: () => log.push('end'),
    },
  };
}

test('no speech recognition in the browser: nothing starts', () => {
  install(false);
  assert.equal(speechSupported(), false);
  assert.equal(startDictation(spy().handlers), null);
});

test('words stream in live, then stopping ends it once', async () => {
  install(true);
  assert.equal(speechSupported(), true);
  const { log, handlers } = spy();
  const d = startDictation(handlers);
  assert.ok(d);
  const rec = FakeRecognition.instances[0];
  assert.equal(rec.interimResults, true, 'interim results are on');
  assert.equal(rec.continuous, true);
  assert.equal(rec.lang, 'en-GB', 'language comes from the browser');

  await wait(10);
  rec.say(['I need to', false]);
  rec.say(['I need to call Sam', true]);
  rec.say(['I need to call Sam', true], ['and email', false]);
  d.stop();
  await wait(20);

  assert.deepEqual(log, ['start', 'interim:I need to', 'final:I need to call Sam', 'interim:', 'interim:and email', 'interim:', 'end']);
});

test('a quiet end after speech restarts listening, and "Listening" is announced once', async () => {
  install(true);
  const { log, handlers } = spy();
  const d = startDictation(handlers);
  assert.ok(d);
  const rec = FakeRecognition.instances[0];
  await wait(10);
  rec.say(['hello there', true]);
  rec.onend?.(); // the browser ended the session by itself
  await wait(300);

  assert.equal(rec.starts, 2, 'listening restarted');
  assert.equal(log.filter((l) => l === 'start').length, 1, 'start announced once');
  assert.ok(!log.includes('end'), 'not finished while still wanted');

  d.stop();
  await wait(20);
  assert.equal(log.filter((l) => l === 'end').length, 1);
});

test('fatal errors are reported with their code and listening does not restart', async () => {
  for (const code of ['not-allowed', 'service-not-allowed', 'audio-capture', 'network', 'no-speech']) {
    install(true);
    const { log, handlers } = spy();
    startDictation(handlers);
    const rec = FakeRecognition.instances[0];
    await wait(10);
    rec.onerror?.({ error: code });
    rec.onend?.();
    await wait(300);
    assert.equal(rec.starts, 1, `${code}: no restart`);
    assert.deepEqual(log.filter((l) => l.startsWith('error')), [`error:${code}`], code);
    assert.equal(log.filter((l) => l === 'end').length, 1, `${code}: ends once`);
  }
});

test('"aborted" is ignored', async () => {
  install(true);
  const { log, handlers } = spy();
  const d = startDictation(handlers);
  assert.ok(d);
  const rec = FakeRecognition.instances[0];
  await wait(10);
  rec.onerror?.({ error: 'aborted' });
  assert.ok(!log.some((l) => l.startsWith('error')));
  d.stop();
  await wait(20);
});

test('a final result reported twice is added once', async () => {
  install(true);
  const { log, handlers } = spy();
  const d = startDictation(handlers);
  assert.ok(d);
  const rec = FakeRecognition.instances[0];
  await wait(10);
  rec.say(['book the room', true]);
  rec.say(['book the room', true]);
  rec.say(['book the room', true], ['for Friday', true]);
  d.stop();
  await wait(20);
  assert.deepEqual(
    log.filter((l) => l.startsWith('final')),
    ['final:book the room', 'final:for Friday'],
  );
});

test('the browser refusing to start is reported, not silent', async () => {
  install(true);
  FakeRecognition.throwOnStart = true;
  const { log, handlers } = spy();
  startDictation(handlers);
  await wait(20);
  assert.deepEqual(log, ['error:service-not-allowed', 'interim:', 'end']);
});

test('if the browser never reports the end after a stop, the screen is not left waiting', async () => {
  install(true);
  const { log, handlers } = spy();
  const d = startDictation(handlers);
  assert.ok(d);
  const rec = FakeRecognition.instances[0];
  rec.neverEnds = true;
  await wait(10);
  d.stop();
  await wait(100);
  assert.ok(!log.includes('end'), 'still waiting');
  await wait(2100);
  assert.equal(log.filter((l) => l === 'end').length, 1);
});
