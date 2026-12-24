#!/bin/bash
# tools/cap.sh <port> <log> <query> w h specs...   fresh server for the current tree, then the pictures
P=$1; L=$2; shift 2; cd "$(dirname "$(realpath "$0")")/.."; (setsid nohup tools/serve.sh $P lab$P >/dev/null 2>&1 &); sleep 4; PORT=$P timeout 560 node tools/captura.cjs "$@" > $L 2>&1; echo FIN >> $L; pkill -f "vite.js --port $P"
