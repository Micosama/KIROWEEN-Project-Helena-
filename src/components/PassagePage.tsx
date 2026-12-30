import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Chunk } from '../lib/narration.ts';
import { DEFAULT_TONE, TONES, getTone } from '../lib/tones.ts';
import type { ToneId } from '../lib/tones.ts';
import { NO_TITLE } from '../lib/chapters.ts';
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

/** The four reading tones as a row of buttons. Used on the page and on the read-aloud screen. */
function TonePicker({ tone, onTone, id }: { tone: ToneId; onTone: (t: ToneId) => void; id: string }) {
  const current = getTone(tone);
  return (
    <div className="tones">
      <div className="label" id={`${id}-label`}>Reading tone</div>
      <div className="kinds" role="group" aria-labelledby={`${id}-label`}>
        {TONES.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip${t.id === tone ? ' is-current' : ''}`}
            aria-pressed={t.id === tone}
            onClick={() => onTone(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <p className="hint">{current.hint}</p>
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
  // Two engines: the natural Gemini voice (which falls back to the basic voice by itself) and the basic voice.
  // createEngine() is the one place that decides what they are.
  const basic = useMemo(() => createEngine({ natural: false }), []);
  const natural = useMemo(() => createEngine({ natural: true }), []);
  // The natural voice sends the passage to Google. That is fine for the built-in public-domain text,
  // so it starts on there. For text the user pasted it starts off and they choose.
  const [useNatural, setUseNatural] = useState(() => book?.bundled === true);
  const engine = useNatural ? natural : basic;
  const [tone, setTone] = useState<ToneId>(DEFAULT_TONE);
  const [reading, setReading] = useState<Reading>({ status: 'closed' });
  const [voiceName, setVoiceName] = useState('');
  const [fallbackNote, setFallbackNote] = useState('');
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
  const reasonOff = book.bundled ? '' : ' It is off by default for text you pasted or opened from a PDF.';
  const demoNote = book.bundled && tone !== DEFAULT_TONE ? ' The ready-made demo audio is only in the Scary tone, so this tone is made live.' : '';

  // Called straight from the tap, because phones only let a tap start speech.
  const read = (withTone: ToneId = tone) => {
    narration.current?.stop();
    setFallbackNote('');
    setReading({ status: 'preparing' });
    void engine.prepare().then((v) => setVoiceName(v.voice));
    narration.current = engine.speak(
      passage.text,
      {
        onChunk: (i) => setReading({ status: 'reading', chunk: i }),
        onEnd: () => setReading({ status: 'done' }),
        onError: (message) => setReading({ status: 'error', message }),
        onPreparing: () => setReading({ status: 'preparing' }),
        onFallback: (note) => {
          setFallbackNote(note);
          void basic.prepare().then((v) => setVoiceName(v.voice));
        },
      },
      { persist: book.bundled, tone: withTone },
    );
  };

  // Changing the tone while reading starts the passage again in the new tone.
  const changeTone = (t: ToneId) => {
    setTone(t);
    if (reading.status !== 'closed') read(t);
  };

  const close = () => {
    narration.current?.stop();
    narration.current = null;
    setReading({ status: 'closed' });
  };

  return (
    <PageFrame num={301} title="The tense passage">
      <Row label="FROM">
        {source}
        {book.checkTitle && <> <span className="pill">{NO_TITLE}</span></>}
      </Row>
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

      {natural.available() && (
        <label className="switch-row">
          <input
            type="checkbox"
            className="switch"
            checked={useNatural}
            disabled={reading.status !== 'closed'}
            onChange={(e) => setUseNatural(e.target.checked)}
          />
          Natural voice (Gemini)
        </label>
      )}

      <TonePicker tone={tone} onTone={changeTone} id="tone-page" />

      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={() => read()} disabled={!canRead} aria-describedby="read-help">
          Read aloud
        </button>
        <button type="button" className="btn" onClick={() => onGo(300)}>
          Pick another
        </button>
      </div>
      <p id="read-help" className="hint">
        {!canRead
          ? "This browser can't read aloud. You can still read the passage here."
          : useNatural
            ? `The natural voice sends this passage to Google's Gemini, through Helena's server, to be spoken. Helena does not store it and asks Google not to keep it. If it fails, the basic voice takes over.${reasonOff}${demoNote}`
            : 'Uses your browser’s own basic voice. Nothing is uploaded.'}
      </p>
      {fallbackNote && reading.status === 'closed' && <p className="hint">{fallbackNote}</p>}

      {/* A portal: the page card uses backdrop-filter, which would trap a fixed full-screen view inside the card. */}
      {reading.status !== 'closed' &&
        createPortal(
          <ReadingView
            text={passage.text}
            chunks={engine.plan(passage.text)}
            reading={reading}
            voiceName={voiceName}
            note={fallbackNote}
            onStop={close}
            onAgain={() => read()}
            tone={tone}
            onTone={changeTone}
            natural={useNatural}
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
  /** Shown when the natural voice was not used, for example "Using the basic voice." */
  note: string;
  onStop: () => void;
  onAgain: () => void;
  tone: ToneId;
  onTone: (t: ToneId) => void;
  /** True when the natural voice is switched on. */
  natural: boolean;
}

function statusLine(reading: ReadingViewProps['reading']): string {
  switch (reading.status) {
    case 'preparing':
      return 'Preparing voice...';
    case 'reading':
      return 'Reading...';
    case 'done':
      return 'The end of the passage.';
    case 'error':
      return reading.message;
  }
}

function ReadingView({ text, chunks, reading, voiceName, note, onStop, onAgain, tone, onTone, natural }: ReadingViewProps) {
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
        {note ? (
          <p className="reader-note">{note}</p>
        ) : (
          natural && <p className="reader-note">The natural voice sends this passage to Google.</p>
        )}
        <TonePicker tone={tone} onTone={onTone} id="tone-reader" />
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
