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
| `public/models/props/plastic_monobloc_chair_01/` | the table's chairs | Poly Haven, plastic_monobloc_chair_01 | CC0 |
| `public/models/props/wine_bordeaux.glb` | the wine bottle (one bottle cut out with `tools/blender/prop_part.py`, glass tinted green) | Poly Haven, wine_bottles_01 | CC0 |
| scanned PBR textures used by the materials | ground, wood, brick and the like | Poly Haven | CC0 |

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
| public/env/qwantani_patio_1k.hdr | Poly Haven, "Qwantani Patio" (polyhaven.com/a/qwantani_patio), 1k HDR | CC0 |

The yard's fill light and reflections come from this photographed sky, turned so its sun sits where the game's sun is. `?sinhdri=1` falls back to the old generated sky. The butcher shop keeps its own light probe built from the room, since a photo of another interior would show the wrong walls in the glass.
