import test from 'node:test';
import assert from 'node:assert/strict';
import { buildEssentialsShareText, extractEssentials, splitSentences } from './essentials.ts';
import {
  EMPTY_FIELDS,
  LETTER_KINDS,
  TEMPLATE_BANNED_WORDS,
  buildLetter,
  findPlaceholders,
  prefillFields,
} from './letters.ts';
import type { LetterKind } from './letters.ts';
import { SAMPLE_VOICE_NOTE } from '../demo/voice.ts';

const note = SAMPLE_VOICE_NOTE.transcript;

test('sample voice note: tasks, dates, times, facts, contacts', () => {
  const es = extractEssentials(note);

  const tasks = es.tasks.map((t) => t.value);
  assert.ok(tasks.some((t) => t.startsWith('I need to ask the council about the garden bin collection')), 'council task');
  assert.ok(tasks.some((t) => t.startsWith('Remember to email the housing office')), 'email task');
  assert.ok(tasks.some((t) => t.includes('call 01632 960 456 on Tuesday morning')), 'call task');
  assert.ok(tasks.some((t) => t.includes("don't forget to bring my ID")), 'bring task');
  assert.ok(!tasks.some((t) => t.includes('weather')), 'a chatty sentence is not a task');

  const iso = es.dates.map((d) => d.iso);
  assert.deepEqual(iso, ['2027-02-20', '2027-03-05']);
  assert.equal(es.dates[0].deadlineHint, true, '"before 20 February 2027" looks like a deadline');

  // relative days are shown as spoken, never resolved to a calendar date
  assert.deepEqual(es.relative, [{ value: 'Tuesday morning', confidence: 'low' }]);

  assert.deepEqual(es.times, [{ value: '3pm', confidence: 'high' }]);
  assert.deepEqual(es.emails.map((e) => e.value), ['housing@example.org']);
  assert.deepEqual(es.phones.map((p) => p.value), ['01632 960 456']);
  assert.ok(es.facts.some((f) => f.value === 'The reference number is 4471'), 'reference number is a key fact');
  assert.ok(!es.facts.some((f) => f.value.includes('weather')));
});

test('nothing useful in, nothing invented out', () => {
  const es = extractEssentials('  um... hmm.  ?? \n ');
  for (const list of [es.tasks, es.dates, es.relative, es.times, es.facts, es.emails, es.phones, es.links]) {
    assert.deepEqual(list, []);
  }
  const share = buildEssentialsShareText(es);
  assert.match(share, /CHECK ORIGINAL/);
});

test('every extracted value appears in the transcript', () => {
  const es = extractEssentials(note);
  const flat = note.replace(/\s+/g, ' ');
  const values = [
    ...es.tasks.map((t) => t.value),
    ...es.dates.map((d) => d.text),
    ...es.relative.map((r) => r.value),
    ...es.times.map((t) => t.value),
    ...es.facts.map((f) => f.value),
    ...es.emails.map((e) => e.value),
    ...es.phones.map((p) => p.value),
  ];
  assert.ok(values.length > 6);
  for (const v of values) assert.ok(flat.includes(v), `invented text: ${v}`);
});

test('unpunctuated speech is still split into tasks', () => {
  const run =
    'okay so I need to call the plumber and then remember to pay the parking meter and also please send the form to Sam before 1 March 2027 thanks';
  assert.ok(splitSentences(run).length >= 3);
  const es = extractEssentials(run);
  assert.ok(es.tasks.length >= 3, `found ${es.tasks.length} tasks`);
  assert.equal(es.dates[0].iso, '2027-03-01', '"1 March 2027" has a year, so it resolves');
});

test('splitting keeps the whole sentence, including "I also"', () => {
  const es = extractEssentials(note);
  assert.ok(
    es.tasks.some((t) => t.value === 'I also have to call 01632 960 456 on Tuesday morning to move my appointment'),
    es.tasks.map((t) => t.value).join(' | '),
  );
  const run = extractEssentials('I need to call the plumber and then remember to pay the parking meter and also please send the form to Sam');
  for (const t of run.tasks) assert.ok(!/\b(and|also|then)$/i.test(t.value), `dangling connector: ${t.value}`);
});

