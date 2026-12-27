#!/usr/bin/env python3
"""Makes everything under public/ light enough to download. Safe to run again: what is already light is left byte for byte as it is.

    python3 tools/optimizar.py            optimise what needs it and print the table
    python3 tools/optimizar.py --check    only say what it would change (exit code 1 if anything)
    python3 tools/optimizar.py FILE...    only those files

Needs Python 3 with Pillow and numpy. Run it after adding or re-exporting any model, then `npx vitest run --dir tests budget`.
What it does
- .glb: textures to WebP no larger than the limits in RULES; positions 16 bit, normals 8 bit (16 on props), uv 16 bit, weights 8 bit (KHR_mesh_quantization, a plain
  glTF extension: no decoder, no WASM; src/render/glb.ts turns them back to floats, so the code that uses the model sees what the exporter wrote); all-white vertex colours dropped.
- .gltf folders: packed first into one .glb of the same name.
- .hdr: a WebP twice as tall (src/render/sky.ts reads it): colour of each pixel over its own brightest channel on top, that channel's logarithm below.
- baked maps *_color/_ao to WebP, *_normal.png (object space, needs its chroma) to JPEG 4:4:4.
WebP and JPEG only: the page that hosts the game cannot review AVIF, and one unreviewable file stops the game from being shared.
Originals are not kept in the repo: docs/ASSETS.md says where each comes from; the first versions are in git history (commit ea93cf6).
"""
import io, json, math, os, struct, sys
import numpy as np
from PIL import Image

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public'))
MARK = 'asador-1'   # written in asset.extras.light of every file already done

# longest side in pixels and WebP quality: (colour, normal, roughness/metal, colour with alpha)
RULES = {
    'models/people/': dict(color=(1024, 90), normal=(512, 90), arm=(512, 82), alpha=(512, 84), nbits=8),
    'models/props/wine': dict(color=(512, 86), normal=(512, 86), arm=(256, 82), alpha=(512, 86), nbits=16),   # 7 cm wide, a metre away at its closest
    '': dict(color=(1024, 82), normal=(512, 90), arm=(512, 80), alpha=(1024, 84), nbits=16),
}
def rule(rel):
    return next(v for k, v in RULES.items() if rel.startswith(k))

def fit(im, side):
    k = side / max(im.size)
    return im if k >= 1 else im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
def webp(im, q):
    o = io.BytesIO(); im.save(o, 'WEBP', quality=q, method=6, alpha_quality=90, exact=False); return o.getvalue()

# ---------------------------------------------------------------- glTF
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}
def read_glb(b):
    assert b[:4] == b'glTF'; n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); return j, b[28 + n:]
def pack_gltf(path):
    """A .gltf with loose buffers and images as (json, one binary)."""
    d = os.path.dirname(path); j = json.load(open(path)); bin_, off = b'', []
    for bf in j['buffers']: off.append(len(bin_)); bin_ += open(os.path.join(d, bf['uri']), 'rb').read(); bin_ += b'\0' * (-len(bin_) % 4)
    for v in j['bufferViews']: v['byteOffset'] = v.get('byteOffset', 0) + off[v['buffer']]; v['buffer'] = 0
    for i in j.get('images', []):
        if 'uri' in i: data = open(os.path.join(d, i.pop('uri')), 'rb').read(); j['bufferViews'].append(dict(buffer=0, byteOffset=len(bin_), byteLength=len(data))); i['bufferView'] = len(j['bufferViews']) - 1; bin_ += data + b'\0' * (-len(data) % 4)
    j['buffers'] = [dict(byteLength=len(bin_))]; return j, bin_

