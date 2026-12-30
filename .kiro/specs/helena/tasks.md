# Helena: Tasks

Finish each section before starting the next. Cut from the bottom if time runs short.

## 0. Foundation (about 1.5h)
- [x] 0.1 Scaffold Vite + React + TS, ESLint and Vitest. Add MIT `LICENSE`, `.gitignore` (with `.env`, without `.kiro`) and `.env.example`.
- [x] 0.2 Steering files in `.kiro/steering/`: `trust-and-privacy.md`, `teletext-style.md`, `never-invent.md`.
- [x] 0.3 Hooks in `.kiro/hooks/`: lint and test on save, and a secret scan that blocks commits (pre-commit script).
- [x] 0.4 Teletext shell: page component, colour bands, page-number input and router (101 to 103 and beyond), blinking cursor, "stitched from" strip, privacy and "Machine-read, check the original" footer, ghost empty state, friendly error component.

## 1. Notices (about 5h, must-have)
- [x] 1.1 Image upload and camera capture input, with the image shown beside the page.
- [x] 1.2 Tesseract.js OCR wrapper with a progress indicator and a friendly error path.
- [x] 1.3 `extraction` module with a documented `Extractor` interface. Rule-based: headline, dates and deadline, requirement and checklist lines, links, emails, phones. Each field carries a confidence value, and low or missing values map to "CHECK ORIGINAL".
- [x] 1.4 Unit tests for extraction using sample text, including a "nothing found" case that must not invent anything.
- [x] 1.5 Render pages 101, 102 and 103.
- [x] 1.6 Masked shareable view (phones and emails).
- [x] 1.7 Demo mode: 2 made-up sample notices (images and cached results).
- [x] 1.8 Stretch: `.ics` download with user date confirmation.

## 2. Dictaphone (about 5h)
- [x] 2.1 Dictaphone UI: tape reels, big record button, reels animated while recording.
- [x] 2.2 MediaRecorder capture (kept in memory only), with a feature check for speech recognition and a type-it-instead fallback.
- [x] 2.3 Essentials extraction from transcript (tasks, dates, key facts), reusing the shared date logic from 1.3. Render the essentials page.
- [x] 2.4 "Write it for me": 4 neutral letter templates (request, application, complaint, leave). Slot in the user's words and details, show an editable preview, with copy and download (.txt).
- [x] 2.5 Tests that templates contain no legal, medical or financial claims, and that unfilled slots show as visible placeholders.
- [x] 2.6 Demo mode: 1 sample voice note (cached transcript and results).

## 3. Book Room (about 3h, only after 1 and 2 work)
- [x] 3.1 Bundle a short Frankenstein excerpt (Project Gutenberg, with attribution), plus a paste box.
- [x] 3.2 Tension scorer (intense words, exclamation marks, short sentences, dialogue density). Select the top passage, with tests.
- [x] 3.3 Teletext page for the passage.
- [x] 3.4 `VoiceEngine` interface and `SpeechSynthesisEngine` (best voice, slower rate, punctuation pauses). Document the swap-in path for kokoro-js.
- [x] 3.5 Flicker and slow-zoom animation during playback, with a `prefers-reduced-motion` fallback.
- [x] 3.6 Demo mode: 1 cached Frankenstein passage.

## 4. Ship (about 2h)
- [ ] 4.1 README: what it is, how it is stitched, setup, privacy rules, roadmap.
- [ ] 4.2 Vercel deploy, then verify demo mode works offline.
- [ ] 4.3 Demo script (3 min): photo to page in the first 15s, then voice note to letter, then Frankenstein, with the spec, steering and a hook visible on screen.
- [ ] 4.4 Final check against the requirements above.

## 5. Natural narration (added after the first build)
- [x] 5.1 Check Google's current Gemini TTS docs: model, request format, voices, audio format.
- [x] 5.2 `api/tts.ts`: POST {text, voice?}, 1200 character limit, key from env only, WAV output, no key or text in logs.
- [x] 5.3 Client: at most two requests per passage, "Preparing voice...", audio element, cache by hash (memory, plus Cache API for demo text).
- [x] 5.4 Low, slow, ominous narrator style through `speech_metadata`.
- [x] 5.5 Automatic fallback to the tuned browser voice on any failure, with the note "Using the basic voice."
- [x] 5.6 Pre-generation script and GitHub workflow for the built-in demo passages (script tested with a stub; the real run needs the key).
- [ ] 5.7 Run the "Pre-generate demo narration" workflow once the GEMINI_API_KEY secret exists, so `public/audio` is committed.
- [x] 5.8 `GEMINI_API_KEY` in `.env.example`, `vercel.json` function duration, tests.

## 6. Book Room upgrade: PDFs, chapters, downloads, tones (requirement 11)
Work is on the branch `book-room-upgrade`. `main` is frozen (see `.kiro/steering/git-workflow.md`).
- [x] 6.1 Fix the two existing lint errors first: `src/lib/tension.ts` line 97 (`no-useless-escape`) and `src/lib/book.test.ts` line 15 (`no-control-regex`). (Reproduced and cleared with a core-rules approximation of ESLint; the real `npm run check` is 6.8.)
- [x] 6.2 Read PDFs in the browser with pdf.js (`pdfjs-dist`): drop or pick, progress bar, size limit, friendly errors for scanned, password-protected, too-large and not-a-PDF files, public-domain confirmation before loading, memory only.
- [x] 6.3 `src/lib/chapters.ts` (pure): heading detection, PDF outline, table of contents not mistaken for chapters, page ranges, never invent a title. Tests: a normal book, a book with no headings, a table of contents, and empty input.
- [x] 6.4 Chapter list in the Book Room. The picked chapter feeds the tension scorer and page 301. With no chapters: whole text or typed page ranges.
- [x] 6.5 Downloads: "Download chapter" (.txt), and "Download all chapters" (separate .txt files) if it stays small. PDF download is optional: skipped, because it needs a hand-written PDF writer that cannot be verified here.
- [x] 6.6 `src/lib/tones.ts` and the tone picker on the read-aloud screen. Optional `tone` field in `api/tts.ts` (validated on the server, Scary if unknown, still self-contained). Tone in the audio cache key. Demo audio stays Scary.
- [x] 6.7 README (Layout and privacy sections) and the steering file for the git workflow.
- [ ] 6.8 `npm run check` and `npm run build` pass on a machine with the dependencies installed. Not tickable from the sandbox: it has no npm registry access, so this stays open until someone runs them.

