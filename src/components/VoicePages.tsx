import { useState } from 'react';
import type { ReactNode } from 'react';
import { buildEssentialsShareText } from '../lib/essentials.ts';
import type { Essentials } from '../lib/essentials.ts';
import type { Found } from '../lib/extraction/index.ts';
import { EMPTY_FIELDS, LETTER_KINDS, buildLetter, findPlaceholders, prefillFields } from '../lib/letters.ts';
import type { LetterFields, LetterKind } from '../lib/letters.ts';
import { IconCopy, IconDownload } from './Icons.tsx';
import { CheckOriginal, EmptyState, FieldValue, PageFrame } from './Shell.tsx';

export interface VoiceResult {
  transcript: string;
  essentials: Essentials;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="label">{label}</div>
      <div className="val">{children}</div>
    </div>
  );
}

function NothingYet({ num, title, onGo }: { num: number; title: string; onGo: (n: number) => void }) {
  return (
    <PageFrame num={num} title={title}>
      <EmptyState
        message="Nothing here yet. Record or type a voice note first and I will fill this in."
        action={
          <button className="btn btn-primary" onClick={() => onGo(200)}>
            Go to 200 and add a voice note
          </button>
        }
      />
    </PageFrame>
  );
}

function List({ items, none }: { items: Found[]; none: string }) {
  if (items.length === 0) return <CheckOriginal why={none} />;
  return (
    <ul className="plain">
      {items.map((f, i) => (
        <li key={i}>
          <FieldValue f={f} />
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ 201

export function EssentialsPage({ voice, onGo }: { voice: VoiceResult | null; onGo: (n: number) => void }) {
  const [note, setNote] = useState('');
  if (!voice) return <NothingYet num={201} title="Essentials" onGo={onGo} />;
  const es = voice.essentials;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(buildEssentialsShareText(es));
      setNote('Copied. Emails and phone numbers are masked.');
    } catch {
      setNote('Could not copy. Press and hold the text, then choose copy.');
    }
  };

  return (
    <PageFrame num={201} title="Essentials">
      <Row label="TASKS">
        {es.tasks.length === 0 ? (
          <CheckOriginal why="no tasks found" />
        ) : (
          <ul className="checklist">
            {es.tasks.map((t, i) => (
              <li key={i}>
                <span className="box" aria-hidden="true" />
                <span>
                  <FieldValue f={t} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Row>

      <Row label="DATES">
        {es.dates.length === 0 && es.relative.length === 0 ? (
          <CheckOriginal why="no dates found" />
        ) : (
          <ul className="plain">
            {es.dates.map((d, i) => (
              <li key={`d${i}`}>
                {d.text}
                {d.iso ? ` = ${d.iso}` : ''}
                {d.deadlineHint ? ' (looks like a deadline)' : ''}
                {!d.iso && (
                  <>
                    {' '}
                    <CheckOriginal why="incomplete or ambiguous" />
                  </>
                )}
              </li>
            ))}
            {es.relative.map((r, i) => (
              <li key={`r${i}`}>
                {r.value} <CheckOriginal why="which date?" />
              </li>
            ))}
          </ul>
        )}
      </Row>

      <Row label="TIMES">
        <List items={es.times} none="no times found" />
      </Row>

      <Row label="KEY FACTS">
        <List items={es.facts} none="none found" />
      </Row>

      <Row label="CONTACTS">
        {es.emails.length + es.phones.length + es.links.length === 0 ? (
          <CheckOriginal why="none found" />
        ) : (
          <ul className="plain">
            {[...es.emails, ...es.phones, ...es.links].map((f, i) => (
              <li key={i}>
                <FieldValue f={f} />
              </li>
            ))}
          </ul>
        )}
      </Row>

      <details className="transcript">
        <summary>What I heard</summary>
        <p>{voice.transcript}</p>
      </details>

      <div className="actions">
        <button className="btn btn-primary" onClick={() => onGo(202)}>
          Write a letter from this
        </button>
        <button className="btn" onClick={() => void copy()}>
          <IconCopy size={18} /> Copy masked summary
        </button>
      </div>
      <p role="status" className="hint">{note}</p>
    </PageFrame>
  );
}

// ------------------------------------------------------------------ 202

function Field(props: { id: string; label: string; value: string; onChange: (v: string) => void; hint?: string }) {
  return (
    <div className="field">
      <label className="label" htmlFor={props.id}>{props.label}</label>
      <input
        id={props.id}
        className="input"
        type="text"
        value={props.value}
        placeholder={props.hint}
        onChange={(e) => props.onChange(e.target.value)}
        autoComplete="off"
      />
    </div>
  );
}

export function LetterPage({ voice, onGo }: { voice: VoiceResult | null; onGo: (n: number) => void }) {
  const [kind, setKind] = useState<LetterKind>('request');
  const [fields, setFields] = useState<LetterFields>(() =>
    voice ? prefillFields('request', voice.transcript, voice.essentials) : EMPTY_FIELDS,
  );
  /** The letter as the user has edited it by hand. null means "show the template". */
  const [edited, setEdited] = useState<string | null>(null);
  const [note, setNote] = useState('');

  if (!voice) return <NothingYet num={202} title="Write it for me" onGo={onGo} />;

  const info = LETTER_KINDS.find((k) => k.kind === kind) ?? LETTER_KINDS[0];
  const set = (patch: Partial<LetterFields>) => setFields((f) => ({ ...f, ...patch }));
  const text = edited ?? buildLetter(kind, fields);
  const holes = findPlaceholders(text);

  const pickKind = (next: LetterKind) => {
    setKind(next);
    // Fill in the dates for this kind from the voice note, but never overwrite what the user typed.
    const fresh = prefillFields(next, voice.transcript, voice.essentials);
    setFields((f) => ({
      ...f,
      startDate: f.startDate || fresh.startDate,
      endDate: f.endDate || fresh.endDate,
      replyBy: f.replyBy || fresh.replyBy,
    }));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setNote('Copied.');
    } catch {
      setNote('Could not copy. Press and hold the text, then choose copy.');
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${kind}-letter.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <PageFrame num={202} title="Write it for me">
      <p className="note">
        A draft made from your own words. Read it, fill the [GAPS] and edit it before you use it. It makes no legal, medical or financial claims and is not advice.
      </p>

      <div className="kinds" role="group" aria-label="Letter type">
        {LETTER_KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            className={`chip${k.kind === kind ? ' is-current' : ''}`}
            aria-pressed={k.kind === kind}
            onClick={() => pickKind(k.kind)}
          >
            {k.label}
          </button>
        ))}
      </div>

      <Field id="f-sender" label="Your name" value={fields.senderName} onChange={(v) => set({ senderName: v })} />
      <Field id="f-recipient" label="Who is it to?" value={fields.recipientName} onChange={(v) => set({ recipientName: v })} />
      <Field id="f-subject" label={info.subjectLabel} value={fields.subject} onChange={(v) => set({ subject: v })} hint={info.subjectHint} />
      {kind === 'leave' ? (
        <>
          <Field id="f-start" label="From" value={fields.startDate} onChange={(v) => set({ startDate: v })} hint="as you said it" />
          <Field id="f-end" label="To" value={fields.endDate} onChange={(v) => set({ endDate: v })} hint="as you said it" />
        </>
      ) : (
        <Field id="f-reply" label="Reply by (optional)" value={fields.replyBy} onChange={(v) => set({ replyBy: v })} hint="as you said it" />
      )}
      <div className="field">
        <label className="label" htmlFor="f-details">Your words</label>
        <textarea
          id="f-details"
          className="share"
          rows={5}
          value={fields.details}
          onChange={(e) => set({ details: e.target.value })}
        />
      </div>

      <h2 className="subhead">Your letter</h2>
      {holes.length > 0 && (
        <p className="warn">
          {holes.length} gap{holes.length === 1 ? '' : 's'} still to fill: {holes.join(' ')}
        </p>
      )}
      <textarea
        className="share letter"
        rows={18}
        value={text}
        onChange={(e) => setEdited(e.target.value)}
        aria-label="Letter text, you can edit it"
      />
      {edited !== null && (
        <p className="hint">
          You have edited the letter by hand, so the fields above will not change it.{' '}
          <button className="link" onClick={() => setEdited(null)}>Reset to the template</button>
        </p>
      )}

      <div className="actions">
        <button className="btn btn-primary" onClick={() => void copy()}>
          <IconCopy size={18} /> Copy letter
        </button>
        <button className="btn" onClick={download}>
          <IconDownload size={18} /> Download .txt
        </button>
      </div>
      <p role="status" className="hint">{note}</p>
    </PageFrame>
  );
}
