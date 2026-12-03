import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Found } from '../lib/extraction/index.ts';

const LETTER_COLOURS = ['red', 'green', 'yellow', 'cyan', 'magenta', 'white'];

export const PAGE_INDEX: Array<{ num: number; label: string }> = [
  { num: 100, label: 'HOME' },
  { num: 101, label: 'SUMMARY' },
  { num: 102, label: 'CHECKLIST' },
  { num: 103, label: 'CONTACTS' },
  { num: 104, label: 'SHARE' },
  { num: 199, label: 'ABOUT' },
];

export function Logo() {
  return (
    <span className="logo" aria-label="HELENA">
      {'HELENA'.split('').map((ch, i) => (
        <span key={i} className={`fg-${LETTER_COLOURS[i % LETTER_COLOURS.length]}`} aria-hidden="true">
          {ch}
        </span>
      ))}
    </span>
  );
}

export function Header({ page, onGo }: { page: number; onGo: (n: number) => void }) {
  return (
    <header className="tt-header">
      <Logo />
      <PageInput key={page} page={page} onGo={onGo} />
    </header>
  );
}

function PageInput({ page, onGo }: { page: number; onGo: (n: number) => void }) {
  const [draft, setDraft] = useState(String(page));
  const [hint, setHint] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (/^\d{3}$/.test(draft)) {
      setHint('');
      onGo(Number(draft));
    } else {
      setHint('Type 3 digits, like 101');
    }
  };

  return (
    <form className="page-input" onSubmit={submit}>
      <label htmlFor="page-number">PAGE</label>
      <input
        id="page-number"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
        inputMode="numeric"
        autoComplete="off"
        maxLength={3}
        aria-describedby="page-hint"
      />
      <span className="cursor" aria-hidden="true">█</span>
      <button type="submit">GO</button>
      <span id="page-hint" className="hint" role="status">{hint}</span>
    </form>
  );
}

export function Fastext({ page, onGo }: { page: number; onGo: (n: number) => void }) {
  const colours = ['red', 'green', 'yellow', 'cyan', 'magenta', 'white'];
  return (
    <nav className="fastext" aria-label="Page shortcuts">
      {PAGE_INDEX.map((p, i) => (
        <button
          key={p.num}
          className={`bg-${colours[i]}${p.num === page ? ' current' : ''}`}
          onClick={() => onGo(p.num)}
        >
          <b>{p.num}</b> {p.label}
        </button>
      ))}
    </nav>
  );
}

export function StitchedStrip() {
  const parts = ['PAPER NOTICE', 'TAPE RECORDER', 'PRINTED BOOK', 'BROWSER TECH', '1970s TELETEXT'];
  return (
    <div className="stitched" aria-label="Stitched from">
      <span className="stitched-label">STITCHED FROM</span>
      {parts.map((p, i) => (
        <span key={p} className={`bg-${LETTER_COLOURS[i]}`}>{p}</span>
      ))}
    </div>
  );
}

export function Footer() {
  return (
    <footer className="tt-footer">
      <p>Processed in your browser. Nothing is stored or uploaded.</p>
    </footer>
  );
}

export function PageFrame(props: { num: number; title: string; band: string; children: ReactNode }) {
  return (
    <section className="page" aria-label={`Page ${props.num}, ${props.title}`}>
      <div className={`band bg-${props.band}`}>
        <span>P{props.num}</span>
        <span>{props.title}</span>
      </div>
      <div className="page-body">{props.children}</div>
      <div className="page-foot">Machine-read, check the original</div>
    </section>
  );
}

export function Ghost({ size = 'big' }: { size?: 'big' | 'small' }) {
  return (
    <span className={`ghost ghost-${size}`} role="img" aria-label="A friendly ghost">
      👻
    </span>
  );
}

export function EmptyState(props: { message: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <Ghost />
      <p>{props.message}</p>
      {props.action}
    </div>
  );
}

export function ErrorBox(props: { title: string; message: string; action?: ReactNode }) {
  return (
    <div className="error" role="alert">
      <div className="band bg-red">{props.title}</div>
      <p>{props.message}</p>
      {props.action}
    </div>
  );
}

export function CheckOriginal({ why }: { why?: string }) {
  return <span className="check">CHECK ORIGINAL{why ? ` (${why})` : ''}</span>;
}

export function FieldValue({ f }: { f: Found | null }) {
  if (!f) return <CheckOriginal />;
  return (
    <>
      {f.value}
      {f.confidence === 'low' && (
        <>
          {' '}
          <CheckOriginal />
        </>
      )}
    </>
  );
}
