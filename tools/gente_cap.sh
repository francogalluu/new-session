#!/bin/bash
# Pictures of every guest for the people critics: whole table from the cook's spot, then one close-up per guest, then three moments of the table talking.
# tools/gente_cap.sh <port> <prefix> [query]
P=$1; X=$2; Q=${3:-webgl=1&calidad=media&limpio=1}
shot() { echo "const h=asador.view.people.heads().find(x=>x.id==='$1'),s=Math.sin(h.yaw),c=Math.cos(h.yaw);asador.look([h.at.x+s*1.1,h.at.y+0.22,h.at.z+c*1.1],[h.at.x,h.at.y-0.22,h.at.z],34);correr(20)"; }
S=("${X}_mesa=listo/mesa/6/correr(30)")
for id in viejo vieja ruben abuela tincho caro primo; do S+=("${X}_$id=listo/mesa/6/$(shot $id)"); done
S+=("${X}_m1=listo/mesa/3/" "${X}_m2=listo/mesa/3/" "${X}_m3=listo/mesa/3/")
exec "$(dirname "$0")/cap.sh" $P /tmp/${X}.log "$Q" 1280 720 "${S[@]}"
