#!/bin/bash
# tools/lab.sh <port> "<query>" name "x,y,z,ax,ay,az[,fov]" [js] ...   fresh server + pictures of tools/lab/detalle.html, in one go
P=$1; shift; cd "$(dirname "$(realpath "$0")")/.."; (setsid nohup tools/serve.sh $P lab$P >/dev/null 2>&1 &); sleep 4; timeout 280 node tools/lab/detalle.cjs $P "$@"; pkill -f "vite.js --port $P"
