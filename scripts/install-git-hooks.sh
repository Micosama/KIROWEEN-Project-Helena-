#!/usr/bin/env bash
# Installs a pre-commit hook that runs the secret scan. Safe to re-run.
set -e
[ -d .git ] || exit 0
cat > .git/hooks/pre-commit <<'HOOK'
#!/usr/bin/env bash
exec bash scripts/scan-secrets.sh
HOOK
chmod +x .git/hooks/pre-commit
echo "pre-commit secret scan installed."
