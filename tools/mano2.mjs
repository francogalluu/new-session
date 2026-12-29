// The cook's hand, straight from hugocolauto's file (Sketchfab 9f63e924253b4179adb79b117a26d385, CC BY 4.0, docs/ASSETS.md):
// keeps the left hand, its 23 joints and its own clip as they were authored (a trip through Blender bent the clip), drops the
// mirrored copy and everything nothing uses. The game mirrors it into a right hand and finds its wrist frame from the joints.
// cd <dir with @gltf-transform/core and functions> && node <repo>/tools/mano2.mjs <in.glb> <out.glb>
import { NodeIO } from '@gltf-transform/core';
import { prune, dedup } from '@gltf-transform/functions';
const [src, out] = process.argv.slice(2), io = new NodeIO(), doc = await io.read(src), R = doc.getRoot();
const gone = new Set(), drop = (n) => { for (const c of n.listChildren()) drop(c); gone.add(n); };
for (const n of R.listNodes()) if (n.getName() === 'GLOBAL_MAIN_CONTROL_R1') drop(n);
for (const a of R.listAnimations()) for (const c of a.listChannels()) if (!c.getTargetNode() || gone.has(c.getTargetNode())) { c.getSampler()?.dispose(); c.dispose(); }
for (const n of gone) n.dispose();
for (const a of R.listAnimations()) a.setName('lib');
await doc.transform(prune(), dedup());
await io.write(out, doc); console.log('nodos', R.listNodes().length, 'mallas', R.listMeshes().length, 'texturas', R.listTextures().length, 'canales', R.listAnimations()[0]?.listChannels().length);
