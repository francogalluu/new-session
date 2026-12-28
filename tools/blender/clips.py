"""Captured motion for the people: Microsoft Rocketbox animations (MIT) packed for the browser.

  python tools/blender/clips.py <folder with the .max.fbx files> <cache dir> public/models/people/clips.bin
  (the walks come from all_animations_max_motextr_xy, the rest from all_animations_max_motextr_static)

Body joints are stored parent-relative as a rotation vector from the clip's own mean pose (3 x int16), all finger joints of both
hands together as 20 numbers of a basis shared by every clip (int8), plus where the pelvis is (3 x int16). Axes: y up, the person
faces +z with +x to their left; the avatars' joints have the same axes, so the rotations go straight onto them.
File: uint32 length of the JSON header, header, then the blocks it points to (little endian, 4-byte aligned).
"""
import sys, os, json, numpy as np

# id: source, first and last frame (15 a second), frames a second kept
CLIPS = {
    'm_neutro': ('m_sit_table_idle_neutral_02', 30, 330, 7.5), 'm_brazos': ('m_sit_table_idle_relaxed_01', 236, 400, 7.5), 'm_espera': ('m_sit_table_idle_waiting_01', 150, 345, 7.5),
    'm_piensa': ('m_sit_table_gestic_thoughtful', 0, 250, 7.5), 'm_cara': ('m_sit_table_idle_touch_face', 0, 112, 15), 'm_cabeza': ('m_sit_table_idle_scratch_head', 0, 142, 15),
    'f_neutro': ('f_sit_table_idle_neutral_01', 10, 380, 7.5), 'f_relajada': ('f_sit_table_idle_relaxed_01', 60, 400, 7.5), 'f_espera': ('f_sit_table_idle_waiting_01', 40, 350, 7.5),
    'f_piensa': ('f_sit_table_gestic_thoughtful', 0, 227, 7.5), 'f_cara': ('f_sit_table_idle_touch_face', 0, 65, 15), 'f_pelo': ('f_sit_table_idle_touch_hair', 0, 92, 15),
    'f_pie': ('f_idle_waiting_01', 170, 700, 7.5), 'm_pie': ('m_idle_neutral_03', 0, 300, 7.5),
    'm_habla1': ('m_gestic_talk_excited_01', 10, 390, 15), 'm_habla2': ('m_gestic_talk_neutral_01', 60, 420, 15), 'f_habla1': ('f_gestic_talk_excited_01', 10, 390, 15), 'f_habla2': ('f_gestic_talk_neutral_01', 40, 390, 15),
    'm_aplaude': ('m_claphands_02', 50, 150, 15), 'f_aplaude': ('f_claphands_01', 60, 180, 15), 'm_vaso': ('m_drink_idle', 100, 104, 15),
    # one step cycle each, root motion kept in the pelvis (the game takes the travel out and moves the body): a sneaky walk and a plain one
    'm_camina': ('m_walk_funny_01', 0, 40, 15), 'm_anda': ('m_walk_neutral_01', 0, 36, 15),
}
BODY = [('Pelvis', None), ('Spine', 'Pelvis'), ('Spine1', 'Spine'), ('Spine2', 'Spine1'), ('Neck', 'Spine2'), ('Head', 'Neck')]
for s in 'LR': BODY += [(f'{s} Clavicle', 'Spine2'), (f'{s} UpperArm', f'{s} Clavicle'), (f'{s} Forearm', f'{s} UpperArm'), (f'{s} Hand', f'{s} Forearm')]
for s in 'LR': BODY += [(f'{s} Thigh', 'Pelvis'), (f'{s} Calf', f'{s} Thigh'), (f'{s} Foot', f'{s} Calf'), (f'{s} Toe0', f'{s} Foot')]
FING = [(f'{s} Finger{f}{j or ""}', f'{s} Hand' if j == 0 else f'{s} Finger{f}{j - 1 or ""}') for s in 'LR' for f in range(5) for j in range(3)]
K = 20

def extract(src, out):
    """One FBX to world rotations and positions of every joint, 15 frames a second (cached)."""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=src, ignore_leaf_bones=True)
    arm = [x for x in bpy.data.objects if x.type == 'ARMATURE' and len(x.data.bones) > 40][0]; names = [b.name for b in arm.pose.bones if not b.name.endswith('Nub')]
    f0, f1 = map(int, arm.animation_data.action.frame_range); fr = range(f0, f1 + 1, 2); Q = np.zeros((len(fr), len(names), 4), 'f4'); P = np.zeros((len(fr), len(names), 3), 'f4')
    for i, f in enumerate(fr):
        bpy.context.scene.frame_set(f)
        for j, b in enumerate(names): t, q, _ = (arm.matrix_world @ arm.pose.bones[b].matrix).decompose(); P[i, j] = t; Q[i, j] = (q.x, q.y, q.z, q.w)
    np.savez(out, names=names, Q=Q, P=P)

