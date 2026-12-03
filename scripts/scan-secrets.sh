#!/usr/bin/env bash
# Blocks commits that contain likely secrets. Scans staged changes by default,
# or the whole working tree with: scripts/scan-secrets.sh --all
set -u
PATTERNS='(AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50,}|sk-[A-Za-z0-9]{32,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(api[_-]?key|secret|token|password)[A-Za-z_]*[[:space:]]*[:=][[:space:]]*["'"'"'][A-Za-z0-9/+_=-]{16,}["'"'"'])'

if [ "${1:-}" = "--all" ]; then
  hits=$(git ls-files -co --exclude-standard | grep -v -E '(^|/)(package-lock\.json|scan-secrets\.sh)$' | xargs -r grep -I -n -E -i -- "$PATTERNS" 2>/dev/null)
else
  hits=$(git diff --cached --no-color -U0 -- . ':!package-lock.json' ':!scripts/scan-secrets.sh' | grep -E '^\+[^+]' | grep -E -i -- "$PATTERNS")
fi
staged_env=$(git diff --cached --name-only 2>/dev/null | grep -E '(^|/)\.env($|\.)' | grep -v '\.env\.example$')

if [ -n "$hits" ] || [ -n "$staged_env" ]; then
  echo "SECRET SCAN FAILED. Commit blocked." >&2
  [ -n "$staged_env" ] && echo "Env file staged: $staged_env" >&2
  [ -n "$hits" ] && echo "$hits" | sed -E 's/(.{80}).*/\1.../' >&2
  echo "Move secrets to .env (gitignored) and reference them via env vars." >&2
  exit 1
fi
echo "Secret scan clean."
