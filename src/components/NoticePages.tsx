import { useState } from 'react';
import type { ReactNode } from 'react';
import type { NoticeExtraction, Found } from '../lib/extraction/index.ts';
import { buildIcs } from '../lib/ics.ts';
import { buildShareText } from '../lib/share.ts';
import { IconCalendar, IconCopy, IconShare } from './Icons.tsx';
import { CheckOriginal, EmptyState, FieldValue, PageFrame } from './Shell.tsx';

export interface NoticeResult {
  extraction: NoticeExtraction;
  imageUrl: string;
  rawText: string;
  /** 0-100, or null for cached samples. */
  ocrConfidence: number | null;
  isSample: boolean;
}

const BLURRY_BELOW = 60;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="label">{label}</div>
      <div className="val">{children}</div>
    </div>
  );
}

function SampleBanner({ result }: { result: NoticeResult }) {
  if (!result.isSample) return null;
  return <p className="sample-banner">Sample notice, made up. Cached result, no scan needed.</p>;
}

export function OriginalPanel({ result }: { result: NoticeResult }) {
  return (
    <aside className="original glass" aria-label="Original image">
      <div className="original-head">Original</div>
      <img src={result.imageUrl} alt="The notice you provided" />
      <details>
        <summary>What the reader saw</summary>
        <pre>{result.rawText.trim() || '(nothing)'}</pre>
      </details>
    </aside>
  );
}

function CalendarButton({ iso, title }: { iso: string; title: string }) {
  const [confirmed, setConfirmed] = useState(false);

  const download = () => {
    const ics = buildIcs({ iso, title });
    if (!ics) return;
    const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'deadline.ics';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="calendar">
      <label className="switch-row">
        <input type="checkbox" className="switch" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} /> I checked{' '}
        {iso} against the original
      </label>
      <button className="btn btn-primary" disabled={!confirmed} onClick={download}>
        <IconCalendar size={18} /> Add deadline to calendar (.ics)
      </button>
    </div>
  );
}

export function Page101({ result }: { result: NoticeResult }) {
  const ex = result.extraction;
  const d = ex.deadline;
  const blurry = result.ocrConfidence !== null && result.ocrConfidence < BLURRY_BELOW;
  const calendarTitle = ex.headline && ex.headline.confidence === 'high' ? `${ex.headline.value} (deadline)` : 'Notice deadline';

  return (
    <PageFrame num={101} title="Summary and deadline">
      <SampleBanner result={result} />
      {blurry && (
        <p className="warn">The reader was not sure about this scan ({Math.round(result.ocrConfidence ?? 0)}% sure). Check everything against the original.</p>
      )}
      <Row label="HEADLINE">
        <FieldValue f={ex.headline} />
      </Row>
      <Row label="DEADLINE">
        {d ? (
          <>
            {d.text}
            {d.iso ? ` = ${d.iso}` : ''}
            {(d.confidence === 'low' || !d.iso) && (
              <>
                {' '}
                <CheckOriginal />
              </>
            )}
          </>
        ) : (
          <CheckOriginal why="no deadline found" />
        )}
      </Row>
      {d?.iso && <CalendarButton iso={d.iso} title={calendarTitle} />}
      <Row label="ALL DATES">
        {ex.dates.length === 0 ? (
          <CheckOriginal why="no dates found" />
        ) : (
          <ul className="plain">
            {ex.dates.map((m, i) => (
              <li key={i}>
                {m.text}
                {m.iso ? '' : ' '}
                {!m.iso && <CheckOriginal why="incomplete or ambiguous" />}
              </li>
            ))}
          </ul>
        )}
      </Row>
      <Row label="SUMMARY">
        {ex.summary.length === 0 ? (
          <CheckOriginal />
        ) : (
          ex.summary.map((s, i) => <p key={i}>{s}</p>)
        )}
      </Row>
    </PageFrame>
  );
}

export function Page102({ result, onHome }: { result: NoticeResult; onHome: () => void }) {
  const reqs = result.extraction.requirements;
  return (
    <PageFrame num={102} title="Requirements">
      <SampleBanner result={result} />
      {reqs.length === 0 ? (
        <EmptyState
          message="No requirement lines found. The ghost looked everywhere. Check the original."
          action={
            <button className="btn btn-primary" onClick={onHome}>
              Try another notice (100)
            </button>
          }
        />
      ) : (
        <ul className="checklist">
          {reqs.map((r, i) => (
            <li key={i}>
              <span className="box" aria-hidden="true" />
              <span>
                <FieldValue f={r} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </PageFrame>
  );
}

function hrefFor(kind: 'email' | 'phone' | 'link', f: Found): string | null {
  if (f.confidence === 'low') return null;
  if (kind === 'email') return `mailto:${f.value}`;
  if (kind === 'phone') return `tel:${f.value.replace(/[^\d+]/g, '')}`;
  return /^https?:\/\//i.test(f.value) ? f.value : `https://${f.value}`;
}

function ContactList({ title, kind, items }: { title: string; kind: 'email' | 'phone' | 'link'; items: Found[] }) {
  return (
    <Row label={title}>
      {items.length === 0 ? (
        <CheckOriginal why="none found" />
      ) : (
        <ul className="plain">
          {items.map((f, i) => {
            const href = hrefFor(kind, f);
            return (
              <li key={i}>
                {href ? (
                  <a href={href} target={kind === 'link' ? '_blank' : undefined} rel="noopener noreferrer">
                    {f.value}
                  </a>
                ) : (
                  f.value
                )}
                {f.confidence === 'low' && (
                  <>
                    {' '}
                    <CheckOriginal />
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Row>
  );
}

export function Page103({ result }: { result: NoticeResult }) {
  const ex = result.extraction;
  return (
    <PageFrame num={103} title="Contacts">
      <SampleBanner result={result} />
      <ContactList title="EMAIL" kind="email" items={ex.emails} />
      <ContactList title="PHONE" kind="phone" items={ex.phones} />
      <ContactList title="LINKS" kind="link" items={ex.links} />
    </PageFrame>
  );
}

export function Page104({ result }: { result: NoticeResult }) {
  const text = buildShareText(result.extraction);
  const [note, setNote] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNote('COPIED');
    } catch {
      setNote('Could not copy. Press and hold the text, then choose copy.');
    }
  };

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const share = async () => {
    try {
      await navigator.share({ title: 'Helena teletext', text });
    } catch {
      setNote('Sharing was cancelled. You can still copy the text.');
    }
  };

  return (
    <PageFrame num={104} title="Shareable view">
      <SampleBanner result={result} />
      <p>Phone numbers and emails are masked here, so it is safer to send on. Links are not masked.</p>
      <textarea className="share" readOnly value={text} rows={16} aria-label="Shareable text" />
      <div className="actions">
        <button className="btn btn-primary" onClick={copy}>
          <IconCopy size={18} /> Copy text
        </button>
        {canShare && (
          <button className="btn" onClick={share}>
            <IconShare size={18} /> Share
          </button>
        )}
      </div>
      <p role="status" className="hint">{note}</p>
    </PageFrame>
  );
}
