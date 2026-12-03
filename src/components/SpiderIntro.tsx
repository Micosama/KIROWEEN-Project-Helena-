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
//
// A furry tarantula-style spider, top view, facing right. Pure SVG, no images.
// It is drawn as four stacked SVG layers so the expensive fuzz filter only ever
// runs on a layer that never changes:
//   1. contact shadow   (static)
//   2. legs             (animated by CSS transforms, no filters)
//   3. body and face    (static, fuzzy outline filter)
//   4. eyes and glow    (static, only its opacity is animated)
// The filters are never animated.

type Pt = [number, number];

const VIEW_W = 460;
const VIEW_H = 320;
/** Leg widths: thick at the body, tapering to a point at the foot. */
const FEMUR_W: [number, number] = [14, 10];
const TIBIA_W: [number, number] = [10, 4];

interface LegSpec {
  /** attach point, knee, foot (viewBox units) */
  a: Pt;
  k: Pt;
  f: Pt;
  /** which swing phase: p or n (see CSS) */
  phase: 'p' | 'n';
}

/** Top-side legs, front to back. Bottom-side legs are the mirror image. */
const TOP_LEGS: LegSpec[] = [
  { a: [284, 132], k: [338, 76], f: [414, 112], phase: 'p' },
  { a: [270, 126], k: [306, 40], f: [368, 56], phase: 'n' },
  { a: [252, 126], k: [236, 36], f: [178, 40], phase: 'p' },
  { a: [238, 132], k: [186, 62], f: [96, 84], phase: 'n' },
];

const mirrorPt = ([x, y]: Pt): Pt => [x, VIEW_H - y];

const LEGS: LegSpec[] = [
  ...TOP_LEGS,
  ...TOP_LEGS.map((l): LegSpec => ({ a: mirrorPt(l.a), k: mirrorPt(l.k), f: mirrorPt(l.f), phase: l.phase })),
];

// ---- fur strokes: generated once at load with a seeded random generator, so every run looks the same

function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const line = (x1: number, y1: number, x2: number, y2: number): string => `M${r1(x1)} ${r1(y1)}L${r1(x2)} ${r1(y2)}`;

/** Short bristles standing out from a leg segment, leaning toward the foot. */
function segmentFur(p: Pt, q: Pt, half: number, count: number, rand: () => number, dark: string[], light: string[]): void {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  for (let i = 0; i < count; i += 1) {
    const t = rand();
    const side = rand() < 0.5 ? -1 : 1;
    const off = half * (0.2 + rand() * 0.7);
    const bx = p[0] + dx * t + nx * side * off;
    const by = p[1] + dy * t + ny * side * off;
    const ang = (rand() - 0.3) * 1.0;
    const l = 3 + rand() * 4.5;
    const ex = bx + (nx * side * Math.cos(ang) + ux * Math.sin(ang)) * l;
    const ey = by + (ny * side * Math.cos(ang) + uy * Math.sin(ang)) * l;
    (rand() < 0.28 ? light : dark).push(line(bx, by, ex, ey));
  }
}

/** Polygon points for a segment that tapers from width w1 at p to w2 at q. */
function taper(p: Pt, q: Pt, w1: number, w2: number, shift: Pt = [0, 0]): string {
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const l = Math.hypot(dx, dy);
  const nx = -dy / l;
  const ny = dx / l;
  const [h1, h2] = [w1 / 2, w2 / 2];
  const pt = (x: number, y: number) => `${r1(x + shift[0])},${r1(y + shift[1])}`;
  return [
    pt(p[0] + nx * h1, p[1] + ny * h1),
    pt(q[0] + nx * h2, q[1] + ny * h2),
    pt(q[0] - nx * h2, q[1] - ny * h2),
    pt(p[0] - nx * h1, p[1] - ny * h1),
  ].join(' ');
}

interface LegArt {
  spec: LegSpec;
  fem: string;
  tib: string;
  femHi: string;
  tibHi: string;
  dark: string;
  light: string;
}

