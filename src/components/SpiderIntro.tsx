/**
 * Intro: a giant spider (public/spider_no_background.png) creeps toward the camera
 * in short, heavy steps, in front of a dark corrugated-metal wall with a slow
 * push-in, then the page is revealed. Self-contained and easy to remove.
 * It is one still photo, so legs do not articulate: the sense of weight comes from
 * stepped forward motion, body rock, sway and a settle at each step.
 *
 * To remove it:
 *  1. delete this file, SpiderIntro.css and public/spider_no_background.png
 *  2. remove <SpiderIntro /> from src/main.tsx
 *  3. remove <SpiderReplayButton /> from the Footer in src/components/Shell.tsx
 *
 * Behaviour
 *  - Plays once per session (sessionStorage flag). If storage is blocked it still
 *    plays only once per page load.
 *  - Skipped entirely when prefers-reduced-motion is set.
 *  - ?spider=1 in the URL replays it, and so does the footer spider icon.
 *  - "Skip" button, tap anywhere, or Escape skips. The page is usable at once.
 *  - The image is preloaded before the timeline starts. If it cannot load, the
 *    page is shown straight away.
 *  - Only transform and opacity are animated. No sound.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import './SpiderIntro.css';

const STORAGE_KEY = 'helena:intro-seen';
const REPLAY_EVENT = 'helena:replay-intro';
const IMAGE_URL = `${import.meta.env.BASE_URL}spider_no_background.png`;

/** Give up on the image after this long and just show the page. */
const LOAD_TIMEOUT_MS = 4000;
/** Safety net, counted from when the animation starts, in case animationend never fires. */
const FALLBACK_MS = 5500;
/** After this the overlay is already fading out, so skipping just ends it. */
const LATE_SKIP_MS = 3300;

/** Source image size and the two eye centres in it (measured from the PNG), used for the soft glow. */
const IMG_W = 583;
const IMG_H = 526;
const EYES: Array<[number, number]> = [
  [348.4, 172.6],
  [373.8, 196.6],
];

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ preloading

let imagePromise: Promise<boolean> | null = null;

/** Loads and decodes the spider once. Resolves false if it fails or takes too long. */
function loadImage(): Promise<boolean> {
  if (imagePromise) return imagePromise;
  const p = new Promise<boolean>((resolve) => {
    const img = new Image();
    const timer = window.setTimeout(() => resolve(false), LOAD_TIMEOUT_MS);
    const done = (ok: boolean) => {
      window.clearTimeout(timer);
      resolve(ok);
    };
    img.onload = () => {
      if (typeof img.decode === 'function') img.decode().then(() => done(true), () => done(true));
      else done(true);
    };
    img.onerror = () => done(false);
    img.src = IMAGE_URL;
  });
  imagePromise = p;
  void p.then((ok) => {
    if (!ok) imagePromise = null; // allow a retry on replay
  });
  return p;
}

// ------------------------------------------------------- once per session

let autoplayDecision: boolean | null = null;

/** Decided once per page load, so React StrictMode double-rendering cannot change the answer. */
function shouldAutoplay(): boolean {
  if (autoplayDecision !== null) return autoplayDecision;

  if (prefersReducedMotion()) {
    autoplayDecision = false;
    return false;
  }

  let forced = false;
  try {
    forced = new URLSearchParams(window.location.search).get('spider') === '1';
  } catch {
    /* no window.location: ignore */
  }

  let seen = false;
  try {
    seen = window.sessionStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    /* storage blocked: treat as not seen, the module-level decision still limits it to once per load */
  }

  autoplayDecision = forced || !seen;
  if (autoplayDecision) {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* storage blocked: ignore */
    }
    void loadImage(); // start preloading right away, before React has rendered anything
  }
  return autoplayDecision;
}

// ------------------------------------------------------------ component

type Phase = 'off' | 'playing' | 'leaving';

export default function SpiderIntro() {
  const [phase, setPhase] = useState<Phase>(() => (shouldAutoplay() ? 'playing' : 'off'));
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState(0);
  /** 0 until the image is ready; the animation clock starts then. */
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
      if (prefersReducedMotion()) return;
      setReady(false);
      setPhase('playing');
      setRun((r) => r + 1);
    };
    window.addEventListener(REPLAY_EVENT, onReplay);
    return () => window.removeEventListener(REPLAY_EVENT, onReplay);
  }, []);

  // While active: wait for the image, then start the clock. Escape skips.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    startedAt.current = 0;
    skipButton.current?.focus({ preventScroll: true });

    void loadImage().then((ok) => {
      if (cancelled) return;
      if (ok) {
        startedAt.current = performance.now();
        setReady(true);
      } else {
        setPhase('off'); // image unavailable: never block the page
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(finish, LOAD_TIMEOUT_MS + FALLBACK_MS);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
      window.clearTimeout(timer);
    };
  }, [active, run, skip, finish]);

  if (phase === 'off') return null;

  return (
    <div
      key={run}
      className={`si-overlay${ready ? ' is-ready' : ''}${phase === 'leaving' ? ' is-leaving' : ''}`}
      role="presentation"
      onClick={skip}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && (e.animationName === 'si-overlay-out' || e.animationName === 'si-quit')) {
          finish();
        }
      }}
    >
      <div className="si-scene" aria-hidden="true">
        <div className="si-wall" />
        <div className="si-light" />
        <div className="si-approach">
          <div className="si-weight">
            <div className="si-rock">
              <div className="si-sway">
                <div className="si-img">
                  <img src={IMAGE_URL} alt="" draggable={false} />
                  {EYES.map(([x, y], i) => (
                    <span key={i} className="si-eye" style={{ left: `${(x / IMG_W) * 100}%`, top: `${(y / IMG_H) * 100}%` }} />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="si-vignette" />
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

// ---------------------------------------------------------- replay button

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
