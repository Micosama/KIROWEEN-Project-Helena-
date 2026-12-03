---
inclusion: always
---
# Git workflow for this repo

The owner wants every change committed and pushed directly to `main`, not to a feature branch, so Vercel updates the production link.

- Commit and push to `main`. No feature branches or pull requests unless the owner asks.
- Before each push, run `npm test` and `npm run build`. If one cannot run (for example no npm registry access in the sandbox), say so plainly in the report. Never claim it passed.
- Do not push if the tests fail.
- After pushing, tell the owner the commit message and confirm the commit is on `main` (compare the local `HEAD` with the remote `main` SHA).
- The secret scan runs on every commit via the pre-commit hook. Do not bypass it.
