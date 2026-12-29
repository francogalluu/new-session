#!/usr/bin/env python3
"""Light copies for phones, written to public/celu/ (same paths as public/). Never touches the originals.
Textures at half size, people with quantized vertices (KHR_mesh_quantization) and half-size maps, the sky light at a quarter.
Run it again after changing any of the originals:  python3 tools/celu_livianos.py      needs Pillow and numpy; src/render/ligero.ts lists what is here."""
import io, json, os, struct, sys
import numpy as np
from PIL import Image
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public'); OUT = os.path.join(ROOT, 'celu')
HALF = ['models/fuego/carbon.webp', 'models/fuego/carbon_n.webp', 'models/fuego/lenas.webp', 'models/fuego/lenas_n.webp', 'models/patio/pasto.webp', 'models/patio/pasto_n.webp', 'models/patio/pared.webp', 'models/patio/pared_n.webp',
        'models/patio/revoque.webp', 'models/patio/revoque_n.webp', 'models/patio/ligustro.webp', 'models/patio/ligustro_n.webp', 'vfx/humo_columna.webp', 'vfx/humo_bocanada.webp']
PEOPLE = ['tincho', 'viejo', 'vieja', 'ruben', 'abuela', 'caro', 'primo']

def save(path, data):
    p = os.path.join(OUT, path); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'wb').write(data); return len(data)
def webp(im, q): b = io.BytesIO(); im.save(b, 'WEBP', quality=q, method=6, exact=True); return b.getvalue()
def half(im, k=2): return im.resize((max(4, im.width // k), max(4, im.height // k)), Image.LANCZOS)

def glb(src):
    b = open(src, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = b[28 + n:]
    pic = {i['bufferView'] for i in j['images']}; quant = {}   # accessor -> (array, componentType, normalized)
    for m in j['meshes']:
        for p in m['primitives']:
            for k, i in p['attributes'].items():
                a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; w = {'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
                if a['componentType'] != 5126 or i in quant: continue
                assert v.get('byteStride', 4 * w) == 4 * w
                d = np.frombuffer(B, np.float32, a['count'] * w, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, w)
                if k == 'NORMAL': q = np.zeros((len(d), 4), np.int8); q[:, :3] = np.clip(np.round(d * 127), -127, 127); quant[i] = (q, 5120, 4)
                elif k.startswith('TEXCOORD') and d.min() >= 0 and d.max() <= 1: quant[i] = (np.round(d * 65535).astype(np.uint16), 5123, 4)
                elif k == 'WEIGHTS_0':
                    s = d / d.sum(1, keepdims=True) * 255; q = np.floor(s).astype(np.int32); rest = 255 - q.sum(1); o = np.argsort(-(s - q), 1)
                    for r in range(4): q[np.arange(len(q)), o[:, r]] += (rest > r)
                    quant[i] = (q.astype(np.uint8), 5121, 4)
    views = {}; owner = {}
    for i, a in enumerate(j['accessors']):
        if 'bufferView' in a: owner.setdefault(a['bufferView'], []).append(i)
    out = bytearray(); new = []
    for i, v in enumerate(j['bufferViews']):
        o = v.get('byteOffset', 0); d = B[o:o + v['byteLength']]; nv = {k: x for k, x in v.items() if k in ('target',)}
        if i in pic:
            im = Image.open(io.BytesIO(d)); d = webp(half(im), 82) if im.width > 256 else d
        elif len(owner.get(i, [])) == 1 and owner[i][0] in quant:
            arr, ct, stride = quant[owner[i][0]]; d = arr.tobytes(); a = j['accessors'][owner[i][0]]; a.update(componentType=ct, normalized=True, byteOffset=0); a.pop('min', None); a.pop('max', None); nv['byteStride'] = stride
        else: assert not any(x in quant for x in owner.get(i, [])), 'shared view'
        while len(out) % 4: out.append(0)
        nv.update(buffer=0, byteOffset=len(out), byteLength=len(d)); new.append(nv); out += d
    while len(out) % 4: out.append(0)
    j['bufferViews'] = new; j['buffers'] = [{'byteLength': len(out)}]
    for k in ('extensionsUsed', 'extensionsRequired'): j[k] = sorted(set(j.get(k, [])) | {'KHR_mesh_quantization'})
    js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    return struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(out)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out)

def hdr(src, k):
    """Radiance RGBE, averaged k by k in linear light (k = 4: 1024x512 to 256x128)."""
    b = open(src, 'rb').read(); i = b.index(b'\n\n') + 2; e = b.index(b'\n', i); d = b[i:e].split(); h, w = int(d[1]), int(d[3]); p = e + 1; img = np.zeros((h, w, 4), np.uint8)
    for y in range(h):
        assert b[p] == 2 and b[p + 1] == 2; p += 4
        for c in range(4):
            x = 0
            while x < w:
                n = b[p]; p += 1
                if n > 128: img[y, x:x + n - 128, c] = b[p]; p += 1; x += n - 128
                else: img[y, x:x + n, c] = np.frombuffer(b, np.uint8, n, p); p += n; x += n
    f = img[..., :3].astype(np.float64) * np.exp2(img[..., 3:].astype(np.float64) - 136); f = f.reshape(h // k, k, w // k, k, 3).mean((1, 3)); m = f.max(2); ex = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-38))) + 1, -128)
    o = np.zeros((h // k, w // k, 4), np.uint8); o[..., :3] = np.clip(f * np.exp2(8 - ex)[..., None], 0, 255); o[..., 3] = np.clip(ex + 128, 0, 255)
    head = f'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {h // k} +X {w // k}\n'.encode(); rows = b''
    for y in range(h // k):   # same scanline format, literal runs only
        rows += bytes([2, 2, (w // k) >> 8, (w // k) & 255])
        for c in range(4): r = o[y, :, c].tobytes(); rows += b''.join(bytes([len(r[x:x + 128])]) + r[x:x + 128] for x in range(0, len(r), 128))
    return head + rows

tot = was = 0
def note(path, n):
    global tot, was; o = os.path.getsize(os.path.join(ROOT, path)); tot += n; was += o; print(f'{path:40s} {o // 1024:5d}k -> {n // 1024}k')
for f in HALF: note(f, save(f, webp(half(Image.open(os.path.join(ROOT, f))), 80)))
for f in PEOPLE: p = f'models/people/{f}.glb'; note(p, save(p, glb(os.path.join(ROOT, p))))
note('env/qwantani_patio_1k.hdr', save('env/qwantani_patio_1k.hdr', hdr(os.path.join(ROOT, 'env/qwantani_patio_1k.hdr'), 4)))
print(f'{was // 1024}k -> {tot // 1024}k')
