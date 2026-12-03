import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_VIEW,
  MSG,
  appendText,
  createCollector,
  describeProblem,
  isActive,
  joinTranscript,
  recordingExtraAllowed,
  reduce,
  turnIntoPagesHelp,
} from './dictation.ts';
import type { DictationEvent, DictationView, ResultsLike } from './dictation.ts';

function run(events: DictationEvent[], from: DictationView = INITIAL_VIEW): DictationView {
  return events.reduce(reduce, from);
}

// ------------------------------------------------------------ the states

test('start: Starting, then Listening...', () => {
  const starting = run([{ type: 'tap-start' }]);
  assert.equal(starting.status, 'starting');
  assert.equal(starting.message, MSG.starting);
  assert.equal(isActive(starting), true);

  const listening = reduce(starting, { type: 'start' });
  assert.equal(listening.status, 'listening');
  assert.equal(listening.message, 'Listening...');
  assert.equal(isActive(listening), true);
});

test('words arriving: Hearing you...', () => {
  const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }]);
  assert.equal(v.status, 'hearing');
  assert.equal(v.message, 'Hearing you...');
  assert.equal(v.heard, true);
});

test('an automatic restart does not wipe "Hearing you..."', () => {
  const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }, { type: 'start' }]);
  assert.equal(v.status, 'hearing');
});

test('stopped after hearing something: tells the user the next step', () => {
  const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }, { type: 'tap-stop', hasText: true }]);
  assert.equal(v.status, 'stopped');
  assert.equal(v.message, MSG.stopped);
  assert.equal(isActive(v), false);
});

test('it ends by itself after speech: same friendly stop message', () => {
  const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }, { type: 'end' }]);
  assert.equal(v.status, 'stopped');
  assert.equal(v.message, MSG.stopped);
});

test('it ends with nothing heard: "I couldn\'t hear anything"', () => {
  const ended = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'end' }]);
  assert.equal(ended.status, 'problem');
  assert.equal(ended.message, "I couldn't hear anything. Try again, or type it below.");
  assert.equal(ended.level, 'warn');

  const tapped = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'tap-stop', hasText: false }]);
  assert.equal(tapped.message, MSG.nothingHeard);
});

test('unsupported browser: calm note with the keyboard-mic tip', () => {
  const v = run([{ type: 'unsupported' }]);
  assert.equal(v.message, "This browser can't transcribe. Type below, or tap your keyboard's mic.");
  assert.equal(v.level, 'info');
  assert.equal(isActive(v), false);
});

// ------------------------------------------------------------- the errors

test('every error code has its own clear message', () => {
  const codes = ['not-allowed', 'no-speech', 'audio-capture', 'network', 'service-not-allowed', 'language-not-supported', 'something-new'];
  const messages = codes.map((c) => describeProblem(c).message);
  assert.equal(new Set(messages).size >= 6, true, 'messages are not all the same');
  for (const m of messages) {
    assert.ok(m.length > 20, m);
    assert.ok(/type|try again|tap/i.test(m), `no next step in: ${m}`);
  }
  assert.match(describeProblem('not-allowed').message, /blocked/i);
  assert.match(describeProblem('audio-capture').message, /microphone/i);
  assert.match(describeProblem('network').message, /speech service/i);
  assert.match(describeProblem('service-not-allowed').message, /switched off|won't let/i);
  assert.equal(describeProblem('no-speech').message, MSG.nothingHeard);
  assert.equal(describeProblem('no-speech').level, 'warn');
});

test('an error then the end keeps the error message', () => {
  for (const code of ['not-allowed', 'no-speech', 'audio-capture', 'network', 'service-not-allowed']) {
    const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'error', code }, { type: 'end' }]);
    assert.equal(v.status, 'problem', code);
    assert.equal(v.message, describeProblem(code).message, code);
    assert.equal(isActive(v), false, code);
  }
});

test('"aborted" is ignored, it is us stopping', () => {
  const before = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }]);
  assert.deepEqual(reduce(before, { type: 'error', code: 'aborted' }), before);
});

