/**
 * Intro: a giant, hairy spider creeps toward the camera across a dark
 * corrugated-metal wall, rears up, lunges, then the page is revealed. Drawn
 * entirely in SVG and CSS (no images). Self-contained and easy to remove.
 *
 * To remove it:
 *  1. delete this file and SpiderIntro.css
 *  2. remove <SpiderIntro /> from src/main.tsx
 *  3. remove <SpiderReplayButton /> from the Footer in src/components/Shell.tsx
 *
 * Behaviour
 *  - Plays once per session (sessionStorage flag). If storage is blocked it still
 *    plays only once per page load.
 *  - Skipped entirely when prefers-reduced-motion is set.
 *  - ?spider=1 in the URL replays it, and so does the footer spider icon.
 *  - "Skip" button, tap anywhere, or Escape skips. The page is usable at once.
 *  - Only transform and opacity are animated; the fur filter sits on a static
 *    layer and is never animated. No flashing, no sound.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import './SpiderIntro.css';

const STORAGE_KEY = 'helena:intro-seen';
const REPLAY_EVENT = 'helena:replay-intro';
/** Safety net, counted from when the animation starts, in case animationend never fires. */
const FALLBACK_MS = 5500;
/** After this the overlay is already fading out, so skipping just ends it. */
const LATE_SKIP_MS = 3300;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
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
  }
  return autoplayDecision;
}

// ------------------------------------------------------------------ art
//
// A hairy tarantula seen head-on, drawn as stacked SVG layers so the expensive
// fuzz filter only runs on a layer that never changes:
//   1. shadow         (static)
//   2. legs           (animated by CSS transforms, no filters). Each leg is two
//                     segments with a knee joint and steps on its own turn.
//   3. body           (static, fuzzy-outline filter): abdomen, head, eye mound
//   4. face           (animated): fangs and pedipalps
//   5. eyes           (static, only its opacity is animated)

type Pt = [number, number];

const VIEW_W = 640;
const VIEW_H = 460;
const COOL = '#9db0c4'; // cold rim light from above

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
const mirrorX = ([x, y]: Pt): Pt => [VIEW_W - x, y];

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

/** Short bristles standing out from a limb segment, leaning toward its tip. */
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
    const off = half * (0.2 + rand() * 0.75);
    const bx = p[0] + dx * t + nx * side * off;
    const by = p[1] + dy * t + ny * side * off;
    const ang = 0.55 + (rand() - 0.5) * 0.9; // lean toward the tip
    const l = 3 + rand() * 6;
    const ex = bx + (nx * side * Math.cos(ang) + ux * Math.sin(ang)) * l;
    const ey = by + (ny * side * Math.cos(ang) + uy * Math.sin(ang)) * l;
    (rand() < 0.4 ? light : dark).push(line(bx, by, ex, ey));
  }
}

interface BodyFur {
  edgeDark: string;
  edgeLight: string;
  inner: string;
}

/** Fur around the outline of an ellipse, plus faint strokes flowing over the surface. */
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
    const back = 2 + rand() * 4;
    const l = 5 + rand() * 10;
    const jitter = (rand() - 0.5) * 5;
    (rand() < 0.3 ? light : dark).push(
      line(ex - nx * back, ey - ny * back, ex + nx * l - ny * jitter, ey + ny * l + nx * jitter),
    );
  }
  for (let i = 0; i < inner; i += 1) {
    const r = Math.sqrt(rand()) * 0.94;
    const a = rand() * Math.PI * 2;
    const px = cx + rx * r * Math.cos(a);
    const py = cy + ry * r * Math.sin(a);
    // fur flows away from the centre line
    const dir = Math.atan2(py - cy, px - cx) + (rand() - 0.5) * 0.9;
    const l = 4 + rand() * 7;
    flow.push(line(px, py, px + Math.cos(dir) * l, py + Math.sin(dir) * l));
  }
  return { edgeDark: dark.join(''), edgeLight: light.join(''), inner: flow.join('') };
}

// ---- legs: coxa (where it joins the body), knee, foot. Left side, front leg (1) to rear leg (4).

