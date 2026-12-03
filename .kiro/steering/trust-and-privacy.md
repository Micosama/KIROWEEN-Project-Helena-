---
inclusion: always
---
# Trust and privacy rules

- Everything is processed in the browser. Uploads, recordings and transcripts are never sent anywhere and never stored.
- Do not use localStorage, sessionStorage, IndexedDB, cookies or analytics for user content. Hold it in memory only.
- Say so on screen: a visible "Processed in your browser. Nothing is stored or uploaded." line in the footer.
- Every teletext page shows "Machine-read, check the original".
- Any shareable view masks phone numbers and emails (for example `07** *** **12`, `j***@example.com`).
- No paid or remote AI API calls. Secrets only in env vars; `.env` stays gitignored and `.env.example` documents the names.
- Book Room uses public-domain texts only.
- Generated letters make no legal, medical or financial claims.
- Speech-to-text uses the browser's own recognition. In Chrome and Edge it sends audio to the browser maker's service, so the UI must say so and always offer typing instead. Recordings stay in memory only and are never uploaded or saved by Helena.
