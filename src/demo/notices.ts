/**
 * Demo mode: two clearly made-up notices with cached "OCR" text.
 * Works with no network. All names, emails, phones and URLs are fictional
 * (example.org / example.com, reserved phone ranges).
 */

export interface SampleNotice {
  id: string;
  label: string;
  /** What OCR would have read, cached. */
  text: string;
  /** The "photo": a generated SVG of a paper notice, as a data URL. */
  imageUrl: string;
}

const NOTICE_A = `MAPLE STREET COMMUNITY GARDEN
PLOT RENEWAL 2027

All plot holders must renew before the deadline.
Renewal forms must be handed in by 15 January 2027.

Please bring:
- Your completed renewal form
- Proof of address (a recent bill)
- The annual fee, in a sealed envelope
- Your old plot key

Questions? Email plots@example.org
or call 01632 960 123 (evenings).
More info: www.example.org/garden`;

// Deliberately tricky: an ambiguous numeric date, a short phone number and a
// deadline-like date with no year. Helena should say CHECK ORIGINAL for these.
const NOTICE_B = `GREENFIELD LIBRARY CLOSED FOR REPAIRS

We close on Friday 12/03/2027 for roof repairs.
Books due before 1 March go in the drop box.
Reopening date to be confirmed.

Remember to:
* Return all borrowed items
* Collect your reserved books

Help desk: help@example.com or Tel 555-0147
www.example.com/greenfield`;

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function noticeImage(text: string): string {
  const lines = text.split('\n');
  const lineHeight = 26;
  const width = 640;
  const height = 70 + lines.length * lineHeight + 40;
  const body = lines
    .map((l, i) => {
      const weight = i === 0 ? ' font-weight="bold"' : '';
      return `<text x="36" y="${60 + i * lineHeight}" xml:space="preserve"${weight}>${escapeXml(l)}</text>`;
    })
    .join('');
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="#f4ecd8"/>` +
    `<rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="#7a6a4a" stroke-width="2" stroke-dasharray="6 4"/>` +
    `<g font-family="Courier New, monospace" font-size="15" fill="#2b2418">${body}</g>` +
    `<g transform="translate(${width - 190} ${height - 46}) rotate(-6)">` +
    `<rect width="160" height="28" fill="none" stroke="#b00020" stroke-width="2"/>` +
    `<text x="80" y="19" text-anchor="middle" font-family="Courier New, monospace" font-size="14" font-weight="bold" fill="#b00020">SAMPLE - MADE UP</text></g>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SAMPLE_NOTICES: SampleNotice[] = [
  { id: 'garden', label: 'Sample A: Garden notice', text: NOTICE_A, imageUrl: noticeImage(NOTICE_A) },
  { id: 'library', label: 'Sample B: Library notice', text: NOTICE_B, imageUrl: noticeImage(NOTICE_B) },
];
