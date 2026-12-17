#!/usr/bin/env bash
# Full end-to-end check against a running stack: ./e2e/run.sh   (after `docker compose up -d --wait`)
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm install --no-audit --no-fund
export E2E_SUFFIX="-$(date +%s)"
node run.mjs
node ui.mjs