def mul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0); bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)
conj = lambda q: q * np.array([-1, -1, -1, 1.0])
def rotvec(q):
    q = q * np.where(q[..., 3:] < 0, -1, 1); n = np.linalg.norm(q[..., :3], axis=-1, keepdims=True); return q[..., :3] * np.where(n > 1e-8, 2 * np.arctan2(n, q[..., 3:]) / np.maximum(n, 1e-8), 2)
def mean(q):
    M = np.einsum('ti,tj->ij', q, q); return np.linalg.eigh(M)[1][:, -1]

if __name__ == '__main__':
    src, cache, out = sys.argv[1:4]; os.makedirs(cache, exist_ok=True); up = np.array([-np.sqrt(0.5), 0, 0, np.sqrt(0.5)])   # z up to y up
    got = {}
    for id, (n, a, b, fps) in CLIPS.items():
        c = os.path.join(cache, n + '.npz')
        if not os.path.exists(c): extract(os.path.join(src, n + '.max.fbx'), c)
        z = np.load(c); nm = [str(x)[6:] for x in z['names']]; W = {k: mul(np.broadcast_to(up, (len(z['Q']), 4)), z['Q'][:, i].astype('f8')) for i, k in enumerate(nm)}; p = z['P'][:, nm.index('Pelvis')].astype('f8'); p = np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1)
        b = min(b, len(p) - 1); t = np.arange(a, b + 1e-6, 15 / fps).astype(int); loc = lambda j, par: (mul(conj(W[par]), W[j]) if par else W[j])[t]
        q = [loc(*x) for x in BODY]; f = np.stack([loc(*x) for x in FING], 1); got[id] = (fps, p[t], q, f)
    fm = np.stack([mean(np.concatenate([g[3][:, i] for g in got.values()])) for i in range(len(FING))]); fv = {k: rotvec(mul(conj(fm)[None], g[3])).reshape(len(g[3]), -1) for k, g in got.items()}
    A = np.concatenate(list(fv.values())); m = A.mean(0); basis = np.linalg.svd(A - m, full_matrices=False)[2][:K]
    blocks, off, head = [], 0, {'body': [x[0] for x in BODY], 'parent': [next((i for i, y in enumerate(BODY) if y[0] == x[1]), -1) for x in BODY], 'fingers': [x[0] for x in FING], 'k': K, 'fmean': np.round(fm, 5).ravel().tolist(), 'foff': np.round(m, 4).tolist(), 'fbasis': np.round(basis, 4).ravel().tolist(), 'clips': {}}
    def put(a):
        global off
        b = a.tobytes(); b += b'\0' * (-len(b) % 4); o = off; blocks.append(b); off += len(b); return o
    err = 0
    for k, (fps, p, q, f) in got.items():
        mq = np.stack([mean(x) for x in q]); rv = np.stack([rotvec(mul(conj(mq[i])[None], x)) for i, x in enumerate(q)], 1); s = np.abs(rv).max() / 32767; pm = p.mean(0); ps = max(np.abs(p - pm).max(), 1e-3) / 32767; c = (fv[k] - m) @ basis.T; cs = np.maximum(np.abs(c).max(0), 1e-3) / 127
        err = max(err, np.abs(c @ basis + m - fv[k]).max()); head['clips'][k] = {'n': len(p), 'fps': fps, 'mean': np.round(mq, 5).ravel().tolist(), 's': s, 'p': np.round(pm, 4).tolist(), 'ps': ps, 'cs': np.round(cs, 6).tolist(), 'o': [put(np.round(rv / s).astype('<i2')), put(np.round((p - pm) / ps).astype('<i2')), put(np.round(c / cs).astype('i1'))]}
    h = json.dumps(head, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4)
    with open(out, 'wb') as F: F.write(np.uint32(len(h)).tobytes()); F.write(h); [F.write(b) for b in blocks]
    import gzip; print('OK', out, os.path.getsize(out), 'gz', len(gzip.compress(open(out, 'rb').read())), 'frames', sum(len(g[1]) for g in got.values()), 'finger error (rad)', round(float(err), 3))
