# Third-party assets

Everything else in the game is made in this repo (code, shaders, Blender scripts in `tools/blender`).

| File | What | Source | Licence |
|---|---|---|---|
| `public/models/people/viejo.glb` | El viejo (checked shirt repainted, felt boina modelled here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Adults/Male_Adult_08` (body), `Professions/Business_Male_07` (head) | MIT |
| `public/models/people/vieja.glb` | La vieja (blouse recoloured, striped apron modelled here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Professions/Medical_Female_01` (body), `Professions/Business_Female_03` (head) | MIT |
| `public/models/people/ruben.glb` | El tío Rubén (shirt and crest of a club that does not exist, painted here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Professions/Sports_Male_02` (body), `Professions/Medical_Male_03` (head) | MIT |
| `public/models/people/abuela.glb` | La abuela (head sculpted and painted to 84, bun and glasses modelled here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Professions/Medical_Female_01` (body), `Adults/Female_Adult_02` (head), skin detail from `Adults/Male_Adult_03` | MIT |
| `public/models/people/tincho.glb` | El Tincho (T-shirt recoloured, hair and beard planted here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Adults/Male_Adult_16` (body), `Professions/Medical_Male_01` (head) | MIT |
| `public/models/mano/mano.glb`, `mano_color.jpg`, `mano_normal.png` | The cook's right hand: four grips posed on its own finger bones, cut at the wrist, texture cropped to the hand (`tools/blender/mano.py`, `mano_tex.py`, grip fitted by `agarre.py`) | Microsoft Rocketbox, under `Assets/Avatars/`: `Adults/Male_Adult_14` (body and its `m012_body` textures) | MIT |
| `public/models/mano3/mano.glb` | The cook's right hand and forearm: photographic skin with nails and veins, hair strands added and bound to its bones (`tools/blender/mano3.py`) | LibHand by Marin Saric, https://github.com/libhand/libhand | CC BY 3.0 |
| `public/models/perro/pancho.glb` | Pancho, the shiba: its own sit, stand and shake clips; run and walk retargeted from the Khronos Fox, rear-up keyed here (`tools/blender/perro.py`, `tools/perro_merge.mjs`) | "Animated Dog, Shiba Inu" by quander, https://sketchfab.com/3d-models/9abfce885a834399b2c3ccaed51cd474 ; motion from the glTF Sample Models Fox (PixelMannen model, tomkranis rig and animation) | CC BY 4.0 |
| `public/models/people/caro.glb` | La Caro (hair and clothes recoloured) | Microsoft Rocketbox, under `Assets/Avatars/`: `Adults/Female_Adult_08` | MIT |
| `public/models/people/primo.glb` | El primo (reproportioned, striped T-shirt painted here, hair planted) | Microsoft Rocketbox, under `Assets/Avatars/`: `Children/Male_Child_02` (body), `Children/Male_Child_01` (head) | MIT |
| `public/models/people/cacho.glb` | Don Cacho (white shirt and apron repainted, cap modelled here) | Microsoft Rocketbox, under `Assets/Avatars/`: `Professions/Medical_Male_05` (body), `Adults/Male_Adult_05` (head) | MIT |
| `public/models/people/clips.bin` | captured motion: people sitting at a table, standing, talking with their hands, clapping, holding a glass (21 stretches of 20 clips, packed by `tools/blender/clips.py`) | Microsoft Rocketbox, `Assets/Animations/all_animations_max_motextr_static` | MIT |
| `public/models/props/plastic_monobloc_chair_01/` | the table's chairs | Poly Haven, plastic_monobloc_chair_01 | CC0 |
| scanned PBR textures used by the materials | ground, wood, brick and the like | Poly Haven | CC0 |
| `public/models/carne/fibra.jpg`, `fibra_n.jpg` | raw lean with its grain: detail on the vacío and matambre faces, the hanging flank and rib racks | "Meat - Object Capture" by mtaesiri, https://sketchfab.com/3d-models/55a5a5afa9ce4a13acb14f52638f8fab | CC BY 4.0 |
| `public/models/carne/membrana.jpg`, `membrana_n.jpg` | silver skin over grained muscle: where the cuts show membrane | same scan (mtaesiri) | CC BY 4.0 |
| `public/models/carne/grasa.jpg`, `grasa_n.jpg` | raw fat with streaks of lean: the fat caps, the hanging pieces' fat | same scan (mtaesiri) | CC BY 4.0 |
| `public/models/carne/marmol.jpg`, `marmol_n.jpg` | marbled lean cut across the grain: tira faces, the raw inside of a cut | "Cote de boeuf" by alban, https://sketchfab.com/3d-models/8e2a4923a1064dd5abf1fd93e4878910 | CC BY 4.0 |
| `public/models/carne/costra.jpg`, `costra_n.jpg` | grilled crust: colour and relief of the browned faces | "Cooked prime rib" by alban, https://sketchfab.com/3d-models/d072bd200267477eba8367ee3a62e686 | CC BY 4.0 |
| `public/models/carne/rodaja.jpg`, `rodaja_n.jpg` | inside of a sliced, cooked steak: grain of the cut face and slices | "Florence Steak" by Alejandro Soriano, https://sketchfab.com/3d-models/ba324110e80b4ada8da103497040a9b0 | CC BY 4.0 |
| `public/models/vitrina_vacio*`, `vitrina_matambre*`, `vitrina_colgado*` (`.bin` + colour, normal, occlusion maps) | the vacío and matambre lying in the display case and the whole flank on the rail: the scan itself, cropped, flattened, decimated and rebaked by `tools/blender/scan_cut.py` | "Meat - Object Capture" by mtaesiri, https://sketchfab.com/3d-models/55a5a5afa9ce4a13acb14f52638f8fab | CC BY 4.0 |
| `public/models/vitrina_tira_a*` | the tira de asado in the display case (modelled in `tools/blender/vitrina.py`; its lean and fat coloured from the `marmol` and `grasa` patches above) | "Cote de boeuf" by alban and "Meat - Object Capture" by mtaesiri (links above) | CC BY 4.0 |

Meat scans (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/): photo-scans published on Sketchfab, reached through Objaverse. They are not shipped as models: patches of their colour maps were rendered top-down, de-lit and made seamless by `tools/blender/scan_ortho.py` and `tools/carne_texturas.py`, and the meat shader multiplies its own colours by them (`src/render/meatscans.ts`). The game has no credits screen, so this file is where the authors are credited.

Rocketbox: https://github.com/microsoft/Microsoft-Rocketbox. Built from its FBX files and textures with `tools/blender/gente.py` and one recipe per person in `tools/blender/gente/`.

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

## Firewood and charcoal

Made by `tools/fuego_texturas.py` (run it with a folder holding the Poly Haven 1k jpgs named there).

| File | What | Source | Licence |
|---|---|---|---|
| `public/models/fuego/lenas.webp`, `lenas_n.webp` | the six split logs' sides: bark and split wood | Poly Haven, pine_bark (https://polyhaven.com/a/pine_bark) and rough_wood (https://polyhaven.com/a/rough_wood), recoloured | CC0 |
| same files, end pictures | growth rings and checks on the sawn ends | made here from noise | (ours) |
| `public/models/fuego/carbon.webp`, `carbon_n.webp` | alligatored char on burning logs and coals | made here from noise | (ours) |

Until 29 Dec these maps came from photo-scans whose source was never written down, so they were replaced. The six log cross-sections in `src/render/logscans.ts` (the `SCANS` table of radii) were measured from those same scans.

## Environment light

| File | Source | Licence |
|---|---|---|
| public/env/qwantani_patio_1k.hdr | Poly Haven, "Qwantani Patio" (polyhaven.com/a/qwantani_patio), 1k HDR | CC0 |

The yard's fill light and reflections come from this photographed sky, turned so its sun sits where the game's sun is. `?sinhdri=1` falls back to the old generated sky. The butcher shop keeps its own light probe built from the room, since a photo of another interior would show the wrong walls in the glass.

## The family table

Cut out of the scans, reduced and rebaked by `tools/blender/mesa_food.py` and `tools/blender/mesa_sifon.py`; placed by `src/render/tableprops.ts`. Everything else on the table (china, cutlery, glasses, the "Zaguán" bottle and its label, siphon glass and net, sauces, salame, cheese, olives, onion, tomato wedges, napkins, boards) is made in code.

| File | What | Source | Licence |
|---|---|---|---|
| `public/models/props/pan.glb` (crust) | three loaves and the cut one | "Bread object capture" by alban, https://sketchfab.com/3d-models/1e439d130092410a9abb5c9822b39881 | CC BY 4.0 |
| `public/models/props/pan.glb` (crumb) | the open faces of the cut bread | "Sliced Bread" by Smallpoly, https://sketchfab.com/3d-models/5e8f3d6175d24aab97266f0cad5f1b7f | CC BY 4.0 |
| `public/models/props/ensalada.glb` | the salad (lifted off its plate) | "salad" by vijeth, https://sketchfab.com/3d-models/5ba444a224244edcae89d58b11161b4d | CC BY 4.0 |
| `public/models/props/jamon.glb` | cured ham on the picada board | "Prosciutto and cheese board" by alban, https://sketchfab.com/3d-models/5350e6ec2afa48ca864cc216fa4af76e | CC BY 4.0 |
| `public/models/props/sifon.glb` | head, ring and lever of the soda siphon (net and glass redrawn in code after it) | "Sifón de soda retro", https://sketchfab.com/3d-models/c8046cebe42049868e82a4c7cd40c12b, by Remedio Chino | CC BY 4.0 |
| `public/models/props/cucharita.glb` | the sauce spoons | "Golden tablespoon, dessert spoon and teaspoon" by Leon_dp, https://sketchfab.com/3d-models/5047ccda4b1246768087975057209630 | CC BY 4.0 |
## Butcher shop

In `public/models/props/tienda/`, prepared with `tools/blender/shop_props.py` (decimated, normals baked from the dense scan) and `tools/prop_pack.sh`; placed by `src/shop/dress.ts`. CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ (changes: fewer triangles, smaller textures, colours corrected).

| File | What | Source | Licence |
|---|---|---|---|
| `tomate.glb` | tomatoes in the crate | "Tomato 2" by Moshe Caine, https://sketchfab.com/3d-models/201d42a9e5e54f1b836eff39a892ed88 | CC BY 4.0 |
| `lechuga.glb` | lettuces | "F020 Lettuce" by bimage, https://sketchfab.com/3d-models/0e3052b91eab49899344154d60d16bc1 | CC BY 4.0 |
| `morron_rojo.glb` | red bell peppers | "Holidays in the fridge - Mrs. Red Pepper." by svnfbgr, https://sketchfab.com/3d-models/cd80232e4ce145daa0d4c22045c22b55 | CC BY 4.0 |
| `morron_verde.glb` | green bell peppers | "Holidays in the fridge - Mr. Green Pepper" by svnfbgr, https://sketchfab.com/3d-models/8e689f15a8be4af1806c8165c6f0940b | CC BY 4.0 |
| `ajo.glb` | heads of the garlic string | "Garlic (Game Ready / 2K PBR)" by Meerschaum Digital, https://sketchfab.com/3d-models/65c61cd8b9be4d7eb66c201833cb7765 | CC BY 4.0 |
| `pan.glb` | bread in the basket | "Baguette" by Terrie Simmons-Ehrhardt, https://sketchfab.com/3d-models/ba8e9641ce0b433bbcb0416e035a9079 | CC BY 4.0 |
| `lena.glb` | five split logs: the three kinds of firewood bundle | "Dry Firewood" by DigitalSouls, https://sketchfab.com/3d-models/01edee22484048ff94c64e404e20771b | CC BY 4.0 |
| `cajon.glb` | vegetable crates | "Low-Poly Fruit Box Assets" by Bowen154, https://sketchfab.com/3d-models/9c66e47273b14057a1c6a646336cffda | CC BY 4.0 |
| `perejil.glb` | parsley (the coriander of the scene) | "Terrarium (basil, rosemary and coriander)" by edouard.angebault, https://sketchfab.com/3d-models/076330e66e024443888fc49fff47dd05 | CC BY 4.0 |
| `mate.glb` | Cacho's mate (cut off its board) | "Yerba Mate Cup" by Guillermo, https://sketchfab.com/3d-models/bdb4a5ed00384621b388491e916178a1 | CC BY 4.0 |
| `virgen.glb` | the little Virgin on the shelf | "Our Lady of Grace statue Virgin Mary SCAN" by Austin Beaulier, https://sketchfab.com/3d-models/a1e63357f3fa4a8d9a310db3ae35c2fb | CC BY 4.0 |
| `radio.glb` | radio | "Vintage radio" by Loïc, https://sketchfab.com/3d-models/e2b64f5031fa45e8be661a89baeae3f0 | CC BY 4.0 |
| `cuchilla.glb` | cleaver on the magnetic bar | "Butcher Knife" by beyondmatter, https://sketchfab.com/3d-models/a8677d9c7a5b43fe966ac48d2798dad2 | CC BY 4.0 |
| `cuchillos.glb` | three knives on the bar | "Knife collection" by Helindu, https://sketchfab.com/3d-models/7f6df3818e5544c982e8cbbbbcb6305c | CC BY 4.0 |
| `bolsa.glb` | shape of the charcoal sacks (its print is not used; the label is ours) | "Coal Bag" by SyntaX, https://sketchfab.com/3d-models/d2e8ff98ee0b4c4cb9497152767d17df | CC BY 4.0 |
| `cebolla.glb` | onions | Poly Haven, yellow_onion (https://polyhaven.com/a/yellow_onion) | CC0 |
| `limon.glb` | lemons | Poly Haven, lemon (https://polyhaven.com/a/lemon) | CC0 |
| `canasta.glb` | bread basket | Poly Haven, wicker_basket_01 (https://polyhaven.com/a/wicker_basket_01) | CC0 |
| `registradora.glb` | cash register | Poly Haven, CashRegister_01 (https://polyhaven.com/a/CashRegister_01) | CC0 |
| `escoba.glb` | broom | Poly Haven, plastic_broom (https://polyhaven.com/a/plastic_broom) | CC0 |
| `reloj.glb` | wall clock | Poly Haven, wall_clock (https://polyhaven.com/a/wall_clock) | CC0 |
| `termo.glb` | thermos | Poly Haven, plastic_thermos (https://polyhaven.com/a/plastic_thermos) | CC0 |

## Small copies for phones

`public/celu/` holds reduced copies (smaller textures, packed meshes) of files listed above: same sources, same licences. Made by `tools/celu_livianos.py`; run it again after changing an original.
