#!/bin/sh
cd "$(dirname "$0")" || exit 1
PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"
if command -v node >/dev/null 2>&1; then exec node server.mjs "$@"; fi
# On a new Mac, python3 is only a stand-in that asks to install developer tools: use it when they are there.
if { [ "$(command -v python3)" != /usr/bin/python3 ] || xcode-select -p >/dev/null 2>&1; } && python3 -c "" >/dev/null 2>&1; then exec python3 server.py "$@"; fi
echo "Node.js is needed. Install it from https://nodejs.org/en/download and open this file again."
echo "Help: https://coderontheroad.github.io/padarthkhoj-tools/install/#mac"
