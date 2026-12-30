# Helena

A teletext-style helper that pulls the essentials out of messy things. Built for Kiroween 2026 (Frankenstein category).

**Status:** all three sections are built: Notices (1xx), Dictaphone (2xx) and Book Room (3xx). See `.kiro/specs/helena/`.

## What works now
Upload or photograph a notice. Helena reads it in the browser (Tesseract.js) and shows:
- **101** headline, deadline, dates, summary (plus an `.ics` calendar download after you confirm the date)
- **102** requirements checklist
- **103** emails, phones, links
- **104** shareable text with phones and emails masked

Anything uncertain is marked `CHECK ORIGINAL`. The original image sits beside the page. Two made-up sample notices work with no network.

## Natural narration (Book Room)
The Book Room can read a passage with a natural, low, slow, ominous narrator voice from Google's **Gemini text-to-speech** (model `gemini-3.8-flash-tts`, voice `Algenib`, style given through Gemini's `speech_metadata`). It is called through a small Vercel serverless function, `api/tts.ts`, so the key never reaches the browser. The browser's own voice stays as the fallback.

**What you must set in Vercel:** one environment variable named **`GEMINI_API_KEY`** (Project, Settings, Environment Variables). Create the key in Google AI Studio. Tick Production (and Preview if you want it there), then redeploy. Never prefix it with `VITE_`. Without it the app still works and says "Using the basic voice."

How it behaves:
- `POST /api/tts` with `{ text, voice?, tone? }` returns `audio/wav`. Text over 1200 characters gets a clear 413 error. The key is read from the environment only, and neither the key nor the text is ever logged.
- The page asks for at most two requests per passage (each under 1200 characters) to stay inside the free tier.
- It shows "Preparing voice..." and then plays the audio. Clips are cached by a hash of voice, tone and text, so a replay makes no request. For the built-in public-domain demo text the clips are also kept on the device (Cache API). For text you pasted they are kept only until the tab closes.
- On **any** failure (no key, rate limit, offline, a bad answer, a blocked player) it switches to the tuned browser voice and shows "Using the basic voice."
- The natural voice is on by default for the built-in demo text and off by default for pasted text, because it sends the passage to Google. Helena does not store it and asks Google not to keep it (`store: false`).
- The word highlight while reading is approximate with the natural voice, because Gemini does not return timings.

**Pre-generated demo audio (so the demo works even when the free quota is gone).** In GitHub, add a repository secret `GEMINI_API_KEY` (Settings, Secrets and variables, Actions). Then open the Actions tab, choose "Pre-generate demo narration" and Run workflow. It makes WAV files for the three built-in passages, saves them in `public/audio` with a `manifest.json`, and commits them to `main`. The app uses these first. (The GitHub secret and the Vercel variable are separate: set both.)

## Dictaphone (pages 200 to 202)
- **200** a tape-deck page with live dictation: tap the big button and your words stream into the text box as you speak (browser speech recognition, interim words shown live). Every stage has a clear on-screen message (Listening, Hearing you, Stopped, and a specific message for a blocked mic, no speech, no microphone, no network, or speech service turned off). Typing always works: the text box is the transcript, and in browsers with no speech recognition (Firefox) it gets focus with a calm note. "Turn into pages" always says why it is unavailable. Speech recognition can only hear the live mic, so recording is an opt-in extra ("Also keep a recording to play back") offered only on desktop browsers, because recording and dictating clash on phones.
- **201** essentials from the transcript, found with simple rules: tasks, dates, times, key facts and contacts, all in your own words. Relative days like "Tuesday morning" are shown as spoken and marked `CHECK ORIGINAL`, never turned into a date. A masked summary can be copied.
- **202** "Write it for me": fill-in letter templates (request, application, complaint, leave). Your words and any dates you said are slotted in, anything missing stays a visible `[GAP]`, and you edit the letter before using it. The template wording makes no legal, medical or financial claims (a test checks this).
- A made-up sample voice note works with no microphone and no network.

