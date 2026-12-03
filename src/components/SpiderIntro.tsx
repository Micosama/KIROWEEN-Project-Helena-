/**
 * First-visit spider intro. Self-contained and easy to remove.
 *
 * To remove it:
 *  1. delete this file and SpiderIntro.css
 *  2. remove <SpiderIntro /> from src/main.tsx
 *  3. remove <SpiderReplayButton /> from the Footer in src/components/Shell.tsx
 *
 * Behaviour
 *  - Plays once per browser (flag in localStorage). If storage is blocked it still
 *    plays only once per page load.
 *  - ?spider=1 in the URL always plays it. The footer spider icon replays it.
 *  - "Skip" button, tap anywhere, or Escape skips. The app is usable immediately.
 *  - prefers-reduced-motion: a short calm fade with a small static spider (CSS).
 *  - No sound. All motion is CSS transforms and opacity.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import './SpiderIntro.css';

const STORAGE_KEY = 'helena:intro-seen';
const REPLAY_EVENT = 'helena:replay-intro';
/** Safety net in case an animationend event never arrives. */
const FALLBACK_MS = 5000;
/** After this the overlay is already fading out, so skipping just ends it. */
const LATE_SKIP_MS = 2900;

let autoplayDecision: boolean | null = null;

/** Decided once per page load, so React StrictMode double-rendering cannot change the answer. */
function shouldAutoplay(): boolean {
  if (autoplayDecision !== null) return autoplayDecision;

  let forced = false;
  try {
    forced = new URLSearchParams(window.location.search).get('spider') === '1';
  } catch {
    /* no window.location: ignore */
  }

  let seen = false;
  try {
    seen = window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    /* storage blocked: treat as not seen, the module-level decision still limits it to once per load */
  }

  autoplayDecision = forced || !seen;
  if (autoplayDecision) {
    try {
      window.localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* storage blocked: ignore */
    }
  }
  return autoplayDecision;
}

// ------------------------------------------------------------------ art

interface LegSpec {
  /** attach point, knee, foot (viewBox units) */
  a: [number, number];
  k: [number, number];
  f: [number, number];
  /** which swing phase: p or n (see CSS) */
  phase: 'p' | 'n';
}

const VIEW_H = 320;

/** Top-side legs, front to back. Bottom-side legs are the mirror image. */
const TOP_LEGS: LegSpec[] = [
  { a: [278, 134], k: [334, 64], f: [408, 96], phase: 'p' },
  { a: [264, 130], k: [300, 30], f: [366, 30], phase: 'n' },
  { a: [250, 130], k: [226, 30], f: [170, 22], phase: 'p' },
  { a: [236, 134], k: [180, 58], f: [100, 70], phase: 'n' },
];

function mirror(l: LegSpec): LegSpec {
  const m = ([x, y]: [number, number]): [number, number] => [x, VIEW_H - y];
  return { a: m(l.a), k: m(l.k), f: m(l.f), phase: l.phase };
}

const LEGS: LegSpec[] = [...TOP_LEGS, ...TOP_LEGS.map(mirror)];

