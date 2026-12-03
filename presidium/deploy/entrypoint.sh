#!/usr/bin/env bash
# Supervises the FastAPI gateway (:8000, loopback) and the Next.js server (:5173,
# public). Both run in this one container; if either dies the container exits so
# the orchestrator restarts it.
set -euo pipefail

cd /app/web
node node_modules/next/dist/bin/next start --hostname 0.0.0.0 --port 5173 &
WEB=$!

cd /app
uvicorn presidium.api:app --host 127.0.0.1 --port 8000 &
API=$!

term() { kill -TERM "$WEB" "$API" 2>/dev/null || true; }
trap term TERM INT

# Exit as soon as either process exits, then stop the sibling.
wait -n "$WEB" "$API"
term
wait || true