def light_glb(j, b, r):
    views = j['bufferViews']; blob = lambda i: b[views[i].get('byteOffset', 0):][:views[i]['byteLength']]
    def acc(i):
        a = j['accessors'][i]; v = views[a['bufferView']]; t = CT[a['componentType']]; n = NC[a['type']]; st = v.get('byteStride') or n * np.dtype(t).itemsize; raw = blob(a['bufferView'])[a.get('byteOffset', 0):]
        out = np.stack([np.frombuffer(raw, t, n, k * st) for k in range(a['count'])]) if st != n * np.dtype(t).itemsize else np.frombuffer(raw, t, a['count'] * n).reshape(-1, n)
        if a.get('normalized') and t != np.float32: out = np.maximum(out / np.iinfo(t).max, -1).astype(np.float32)
        return out
    nb, nv, na, seen = bytearray(), [], [], {}
    def view(data, stride=None, target=None):
        while len(nb) % 4: nb.append(0)
        v = dict(buffer=0, byteOffset=len(nb), byteLength=len(data)); nb.extend(data)
        if stride: v['byteStride'] = stride
        if target: v['target'] = target
        nv.append(v); return len(nv) - 1
    def put(arr, ty, norm=False, target=None, bounds=False):
        w = arr.shape[1] * arr.itemsize; pad = -w % 4 if target == 34962 else 0
        data = arr.tobytes() if not pad else np.hstack([arr.view(np.uint8).reshape(len(arr), w), np.zeros((len(arr), pad), np.uint8)]).tobytes()
        a = dict(bufferView=view(data, w + pad if pad else None, target), componentType=next(k for k, v in CT.items() if v == arr.dtype.type), count=len(arr), type=ty)
        if norm: a['normalized'] = True
        if bounds: a['min'] = arr.min(0).tolist(); a['max'] = arr.max(0).tolist()
        na.append(a); return len(na) - 1
    # one box for the whole file, so meshes that share a skeleton share the way back
    prims = [p for m in j['meshes'] for p in m['primitives']]; owners = [n for n in j['nodes'] if 'mesh' in n]
    skinned = all('skin' in n for n in owners); still = all(not any(k in n for k in ('matrix', 'rotation', 'scale', 'translation')) for n in owners); q = None
    if skinned or still:
        P = np.concatenate([acc(p['attributes']['POSITION']) for p in prims]); lo, hi = P.min(0), P.max(0); c = (lo + hi) / 2; s = float((hi - lo).max() / 2) * 1.0001; q = [s, *map(float, c)]
    done = {}
    for p in prims:
        at = {}
        for k, i in p['attributes'].items():
            if k.startswith('COLOR_') and acc(i).min() >= 0.999 * (1 if j['accessors'][i].get('normalized') or j['accessors'][i]['componentType'] == 5126 else np.iinfo(CT[j['accessors'][i]['componentType']]).max): continue
            if (k, i) in done: at[k] = done[k, i]; continue
            a = acc(i); ty = j['accessors'][i]['type']
            if k == 'POSITION' and q: v = put(np.round((a - q[1:]) / q[0] * 32767).astype(np.int16), ty, True, 34962, True)
            elif k == 'NORMAL': n = a / np.maximum(1e-9, np.linalg.norm(a, axis=1, keepdims=True)); v = put(np.round(n * 127).astype(np.int8), ty, True, 34962) if r['nbits'] == 8 else put(np.round(n * 32767).astype(np.int16), ty, True, 34962)
            elif k.startswith('TEXCOORD') and a.min() >= 0 and a.max() <= 1: v = put(np.round(a * 65535).astype(np.uint16), ty, True, 34962)
            elif k.startswith('WEIGHTS'):
                w = a / np.maximum(1e-9, a.sum(1, keepdims=True)); u = np.floor(w * 255 + 0.5).astype(int); u[np.arange(len(u)), u.argmax(1)] += 255 - u.sum(1); v = put(u.astype(np.uint8), ty, True, 34962)
            else: v = put(a, ty, j['accessors'][i].get('normalized', False) and a.dtype != np.float32, 34962, k == 'POSITION')
            at[k] = done[k, i] = v
        p['attributes'] = at
        if 'indices' in p: a = acc(p['indices']); p['indices'] = put(a.astype(np.uint16) if a.max() < 65535 else a.astype(np.uint32), 'SCALAR', target=34963)
        if q: p.setdefault('extras', {})['q'] = q
        assert not p.get('targets'), 'morph targets: not handled'
    if q and skinned:
        M = np.diag([q[0], q[0], q[0], 1.0]); M[:3, 3] = q[1:]   # quantised -> real, folded into the bind matrices as the extension asks
        for s in j['skins']: I = acc(s['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64); s['inverseBindMatrices'] = put((I @ M).transpose(0, 2, 1).reshape(-1, 16).astype(np.float32), 'MAT4')
    else:
        for s in j.get('skins', []): s['inverseBindMatrices'] = put(acc(s['inverseBindMatrices']), 'MAT4')
        if q:
            for n in owners: n['scale'] = [q[0]] * 3; n['translation'] = q[1:]
    assert not j.get('animations'), 'animations: not handled'
    # textures: what each picture is for decides its size
    use = {}
    src = lambda t: j['textures'][t].get('extensions', {}).get('EXT_texture_webp', {}).get('source', j['textures'][t].get('source'))
    for m in j.get('materials', []):
        for k, t in list(m.get('pbrMetallicRoughness', {}).items()) + list(m.items()):
            if isinstance(t, dict) and 'index' in t: use[src(t['index'])] = {'baseColorTexture': 'color', 'emissiveTexture': 'color', 'normalTexture': 'normal'}.get(k, 'arm') if use.get(src(t['index'])) != 'color' else 'color'
    imgs, remap = [], {}
    for i, im in enumerate(j.get('images', [])):
        if i not in use: continue
        d = blob(im['bufferView']); pic = Image.open(io.BytesIO(d)); kind = use[i]; alpha = pic.mode in ('RGBA', 'LA', 'PA') or 'transparency' in pic.info
        if alpha and np.asarray(pic.convert('RGBA'))[..., 3].min() == 255: alpha = False
        side, ql = r['alpha' if alpha and kind == 'color' else kind]
        if pic.format != 'WEBP' or max(pic.size) > side: d = webp(fit(pic.convert('RGBA' if alpha else 'RGB'), side), ql)
        if d in seen: remap[i] = seen[d]; continue
        remap[i] = seen[d] = len(imgs); imgs.append(dict(name=im.get('name', kind), mimeType='image/webp', bufferView=view(d)))
    j['images'] = imgs
    for t in range(len(j.get('textures', []))): s = src(t); j['textures'][t] = {**({'sampler': j['textures'][t]['sampler']} if 'sampler' in j['textures'][t] else {}), 'extensions': {'EXT_texture_webp': {'source': remap.get(s, 0)}}}
    if not imgs: j.pop('images', None)
    j['bufferViews'], j['accessors'], j['buffers'] = nv, na, [dict(byteLength=len(nb))]
    ext = (['KHR_mesh_quantization']) + (['EXT_texture_webp'] if imgs else [])
    j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', [])) | set(ext)); j['extensionsRequired'] = sorted(set(j.get('extensionsRequired', [])) | set(ext))
    j['asset'].setdefault('extras', {})['light'] = MARK
    for n in j['nodes']:   # half a dozen digits are plenty for a bone
        for k in ('translation', 'rotation', 'scale'):
            if k in n: n[k] = [float(f'{x:.8g}') for x in n[k]]
        if n.get('scale') and all(abs(x - 1) < 1e-6 for x in n['scale']): del n['scale']
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4); nb += b'\0' * (-len(nb) % 4)
    return b'glTF' + struct.pack('<III', 2, 28 + len(js) + len(nb), len(js)) + b'JSON' + js + struct.pack('<I', len(nb)) + b'BIN\0' + bytes(nb)

# ---------------------------------------------------------------- photographed sky
SKY_LO, SKY_HI = -8.0, 6.0   # log2 range; src/render/sky.ts reads the same two numbers
def read_hdr(b):
    i = b.index(b'\n\n') + 2; e = b.index(b'\n', i); h, w = (int(x) for x in b[i:e].split()[1::2]); p = e + 1; out = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        if b[p] != 2 or b[p + 1] != 2: raise ValueError('only run-length encoded .hdr')
        p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[p]; p += 1
                if n > 128: out[y, x:x + n - 128, c] = b[p]; p += 1; x += n - 128
                else: out[y, x:x + n, c] = np.frombuffer(b, np.uint8, n, p); p += n; x += n
    return out[..., :3].astype(np.float64) * np.exp2(out[..., 3:].astype(np.float64) - 136)
def light_sky(b):
    c = read_hdr(b); m = np.maximum(c.max(-1), 2.0 ** SKY_LO); col = np.sqrt(c / m[..., None]); e = (np.log2(m) - SKY_LO) / (SKY_HI - SKY_LO)
    im = np.concatenate([np.round(col * 255), np.repeat(np.round(e * 255)[..., None], 3, -1)]).clip(0, 255).astype(np.uint8); return webp(Image.fromarray(im), 82)

# ----------------------------------------------------------------
def plan(path):
    """(new path, bytes, files to delete) or None if there is nothing to do."""
    rel = os.path.relpath(path, ROOT).replace(os.sep, '/'); ext = os.path.splitext(path)[1].lower(); raw = open(path, 'rb').read()
    if ext == '.glb':
        j, b = read_glb(raw)
        return None if j['asset'].get('extras', {}).get('light') == MARK else (path, light_glb(j, b, rule(rel)), [])
    if ext == '.gltf':
        j, b = pack_gltf(path); d = os.path.dirname(path); dead = [os.path.join(a, f) for a, _, fs in os.walk(d) for f in fs]
        return os.path.join(os.path.dirname(d), os.path.basename(path)[:-5] + '.glb'), light_glb(j, b, rule(rel)), dead
    if ext == '.hdr': return path[:-4] + '.webp', light_sky(raw), [path]
    if path.endswith('_normal.png'): o = io.BytesIO(); Image.open(path).convert('RGB').save(o, 'JPEG', quality=88, subsampling=0, optimize=True, progressive=True); return path[:-4] + '.jpg', o.getvalue(), [path]
    if ext == '.jpg' and path.endswith(('_color.jpg', '_ao.jpg')): return path[:-4] + '.webp', webp(Image.open(path), 86), [path]
    return None

def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; check = '--check' in sys.argv; todo = 0
    files = [os.path.abspath(a) for a in args] or sorted(os.path.join(d, f) for d, _, fs in os.walk(ROOT) for f in fs); before = after = 0
    for f in files:
        if not os.path.exists(f): continue   # went into a .glb a moment ago
        r = plan(f); n = os.path.getsize(f)
        if not r: before += n; after += n; continue
        new, data, dead = r; n = sum(map(os.path.getsize, set(dead) | {f})); todo += 1; before += n; after += len(data); print(f'{n / 1e3:9.0f} kB -> {len(data) / 1e3:7.0f} kB  {os.path.relpath(new, ROOT)}')
        if check: continue
        for x in set(dead) | {f}: os.remove(x)
        with open(new, 'wb') as o: o.write(data)
        for x in dead:
            d = os.path.dirname(x)
            while d != ROOT and os.path.isdir(d) and not os.listdir(d): os.rmdir(d); d = os.path.dirname(d)
    print(f'{"would change" if check else "changed"} {todo} files; {before / 1e6:.2f} MB -> {after / 1e6:.2f} MB'); sys.exit(1 if check and todo else 0)
if __name__ == '__main__': main()