test('an error after some words keeps that the words were heard', () => {
  const v = run([{ type: 'tap-start' }, { type: 'start' }, { type: 'result' }, { type: 'error', code: 'network' }]);
  assert.equal(v.heard, true);
  assert.equal(v.status, 'problem');
});

// --------------------------------------------------------- the button help

test('"Turn into pages" always has a reason when it is not available', () => {
  assert.equal(turnIntoPagesHelp(false, false), 'Add some text above to enable.');
  assert.equal(turnIntoPagesHelp(true, true), 'Tap the mic to stop first.');
  assert.equal(turnIntoPagesHelp(false, true), 'Tap the mic to stop first.');
  assert.equal(turnIntoPagesHelp(true, false), '', 'enabled, so no reason needed');
});

// ------------------------------------------------------------- the text box

test('words stream into the text box and join cleanly', () => {
  assert.equal(joinTranscript('', ''), '');
  assert.equal(joinTranscript('hello there', ''), 'hello there');
  assert.equal(joinTranscript('', 'hel'), 'hel');
  assert.equal(joinTranscript('hello there ', ' how are'), 'hello there how are');
  assert.equal(appendText('', 'first'), 'first');
  assert.equal(appendText('first ', 'second'), 'first second');
});

// --------------------------------------------------- results without repeats

function results(...items: Array<[string, boolean]>): ResultsLike {
  const list = items.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }));
  return Object.assign(list, { length: list.length }) as unknown as ResultsLike;
}

test('interim words stream, then become final once', () => {
  const collect = createCollector();
  assert.deepEqual(collect(results(['I need to', false])), { finals: [], interim: 'I need to' });
  assert.deepEqual(collect(results(['I need to call', false])), { finals: [], interim: 'I need to call' });
  assert.deepEqual(collect(results(['I need to call Sam', true])), { finals: ['I need to call Sam'], interim: '' });
  assert.deepEqual(collect(results(['I need to call Sam', true], ['and then', false])), { finals: [], interim: 'and then' });
});

test('the same final result reported again is not added twice', () => {
  const collect = createCollector();
  collect(results(['book the room', true]));
  assert.deepEqual(collect(results(['book the room', true])).finals, []);
  assert.deepEqual(collect(results(['book the room', true], ['for Friday', true])).finals, ['for Friday']);
});

test('a final that repeats the previous one with extra words adds only the new words', () => {
  const collect = createCollector();
  assert.deepEqual(collect(results(['call the council', true])).finals, ['call the council']);
  assert.deepEqual(collect(results(['call the council', true], ['Call the council on Tuesday', true])).finals, ['on Tuesday']);
});

test('empty results give nothing', () => {
  const collect = createCollector();
  assert.deepEqual(collect(results(['', true], ['  ', false])), { finals: [], interim: '' });
});

// -------------------------------------------- the optional recording extra

const CHROME_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const CHROME_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36';
const SAFARI_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15';

test('the recording extra is only offered where both can run together', () => {
  const base = { hasSpeech: true, hasRecorder: true };
  assert.equal(recordingExtraAllowed({ ...base, userAgent: CHROME_DESKTOP }), true);
  assert.equal(recordingExtraAllowed({ ...base, userAgent: CHROME_ANDROID }), false, 'Android clashes');
  assert.equal(recordingExtraAllowed({ ...base, userAgent: SAFARI_IPHONE }), false, 'iPhone');
  assert.equal(recordingExtraAllowed({ ...base, userAgent: SAFARI_MAC, platform: 'MacIntel', maxTouchPoints: 5 }), false, 'iPadOS pretends to be a Mac');
  assert.equal(recordingExtraAllowed({ ...base, userAgent: SAFARI_MAC, platform: 'MacIntel', maxTouchPoints: 0 }), true, 'a real Mac');
  assert.equal(recordingExtraAllowed({ hasSpeech: false, hasRecorder: true, userAgent: CHROME_DESKTOP }), false);
  assert.equal(recordingExtraAllowed({ hasSpeech: true, hasRecorder: false, userAgent: CHROME_DESKTOP }), false);
});
