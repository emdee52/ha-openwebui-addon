#!/usr/bin/env bash
set -euo pipefail

OPTIONS_FILE="/data/options.json"
if [[ -f "$OPTIONS_FILE" ]]; then
  SECRET_KEY="$(python3 - "$OPTIONS_FILE" <<'PY'
import json
import sys

try:
    with open(sys.argv[1], encoding="utf-8") as handle:
        options = json.load(handle)
    print(options.get("webui_secret_key") or "")
except Exception:
    print("")
PY
)"
  if [[ -n "$SECRET_KEY" ]]; then
    export WEBUI_SECRET_KEY="$SECRET_KEY"
  fi
fi

export DATA_DIR="${DATA_DIR:-/data}"
export HOST="${HOST:-127.0.0.1}"
export PORT="${PORT:-8080}"
export PROXY_PORT="${PROXY_PORT:-3001}"
mkdir -p "$DATA_DIR"

if [[ ! -f "$DATA_DIR/webui.db" && -f /share/openwebui-migration.tar ]]; then
  echo "Importing Open WebUI data from /share/openwebui-migration.tar..."
  tar -xf /share/openwebui-migration.tar -C "$DATA_DIR"
fi

if [[ -z "${WEBUI_SECRET_KEY:-}" ]]; then
  export WEBUI_SECRET_KEY_FILE="$DATA_DIR/.webui_secret_key"
fi

python3 /ha-proxy.py &
PROXY_PID=$!

cd /app/backend
bash start.sh &
APP_PID=$!

cleanup() {
  kill -TERM "$APP_PID" "$PROXY_PID" 2>/dev/null || true
  wait "$APP_PID" "$PROXY_PID" 2>/dev/null || true
}
trap cleanup TERM INT EXIT

wait -n "$APP_PID" "$PROXY_PID" || true
