import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Chunk } from '../lib/narration.ts';
import { createEngine } from '../lib/voiceEngine.ts';
import type { Narration } from '../lib/voiceEngine.ts';
import type { BookResult } from './BookRoomPage.tsx';
import { EmptyState, PageFrame } from './Shell.tsx';

// ------------------------------------------------------------ the page

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <div className="label">{label}</div>
      <div className="val">{children}</div>
    </div>
  );
}

type Reading =
  | { status: 'closed' }
  | { status: 'preparing' }
  | { status: 'reading'; chunk: number }
  | { status: 'done' }
  | { status: 'error'; message: string };

export function PassagePage({ book, onGo }: { book: BookResult | null; onGo: (n: number) => void }) {
  // The one place the app chooses a voice engine. Swap createEngine() to change the voice.
  const engine = useMemo(() => createEngine(), []);
  const [reading, setReading] = useState<Reading>({ status: 'closed' });
  const [voiceName, setVoiceName] = useState('');
  const narration = useRef<Narration | null>(null);

  // Stop the voice if the user leaves the page.
  useEffect(() => {
    return () => narration.current?.stop();
  }, []);

  if (!book) {
    return (
      <PageFrame num={301} title="Passage">
        <EmptyState
          message="No passage yet. Pick a chapter first and I will find the tense bit."
          action={
            <button className="btn btn-primary" onClick={() => onGo(300)}>
              Go to 300 and pick a chapter
            </button>
          }
        />
      </PageFrame>
    );
  }

  const { passage, source } = book;
  const b = passage.breakdown;
  const canRead = engine.available();

  // Called straight from the tap, because phones only let a tap start speech.
  const read = () => {
    narration.current?.stop();
    setReading({ status: 'preparing' });
    void engine.prepare().then((v) => setVoiceName(v.voice));
    narration.current = engine.speak(passage.text, {
      onChunk: (i) => setReading({ status: 'reading', chunk: i }),
      onEnd: () => setReading({ status: 'done' }),
      onError: (message) => setReading({ status: 'error', message }),
    });
  };

  const close = () => {
    narration.current?.stop();
    narration.current = null;
    setReading({ status: 'closed' });
  };

  return (
    <PageFrame num={301} title="The tense passage">
      <Row label="FROM">{source}</Row>
      <Row label="TENSION">
        <b>{passage.score}</b> points per 100 words
        <span className="meter" aria-hidden="true">
          <span style={{ width: `${Math.min(100, Math.round((passage.score / 50) * 100))}%` }} />
        </span>
      </Row>
      <Row label="WHY">
        {b.intenseCount} intense word{b.intenseCount === 1 ? '' : 's'}
        {b.intenseWords.length > 0 && <> ({b.intenseWords.slice(0, 6).map((w) => w.word).join(', ')})</>}, {b.exclamations} exclamation
        mark{b.exclamations === 1 ? '' : 's'}, {b.shortSentences} short sentence{b.shortSentences === 1 ? '' : 's'}, {b.dialoguePercent}% dialogue
      </Row>

      <div className="passage" lang="en">
        {passage.text.split(/\n\s*\n/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>

      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={read} disabled={!canRead} aria-describedby="read-help">
          Read aloud
        </button>
        <button type="button" className="btn" onClick={() => onGo(300)}>
          Pick another
        </button>
      </div>
      <p id="read-help" className="hint">
        {canRead ? 'Uses your browser’s own voice. Nothing is uploaded.' : "This browser can't read aloud. You can still read the passage here."}
      </p>

      {/* A portal: the page card uses backdrop-filter, which would trap a fixed full-screen view inside the card. */}
      {reading.status !== 'closed' &&
        createPortal(
          <ReadingView
            text={passage.text}
            chunks={engine.plan(passage.text)}
            reading={reading}
            voiceName={voiceName}
            onStop={close}
            onAgain={read}
          />,
          document.body,
        )}
    </PageFrame>
  );
}

// ------------------------------------------------------- the reading view

interface ReadingViewProps {
  text: string;
  chunks: Chunk[];
  reading: Exclude<Reading, { status: 'closed' }>;
  voiceName: string;
  onStop: () => void;
  onAgain: () => void;
}

function statusLine(reading: ReadingViewProps['reading']): string {
  switch (reading.status) {
    case 'preparing':
      return 'Warming up the voice...';
    case 'reading':
      return 'Reading...';
    case 'done':
      return 'The end of the passage.';
    case 'error':
      return reading.message;
  }
}

function ReadingView({ text, chunks, reading, voiceName, onStop, onAgain }: ReadingViewProps) {
  const current = reading.status === 'reading' ? reading.chunk : reading.status === 'done' ? chunks.length : -1;
  const currentRef = useRef<HTMLSpanElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);

  // Full screen means the page behind should not scroll, and the keyboard should land on the buttons.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    mainButton.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    currentRef.current?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  }, [current]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStop]);

  // Lay the passage out again as pieces, so the one being read can be lit up.
  const pieces: ReactNode[] = [];
  let pos = 0;
  chunks.forEach((c, i) => {
    if (c.start > pos) pieces.push(text.slice(pos, c.start));
    const state = i < current ? 'was' : i === current ? 'now' : 'next';
    pieces.push(
      <span key={i} ref={state === 'now' ? currentRef : undefined} className={`line line-${state}`}>
        {c.text}
      </span>,
    );
    pos = c.end;
  });
  if (pos < text.length) pieces.push(text.slice(pos));

  return (
    <div className="reader" role="dialog" aria-modal="true" aria-label="Reading aloud">
      <div className="reader-zoom" aria-hidden="true" />
      <div className="reader-scan" aria-hidden="true" />
      <div className="reader-flicker" aria-hidden="true" />
      <div className="reader-top">
        <span className="page-num mono">301</span>
        <span className="reader-voice">{voiceName ? `Voice: ${voiceName}` : ''}</span>
      </div>
      <div className="reader-text" aria-live="off">{pieces}</div>
      <div className="reader-bottom">
        <p className={`reader-status${reading.status === 'error' ? ' is-error' : ''}`} role="status" aria-live="polite">
          {statusLine(reading)}
        </p>
        <div className="actions">
          {(reading.status === 'done' || reading.status === 'error') && (
            <button type="button" className="btn btn-primary" onClick={onAgain}>
              Read again
            </button>
          )}
          <button
            ref={mainButton}
            type="button"
            className={`btn${reading.status === 'reading' || reading.status === 'preparing' ? ' btn-primary' : ''}`}
            onClick={onStop}
          >
            {reading.status === 'reading' || reading.status === 'preparing' ? 'Stop' : 'Close'}
          </button>
        </div>
      </div>
    </div>
  );
}
