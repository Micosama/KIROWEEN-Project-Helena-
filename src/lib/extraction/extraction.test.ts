import test from 'node:test';
import assert from 'node:assert/strict';
import { extractNotice, maskEmail, maskPhone, maskText } from './index.ts';
import { findDates } from './dates.ts';
import { buildShareText } from '../share.ts';
import { buildIcs } from '../ics.ts';
import { SAMPLE_NOTICES } from '../../demo/notices.ts';

const garden = SAMPLE_NOTICES[0].text;
const library = SAMPLE_NOTICES[1].text;

test('garden notice: headline, deadline, requirements, contacts', () => {
  const ex = extractNotice(garden);
  assert.equal(ex.headline?.value, 'MAPLE STREET COMMUNITY GARDEN');
  assert.equal(ex.headline?.confidence, 'high');
  assert.equal(ex.deadline?.iso, '2027-01-15');
  assert.equal(ex.deadline?.confidence, 'high');
  const reqs = ex.requirements.map((r) => r.value);
  assert.ok(reqs.includes('Proof of address (a recent bill)'));
  assert.ok(reqs.includes('Your old plot key'));
  assert.ok(reqs.some((r) => r.startsWith('Renewal forms must be handed in')));
  assert.ok(!reqs.includes('Please bring:'));
  assert.deepEqual(ex.emails.map((e) => e.value), ['plots@example.org']);
  assert.deepEqual(ex.phones.map((p) => [p.value, p.confidence]), [['01632 960 123', 'high']]);
  assert.deepEqual(ex.links.map((l) => l.value), ['www.example.org/garden']);
});

test('library notice: ambiguous and incomplete fields stay unresolved', () => {
  const ex = extractNotice(library);
  const numeric = ex.dates.find((d) => d.text === '12/03/2027');
  assert.ok(numeric);
  assert.equal(numeric.iso, null);
  assert.equal(numeric.confidence, 'low');
  assert.equal(ex.deadline?.text, '1 March');
  assert.equal(ex.deadline?.iso, null);
  assert.equal(ex.deadline?.confidence, 'low');
  assert.deepEqual(ex.phones.map((p) => [p.value, p.confidence]), [['555-0147', 'low']]);
  assert.deepEqual(ex.requirements.map((r) => r.value), ['Return all borrowed items', 'Collect your reserved books']);
});

test('nothing useful in, nothing invented out', () => {
  const ex = extractNotice('~~ ?? ..\n   \n!!');
  assert.equal(ex.headline, null);
  assert.equal(ex.deadline, null);
  assert.deepEqual(ex.dates, []);
  assert.deepEqual(ex.summary, []);
  assert.deepEqual(ex.requirements, []);
  assert.deepEqual([ex.emails, ex.phones, ex.links], [[], [], []]);
  const share = buildShareText(ex);
  assert.match(share, /CHECK ORIGINAL/);
});

test('relative dates are never turned into calendar dates', () => {
  const ex = extractNotice('Meeting next Friday\nSee you tomorrow, due soon');
  assert.deepEqual(ex.dates, []);
  assert.equal(ex.deadline, null);
});

test('every output value appears in the input text', () => {
  for (const sample of SAMPLE_NOTICES) {
    const ex = extractNotice(sample.text);
    const flat = sample.text.replace(/\s+/g, ' ');
    const values = [
      ex.headline?.value,
      ...ex.summary,
      ...ex.requirements.map((r) => r.value),
      ...ex.emails.map((e) => e.value),
      ...ex.phones.map((p) => p.value),
      ...ex.links.map((l) => l.value),
      ...ex.dates.map((d) => d.text),
    ].filter((v): v is string => typeof v === 'string');
    for (const v of values) assert.ok(flat.includes(v), `invented text: ${v}`);
  }
});

test('date formats', () => {
  const cases: Array<[string, string | null]> = [
    ['15 January 2027', '2027-01-15'],
    ['3rd of Feb 2028', '2028-02-03'],
    ['March 9, 2027', '2027-03-09'],
    ['2027-03-09', '2027-03-09'],
    ['25/12/2027', '2027-12-25'],
    ['12/25/2027', '2027-12-25'],
    ['05/05/2027', '2027-05-05'],
    ['03/04/2027', null],
    ['31 February 2027', null],
    ['1 March', null],
  ];
  for (const [input, iso] of cases) {
    const found = findDates(input);
    assert.equal(found.length, 1, input);
    assert.equal(found[0].iso, iso, input);
  }
});

test('masking', () => {
  assert.equal(maskEmail('jane.doe@example.com'), 'j***@example.com');
  assert.equal(maskPhone('01632 960 123'), '***** *** *23');
  assert.equal(maskPhone('+44 20 7946 0958'), '+** ** **** **58');
  assert.equal(
    maskText('Mail a@example.org or call 01632 960 123 on 12 March 2027'),
    'Mail a***@example.org or call ***** *** *23 on 12 March 2027',
  );
});

test('share text never contains raw emails or phones', () => {
  for (const sample of SAMPLE_NOTICES) {
    const ex = extractNotice(sample.text);
    const share = buildShareText(ex);
    for (const e of ex.emails) assert.ok(!share.includes(e.value), e.value);
    for (const p of ex.phones) assert.ok(!share.includes(p.value), p.value);
    assert.match(share, /Machine-read, check the original/);
  }
});

test('ics', () => {
  const ics = buildIcs({ iso: '2027-01-15', title: 'Plots, renewal; now', now: new Date('2026-12-03T10:00:00Z') });
  assert.ok(ics);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20270115'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270116'));
  assert.ok(ics.includes('DTSTAMP:20261203T100000Z'));
  assert.ok(ics.includes('SUMMARY:Plots\\, renewal\\; now'));
  assert.ok(ics.includes('\r\n'));
  assert.equal(buildIcs({ iso: '2027-02-30', title: 'x' }), null);
  assert.equal(buildIcs({ iso: 'soon', title: 'x' }), null);
  const eom = buildIcs({ iso: '2027-12-31', title: 'x' });
  assert.ok(eom?.includes('DTEND;VALUE=DATE:20280101'));
});
