#!/bin/bash
# Prepares a Claude cloud session: Node 24 (the version CI uses), the packages, and Chrome for scripts/smoke.mjs.
# SessionStart hook. It does nothing on a person's own computer. A failure is said out loud and never stops a session.
[ "${CLAUDE_CODE_REMOTE:-}" = true ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0

export PATH="/opt/node24/bin:$PATH"
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  {
    echo 'export PATH="/opt/node24/bin:$PATH"'
    echo 'export NODE_OPTIONS=--max-old-space-size=4096' # as in CI: tests/game/game.test.ts outgrows the default heap
    echo 'export CI=true' # as on GitHub: vite.config.ts then gives a test 20 s, which this slower machine needs
    echo 'export CHROME=/usr/bin/google-chrome'
  } >> "$CLAUDE_ENV_FILE"
fi

log=/tmp/cloud-session-start.log
# node_modules/.package-lock.json is npm's own record of a finished install.
if [ node_modules/.package-lock.json -nt package-lock.json ] || npm ci --no-audit --no-fund >"$log" 2>&1; then
  echo "Cloud session ready: Node $(node -v), packages installed."
else
  echo "Cloud setup failed: read $log before running checks."
fi
exit 0