interface LegDef {
  n: number;
  c: Pt;
  k: Pt;
  f: Pt;
  /** how far this leg rears up in the pause before the lunge (degrees) */
  rear: number;
}

const LEFT_LEGS: LegDef[] = [
  { n: 1, c: [246, 288], k: [148, 236], f: [66, 388], rear: 72 },
  { n: 2, c: [238, 264], k: [112, 172], f: [36, 306], rear: 34 },
  { n: 3, c: [236, 240], k: [112, 100], f: [24, 208], rear: 0 },
  { n: 4, c: [242, 216], k: [176, 42], f: [70, 98], rear: 0 },
];

/** Legs step one at a time, alternating sides, front to back. */
const STEP_ORDER = ['L1', 'R2', 'L3', 'R4', 'R1', 'L2', 'R3', 'L4'];
const STEP_GAP_S = 0.12;

const FEMUR_W: [number, number] = [40, 30];
const TIBIA_W: [number, number] = [30, 9];
/** Legs are drawn 12% longer than the base layout, measured from where they join the body. */
const REACH = 1.12;

/** A tile is a small SVG that covers one leg segment, so it can be rotated on the compositor. */
interface Tile {
  viewBox: string;
  style: CSSProperties;
}

function tileFor(points: Pt[], pad: number): Tile {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs) - pad;
  const y = Math.min(...ys) - pad;
  const w = Math.max(...xs) + pad - x;
  const h = Math.max(...ys) + pad - y;
  return {
    viewBox: `${r1(x)} ${r1(y)} ${r1(w)} ${r1(h)}`,
    style: {
      left: `${(x / VIEW_W) * 100}%`,
      top: `${(y / VIEW_H) * 100}%`,
      width: `${(w / VIEW_W) * 100}%`,
      height: `${(h / VIEW_H) * 100}%`,
    },
  };
}

/** Position as a percentage of the spider box, for transform-origin. */
const pct = (p: Pt): string => `${r1((p[0] / VIEW_W) * 100)}% ${r1((p[1] / VIEW_H) * 100)}%`;

interface LegArt {
  name: string;
  femTile: Tile;
  tibTile: Tile;
  n: number;
  sgn: 1 | -1;
  c: Pt;
  k: Pt;
  f: Pt;
  rear: number;
  delay: number;
  fem: string;
  tib: string;
  femHi: string;
  tibHi: string;
  femDark: string;
  femLight: string;
  tibDark: string;
  tibLight: string;
}

function buildLeg(def: LegDef, side: 'L' | 'R'): LegArt {
  const m = (p: Pt): Pt => (side === 'R' ? mirrorX(p) : p);
  const reach = (p: Pt): Pt => [def.c[0] + (p[0] - def.c[0]) * REACH, def.c[1] + (p[1] - def.c[1]) * REACH];
  const [c, k, f] = [m(def.c), m(reach(def.k)), m(reach(def.f))];
  const name = `${side}${def.n}`;
  const rand = makeRng(500 + def.n * 31 + (side === 'R' ? 7 : 0));
  const fd: string[] = [];
  const fl: string[] = [];
  const td: string[] = [];
  const tl: string[] = [];
  segmentFur(c, k, 19, 56, rand, fd, fl);
  segmentFur(k, f, 14, 40, rand, td, tl);
  return {
    name,
    n: def.n,
    sgn: side === 'L' ? 1 : -1,
    c,
    k,
    f,
    rear: def.rear,
    delay: STEP_ORDER.indexOf(name) * STEP_GAP_S,
    femTile: tileFor([c, k], 34),
    tibTile: tileFor([k, f], 30),
    fem: taper(c, k, FEMUR_W[0], FEMUR_W[1]),
    tib: taper(k, f, TIBIA_W[0], TIBIA_W[1]),
    femHi: taper(c, k, FEMUR_W[0] * 0.28, FEMUR_W[1] * 0.28, [side === 'L' ? -3 : 3, -3]),
    tibHi: taper(k, f, TIBIA_W[0] * 0.28, TIBIA_W[1] * 0.28, [side === 'L' ? -2 : 2, -2]),
    femDark: fd.join(''),
    femLight: fl.join(''),
    tibDark: td.join(''),
    tibLight: tl.join(''),
  };
}

