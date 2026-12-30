#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "The server needs Node 24 or newer. Get it from https://nodejs.org"
  exit 1
fi
exec node start.mjs "$@"
