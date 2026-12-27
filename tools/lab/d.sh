#!/bin/bash
# tools/lab/d.sh <port> "<query>" name cam js ...   fresh server, then the bench pictures
P=$1; cd "$(dirname "$(realpath "$0")")/../.."; mkdir -p shots; tools/serve.sh $P det$P; timeout ${LABT:-280} node tools/lab/detalle.cjs "$@" 2>&1; kill "$(cat /tmp/asador-lab-det$P.pid)"; rm -f /tmp/asador-lab-det$P.pid; echo FIN
