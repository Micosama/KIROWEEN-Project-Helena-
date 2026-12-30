import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_TONE as SERVER_DEFAULT, TONE_STYLES, buildInteraction, resolveTone, validateRequest } from '../../api/tts.ts';
import { DEFAULT_TONE, TONES, getTone, isToneId, pitchForChunk } from './tones.ts';

test('there are four tones, Scary first and the default', () => {
  assert.deepEqual(TONES.map((t) => t.label), ['Scary', 'Normal', 'Projecting', 'Preaching']);
  assert.equal(DEFAULT_TONE, 'scary');
  assert.equal(TONES[0].id, DEFAULT_TONE);
});

test('every tone has a label, a hint, a Gemini style and sane browser settings', () => {
  for (const t of TONES) {
    assert.ok(t.label && t.hint && t.geminiStyle.length > 40, t.id);
    assert.ok(t.browser.rate >= 0.5 && t.browser.rate <= 1.5, `${t.id} rate`);
    assert.ok(t.browser.pitch > 0 && t.browser.pitch <= 2, `${t.id} pitch`);
    assert.ok(t.browser.pauseScale > 0 && t.browser.pauseScale <= 3, `${t.id} pauses`);
  }
});

test('the server copy in api/tts.ts matches this file (ids and styles)', () => {
  assert.equal(SERVER_DEFAULT, DEFAULT_TONE);
  assert.deepEqual(Object.keys(TONE_STYLES).sort(), TONES.map((t) => t.id).sort());
  for (const t of TONES) assert.equal(TONE_STYLES[t.id], t.geminiStyle, t.id);
});

test('unknown tones fall back to Scary, on the client and on the server', () => {
  for (const bad of [undefined, null, '', 'angry', 'SCARY', 7, {}, '__proto__', 'constructor']) {
    assert.equal(isToneId(bad), false);
    assert.equal(getTone(bad).id, 'scary');
    assert.equal(resolveTone(bad), 'scary');
  }
  for (const t of TONES) {
    assert.equal(isToneId(t.id), true);
    assert.equal(resolveTone(t.id), t.id);
  }
});

test('the server validates the tone and sends that tone style to Gemini', () => {
  const v = validateRequest({ text: 'Hello.', tone: 'preaching' });
  assert.ok(v.ok && v.tone === 'preaching');
  const bad = validateRequest({ text: 'Hello.', tone: 'rude' });
  assert.ok(bad.ok && bad.tone === 'scary');
  const body = JSON.stringify(buildInteraction('Hello.', 'Algenib', 'projecting'));
  assert.ok(body.includes('addressing a large hall'));
  assert.ok(!body.includes('low, slow, ominous'));
});

test('only Preaching swings its pitch, and the swing stays inside the allowed range', () => {
  const scary = getTone('scary');
  assert.equal(pitchForChunk(scary, 0), scary.browser.pitch);
  assert.equal(pitchForChunk(scary, 5), scary.browser.pitch);
  const preach = getTone('preaching');
  const pitches = Array.from({ length: 30 }, (_, i) => pitchForChunk(preach, i));
  assert.ok(new Set(pitches).size > 5);
  for (const p of pitches) assert.ok(p > 0 && p <= 2);
});

test('the speech text is never changed by a tone', () => {
  for (const t of TONES) {
    const body = JSON.stringify(buildInteraction('The wind rose.', 'Algenib', t.id));
    assert.ok(body.includes('The wind rose.'));
  }
});
