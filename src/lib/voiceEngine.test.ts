import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeechSynthesisEngine, createEngine } from './voiceEngine.ts';
import type { NarrationHandlers } from './voiceEngine.ts';

// A stand-in for the browser's speechSynthesis that the tests drive by hand.
interface FakeVoice {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

class FakeUtterance {
  rate = 1;
  pitch = 1;
  lang = '';
  voice: FakeVoice | null = null;
  onend: ((e: unknown) => void) | null = null;
  onerror: ((e: { error?: string }) => void) | null = null;
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}

class FakeSynth {
  voices: FakeVoice[];
  spoken: FakeUtterance[] = [];
  cancels = 0;
  autoFinish = true;
  failWith: string | null = null;
  private listeners: Array<() => void> = [];
  constructor(voices: FakeVoice[]) {
    this.voices = voices;
  }
  getVoices() {
    return this.voices;
  }
  speak(u: FakeUtterance) {
    this.spoken.push(u);
    if (this.failWith) {
      const error = this.failWith;
      setTimeout(() => u.onerror?.({ error }), 0);
    } else if (this.autoFinish) {
      setTimeout(() => u.onend?.({}), 0);
    }
  }
  cancel() {
    this.cancels += 1;
  }
  addEventListener(_t: string, fn: () => void) {
    this.listeners.push(fn);
  }
  removeEventListener(_t: string, fn: () => void) {
    this.listeners = this.listeners.filter((l) => l !== fn);
  }
  fireVoicesChanged() {
    this.listeners.forEach((l) => l());
  }
}

const voice = (name: string, lang = 'en-GB'): FakeVoice => ({ name, lang, localService: true, default: false });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function make(synth: FakeSynth | null) {
  return new SpeechSynthesisEngine({
    synth: synth as never,
    utterance: (synth ? FakeUtterance : null) as never,
    pauseScale: 0.001,
  });
}

function spy() {
  const log: string[] = [];
  const handlers: NarrationHandlers = {
    onChunk: (i) => log.push(`chunk:${i}`),
    onEnd: () => log.push('end'),
    onError: (m) => log.push(`error:${m}`),
  };
  return { log, handlers };
}

const PASSAGE = 'It was night. Who goes there? Stop!';

test('it reads the passage chunk by chunk, slowly, with the best voice', async () => {
  const synth = new FakeSynth([voice('eSpeak', 'en-GB'), voice('Sonia (Natural)', 'en-GB'), voice('Hans', 'de-DE')]);
  const engine = make(synth);
  const { log, handlers } = spy();
  engine.speak(PASSAGE, handlers);
  await wait(60);

  assert.deepEqual(synth.spoken.map((u) => u.text), ['It was night.', 'Who goes there?', 'Stop!']);
  assert.deepEqual(log, ['chunk:0', 'chunk:1', 'chunk:2', 'end']);
  for (const u of synth.spoken) {
    assert.ok(u.rate < 1 && u.rate >= 0.8, `slightly slower than normal, got ${u.rate}`);
    assert.equal(u.voice?.name, 'Sonia (Natural)');
    assert.equal(u.lang, 'en-GB');
  }
});

test('speaking starts at once when voices are already loaded (inside the tap)', () => {
  const synth = new FakeSynth([voice('Daniel')]);
  make(synth).speak(PASSAGE, spy().handlers);
  assert.equal(synth.spoken.length, 1, 'first chunk spoken synchronously');
});

test('stop() halts reading: nothing more is spoken and the end is not reported', async () => {
  const synth = new FakeSynth([voice('Daniel')]);
  synth.autoFinish = false;
  const { log, handlers } = spy();
  const reading = make(synth).speak(PASSAGE, handlers);
  assert.equal(synth.spoken.length, 1);
  const cancelsBefore = synth.cancels;
  reading.stop();
  synth.spoken[0].onend?.({}); // the browser reports the cut-off utterance
  await wait(40);
  assert.equal(synth.spoken.length, 1, 'no further chunks');
  assert.ok(synth.cancels > cancelsBefore, 'speech was cancelled');
  assert.deepEqual(log, ['chunk:0']);
});

test('a real failure is reported in plain words, an interruption is not', async () => {
  const failing = new FakeSynth([voice('Daniel')]);
  failing.failWith = 'synthesis-failed';
  const a = spy();
  make(failing).speak(PASSAGE, a.handlers);
  await wait(40);
  assert.equal(a.log.filter((l) => l.startsWith('error')).length, 1);
  assert.match(a.log.find((l) => l.startsWith('error')) ?? '', /stumbled/);
  assert.equal(failing.spoken.length, 1, 'does not carry on after a failure');

  const blocked = new FakeSynth([voice('Daniel')]);
  blocked.failWith = 'not-allowed';
  const b = spy();
  make(blocked).speak(PASSAGE, b.handlers);
  await wait(40);
  assert.match(b.log.find((l) => l.startsWith('error')) ?? '', /blocked/);

  const interrupted = new FakeSynth([voice('Daniel')]);
  interrupted.failWith = 'interrupted';
  const c = spy();
  make(interrupted).speak(PASSAGE, c.handlers);
  await wait(40);
  assert.ok(!c.log.some((l) => l.startsWith('error')), 'interrupted is not an error');
});

test('voices that load late are waited for', async () => {
  const synth = new FakeSynth([]);
  const { log, handlers } = spy();
  make(synth).speak('One sentence only.', handlers);
  assert.equal(synth.spoken.length, 0, 'nothing yet, no voices');
  synth.voices = [voice('Late Voice')];
  synth.fireVoicesChanged();
  await wait(40);
  assert.equal(synth.spoken[0]?.voice?.name, 'Late Voice');
  assert.deepEqual(log, ['chunk:0', 'end']);
});

test('prepare() says which voice will be used', async () => {
  const named = await make(new FakeSynth([voice('Daniel'), voice('Hans', 'de-DE')])).prepare();
  assert.equal(named.voice, 'Daniel');
  const none = await make(new FakeSynth([voice('Hans', 'de-DE')])).prepare();
  assert.equal(none.voice, 'your browser default voice');
});

test('a browser without speech synthesis says so instead of failing silently', async () => {
  const engine = make(null);
  assert.equal(engine.available(), false);
  const { log, handlers } = spy();
  engine.speak(PASSAGE, handlers);
  await wait(10);
  assert.match(log[0], /can't read aloud/);
  assert.equal(make(new FakeSynth([])).available(), true);
});

test('the app asks createEngine() for a VoiceEngine, so the voice can be swapped in one place', () => {
  // no browser here, so this engine reports itself unavailable, but it satisfies the interface
  const engine = createEngine();
  assert.equal(typeof engine.available, 'function');
  assert.equal(typeof engine.prepare, 'function');
  assert.equal(typeof engine.speak, 'function');
  assert.equal(typeof engine.plan, 'function');
  assert.equal(engine.available(), false);
  assert.ok(engine.plan('One. Two.').length === 2);
});

test('each tone changes the basic voice: rate, pitch and pauses', async () => {
  const rates: Record<string, number> = {};
  for (const tone of ['scary', 'normal', 'projecting', 'preaching'] as const) {
    const synth = new FakeSynth([voice('Daniel')]);
    const engine = make(synth);
    engine.speak(PASSAGE, spy().handlers, { tone });
    await wait(60);
    rates[tone] = synth.spoken[0].rate;
    assert.equal(synth.spoken.length, 3, tone);
  }
  assert.equal(rates.normal, 1);
  assert.ok(rates.preaching < rates.scary && rates.scary < rates.normal);
});

test('no tone, or an unknown tone, reads Scary; Preaching moves its pitch between chunks', async () => {
  const a = new FakeSynth([voice('Daniel')]);
  make(a).speak(PASSAGE, spy().handlers);
  const b = new FakeSynth([voice('Daniel')]);
  make(b).speak(PASSAGE, spy().handlers, { tone: 'rude' as never });
  await wait(60);
  assert.deepEqual(b.spoken.map((u) => [u.rate, u.pitch]), a.spoken.map((u) => [u.rate, u.pitch]));
  assert.equal(a.spoken[0].pitch, 0.95);

  const p = new FakeSynth([voice('Daniel')]);
  make(p).speak(PASSAGE, spy().handlers, { tone: 'preaching' });
  await wait(60);
  assert.ok(new Set(p.spoken.map((u) => u.pitch)).size > 1);
});
