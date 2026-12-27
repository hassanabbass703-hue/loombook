#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Install Node.js 24 or newer from https://nodejs.org"; exit 1; }
( sleep 3; (xdg-open http://127.0.0.1:3000 || open http://127.0.0.1:3000) >/dev/null 2>&1 ) &
exec node scripts/demo.js
