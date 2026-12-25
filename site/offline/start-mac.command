#!/bin/sh
cd "$(dirname "$0")" || exit 1
if python3 -c "" >/dev/null 2>&1; then exec python3 server.py "$@"; fi
if command -v node >/dev/null 2>&1; then exec node server.mjs "$@"; fi
echo "Python 3 or Node.js is needed. Install one of them (python.org or nodejs.org) and try again."
