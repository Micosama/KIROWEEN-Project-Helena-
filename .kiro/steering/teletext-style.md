---
inclusion: always
---
# Visual style guide (dark glass with teletext nods)

Helena uses a dark glassmorphism look. All colours, blur, radius, spacing and fonts are tokens in the `:root` block of `src/styles.css`. Change tokens there, not in components.

- Near-black background with 2-3 very subtle, slowly drifting dark-grey gradient blobs. No drift under `prefers-reduced-motion`.
- Panels are translucent white (about 7%), blurred (about 18px, 12px on phones), 1px light border, large radius. Provide a solid translucent fallback where `backdrop-filter` is unsupported.
- Buttons and inputs are pills. The primary action is lime (`--accent`) with dark text. Secondary actions are glass with a light border. Do not nest blur on small controls.
- Lime is for accents only. `CHECK ORIGINAL` uses the soft warning tone (`--warn`), never lime.
- One sans-serif stack. Monospace only for page numbers (101, 102...) and the "stitched from" strip.
- Text: about 90% white for headings, about 65% for secondary text. Keep WCAG AA contrast.
- Keep the teletext ideas: numbered pages, a page-number jump input (small glass pill), Fastext-style page chips, and the "stitched from" strip (paper notice, tape recorder, printed book, browser tech, 1970s teletext).
- Empty states show the line-icon ghost and one obvious next step. Errors are funny but helpful and name the next step.
- Mobile first. Pages must work at 360px wide with tap targets of at least 40px.
- Every page shows "Machine-read, check the original".
