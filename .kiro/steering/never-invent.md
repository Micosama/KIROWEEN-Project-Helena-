---
inclusion: always
---
# Never invent details

- Extraction and templates may only output text that was read from the user's input or typed by the user.
- If a field (headline, deadline, requirement, contact) is missing or low confidence, show `CHECK ORIGINAL`. Do not guess, infer, or fill with plausible values.
- Dates: only report a date that is literally present in the text. Do not resolve relative dates ("next Friday") into a calendar date. Show the phrase and mark `CHECK ORIGINAL`.
- Letter templates leave unfilled slots as visible placeholders like `[YOUR NAME]`, never made-up names, addresses or reference numbers.
- Every extractor change needs a test where the input contains nothing useful and the output contains no invented fields.
- Sample data in demo mode is labelled as made-up.