/** Large female spider, top view, facing right. Pure SVG, no images. */
function Spider({ idp }: { idp: string }) {
  const body = `${idp}-body`;
  const gloss = `${idp}-gloss`;
  const rim = 'var(--si-accent)';
  return (
    <svg viewBox={`0 0 460 ${VIEW_H}`} role="presentation" focusable="false">
      <defs>
        <radialGradient id={body} cx="0.35" cy="0.3" r="0.85">
          <stop offset="0" stopColor="#2a2c32" />
          <stop offset="0.5" stopColor="#0f1013" />
          <stop offset="1" stopColor="#040405" />
        </radialGradient>
        <linearGradient id={gloss} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.4" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* legs: rim-light underneath, dark leg on top */}
      {LEGS.map((l, i) => {
        const pts = `${l.a.join(',')} ${l.k.join(',')} ${l.f.join(',')}`;
        return (
          <g
            key={i}
            className={`si-leg si-sw-${l.phase}`}
            style={{ transformOrigin: `${l.a[0]}px ${l.a[1]}px` }}
          >
            <polyline points={pts} fill="none" stroke={rim} strokeOpacity="0.5" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={pts} fill="none" stroke="#08090b" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        );
      })}

      {/* abdomen, pedicel, cephalothorax */}
      <ellipse cx="165" cy="160" rx="72" ry="54" fill={`url(#${body})`} stroke={rim} strokeOpacity="0.55" strokeWidth="1.6" />
      <ellipse cx="226" cy="160" rx="13" ry="10" fill="#08090b" stroke={rim} strokeOpacity="0.4" strokeWidth="1.2" />
      <ellipse cx="264" cy="160" rx="44" ry="36" fill={`url(#${body})`} stroke={rim} strokeOpacity="0.55" strokeWidth="1.6" />

      {/* glossy highlights */}
      <ellipse cx="142" cy="130" rx="40" ry="13" transform="rotate(-14 142 130)" fill={`url(#${gloss})`} />
      <ellipse cx="258" cy="141" rx="22" ry="8" transform="rotate(-10 258 141)" fill={`url(#${gloss})`} />

      {/* fangs */}
      <ellipse cx="309" cy="152" rx="6" ry="4" fill="#08090b" stroke={rim} strokeOpacity="0.5" strokeWidth="1" />
      <ellipse cx="309" cy="168" rx="6" ry="4" fill="#08090b" stroke={rim} strokeOpacity="0.5" strokeWidth="1" />

      {/* eight small eyes */}
      <g fill="#eaffc4" fillOpacity="0.92">
        <circle cx="296" cy="152" r="3.8" />
        <circle cx="296" cy="168" r="3.8" />
        <circle cx="289" cy="142" r="2.5" />
        <circle cx="289" cy="178" r="2.5" />
        <circle cx="281" cy="146" r="2" />
        <circle cx="281" cy="174" r="2" />
        <circle cx="286" cy="157" r="1.7" />
        <circle cx="286" cy="163" r="1.7" />
      </g>

      {/* long lashes on the two big eyes */}
      <g stroke={rim} strokeOpacity="0.9" strokeWidth="1.4" strokeLinecap="round" fill="none">
        <path d="M293 148l-3-6M297 147l1-7M300 149l5-5" />
        <path d="M293 172l-3 6M297 173l1 7M300 171l5 5" />
      </g>

      {/* small bow */}
      <g transform="translate(262 141) rotate(-24)">
        <path d="M0 0L-13 -7.5L-13 7.5Z M0 0L13 -7.5L13 7.5Z" fill={rim} fillOpacity="0.95" />
        <circle r="3" fill="#08090b" stroke={rim} strokeWidth="1" />
      </g>
    </svg>
  );
}

/** Tiny line icon for the footer replay button. */
function SpiderIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <circle cx="12" cy="14" r="3.4" />
      <circle cx="12" cy="8.6" r="2" />
      <path d="M9.4 13L4 9.5M9 14.6L3.5 15M9.8 16.4L5 20M14.6 13L20 9.5M15 14.6L20.5 15M14.2 16.4L19 20" />
    </svg>
  );
}

// ------------------------------------------------------------ component

type Phase = 'off' | 'playing' | 'leaving';

export default function SpiderIntro() {
  const [phase, setPhase] = useState<Phase>(() => (shouldAutoplay() ? 'playing' : 'off'));
  const [run, setRun] = useState(0);
  const startedAt = useRef(0);
  const skipButton = useRef<HTMLButtonElement>(null);
  const active = phase !== 'off';

  const finish = useCallback(() => setPhase('off'), []);

  const skip = useCallback(() => {
    if (performance.now() - startedAt.current > LATE_SKIP_MS) setPhase('off');
    else setPhase('leaving');
  }, []);

  // Replay requests from the footer button.
  useEffect(() => {
    const onReplay = () => {
      setPhase('playing');
      setRun((r) => r + 1);
    };
    window.addEventListener(REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(REPLAY_EVENT, onReplay);
  }, []);

  // While playing: remember the start time, focus Skip, allow Escape, and set a safety timeout.
  useEffect(() => {
    if (!active) return;
    startedAt.current = performance.now();
    skipButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(finish, FALLBACK_MS);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [active, run, skip, finish]);

  if (phase === 'off') return null;

  return (
    <div
      key={run}
      className={`si-overlay${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="presentation"
      onClick={skip}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && (e.animationName === 'si-overlay-out' || e.animationName === 'si-quit')) {
          finish();
        }
      }}
    >
      <div className="si-walker" aria-hidden="true">
        <div className="si-x">
          <div className="si-y">
            <div className="si-thread" />
            <div className="si-bob">
              <Spider idp="si-w" />
            </div>
          </div>
        </div>
      </div>
      <div className="si-static" aria-hidden="true">
        <Spider idp="si-s" />
      </div>
      <button
        ref={skipButton}
        type="button"
        className="si-skip"
        onClick={(e) => {
          e.stopPropagation();
          skip();
        }}
      >
        Skip
      </button>
    </div>
  );
}

/** Small round glass button for the footer. Replays the intro (handy for demo recordings). */
export function SpiderReplayButton() {
  return (
    <button
      type="button"
      className="si-replay"
      aria-label="Replay the spider intro"
      title="Replay the spider intro"
      onClick={() => window.dispatchEvent(new Event(REPLAY_EVENT))}
    >
      <SpiderIcon />
    </button>
  );
}
