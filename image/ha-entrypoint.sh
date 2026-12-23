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
export PORT="${PORT:-8080}"
mkdir -p "$DATA_DIR"

if [[ ! -f "$DATA_DIR/webui.db" && -f /share/openwebui-migration.tar ]]; then
  echo "Importing Open WebUI data from /share/openwebui-migration.tar..."
  tar -xf /share/openwebui-migration.tar -C "$DATA_DIR"
fi

if [[ -z "${WEBUI_SECRET_KEY:-}" ]]; then
  export WEBUI_SECRET_KEY_FILE="$DATA_DIR/.webui_secret_key"
fi

cd /app/backend
exec bash start.sh
