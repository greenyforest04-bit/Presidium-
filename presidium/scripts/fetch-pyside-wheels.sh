#!/usr/bin/env bash
# Download the PySide6 wheels that uv could not fetch over the slow link.
# Resumable: re-running the script continues partial files.
set -u
cd "$(dirname "$0")/.." || exit 1
mkdir -p .cache/wheels
cd .cache/wheels

fetch() {
  local name="$1" ver="$2" fn="$3"
  local url
  url=$(curl -sS --max-time 120 "https://pypi.org/pypi/${name}/${ver}/json" \
    | python3 -c "import json,sys;d=json.load(sys.stdin);print([u['url'] for u in d['urls'] if u['filename']=='${fn}'][0])") || { echo "URL FAIL ${fn}"; return 1; }
  echo "=== $(date +%H:%M:%S) ${fn} -> ${url}"
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    curl -L -C - --retry 5 --retry-delay 2 --retry-all-errors --max-time 1800 \
         --speed-limit 1024 --speed-time 60 -sS -o "${fn}" "${url}" && { echo "OK ${fn} $(stat -c%s "${fn}")"; return 0; }
    echo "retry ${attempt} ${fn}: $(stat -c%s "${fn}" 2>/dev/null) bytes"
    sleep 2
  done
  echo "FAIL ${fn}"
  return 1
}

fetch pyside6-essentials 6.12.0 pyside6_essentials-6.12.0-cp310-abi3-manylinux_2_34_x86_64.whl
fetch pyside6-addons     6.12.0 pyside6_addons-6.12.0-cp310-abi3-manylinux_2_34_x86_64.whl
fetch pyside6-webengine  6.12.0.140 pyside6_webengine-6.12.0.140-cp310-abi3-manylinux_2_34_x86_64.whl
echo "ALL DONE $(date +%H:%M:%S)"
ls -l