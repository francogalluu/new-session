# Crops the Rocketbox body texture to the hand's window (written by mano.py), at 512 px wide.  python3 tools/blender/mano_tex.py
import json, os
from PIL import Image
D = os.path.join(os.path.dirname(__file__), '../../public/models/mano'); w = json.load(open(os.path.join(D, 'mano_uv.json')))['window']; src = os.path.dirname(json.load(open(os.path.join(D, 'mano_uv.json')))['source'])
for n, out in (('color', 'mano_color.jpg'), ('normal', 'mano_normal.png')):
  im = Image.open(f'{src}/m012_body_{n}.tga').convert('RGB'); W, H = im.size
  c = im.crop((int(w[0] * W), int((1 - w[3]) * H), int(w[2] * W + 0.999), int((1 - w[1]) * H + 0.999))); c = c.resize((512, round(512 * c.size[1] / c.size[0])), Image.LANCZOS)
  c.save(os.path.join(D, out), **({'quality': 90} if out.endswith('jpg') else {'optimize': True}))
