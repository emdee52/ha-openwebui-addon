#!/usr/bin/env bash
set -euo pipefail

if [[ -f /data/options.json ]]; then
  TOKEN="$(node -e 'try{const o=require("/data/options.json");process.stdout.write(String(o.reddit_browser_token||""))}catch(e){}')"
  if [[ -n "$TOKEN" ]]; then
    export REDDIT_BROWSER_TOKEN="$TOKEN"
  fi
fi

exec node /app/server.js
