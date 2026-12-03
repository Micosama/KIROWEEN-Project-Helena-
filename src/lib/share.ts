/** Plain-text shareable view. Every line passes through maskText, so emails and phones are masked. */

import { maskText } from './extraction/contacts.ts';
import type { Found, NoticeExtraction } from './extraction/types.ts';

const CHECK = 'CHECK ORIGINAL';

function foundText(f: Found | null): string {
  if (!f) return CHECK;
  return f.confidence === 'low' ? `${f.value} [${CHECK}]` : f.value;
}

export function buildShareText(ex: NoticeExtraction): string {
  const d = ex.deadline;
  const deadline = d
    ? `${d.text}${d.iso ? ` (${d.iso})` : ''}${d.confidence === 'low' || !d.iso ? ` [${CHECK}]` : ''}`
    : CHECK;

  const lines: string[] = [
    'HELENA TELETEXT (contacts masked)',
    '',
    `P101 HEADLINE: ${foundText(ex.headline)}`,
    `P101 DEADLINE: ${deadline}`,
    '',
    'P102 REQUIREMENTS:',
    ...(ex.requirements.length > 0 ? ex.requirements.map((r) => `- ${foundText(r)}`) : [CHECK]),
    '',
    'P103 CONTACTS:',
    ...(ex.emails.length > 0 ? ex.emails.map((e) => `EMAIL: ${foundText(e)}`) : [`EMAIL: ${CHECK}`]),
    ...(ex.phones.length > 0 ? ex.phones.map((p) => `PHONE: ${foundText(p)}`) : [`PHONE: ${CHECK}`]),
    ...(ex.links.length > 0 ? ex.links.map((l) => `LINK: ${foundText(l)}`) : [`LINK: ${CHECK}`]),
    '',
    'Machine-read, check the original.',
  ];
  return maskText(lines.join('\n'));
}
