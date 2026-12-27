#!/bin/bash
# tools/prop_pack.sh in.glb [out.glb] [max texture px] [webp quality]: vertices quantized, textures WebP. Needs `npm i @gltf-transform/cli` somewhere; GT=path of its bin.
# No meshopt or draco on purpose: the published page's rules may refuse a wasm decoder, and quantized + WebP needs none.
GT=${GT:-/home/user/tk/node_modules/.bin/gltf-transform}; I=$1; O=${2:-$1}; T=$(mktemp -d); cp "$I" $T/a.glb
$GT dedup $T/a.glb $T/b.glb >/dev/null && $GT prune $T/b.glb $T/c.glb >/dev/null && $GT weld $T/c.glb $T/d.glb >/dev/null && $GT resize $T/d.glb $T/e.glb --width ${3:-1024} --height ${3:-1024} >/dev/null && $GT webp $T/e.glb $T/f.glb --quality ${4:-80} >/dev/null && $GT quantize $T/f.glb $T/g.glb >/dev/null && cp $T/g.glb "$O" && ls -la "$O" | awk '{printf "%s %.0f kB\n",$9,$5/1000}'
rm -rf "$T"
