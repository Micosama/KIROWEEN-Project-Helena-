---
inclusion: always
---
# Trust and privacy rules

- Everything is processed in the browser. Uploads, recordings and transcripts are never sent anywhere and never stored.
- Do not use localStorage, sessionStorage, IndexedDB, cookies or analytics for user content. Hold it in memory only.
- Say so on screen: a visible "Processed in your browser. Nothing is stored or uploaded." line in the footer.
- Every teletext page shows "Machine-read, check the original".
- Any shareable view masks phone numbers and emails (for example `07** *** **12`, `j***@example.com`).
- No paid or remote AI API calls, with ONE exception: the optional natural narration in the Book Room calls Google's Gemini text-to-speech through `api/tts.ts`. It must stay optional, must fall back to the browser voice on any failure, must say on screen that the passage is sent to Google, must default to off for text the user pasted, and must never log the key or the text. Secrets only in env vars (`GEMINI_API_KEY`, server side, never `VITE_`); `.env` stays gitignored and `.env.example` documents the names.
- Book Room uses public-domain texts only.
- Generated letters make no legal, medical or financial claims.
- Speech-to-text uses the browser's own recognition. In Chrome and Edge it sends audio to the browser maker's service, so the UI must say so and always offer typing instead. Recordings stay in memory only and are never uploaded or saved by Helena.
- Narration audio may be kept on the device (Cache API) only for the built-in public-domain demo text. Audio made from text the user pasted is kept in memory for the visit only.
