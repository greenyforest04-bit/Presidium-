#!/usr/bin/env bash
# Presidium local stack: start | stop | restart | status | health
# Persistent runtime: no Docker, no systemd required.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE="${PRESIDIUM_HOME:-$HOME/.local/share/presidium}"
STATE="${PRESIDIUM_STATE:-$HOME/.local/state/presidium}"
RUN="$STATE/run"; LOGS="$STATE/logs"
NODE_BIN="$BASE/runtime/node/bin"
TUWUNEL_BIN="$BASE/runtime/tuwunel"
TUWUNEL_CFG="$BASE/matrix/tuwunel.toml"
VENV_PY="$REPO/.venv/bin/python"
ENV_FILE="$REPO/.env.local"
export PATH="$NODE_BIN:$PATH"

mkdir -p "$RUN" "$LOGS"

api_port=${PRESIDIUM_API_PORT:-8000}
web_port=${PRESIDIUM_WEB_PORT:-5173}
mx_port=$(sed -n 's/^port *= *//p' "$TUWUNEL_CFG" 2>/dev/null | head -1); mx_port=${mx_port:-8008}

pid_alive() { [ -f "$1" ] && kill -0 "$(cat "$1" 2>/dev/null)" 2>/dev/null; }
port_busy() { ss -ltn 2>/dev/null | grep -q ":$1 "; }

start_one() {
  local name=$1 port=$2; shift 2
  if pid_alive "$RUN/$name.pid"; then echo "[$name] already running (pid $(cat "$RUN/$name.pid"))"; return 0; fi
  if port_busy "$port"; then echo "[$name] port $port busy by foreign process; refusing to start" >&2; return 1; fi
  setsid nohup "$@" >>"$LOGS/$name.log" 2>&1 < /dev/null &
  echo $! >"$RUN/$name.pid"
  echo "[$name] started pid $(cat "$RUN/$name.pid"); log $LOGS/$name.log"
}

wait_http() {
  local name=$1 url=$2 deadline=$((SECONDS+${3:-120}))
  while [ $SECONDS -lt $deadline ]; do curl -sf -o /dev/null --max-time 2 "$url" && { echo "[$name] ready: $url"; return 0; }; sleep 1; done
  echo "[$name] TIMEOUT waiting for $url; see $LOGS/$name.log" >&2; return 1
}

cmd_start() {
  start_one matrix "$mx_port" "$TUWUNEL_BIN" -c "$TUWUNEL_CFG" || return 1
  wait_http matrix "http://127.0.0.1:$mx_port/_matrix/client/versions" 60 || return 1
  local api_cmd=("$VENV_PY" -m uvicorn presidium.api:app --host 127.0.0.1 --port "$api_port")
  [ -f "$ENV_FILE" ] && api_cmd+=(--env-file "$ENV_FILE")
  ( cd "$REPO" && start_one api "$api_port" "${api_cmd[@]}" ) || return 1
  wait_http api "http://127.0.0.1:$api_port/health" 120 || return 1
  ( cd "$REPO/web" && start_one web "$web_port" npm run dev ) || return 1
  wait_http web "http://127.0.0.1:$web_port/" 420 || return 1
  echo "Presidium up: http://localhost:$web_port/ | API :$api_port | Matrix :$mx_port"
}

cmd_stop() {
  for name in web api matrix; do
    if pid_alive "$RUN/$name.pid"; then
      local pid; pid=$(cat "$RUN/$name.pid"); kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null
      for i in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
      kill -0 "$pid" 2>/dev/null && kill -KILL "-$pid" 2>/dev/null
      echo "[$name] stopped (pid $pid)"
    else echo "[$name] not running"; fi
    rm -f "$RUN/$name.pid"
  done
}

cmd_status() {
  local rc=0
  for pair in "matrix:$mx_port" "api:$api_port" "web:$web_port"; do
    local n=${pair%%:*} p=${pair##*:}
    if pid_alive "$RUN/$n.pid" && port_busy "$p"; then echo "[$n] UP pid $(cat "$RUN/$n.pid") :$p"
    elif port_busy "$p"; then echo "[$n] port :$p busy (untracked)"; rc=1
    else echo "[$n] DOWN"; rc=1; fi
  done; return $rc
}

cmd_health() {
  curl -sf -o /dev/null -w "matrix:%{http_code}\n" --max-time 3 "http://127.0.0.1:$mx_port/_matrix/client/versions"
  curl -sf -o /dev/null -w "api:%{http_code}\n" --max-time 3 "http://127.0.0.1:$api_port/health"
  curl -sf -o /dev/null -w "web:%{http_code}\n" --max-time 5 "http://127.0.0.1:$web_port/"
}

case "${1:-}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; cmd_start ;;
  status) cmd_status ;;
  health) cmd_health ;;
  *) echo "usage: $0 {start|stop|restart|status|health}"; exit 2 ;;
esac