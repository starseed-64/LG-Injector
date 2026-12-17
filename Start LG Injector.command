#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js (>= 18) is required to run LG Injector."
  echo "Install it from https://nodejs.org/ and try again."
  read -r -p "Press Enter to close..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "Installing LG Injector dependencies..."
  npm install
fi

exec node src/server.mjs "$@"