const LEG_ART: LegArt[] = LEGS.map((spec, i) => {
  const rand = makeRng(1000 + i * 7);
  const dark: string[] = [];
  const light: string[] = [];
  segmentFur(spec.a, spec.k, 6, 50, rand, dark, light);
  segmentFur(spec.k, spec.f, 3.8, 38, rand, dark, light);
  return {
    spec,
    fem: taper(spec.a, spec.k, FEMUR_W[0], FEMUR_W[1]),
    tib: taper(spec.k, spec.f, TIBIA_W[0], TIBIA_W[1]),
    // narrow, very faint highlight on the lit (upper-left) edge, not a stripe down the middle
    femHi: taper(spec.a, spec.k, FEMUR_W[0] * 0.3, FEMUR_W[1] * 0.3, [-2.2, -2.4]),
    tibHi: taper(spec.k, spec.f, TIBIA_W[0] * 0.3, TIBIA_W[1] * 0.3, [-1.4, -1.6]),
    dark: dark.join(''),
    light: light.join(''),
  };
});

interface BodyFur {
  edgeDark: string;
  edgeLight: string;
  inner: string;
}

/** Fur around the outline of an ellipse, plus faint strokes flowing backward over the surface. */
function ellipseFur(cx: number, cy: number, rx: number, ry: number, edge: number, inner: number, seed: number): BodyFur {
  const rand = makeRng(seed);
  const dark: string[] = [];
  const light: string[] = [];
  const flow: string[] = [];
  for (let i = 0; i < edge; i += 1) {
    const th = rand() * Math.PI * 2;
    const ex = cx + rx * Math.cos(th);
    const ey = cy + ry * Math.sin(th);
    let nx = Math.cos(th) / rx;
    let ny = Math.sin(th) / ry;
    const nl = Math.hypot(nx, ny);
    nx /= nl;
    ny /= nl;
    const back = 2 + rand() * 3;
    const l = 4 + rand() * 7;
    const jitter = (rand() - 0.5) * 4;
    (rand() < 0.3 ? light : dark).push(
      line(ex - nx * back, ey - ny * back, ex + nx * l - ny * jitter, ey + ny * l + nx * jitter),
    );
  }
  for (let i = 0; i < inner; i += 1) {
    const r = Math.sqrt(rand()) * 0.92;
    const a = rand() * Math.PI * 2;
    const px = cx + rx * r * Math.cos(a);
    const py = cy + ry * r * Math.sin(a);
    const dir = Math.PI + (rand() - 0.5) * 1.2;
    const l = 3 + rand() * 5;
    flow.push(line(px, py, px + Math.cos(dir) * l, py + Math.sin(dir) * l));
  }
  return { edgeDark: dark.join(''), edgeLight: light.join(''), inner: flow.join('') };
}

const ABD = { cx: 162, cy: 160, rx: 80, ry: 60 };
const CEPH = { cx: 272, cy: 160, rx: 48, ry: 40 };
const ABD_FUR = ellipseFur(ABD.cx, ABD.cy, ABD.rx, ABD.ry, 300, 170, 41);
const CEPH_FUR = ellipseFur(CEPH.cx, CEPH.cy, CEPH.rx, CEPH.ry, 150, 80, 77);

/** Short fuzzy pedipalps beside the mouth (top, then mirrored). */
const PALP_TOP: Pt[] = [
  [312, 143],
  [330, 136],
  [342, 147],
];
const PALPS: Pt[][] = [PALP_TOP, PALP_TOP.map(mirrorPt)];
const PALP_FUR = PALPS.map((pts, i) => {
  const rand = makeRng(300 + i);
  const dark: string[] = [];
  const light: string[] = [];
  segmentFur(pts[0], pts[1], 3.5, 9, rand, dark, light);
  segmentFur(pts[1], pts[2], 3, 8, rand, dark, light);
  return dark.join('') + light.join('');
});

const SVG_PROPS = {
  viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
  role: 'presentation' as const,
  focusable: 'false' as const,
  className: 'si-layer',
};

const RIM = 'var(--si-accent)';