/** Drawn rear legs first so front legs overlap them. */
const LEG_ART: LegArt[] = [...LEFT_LEGS.map((d) => buildLeg(d, 'L')), ...LEFT_LEGS.map((d) => buildLeg(d, 'R'))].sort(
  (a, b) => b.n - a.n,
);

// ---- body

const ABD = { cx: 320, cy: 140, rx: 165, ry: 112 };
const HEAD = { cx: 320, cy: 248, rx: 114, ry: 92 };
const MOUND = { cx: 320, cy: 203, rx: 68, ry: 34 };
const ABD_FUR = ellipseFur(ABD.cx, ABD.cy, ABD.rx, ABD.ry, 440, 240, 41);
const HEAD_FUR = ellipseFur(HEAD.cx, HEAD.cy, HEAD.rx, HEAD.ry, 260, 150, 77);
const MOUND_FUR = ellipseFur(MOUND.cx, MOUND.cy, MOUND.rx, MOUND.ry, 90, 30, 91);
const MOUSTACHE = ellipseFur(320, 292, 78, 34, 0, 70, 133);

// ---- face: fangs and pedipalps (left side drawn, right side mirrored with a transform)

const CHEL_TOP: Pt = [296, 262];
const CHEL_BOTTOM: Pt = [296, 318];
const CHEL_FUR = (() => {
  const rand = makeRng(901);
  const d: string[] = [];
  const l: string[] = [];
  segmentFur(CHEL_TOP, CHEL_BOTTOM, 18, 30, rand, d, l);
  return d.join('') + l.join('');
})();

const PALP: Pt[] = [
  [254, 268],
  [224, 318],
  [248, 366],
];
const PALP_ART = (() => {
  const rand = makeRng(777);
  const d: string[] = [];
  const l: string[] = [];
  segmentFur(PALP[0], PALP[1], 8, 22, rand, d, l);
  segmentFur(PALP[1], PALP[2], 6, 18, rand, d, l);
  return {
    seg1: taper(PALP[0], PALP[1], 18, 15),
    seg2: taper(PALP[1], PALP[2], 15, 6),
    fur: d.join('') + l.join(''),
  };
})();

const SVG_PROPS = {
  viewBox: `0 0 ${VIEW_W} ${VIEW_H}`,
  role: 'presentation' as const,
  focusable: 'false' as const,
  className: 'si-layer',
};

const mirrorTransform = `translate(${VIEW_W} 0) scale(-1 1)`;

