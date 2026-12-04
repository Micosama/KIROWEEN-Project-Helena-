import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Found } from '../lib/extraction/index.ts';
import { IconArrow, IconGhost } from './Icons.tsx';
import { SpiderReplayButton } from './SpiderIntro.tsx';

export const PAGE_INDEX: Array<{ num: number; label: string }> = [
  { num: 100, label: 'Home' },
  { num: 101, label: 'Summary' },
  { num: 102, label: 'Checklist' },
  { num: 103, label: 'Contacts' },
  { num: 104, label: 'Share' },
  { num: 200, label: 'Dictaphone' },
  { num: 201, label: 'Essentials' },
  { num: 202, label: 'Letter' },
  { num: 300, label: 'Book room' },
  { num: 301, label: 'Passage' },
  { num: 199, label: 'About' },
];

export function Logo() {
  return (
    <span className="logo" aria-label="Helena">
      Helena<span className="logo-dot" aria-hidden="true" />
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
      <label htmlFor="page-number">Page</label>
      <input
        id="page-number"
        value={draft}
        onChange={(e) => setDraft(e.target.value.replace(/\D/g, '').slice(0, 3))}
        inputMode="numeric"
        autoComplete="off"
        maxLength={3}
        aria-describedby="page-hint"
      />
      <button type="submit" className="icon-btn" aria-label="Go to page">
        <IconArrow size={18} />
      </button>
      <span id="page-hint" className="hint" role="status">{hint}</span>
    </form>
  );
}

export function Fastext({ page, onGo }: { page: number; onGo: (n: number) => void }) {
  return (
    <nav className="fastext" aria-label="Page shortcuts">
      {PAGE_INDEX.map((p) => (
        <button
          key={p.num}
          className={`chip${p.num === page ? ' is-current' : ''}`}
          aria-current={p.num === page ? 'page' : undefined}
          onClick={() => onGo(p.num)}
        >
          <b className="mono">{p.num}</b> {p.label}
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
      {parts.map((p) => (
        <span key={p} className="stitched-chip">{p}</span>
      ))}
    </div>
  );
}

export function Footer({ page }: { page?: number }) {
  // The natural voice sends the passage being read to Google, so say so where it can happen.
  const bookRoom = page === 300 || page === 301;
  return (
    <footer className="tt-footer">
      <p>
        {bookRoom
          ? 'Processed in your browser. Helena stores nothing. The optional natural voice sends the passage being read to Google.'
          : 'Processed in your browser. Nothing is stored or uploaded.'}
      </p>
      <SpiderReplayButton />
    </footer>
  );
}

export function PageFrame(props: { num: number; title: string; children: ReactNode }) {
  return (
    <section className="page glass" aria-label={`Page ${props.num}, ${props.title}`}>
      <div className="page-head">
        <span className="page-num mono">{props.num}</span>
        <h1 className="page-title">{props.title}</h1>
      </div>
      <div className="page-body">{props.children}</div>
      <div className="page-foot">Machine-read, check the original</div>
    </section>
  );
}

export function Ghost({ size = 'big' }: { size?: 'big' | 'small' }) {
  return (
    <span className={`ghost ghost-${size}`} role="img" aria-label="A friendly ghost">
      <IconGhost size={size === 'big' ? 64 : 28} />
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
      <h2 className="error-title">{props.title}</h2>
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