function Spider({ idp }: { idp: string }) {
  const id = (n: string) => `${idp}-${n}`;
  const ref = (n: string) => `url(#${idp}-${n})`;

  return (
    <>
      {/* 1. contact shadow */}
      <svg {...SVG_PROPS}>
        <defs>
          <filter id={id('shadow')} x="-20%" y="-60%" width="140%" height="220%">
            <feGaussianBlur stdDeviation="10" />
          </filter>
        </defs>
        <ellipse cx="215" cy="240" rx="190" ry="40" fill="#000" fillOpacity="0.6" filter={ref('shadow')} />
      </svg>

      {/* 2. legs: thick, two segments each, knee joint, bristles. Animated, never filtered. */}
      <svg {...SVG_PROPS}>
        {LEG_ART.map(({ spec, fem, tib, femHi, tibHi, dark, light }, i) => {
          const origin = { transformOrigin: `${spec.a[0]}px ${spec.a[1]}px` };
          return (
            <g key={i}>
              {/* faint trailing copy = slight motion blur while walking */}
              <g className={`si-leg si-ghost si-sw-${spec.phase}`} style={origin} opacity="0.28" fill="#0c0b0b">
                <polygon points={fem} />
                <polygon points={tib} />
              </g>
              <g className={`si-leg si-sw-${spec.phase}`} style={origin}>
                <g fill="none" strokeLinejoin="round">
                  <g stroke="#8a7765" strokeOpacity="0.16" strokeWidth="7">
                    <polygon points={fem} />
                    <polygon points={tib} />
                  </g>
                  <g stroke={RIM} strokeOpacity="0.2" strokeWidth="2.6">
                    <polygon points={fem} />
                    <polygon points={tib} />
                  </g>
                </g>
                <g fill="#0e0c0b" stroke="#0e0c0b" strokeWidth="1.4" strokeLinejoin="round">
                  <polygon points={fem} />
                  <polygon points={tib} />
                </g>
                <circle cx={spec.k[0]} cy={spec.k[1]} r="6.8" fill="#110f0e" stroke={RIM} strokeOpacity="0.2" strokeWidth="1" />
                <g fill="#f1e4d2" fillOpacity="0.09">
                  <polygon points={femHi} />
                  <polygon points={tibHi} />
                </g>
                <path d={dark} stroke="#050404" strokeOpacity="0.85" strokeWidth="0.85" strokeLinecap="round" fill="none" />
                <path d={light} stroke="#a89580" strokeOpacity="0.4" strokeWidth="0.7" strokeLinecap="round" fill="none" />
              </g>
            </g>
          );
        })}
      </svg>

      {/* 3. body, fur and face: static, with the fuzzy-outline filter applied once */}
      <svg {...SVG_PROPS}>
        <defs>
          <radialGradient id={id('body')} cx="0.36" cy="0.3" r="0.95">
            <stop offset="0" stopColor="#4a4440" />
            <stop offset="0.45" stopColor="#1f1b19" />
            <stop offset="1" stopColor="#070606" />
          </radialGradient>
          <radialGradient id={id('vig')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0.55" stopColor="#000" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.72" />
          </radialGradient>
          <radialGradient id={id('sheen')} cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="#c2ad93" stopOpacity="0.3" />
            <stop offset="1" stopColor="#c2ad93" stopOpacity="0" />
          </radialGradient>
          <filter id={id('fuzz')} x="-6%" y="-8%" width="112%" height="116%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="5" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>

        <g filter={ref('fuzz')}>
          {/* pedipalps */}
          {PALPS.map((pts, i) => (
            <g key={i}>
              <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke={RIM} strokeOpacity="0.2" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
              <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="#0e0c0b" strokeWidth="7.4" strokeLinecap="round" strokeLinejoin="round" />
              <path d={PALP_FUR[i]} stroke="#7d6c5b" strokeOpacity="0.6" strokeWidth="0.9" strokeLinecap="round" fill="none" />
            </g>
          ))}

          {/* abdomen */}
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill={ref('body')} />
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill={ref('vig')} />
          <ellipse cx="136" cy="126" rx="46" ry="22" transform="rotate(-16 136 126)" fill={ref('sheen')} />
          <path d={ABD_FUR.inner} stroke="#8f7d6a" strokeOpacity="0.17" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          <path d={ABD_FUR.edgeDark} stroke="#0a0908" strokeOpacity="0.8" strokeWidth="1.1" strokeLinecap="round" fill="none" />
          <path d={ABD_FUR.edgeLight} stroke="#9a8872" strokeOpacity="0.36" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill="none" stroke={RIM} strokeOpacity="0.24" strokeWidth="1.3" />

          {/* waist */}
          <ellipse cx="232" cy="160" rx="14" ry="11" fill="#0b0a09" stroke={RIM} strokeOpacity="0.3" strokeWidth="1" />

          {/* cephalothorax */}
          <ellipse cx={CEPH.cx} cy={CEPH.cy} rx={CEPH.rx} ry={CEPH.ry} fill={ref('body')} />
          <ellipse cx={CEPH.cx} cy={CEPH.cy} rx={CEPH.rx} ry={CEPH.ry} fill={ref('vig')} />
          <ellipse cx="258" cy="140" rx="26" ry="11" transform="rotate(-12 258 140)" fill={ref('sheen')} />
          <ellipse cx="262" cy="160" rx="8" ry="3" fill="#050404" fillOpacity="0.6" />
          <path d={CEPH_FUR.inner} stroke="#8f7d6a" strokeOpacity="0.18" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          <path d={CEPH_FUR.edgeDark} stroke="#0a0908" strokeOpacity="0.8" strokeWidth="1.1" strokeLinecap="round" fill="none" />
          <path d={CEPH_FUR.edgeLight} stroke="#9a8872" strokeOpacity="0.36" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          <ellipse cx={CEPH.cx} cy={CEPH.cy} rx={CEPH.rx} ry={CEPH.ry} fill="none" stroke={RIM} strokeOpacity="0.24" strokeWidth="1.3" />

          {/* small fangs */}
          <path d="M318 149q10 2 12 10q-8 -2 -12 -10z" fill="#1a0c08" stroke="#c98a2a" strokeOpacity="0.55" strokeWidth="0.8" />
          <path d="M318 171q10 -2 12 -10q-8 2 -12 10z" fill="#1a0c08" stroke="#c98a2a" strokeOpacity="0.55" strokeWidth="0.8" />
        </g>
      </svg>

      {/* 4. eyes: two big glowing amber ones and five small dark ones. Only this layer's opacity is animated. */}
      <svg {...SVG_PROPS} className="si-layer si-eyes">
        <defs>
          <radialGradient id={id('amber')} cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#fff3b8" />
            <stop offset="0.35" stopColor="#ffc23a" />
            <stop offset="1" stopColor="#c86a00" />
          </radialGradient>
          <filter id={id('glow')} filterUnits="userSpaceOnUse" x="250" y="110" width="110" height="100">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <g filter={ref('glow')}>
          <circle cx="306" cy="149" r="11" fill="#ffae22" fillOpacity="0.6" />
          <circle cx="306" cy="171" r="11" fill="#ffae22" fillOpacity="0.6" />
        </g>
        <circle cx="306" cy="149" r="5.6" fill={ref('amber')} />
        <circle cx="306" cy="171" r="5.6" fill={ref('amber')} />
        <circle cx="304.4" cy="147.2" r="1.4" fill="#fff" fillOpacity="0.85" />
        <circle cx="304.4" cy="169.2" r="1.4" fill="#fff" fillOpacity="0.85" />
        <g fill="#090909" stroke="#d99a2b" strokeOpacity="0.4" strokeWidth="0.7">
          <circle cx="298" cy="139" r="2.1" />
          <circle cx="298" cy="181" r="2.1" />
          <circle cx="290" cy="146" r="1.9" />
          <circle cx="290" cy="174" r="1.9" />
          <circle cx="311" cy="160" r="1.7" />
        </g>
      </svg>
    </>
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