function Spider() {
  return (
    <>
      {/* 1. shadow behind the spider, on the wall */}
      <svg {...SVG_PROPS} className="si-layer si-fixed">
        <defs>
          <filter id="si-shadow" x="-20%" y="-30%" width="140%" height="160%">
            <feGaussianBlur stdDeviation="22" />
          </filter>
        </defs>
        <ellipse cx="320" cy="270" rx="320" ry="190" fill="#000" fillOpacity="0.7" filter="url(#si-shadow)" />
      </svg>

      {/* 2. legs: thick, tapered, two segments with a knee joint, bristles. Each segment is a static
             SVG tile; the tiles are rotated by CSS on nested elements (femur outside, tibia inside,
             turning about the knee), so the browser composites the motion without repainting. */}
      <div className="si-legs">
        {LEG_ART.map((leg) => {
          const vars = { '--sgn': leg.sgn, '--rear': `${leg.rear}deg` };
          const stepStyle = { transformOrigin: pct(leg.c), animationDelay: `${leg.delay}s`, ...vars } as CSSProperties;
          const kneeStyle = { transformOrigin: pct(leg.k), animationDelay: `${leg.delay}s`, ...vars } as CSSProperties;
          return (
            <div
              key={leg.name}
              className={leg.rear > 0 ? 'si-rear' : 'si-still'}
              style={{ transformOrigin: pct(leg.c), ...vars } as CSSProperties}
            >
              <div className="si-step" style={stepStyle}>
                <svg className="si-tile" viewBox={leg.femTile.viewBox} style={leg.femTile.style} role="presentation" focusable="false">
                  <g fill="none" strokeLinejoin="round">
                    <polygon points={leg.fem} stroke="#6f6358" strokeOpacity="0.16" strokeWidth="12" />
                    <polygon points={leg.fem} stroke={COOL} strokeOpacity="0.2" strokeWidth="3" />
                  </g>
                  <polygon points={leg.fem} fill="#0b0908" stroke="#0b0908" strokeWidth="2" strokeLinejoin="round" />
                  <polygon points={leg.femHi} fill="#d9e2ea" fillOpacity="0.1" />
                  <path d={leg.femDark} stroke="#040303" strokeOpacity="0.8" strokeWidth="0.9" strokeLinecap="round" fill="none" />
                  <path d={leg.femLight} stroke="#9a8d80" strokeOpacity="0.34" strokeWidth="0.8" strokeLinecap="round" fill="none" />
                  <circle cx={leg.k[0]} cy={leg.k[1]} r="19" fill="#100d0c" stroke={COOL} strokeOpacity="0.22" strokeWidth="1.2" />
                </svg>
                <div className="si-knee" style={kneeStyle}>
                  <svg className="si-tile" viewBox={leg.tibTile.viewBox} style={leg.tibTile.style} role="presentation" focusable="false">
                    <g fill="none" strokeLinejoin="round">
                      <polygon points={leg.tib} stroke="#6f6358" strokeOpacity="0.16" strokeWidth="12" />
                      <polygon points={leg.tib} stroke={COOL} strokeOpacity="0.2" strokeWidth="3" />
                    </g>
                    <polygon points={leg.tib} fill="#0b0908" stroke="#0b0908" strokeWidth="2" strokeLinejoin="round" />
                    <polygon points={leg.tibHi} fill="#d9e2ea" fillOpacity="0.1" />
                    <path d={leg.tibDark} stroke="#040303" strokeOpacity="0.8" strokeWidth="0.9" strokeLinecap="round" fill="none" />
                    <path d={leg.tibLight} stroke="#9a8d80" strokeOpacity="0.34" strokeWidth="0.8" strokeLinecap="round" fill="none" />
                  </svg>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 3. body: static, with the fuzzy-outline filter applied once */}
      <svg {...SVG_PROPS} className="si-layer si-fixed si-body">
        <defs>
          <radialGradient id="si-body" cx="0.4" cy="0.25" r="0.95">
            <stop offset="0" stopColor="#35302c" />
            <stop offset="0.45" stopColor="#141210" />
            <stop offset="1" stopColor="#040303" />
          </radialGradient>
          <radialGradient id="si-vig" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0.5" stopColor="#000" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.8" />
          </radialGradient>
          <radialGradient id="si-sheen" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor={COOL} stopOpacity="0.3" />
            <stop offset="1" stopColor={COOL} stopOpacity="0" />
          </radialGradient>
          <filter id="si-fuzz" x="-6%" y="-8%" width="112%" height="116%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="7" result="noise" />
            <feDisplacementMap in="SourceGraphic" in2="noise" scale="7" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
        <g filter="url(#si-fuzz)">
          {/* abdomen, seen over the top of the head */}
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill="url(#si-body)" />
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill="url(#si-vig)" />
          <ellipse cx="262" cy="78" rx="96" ry="30" transform="rotate(-10 262 78)" fill="url(#si-sheen)" />
          <path d={ABD_FUR.inner} stroke="#8a7d70" strokeOpacity="0.26" strokeWidth="1" strokeLinecap="round" fill="none" />
          <path d={ABD_FUR.edgeDark} stroke="#050404" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" fill="none" />
          <path d={ABD_FUR.edgeLight} stroke="#8d8176" strokeOpacity="0.34" strokeWidth="1" strokeLinecap="round" fill="none" />
          <ellipse cx={ABD.cx} cy={ABD.cy} rx={ABD.rx} ry={ABD.ry} fill="none" stroke={COOL} strokeOpacity="0.22" strokeWidth="1.6" />

          {/* head */}
          <ellipse cx={HEAD.cx} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} fill="url(#si-body)" />
          <ellipse cx={HEAD.cx} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} fill="url(#si-vig)" />
          <ellipse cx="290" cy="196" rx="52" ry="16" transform="rotate(-8 290 196)" fill="url(#si-sheen)" />
          <path d={HEAD_FUR.inner} stroke="#8a7d70" strokeOpacity="0.28" strokeWidth="1" strokeLinecap="round" fill="none" />
          <path d={MOUSTACHE.inner} stroke="#a09386" strokeOpacity="0.22" strokeWidth="1" strokeLinecap="round" fill="none" />
          <path d={HEAD_FUR.edgeDark} stroke="#050404" strokeOpacity="0.85" strokeWidth="1.3" strokeLinecap="round" fill="none" />
          <path d={HEAD_FUR.edgeLight} stroke="#8d8176" strokeOpacity="0.34" strokeWidth="1" strokeLinecap="round" fill="none" />
          <ellipse cx={HEAD.cx} cy={HEAD.cy} rx={HEAD.rx} ry={HEAD.ry} fill="none" stroke={COOL} strokeOpacity="0.22" strokeWidth="1.6" />

          {/* raised mound that carries the eyes */}
          <ellipse cx={MOUND.cx} cy={MOUND.cy} rx={MOUND.rx} ry={MOUND.ry} fill="#0a0807" />
          <ellipse cx="300" cy="192" rx="34" ry="9" fill="url(#si-sheen)" />
          <path d={MOUND_FUR.edgeDark} stroke="#030202" strokeOpacity="0.9" strokeWidth="1.2" strokeLinecap="round" fill="none" />
          <path d={MOUND_FUR.edgeLight} stroke="#8d8176" strokeOpacity="0.3" strokeWidth="0.9" strokeLinecap="round" fill="none" />
        </g>
      </svg>

      {/* 4. face: fangs and pedipalps. They twitch and open, so no filter here. */}
      <svg {...SVG_PROPS}>
        <defs>
          <linearGradient id="si-fang" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#24100c" />
            <stop offset="0.5" stopColor="#0c0504" />
            <stop offset="1" stopColor="#1c0b08" />
          </linearGradient>
        </defs>
        {[false, true].map((mirrored) => (
          <g key={mirrored ? 'r' : 'l'} transform={mirrored ? mirrorTransform : undefined}>
            {/* pedipalp */}
            <g className="si-palp" style={{ transformOrigin: `${PALP[0][0]}px ${PALP[0][1]}px`, animationDelay: mirrored ? '0.35s' : '0s' }}>
              <polygon points={PALP_ART.seg1} fill="#0b0908" stroke="#0b0908" strokeWidth="2" strokeLinejoin="round" />
              <polygon points={PALP_ART.seg2} fill="#0b0908" stroke="#0b0908" strokeWidth="2" strokeLinejoin="round" />
              <circle cx={PALP[1][0]} cy={PALP[1][1]} r="9.5" fill="#100d0c" />
              <path d={PALP_ART.fur} stroke="#8d8176" strokeOpacity="0.45" strokeWidth="0.9" strokeLinecap="round" fill="none" />
            </g>
            {/* chelicera and fang */}
            <g className="si-chel" style={{ transformOrigin: `${CHEL_TOP[0]}px ${CHEL_TOP[1]}px` } as CSSProperties}>
              <rect x="276" y="254" width="40" height="68" rx="20" fill="#0b0908" stroke={COOL} strokeOpacity="0.2" strokeWidth="1.4" />
              <path d={CHEL_FUR} stroke="#8d8176" strokeOpacity="0.4" strokeWidth="0.9" strokeLinecap="round" fill="none" />
              <path d="M283 316Q276 350 290 384Q308 350 309 316Z" fill="url(#si-fang)" stroke="#d98a2a" strokeOpacity="0.5" strokeWidth="1" />
              <path d="M292 326Q289 350 293 370" stroke="#fff" strokeOpacity="0.28" strokeWidth="1.6" strokeLinecap="round" fill="none" />
            </g>
          </g>
        ))}
      </svg>

      {/* 5. eyes: two big glowing amber ones and six small dark ones. Only this layer's opacity is animated. */}
      <svg {...SVG_PROPS} className="si-layer si-fixed si-eyes">
        <defs>
          <radialGradient id="si-amber" cx="0.4" cy="0.35" r="0.7">
            <stop offset="0" stopColor="#fff3b8" />
            <stop offset="0.3" stopColor="#ffc23a" />
            <stop offset="1" stopColor="#c45a00" />
          </radialGradient>
          <filter id="si-glow" filterUnits="userSpaceOnUse" x="220" y="130" width="200" height="140">
            <feGaussianBlur stdDeviation="9" />
          </filter>
        </defs>
        <g filter="url(#si-glow)">
          <circle cx="292" cy="199" r="28" fill="#ff9a1a" fillOpacity="0.7" />
          <circle cx="348" cy="199" r="28" fill="#ff9a1a" fillOpacity="0.7" />
        </g>
        <circle cx="292" cy="199" r="12.5" fill="#1b0a02" />
        <circle cx="348" cy="199" r="12.5" fill="#1b0a02" />
        <circle cx="292" cy="199" r="10.5" fill="url(#si-amber)" />
        <circle cx="348" cy="199" r="10.5" fill="url(#si-amber)" />
        <circle cx="288.5" cy="195.5" r="2.6" fill="#fff" fillOpacity="0.85" />
        <circle cx="344.5" cy="195.5" r="2.6" fill="#fff" fillOpacity="0.85" />
        <g fill="#0f0704" stroke="#e29a2e" strokeOpacity="0.5" strokeWidth="1">
          <circle cx="306" cy="181" r="5" />
          <circle cx="334" cy="181" r="5" />
          <circle cx="273" cy="213" r="4.5" />
          <circle cx="367" cy="213" r="4.5" />
          <circle cx="320" cy="186" r="4" />
          <circle cx="320" cy="216" r="3.5" />
        </g>
        <g fill="#ffcc66" fillOpacity="0.8">
          <circle cx="304.8" cy="179.6" r="1.2" />
          <circle cx="332.8" cy="179.6" r="1.2" />
          <circle cx="271.8" cy="211.8" r="1.1" />
          <circle cx="365.8" cy="211.8" r="1.1" />
        </g>
      </svg>
    </>
  );
}

/** Corner cobwebs (static). */
function Web() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <g fill="none" stroke="#c7d2dc" strokeWidth="0.35" strokeLinecap="round">
        <path d="M0 0L100 0M0 0L100 22M0 0L100 48M0 0L76 100M0 0L0 100M0 0L38 100" />
        <path d="M22 0Q20 18 0 22M45 0Q40 30 0 45M70 0Q62 44 0 70M92 0Q80 60 0 92" />
        <path d="M10 5Q12 11 5 12M30 8Q34 24 8 30" />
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
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState(0);
  /** 0 until the first frame has been painted; the animation clock starts then. */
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

  // While active: start the clock after the first paint (so rasterising the artwork does not
  // eat the animation), and let Escape skip.
  useEffect(() => {
    if (!active) return;
    startedAt.current = 0;
    skipButton.current?.focus({ preventScroll: true });

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        startedAt.current = performance.now();
        setReady(true);
      });
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') skip();
    };
    window.addEventListener('keydown', onKey);
    const timer = window.setTimeout(finish, FALLBACK_MS);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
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
        <div className="si-web si-web-l"><Web /></div>
        <div className="si-web si-web-r"><Web /></div>
        <div className="si-light" />
        <div className="si-spill" />
        <div className="si-approach">
          <div className="si-weight">
            <div className="si-rock">
              <div className="si-img">
                <Spider />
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
