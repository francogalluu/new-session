# Third-party assets

Everything else in the game is made in this repo (code, shaders, Blender scripts in `tools/blender`).

| File | What | Source | Licence |
|---|---|---|---|
| `public/models/people/viejo.glb` | El viejo (boina modelled here) | Microsoft Rocketbox, `Assets/Avatars/Adults/Male_Adult_03` | MIT |
| `public/models/people/vieja.glb` | La vieja (striped apron painted on) | Microsoft Rocketbox, `Adults/Female_Adult_02` | MIT |
| `public/models/people/ruben.glb` | El tío Rubén (shirt recoloured in stripes) | Microsoft Rocketbox, `Adults/Male_Adult_14` | MIT |
| `public/models/people/abuela.glb` | La abuela (hair greyed, skin aged: `tools/blender/abuela_tex.py`) | Microsoft Rocketbox, `Adults/Female_Adult_01` | MIT |
| `public/models/people/tincho.glb` | El Tincho | Microsoft Rocketbox, `Adults/Male_Adult_04` | MIT |
| `public/models/people/caro.glb` | La Caro (cardigan recoloured red) | Microsoft Rocketbox, `Adults/Female_Adult_09` | MIT |
| `public/models/people/primo.glb` | El primo | Microsoft Rocketbox, `Children/Male_Child_01` | MIT |
| `public/models/people/cacho.glb` | Don Cacho (clothes recoloured to a white work jacket; cap modelled here) | Microsoft Rocketbox, `Adults/Male_Adult_05` | MIT |
| `public/models/props/plastic_monobloc_chair_01.glb` | the table's chairs | Poly Haven, plastic_monobloc_chair_01 | CC0 |
| `public/models/props/wine_bordeaux.glb` | the wine bottle (one bottle cut out with `tools/blender/prop_part.py`, glass tinted green) | Poly Haven, wine_bottles_01 | CC0 |
| scanned PBR textures used by the materials | ground, wood, brick and the like | Poly Haven | CC0 |
| `public/models/carne/fibra.jpg`, `fibra_n.jpg` | raw lean with its grain: detail on the vacío and matambre faces, the hanging flank and rib racks | "Meat - Object Capture" by mtaesiri, https://sketchfab.com/3d-models/55a5a5afa9ce4a13acb14f52638f8fab | CC BY 4.0 |
| `public/models/carne/membrana.jpg`, `membrana_n.jpg` | silver skin over grained muscle: where the cuts show membrane | same scan (mtaesiri) | CC BY 4.0 |
| `public/models/carne/grasa.jpg`, `grasa_n.jpg` | raw fat with streaks of lean: the fat caps, the hanging pieces' fat | same scan (mtaesiri) | CC BY 4.0 |
| `public/models/carne/marmol.jpg`, `marmol_n.jpg` | marbled lean cut across the grain: tira faces, the raw inside of a cut | "Cote de boeuf" by alban, https://sketchfab.com/3d-models/8e2a4923a1064dd5abf1fd93e4878910 | CC BY 4.0 |
| `public/models/carne/costra.jpg`, `costra_n.jpg` | grilled crust: colour and relief of the browned faces | "Cooked prime rib" by alban, https://sketchfab.com/3d-models/d072bd200267477eba8367ee3a62e686 | CC BY 4.0 |
| `public/models/carne/rodaja.jpg`, `rodaja_n.jpg` | inside of a sliced, cooked steak: grain of the cut face and slices | "Florence Steak" by Alejandro Soriano, https://sketchfab.com/3d-models/ba324110e80b4ada8da103497040a9b0 | CC BY 4.0 |

Meat scans (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/): photo-scans published on Sketchfab, reached through Objaverse. They are not shipped as models: patches of their colour maps were rendered top-down, de-lit and made seamless by `tools/blender/scan_ortho.py` and `tools/carne_texturas.py`, and the meat shader multiplies its own colours by them (`src/render/meatscans.ts`). The game has no credits screen, so this file is where the authors are credited.

Rocketbox: https://github.com/microsoft/Microsoft-Rocketbox. Converted with `tools/blender/rocketbox.py` (colour 1k, normal and opacity 512).

## Microsoft Rocketbox licence

MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## Environment light

| File | Source | Licence |
|---|---|---|
| public/env/qwantani_patio_1k.webp | Poly Haven, "Qwantani Patio" (polyhaven.com/a/qwantani_patio), 1k HDR, stored as colour plus logarithm of brightness (`src/render/sky.ts`) | CC0 |

The yard's fill light and reflections come from this photographed sky, turned so its sun sits where the game's sun is. `?sinhdri=1` falls back to the old generated sky. The butcher shop keeps its own light probe built from the room, since a photo of another interior would show the wrong walls in the glass.

## Weight

Everything in `public/` goes through `python3 tools/optimizar.py` before it is committed (safe to run again; `--check` only looks). It turns textures into WebP of a sensible size and geometry into small integers, and the first run took 20.1 MB to 8.5 MB. `tests/budget.test.ts` holds the limits. The full-quality originals are not in the repo: download them again from the sources above, or take the first versions from git history (commit ea93cf6). Do not use AVIF: the page that hosts the game cannot review it, and one such file stops the game from being shared.

`public/portada.webp`, the picture behind the title while the yard is built, is a frame of the game itself: `node tools/portada.cjs` makes it again after a change to the yard, the light or the title's camera.