test('a time is not mistaken for part of a date or phone number', () => {
  const es = extractEssentials('Call 01632 960 456 at 9:30am on 12 March 2027.');
  assert.deepEqual(es.times.map((t) => t.value), ['9:30am']);
  assert.deepEqual(es.phones.map((p) => p.value), ['01632 960 456']);
  assert.equal(es.dates[0].text, '12 March 2027');
});

test('share text masks emails and phones', () => {
  const es = extractEssentials(note);
  const share = buildEssentialsShareText(es);
  assert.ok(!share.includes('housing@example.org'));
  assert.ok(!share.includes('01632 960 456'));
  assert.match(share, /h\*\*\*@example\.org/);
  assert.match(share, /Machine-read, check the original/);
});

// ---------------------------------------------------------------- letters

const KINDS: LetterKind[] = ['request', 'application', 'complaint', 'leave'];

test('letter templates contain no legal, medical or financial wording', () => {
  assert.equal(LETTER_KINDS.length, 4);
  const neutral = {
    ...EMPTY_FIELDS,
    senderName: 'Alex Example',
    recipientName: 'Ms Example',
    subject: 'the garden bin collection',
    details: 'Please could you tell me when the next collection is.',
    startDate: '1 March 2027',
    endDate: '5 March 2027',
    replyBy: '20 February 2027',
  };
  for (const kind of KINDS) {
    for (const fields of [EMPTY_FIELDS, neutral]) {
      const text = buildLetter(kind, fields).toLowerCase();
      // user text above is neutral, so any hit comes from the template itself
      for (const word of TEMPLATE_BANNED_WORDS) {
        assert.ok(!new RegExp(`\\b${word}\\b`).test(text), `${kind} letter contains "${word}"`);
      }
    }
  }
});

test('empty fields stay as visible placeholders, never invented values', () => {
  for (const kind of KINDS) {
    const text = buildLetter(kind, EMPTY_FIELDS);
    const holes = findPlaceholders(text);
    assert.ok(holes.includes('[YOUR NAME]'), kind);
    assert.ok(holes.includes('[RECIPIENT NAME]'), kind);
    assert.ok(holes.includes('[DATE]'), kind);
    assert.ok(holes.includes('[ADD YOUR DETAILS HERE]'), kind);
  }
  assert.ok(findPlaceholders(buildLetter('leave', EMPTY_FIELDS)).includes('[START DATE]'));
});

test("the user's words are slotted in and clear their placeholders", () => {
  const text = buildLetter('complaint', {
    ...EMPTY_FIELDS,
    senderName: 'Alex Example',
    recipientName: 'Ms Example',
    subject: 'the missed bin collection',
    details: 'The bins were not collected on Tuesday.',
    replyBy: '20 February 2027',
  });
  assert.match(text, /^Alex Example\n/);
  assert.match(text, /Dear Ms Example,/);
  assert.match(text, /raise a concern about the missed bin collection\./);
  assert.match(text, /The bins were not collected on Tuesday\./);
  assert.match(text, /reply by 20 February 2027/);
  assert.deepEqual(findPlaceholders(text), ['[YOUR ADDRESS OR CONTACT DETAILS]', '[DATE]']);
});

test('prefill uses only what the user said', () => {
  const es = extractEssentials(note);
  const leave = prefillFields('leave', note, es);
  assert.equal(leave.startDate, '20 February 2027');
  assert.equal(leave.endDate, '5 March 2027');
  assert.equal(leave.senderName, '');
  assert.equal(leave.recipientName, '');
  assert.equal(leave.subject, '');

  const request = prefillFields('request', note, es);
  assert.equal(request.replyBy, '20 February 2027');
  assert.ok(request.details.startsWith('Okay so I need to ask the council'));

  const none = prefillFields('leave', 'I want some time off.', extractEssentials('I want some time off.'));
  assert.equal(none.startDate, '');
  assert.equal(none.endDate, '');
});
