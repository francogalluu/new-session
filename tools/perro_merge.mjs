// Pancho's file: quander's shiba exactly as authored (his own clips untouched: a trip through Blender bent a few skin bones),
// plus the clips tools/blender/perro.py made (correr, caminar, trepar), copied joint by joint for the body's main bones only.
// cd <dir with @gltf-transform/core and functions> && node <repo>/tools/perro_merge.mjs <shiba.glb> <blender out.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';
const [src, made, out] = process.argv.slice(2), io = new NodeIO(), A = await io.read(src), B = await io.read(made), RA = A.getRoot(), buf = RA.listBuffers()[0];
// the tail is left out: it keeps the curl over the back from whatever clip played before, as a shiba's tail does
const BODY = /^(COG|pelvis|spine_|chest|neck_base|neck_mid|head_jnt|[LR]_(clavicle|shoulder|elbow|wrist|hand|hip|knee|ankle|foot)_jnt|[LR][FB]_)/;
for (const a of RA.listAnimations()) if (/play_dead|rollover/.test(a.getName())) a.dispose();
const nodes = new Map(RA.listNodes().map((n) => [n.getName(), n]));
for (const b of B.getRoot().listAnimations()) {
  if (!['correr', 'caminar', 'trepar'].includes(b.getName())) continue; const a = A.createAnimation(b.getName()); let n = 0;
  for (const c of b.listChannels()) {
    const t = c.getTargetNode(), name = t?.getName(); if (!name || !BODY.test(name) || c.getTargetPath() === 'scale' || !nodes.has(name)) continue;
    const s = c.getSampler(), cp = (x) => A.createAccessor().setArray(x.getArray().slice()).setType(x.getType()).setBuffer(buf);
    const sa = A.createAnimationSampler().setInput(cp(s.getInput())).setOutput(cp(s.getOutput())).setInterpolation(s.getInterpolation());
    a.addSampler(sa).addChannel(A.createAnimationChannel().setTargetNode(nodes.get(name)).setTargetPath(c.getTargetPath()).setSampler(sa)); n++;
  }
  console.log(b.getName(), n, 'canales');
}
// the photo textures as JPEG: a third of the weight
import { execFileSync } from 'child_process'; import { writeFileSync, readFileSync } from 'fs';
for (const t of RA.listTextures()) { if (t.getMimeType() === 'image/jpeg') continue; writeFileSync('/tmp/_t.png', t.getImage()); execFileSync('python3', ['-c', "from PIL import Image; Image.open('/tmp/_t.png').convert('RGB').save('/tmp/_t.jpg', quality=86)"]); t.setImage(new Uint8Array(readFileSync('/tmp/_t.jpg'))).setMimeType('image/jpeg'); }
await A.transform(prune(), dedup()); await io.write(out, A);
