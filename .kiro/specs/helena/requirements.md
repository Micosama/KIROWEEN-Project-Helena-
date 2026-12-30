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

## Addendum: Book Room upgrade (PDFs, chapters, downloads, tones)
11. **Book Room upgrade.**
    - **PDFs.** Next to the paste box, the user can drop or pick a PDF. Text is extracted in the browser with pdf.js. The PDF stays in memory only and is never uploaded or stored. A progress bar shows while it loads, and there are friendly errors for scanned PDFs with no text, password-protected PDFs, files that are too large, and files that are not PDFs. Because Helena cannot check copyright, the user must confirm the book is in the public domain or their own before it loads.
    - **Chapters.** A pure, tested module (`src/lib/chapters.ts`) finds chapter starts from headings ("Chapter 1", "CHAPTER I", "Letter 1", roman and numbered headings) and from the PDF outline when there is one. A table of contents is not mistaken for chapters. The detected chapters are listed, and the one the user picks feeds the existing tension scorer and page 301. If none are found, the user can use the whole text or type page ranges. A chapter title is only ever text found in the book; if there is none, the screen shows `CHECK ORIGINAL`.
    - **Downloads.** The selected chapter can be saved as a `.txt` file named from the book file name and the chapter, and all chapters can be saved as separate `.txt` files when there are few enough. Files are made in the browser with a Blob and nothing is sent anywhere. A PDF download is optional and was skipped (see tasks).
    - **Reading tone.** The read-aloud screen has a tone picker: Scary (the default), Normal, Projecting and Preaching. The tones are defined once in `src/lib/tones.ts` (label, Gemini style text for `speech_metadata`, and browser-voice rate, pitch and pause settings for the fallback). The tone is an optional field to `api/tts.ts`, which checks it against its own list and uses Scary if it is unknown. The tone is part of the audio cache key. The pre-generated demo audio stays Scary; other tones use the live voice, or the browser voice with the note "Using the basic voice."
    - **Rules that still apply.** Uploaded and pasted text defaults to the basic voice, never the natural one, and the screen says the passage is sent to Google when the natural voice is on. No localStorage for book content. At most two TTS requests per passage.

