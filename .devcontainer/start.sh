#!/usr/bin/env bash
# Runs every time the codespace is opened (postAttachCommand), in a visible terminal.
set -uo pipefail
cd "$(dirname "$0")/.."

# Opening a second browser window re-runs this; don't start a second server.
if (echo > /dev/tcp/127.0.0.1/3000) >/dev/null 2>&1; then
  echo "Chairside is already running on port 3000 (see the Ports tab)."
  exit 0
fi

# Safety net if creation-time setup was interrupted.
if [ ! -d node_modules ] || [ ! -f apps/web/.env.local ]; then
  bash .devcontainer/setup.sh
fi

# Share links and PDF footers should point at this codespace's forwarded URL, not localhost.
# Real environment variables take precedence over .env.local, so the user's file is untouched.
if [ -n "${CODESPACE_NAME:-}" ]; then
  export APP_URL="https://${CODESPACE_NAME}-3000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
fi

cat <<'MSG'

  Chairside is starting. The first page load takes ~20 seconds while it compiles.
  It opens in a new browser tab automatically. If your browser blocked the pop-up,
  open the "Ports" tab below and click the globe icon next to "Chairside app".
  Keep this terminal open; closing it stops the app.

MSG

exec pnpm --filter @chairside/web dev
