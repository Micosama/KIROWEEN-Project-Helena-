/**
 * "Write it for me": fill-in formal letter templates.
 *
 * The user's own words and details are slotted into plain, neutral templates.
 * Anything not provided stays as a visible [PLACEHOLDER]. Nothing is invented.
 *
 * The template wording makes no legal, medical or financial claims: it never states
 * a right, an entitlement, a consequence, a diagnosis or an amount. A test checks that
 * the template text avoids a list of such words. What the user types is theirs.
 */

import type { Essentials } from './essentials.ts';

export type LetterKind = 'request' | 'application' | 'complaint' | 'leave';

export interface LetterFields {
  senderName: string;
  recipientName: string;
  /** What the letter is about: what is requested, applied for, complained about. */
  subject: string;
  /** The user's own words. */
  details: string;
  /** Leave letters only, as the user wrote or said them. */
  startDate: string;
  endDate: string;
  /** Optional "reply by" date. */
  replyBy: string;
}

export const EMPTY_FIELDS: LetterFields = {
  senderName: '',
  recipientName: '',
  subject: '',
  details: '',
  startDate: '',
  endDate: '',
  replyBy: '',
};

export interface LetterKindInfo {
  kind: LetterKind;
  label: string;
  subjectLabel: string;
  subjectHint: string;
}

export const LETTER_KINDS: LetterKindInfo[] = [
  { kind: 'request', label: 'Request', subjectLabel: 'What are you asking for?', subjectHint: 'for example: a copy of my records' },
  { kind: 'application', label: 'Application', subjectLabel: 'What are you applying for?', subjectHint: 'for example: the part-time role' },
  { kind: 'complaint', label: 'Complaint', subjectLabel: 'What is it about?', subjectHint: 'for example: the missed bin collection' },
  { kind: 'leave', label: 'Leave', subjectLabel: 'Type of leave (optional)', subjectHint: 'for example: annual leave' },
];

/** Words the template text itself must never use (checked by a test). */
export const TEMPLATE_BANNED_WORDS = [
  'legal', 'law', 'lawful', 'solicitor', 'sue', 'court', 'entitled', 'entitlement', 'rights',
  'refund', 'compensation', 'damages', 'liable', 'liability', 'negligence', 'guarantee',
  'medical', 'doctor', 'sick', 'illness', 'diagnosis', 'treatment', 'medication', 'prescription',
  'tax', 'loan', 'debt', 'mortgage', 'insurance', 'invest', 'payment', 'fee', 'fine', 'salary', 'pay',
];

const ph = (value: string, placeholder: string): string => (value.trim() !== '' ? value.trim() : `[${placeholder}]`);

function body(kind: LetterKind, f: LetterFields): string[] {
  const subject = ph(f.subject, kind === 'application' ? 'WHAT YOU ARE APPLYING FOR' : kind === 'request' ? 'WHAT YOU ARE REQUESTING' : 'WHAT THIS IS ABOUT');
  const details = ph(f.details, 'ADD YOUR DETAILS HERE');
  const reply = f.replyBy.trim() !== '' ? `I would be grateful for a reply by ${f.replyBy.trim()}.` : 'I would be grateful for a reply when you are able.';

  switch (kind) {
    case 'request':
      return [
        `I am writing to request ${subject}.`,
        details,
        reply,
        'Thank you for your time.',
      ];
    case 'application':
      return [
        `I am writing to apply for ${subject}.`,
        details,
        'Thank you for considering my application. I would be happy to provide any further information you need.',
      ];
    case 'complaint':
      return [
        `I am writing to raise a concern about ${subject}.`,
        details,
        `I would be grateful if you could look into this and let me know what happens next. ${reply}`,
      ];
    case 'leave': {
      const start = ph(f.startDate, 'START DATE');
      const end = ph(f.endDate, 'END DATE');
      const type = f.subject.trim() !== '' ? ` (${f.subject.trim()})` : '';
      return [
        `I am writing to ask for leave${type} from ${start} to ${end}.`,
        details,
        'Please let me know if you need anything else from me before then.',
      ];
    }
  }
}

export function buildLetter(kind: LetterKind, f: LetterFields): string {
  const subjectWord = { request: 'Request', application: 'Application', complaint: 'Concern', leave: 'Leave' }[kind];
  const subjectLine = f.subject.trim() !== '' ? `${subjectWord}: ${f.subject.trim()}` : `${subjectWord}: [SUBJECT]`;
  return [
    ph(f.senderName, 'YOUR NAME'),
    '[YOUR ADDRESS OR CONTACT DETAILS]',
    '[DATE]',
    '',
    `Dear ${ph(f.recipientName, 'RECIPIENT NAME')},`,
    '',
    `Subject: ${subjectLine}`,
    '',
    body(kind, f).join('\n\n'),
    '',
    'Yours sincerely,',
    ph(f.senderName, 'YOUR NAME'),
    '',
  ].join('\n');
}

/** Visible [PLACEHOLDERS] still left in a letter, so the UI can warn before it is used. */
export function findPlaceholders(text: string): string[] {
  const found = text.match(/\[[A-Z][A-Z0-9 '’,.\-/]*\]/g) ?? [];
  return [...new Set(found)];
}

/**
 * Starting values taken only from the user's own words: the transcript becomes the details,
 * and dates they mentioned fill the leave dates and the reply-by date. Names and the
 * subject are left blank for the user to fill in.
 */
export function prefillFields(kind: LetterKind, transcript: string, es: Essentials): LetterFields {
  const fields: LetterFields = { ...EMPTY_FIELDS, details: transcript.replace(/\s+/g, ' ').trim() };
  if (kind === 'leave') {
    const dated = es.dates.filter((d) => d.confidence === 'high');
    if (dated[0]) fields.startDate = dated[0].text;
    if (dated[1]) fields.endDate = dated[1].text;
  } else {
    const dl = es.dates.find((d) => d.deadlineHint && d.confidence === 'high');
    if (dl) fields.replyBy = dl.text;
  }
  return fields;
}
