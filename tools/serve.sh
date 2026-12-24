#!/bin/sh
# capture server; restart it to pick up edits (watching is off on purpose)
S=/tmp/asador-lab-${2:-main}.pid
[ -f "$S" ] && kill "$(cat "$S")" 2>/dev/null
cd "$(dirname "$0")/.." && ASADOR_LAB=${2:-main} node node_modules/vite/bin/vite.js --port "${1:-5173}" --strictPort --bypass-lock >/tmp/asador-lab-${2:-main}.log 2>&1 &
echo $! > "$S"; sleep 2.5
