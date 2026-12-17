#!/usr/bin/env bash
# Runs once when the codespace is created (postCreateCommand).
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Enabling Corepack (pnpm version comes from package.json: packageManager)"
# The base image ships its own global pnpm (a different major) in npm's global bin, which is
# ahead of /usr/local/bin on PATH and owned by the dev user. Put Corepack's shims there so
# `pnpm` resolves to the pinned version — no sudo needed.
GLOBAL_BIN="$(npm prefix -g)/bin"
if [ -w "$GLOBAL_BIN" ]; then
  corepack enable --install-directory "$GLOBAL_BIN"
else
  sudo env "PATH=$PATH" corepack enable
fi
hash -r
WANT="$(node -p "require('./package.json').packageManager.split('@')[1]")"
HAVE="$(pnpm --version)"
if [ "$HAVE" != "$WANT" ]; then
  echo "!! Expected pnpm $WANT but got $HAVE (from $(command -v pnpm))" >&2
  exit 1
fi
echo "    pnpm $HAVE"

echo "==> Installing dependencies"
pnpm install --frozen-lockfile

if [ -f apps/web/.env.local ]; then
  echo "==> apps/web/.env.local already exists, leaving it untouched"
else
  echo "==> Creating apps/web/.env.local from .env.example"
  cp apps/web/.env.example apps/web/.env.local
fi

echo "==> Setup complete"
