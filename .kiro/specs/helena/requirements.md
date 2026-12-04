# Helena: Requirements

Helena turns messy inputs (a photo of a notice, a voice note, a book chapter) into short, numbered teletext pages. It runs in the browser with no paid AI API (the one optional exception is the natural narration in requirement 10).

**Assumed stack (change if you disagree):** Vite + React + TypeScript, Tesseract.js, Web Speech API, SpeechSynthesis, Vitest, ESLint. Deployed to Vercel as a static site.

## Requirements

1. **Notice to pages (Section 1, must-have).**
   The user uploads or photographs a notice. Helena runs in-browser OCR and shows:
   - Page 101: headline, summary and deadline.
   - Page 102: requirements and checklist lines.
   - Page 103: links, emails and phone numbers.

   The original image is shown beside the pages.

2. **Rule-based extraction, never invented.**
   - A separate `extraction` module finds headline, dates, requirement lines, links, emails and phones using rules only.
   - Any field that is missing or low confidence shows "CHECK ORIGINAL". Helena never fills in a value it did not read.
   - The module has a documented interface so an LLM extractor can replace it later.

3. **Calendar export (Section 1 stretch).**
   If a deadline is found, the user can download an `.ics` file for it. The user confirms the date first.

4. **Dictaphone (Section 2).**
   - A dictaphone-styled screen records audio with MediaRecorder and transcribes it with browser speech recognition.
   - A type-it-instead fallback is always available, and it is the default when speech recognition is unsupported.
   - Output (a) is a teletext essentials page with tasks, dates and key facts.
   - Output (b) is "Write it for me": editable fill-in templates for request, application, complaint and leave letters. The user reviews and edits before use.
   - Letters contain no legal, medical or financial claims. Templates use neutral wording only.

5. **Book Room (Section 3, last, kept small).**
   - A separate section with a bundled Frankenstein excerpt. The user can also paste a public-domain chapter.
   - A rule-based tension score picks the top passage and shows it as a teletext page.
   - A `VoiceEngine` interface has a SpeechSynthesis implementation. It picks the best voice, slows the rate slightly, and adds pauses at punctuation. A kokoro-js engine can replace it later. The reading plays over a flicker and slow-zoom animation.
   - No video generation.
   - Only public-domain text is used.

6. **Look and feel (shared).**
   - Dark glass UI (translucent blurred panels, pill controls, one lime accent) driven by design tokens in `src/styles.css`.
   - Teletext nods: numbered pages, a page-number input to jump between pages, and a monospace "stitched from" strip (paper notice, tape recorder, printed book, browser tech, 1970s teletext).
   - A friendly line-icon ghost on empty states. Error messages are funny and helpful, and the next step is always obvious.
   - Mobile first, readable at 360px, with reduced motion respected.

7. **Trust and privacy.**
   - Nothing is stored or uploaded. There is no database, no server, and no localStorage or IndexedDB for user content. The screen says so.
   - Every page shows "Machine-read, check the original".
   - Any shareable view masks phone numbers and emails.

8. **Demo mode.**
   - A toggle loads cached results for 2 sample notices, 1 sample voice note and 1 Frankenstein passage. It works offline.
   - Sample notices are clearly labelled as made-up.

9. **Project hygiene.**
   - MIT license, `.env.example`, `.env` gitignored, `.kiro/` committed and not gitignored.
   - Steering files cover trust and privacy, the teletext style guide, and the "never invent details" rule.
   - Hooks run lint and tests on save, and block commits that contain secrets.
   - The README covers what it is, how it is stitched, setup, privacy rules, and the roadmap (kokoro-js, optional LLM extraction).
   - A 3-minute demo script is included.

## Out of scope
LLM or paid API calls (except the optional natural narration, requirement 10), accounts, storage of user content, video generation, and non-public-domain books.

## Open questions
- Is the stack above acceptable?
- Should Section 1 handle only English notices? I assume English only for the hackathon.
- What deploy target and repo name should I use? I assume a Vercel static deploy and a repo named `helena`.

## Addendum: natural narration (added after the first build)
10. **Natural narration (Book Room).** The Book Room can read a passage with Google's Gemini text-to-speech, called through a Vercel serverless function (`api/tts.ts`) with the key in `GEMINI_API_KEY` on the server only. The browser voice remains the automatic fallback on any failure, and the screen says "Using the basic voice." Audio is cached so replays make no request, and audio for the built-in demo passages is pre-generated and committed so the demo works without quota. This is the only remote AI call in the app, it is optional, and the screen says the passage is sent to Google.

