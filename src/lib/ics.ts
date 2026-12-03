/** Builds a minimal all-day calendar event (.ics). Returns null if the date is not a valid YYYY-MM-DD. */

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function compact(d: Date): string {
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

function simpleHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

export function buildIcs(opts: { iso: string; title: string; now?: Date }): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(opts.iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const start = new Date(Date.UTC(y, mo - 1, d));
  if (start.getUTCFullYear() !== y || start.getUTCMonth() !== mo - 1 || start.getUTCDate() !== d) return null;
  const end = new Date(Date.UTC(y, mo - 1, d + 1));
  const day = (dt: Date): string => compact(dt).slice(0, 8);
  const title = opts.title.trim() || 'Notice deadline';

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Helena//Teletext notice helper//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${opts.iso}-${simpleHash(title)}@helena.local`,
    `DTSTAMP:${compact(opts.now ?? new Date())}`,
    `DTSTART;VALUE=DATE:${day(start)}`,
    `DTEND;VALUE=DATE:${day(end)}`,
    `SUMMARY:${escapeText(title)}`,
    'DESCRIPTION:Added from Helena. Machine-read\\, check the original notice.',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