## Book Room (pages 300 and 301)
- **300** pick one of three bundled Frankenstein chapters (Mary Shelley, public domain, from Project Gutenberg eBook #84) or paste your own public-domain chapter. Helena cannot check copyright, so the page asks for public-domain texts only. "Quick demo" jumps straight to a cached chapter.
- **301** the tensest passage as a teletext-style page, copied word for word from the chapter, with its score and why. A rule-based **tension score** (see `src/lib/tension.ts`) gives points per sentence for intense words (+2 each), exclamation marks (+2 each), short sentences (+1) and dialogue (+1), then picks the run of about 90 to 170 words with the most points per 100 words.
- **Read aloud** opens a full-screen view with a slow zoom and a gentle, slow flicker (small brightness dips, well under three per second, and none at all if the browser asks for reduced motion). The line being read is lit up. The voice is the browser's own SpeechSynthesis: it picks the best English voice available, speaks a little slower than normal, and pauses at punctuation (longer after sentences, shorter after commas, longest between paragraphs).
- The voice sits behind a small interface, `VoiceEngine` in `src/lib/voiceEngine.ts`. To use a better in-browser voice later (kokoro-js), write another class that implements it and return it from `createEngine()`. Nothing else changes.
- **PDFs.** Under "Or open a PDF" you confirm the book is public domain (or your own), then choose or drop a PDF (up to 30 MB and 1,500 pages). Text is read in the browser by pdf.js (`pdfjs-dist`, pinned at 6.5.438, loaded only when you pick a file). Nothing is uploaded or stored, and the book is dropped when you tap "Remove book" or close the tab. Scanned PDFs (no text), password-locked PDFs, damaged files and files that are too big each get a plain message. Repeated page headers and page numbers are removed, and words split by a hyphen at a line end are mended.
- **Chapters** (`src/lib/chapters.ts`, pure and tested). Chapter starts come from the PDF outline when it has chapters, else from headings on their own line ("Chapter 1", "CHAPTER I.", "Letter 4", "Part Two", or a run of numbers counting up from 1). A table of contents is not counted. Fewer than two chapters found means you get the whole text, or page ranges you type ("5-12", "5 to 12", "1-3, 7"). Headings are shown exactly as found. If there is none, the screen says CHECK ORIGINAL instead of inventing one. A CHECK pill marks odd numbering. Detection is rule-based and can be wrong.
- **Downloads.** "Download chapter" saves a `.txt` named from the book file and chapter number (for example `frankenstein-03-chapter-3.txt`). "Download all chapters" saves each chapter as its own file, one after another, for up to 30 chapters (your browser may ask to allow several downloads). Files are made in the browser with a Blob. PDF download is not offered.
- **Reading tone.** Scary (default), Normal, Projecting and Preaching, picked on page 301 or on the read-aloud screen (changing it restarts the reading). Tones are defined in `src/lib/tones.ts`: a Gemini style text and browser-voice rate, pitch and pause settings. The server keeps its own copy of the ids and styles because `api/tts.ts` has no imports; a test fails if the two differ. The ready-made demo audio is Scary only. Other tones use the live voice, or the browser voice if that fails ("Using the basic voice."). Text from a PDF or pasted starts with the basic voice, and the read-aloud screen says when the natural voice sends the passage to Google.
- No video is generated.

## Look
Dark glass UI: frosted translucent panels, pill controls and a single lime accent, with teletext nods (numbered pages, a page-number jump input, a monospace "stitched from" strip). All colours, blur, radius, spacing and fonts are tokens at the top of `src/styles.css`.

## Spider intro
On the first visit of each browser session, a giant hairy spider creeps toward the camera across a dark corrugated-metal wall with cobwebs in the corners, then rears up and lunges, and the page fades in (about 3.8s). It is drawn entirely in SVG and CSS (no images). Each leg has two segments and a knee joint, and the legs step one at a time. The body rocks and settles at each step, the fur has a fuzzy filtered outline, and the amber eyes glow brighter as she gets close, lighting the wall orange. Every brightness change is a smooth ramp, with no flashing and no sound. Only transform and opacity animate; the legs are separate small SVG tiles rotated on the compositor so they do not repaint. Skip with the pill, a tap, or Escape. Replay it with `?spider=1` in the URL or the small spider button in the footer. It is skipped when the browser asks for reduced motion. The once-per-session flag is a single `sessionStorage` key (`helena:intro-seen`), which holds no user content. To remove the feature, see the header comment in `src/components/SpiderIntro.tsx`.

## Privacy
Everything runs in your browser, including PDF reading and file downloads. Pasted text and PDFs are kept in memory only, never in localStorage or any other storage, and never uploaded. Nothing is stored by Helena, and no AI API is used for notices, voice notes or tension scoring. Two caveats. First, the optional natural narration in the Book Room sends the passage being read to Google's Gemini through Helena's own server function (see below). Second, speech-to-text is done by your browser, and in Chrome and Edge that means the audio is sent to the browser maker's speech service. Type instead for fully private use. Tesseract.js fetches its engine and English language files from a public CDN on first use (your image is not sent). Self-hosting those files is on the roadmap.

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
- `src/lib/essentials.ts`, `src/lib/letters.ts`, `src/lib/dictation.ts` voice-note extraction, letter templates, and the dictation messages and state machine (pure, unit-tested)
- `src/lib/speech.ts`, `src/lib/recorder.ts` thin wrappers over the browser's speech recognition and MediaRecorder (the speech wrapper is tested with a fake engine)
- `src/lib/ics.ts`, `src/lib/share.ts` calendar export and masked share text
- `src/lib/chapters.ts`, `src/lib/pdfText.ts`, `src/lib/pdfjsLoader.ts`, `src/lib/download.ts`, `src/lib/loadedBook.ts` chapter detection, PDF text reading (the engine is passed in, so it is tested with a stand-in), the browser-only pdf.js loader, `.txt` downloads, and the in-memory book type. `src/lib/pdfReal.test.ts` runs the real pdf.js and is opt-in: `HELENA_REAL_PDFJS=1 npm test`
- `src/lib/tones.ts` the reading tones
- `src/components/PdfPicker.tsx`, `src/components/ChapterPicker.tsx` the PDF picker and the chapter list
- `src/lib/tension.ts`, `src/lib/narration.ts`, `src/lib/voiceEngine.ts` the tension scorer, the pause planner and voice picker, and the swappable voice engine (tested, the engine with a fake `speechSynthesis`)
- `src/demo/` cached sample notices, the sample voice note, and three bundled Frankenstein chapters
- `.kiro/` spec, steering and hooks (kept in the repo on purpose)

## License
MIT

## Roadmap
- A better voice with [kokoro-js](https://github.com/hexgrad/kokoro) running in the browser, plugged in through `VoiceEngine`.
- Optional LLM-based extraction for notices and voice notes, plugged in through the `Extractor` interface in `src/lib/extraction/types.ts`. It would stay optional and clearly labelled.
- Self-host the OCR engine and language files, so a first scan needs no CDN.
- A service worker so the whole app, not just the demo data, works fully offline.
- More public-domain books, and a real photoreal walk cycle for the intro (needs a video made outside the browser).
