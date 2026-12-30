---
inclusion: always
---
# Git workflow for this repo

The competition rules do not allow changes to `main` after submission, so `main` is frozen. All work goes on feature branches.

- **Never commit or push to `main`**, and never merge into it, unless the owner says so in plain words in that same task. Do not infer permission from earlier tasks.
- Start each task on a new feature branch cut from the current `main` (for example `book-room-upgrade`). Commit and push to that branch only.
- Open no pull request unless the owner asks.
- Before each push, run `npm run check` and `npm run build`. If one cannot run or does not pass (for example no npm registry access in the sandbox, so dependencies are not installed), say so plainly in the report, with the real reason. Never claim a check passed that did not run. Do not hide a failure behind the parts that did pass (`npm test` alone is not `npm run check`).
- After pushing, tell the owner the commit message and confirm the commit is on the feature branch and not on `main`: compare the local `HEAD` with the remote branch SHA, and show that the remote `main` SHA did not move.
- The secret scan runs on every commit via the pre-commit hook. Do not bypass it.
- This replaces the earlier rule that every change went straight to `main` so Vercel would update production.
