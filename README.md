# Helena

A teletext-style helper that pulls the essentials out of messy things. Built for Kiroween 2026 (Frankenstein category).

**Status:** Section 1 (Notices) is built. Dictaphone (2xx) and Book Room (3xx) are next. See `.kiro/specs/helena/`.

## What works now
Upload or photograph a notice. Helena reads it in the browser (Tesseract.js) and shows:
- **101** headline, deadline, dates, summary (plus an `.ics` calendar download after you confirm the date)
- **102** requirements checklist
- **103** emails, phones, links
- **104** shareable text with phones and emails masked

Anything uncertain is marked `CHECK ORIGINAL`. The original image sits beside the page. Two made-up sample notices work with no network.

## Look
Dark glass UI: frosted translucent panels, pill controls and a single lime accent, with teletext nods (numbered pages, a page-number jump input, a monospace "stitched from" strip). All colours, blur, radius, spacing and fonts are tokens at the top of `src/styles.css`.

## Spider intro
On the first visit of each browser session, a giant hairy spider creeps toward the camera across a dark corrugated-metal wall with cobwebs in the corners, then rears up and lunges, and the page fades in (about 3.8s). It is drawn entirely in SVG and CSS (no images). Each leg has two segments and a knee joint, and the legs step one at a time. The body rocks and settles at each step, the fur has a fuzzy filtered outline, and the amber eyes glow brighter as she gets close, lighting the wall orange. Every brightness change is a smooth ramp, with no flashing and no sound. Only transform and opacity animate; the legs are separate small SVG tiles rotated on the compositor so they do not repaint. Skip with the pill, a tap, or Escape. Replay it with `?spider=1` in the URL or the small spider button in the footer. It is skipped when the browser asks for reduced motion. The once-per-session flag is a single `sessionStorage` key (`helena:intro-seen`), which holds no user content. To remove the feature, see the header comment in `src/components/SpiderIntro.tsx`.

## Privacy
Everything runs in your browser. Nothing is stored or uploaded, and no AI API is called. Tesseract.js fetches its engine and English language files from a public CDN on first use (your image is not sent). Self-hosting those files is on the roadmap.

## Setup
```
npm install
npm run dev        # local server
npm run build      # static build to dist/ (Vercel runs this)
npm run check      # lint + typecheck + unit tests
npm run test       # unit tests only (Node's built-in test runner)
```
Copy `.env.example` to `.env` if you ever need secrets. `.env` is gitignored. Today none are needed.

## Layout
- `src/lib/extraction/` rule-based extractor behind the `Extractor` interface in `types.ts` (swap in an LLM later)
- `src/lib/ocr.ts` OCR wrapper
- `src/lib/ics.ts`, `src/lib/share.ts` calendar export and masked share text
- `src/demo/` cached sample notices
- `.kiro/` spec, steering and hooks (kept in the repo on purpose)

## License
MIT
