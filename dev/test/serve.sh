#!/usr/bin/env bash
# Start (idempotently) a static server for the repo on 127.0.0.1:8777.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
PORT=${PORT:-8777}
if ! curl -s -o /dev/null "http://127.0.0.1:${PORT}/index.html"; then
  (cd "$REPO" && nohup python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &)
  for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.3; curl -s -o /dev/null "http://127.0.0.1:${PORT}/index.html" && break; done
fi
curl -s -o /dev/null -w "server %{http_code}\n" "http://127.0.0.1:${PORT}/index.html"
