# Graphics and animation research: El Asador

Researched 24 Dec 2026 for three.js 0.188 (WebGPURenderer, TSL). Techniques and open code only; no asset is proposed for shipping.

**Marks.** [V] = I read the source (code, paper, docs or data table), or computed the number myself. [S] = seen only in a search-result summary. [I] = my inference or a starting value to tune.
Nothing here has been run in the game. GPU costs are all [I] unless marked, in relative terms; measure them.

**State of our code.** Other agents were editing `src/` while I worked. At 23:20 UTC the tree already had: SSGI on `alta` (`post.ts`), a PMREM shot from the real yard (`view.ts surroundings()`), a crumbled mortar bed, new `clay`/`stone` recipes, bark billets, and a hand + forearm + sleeve (`hands.ts`). Those are not proposed again, only tuned. Screenshots I judged from are older than those edits.

## 1. What made it look hand-made (diagnosis)

1. **Fire is peach, opaque and hard-edged.** AgX turns our flame colours to salmon at any brightness (table 2.1) and alpha up to 0.78 makes a sheet of paper. [V]
2. **Too little fine contrast, too much coarse contrast.** Every recipe reads one 512 px tile whose fbm gain is 0.52. That gives the "watercolour" look (table 2.3). [V]
3. **Mid-grey is printed bright and the contrast is added afterwards.** 0.18 leaves the pipeline at 153/255; an S-curve then sits on top of AgX. [V]
4. **Contacts are weak.** One shadow map, constant blur, nothing under 1 cm. [V code, I effect]
5. **Things move independently.** Good springs exist, but shake, flips, tools, cloth and wind do not share forces. [V code]

## 2. Ranked graphics changes

### 2.1 Fire colour and flame body: largest gain, about one hour
Where: `src/render/post.ts` (tone mapping), `src/vfx/vfx.ts makeFlame()`, `src/render/embers.ts blackbody()`.

Our three flame colours through our exposure 1.6 + AgX + S-curve, computed with three's own matrices [V]:

| Part of flame | Linear colour | Screen now |
|---|---|---|
| Edge | 1.5, .13, .006 | 251,166,121 (salmon) |
| Middle | 3.4, .74, .032 | 255,222,180 (peach) |
| Core | 7.5, 3.9, .80 | 254,248,235 (white) |

The same 1900 K hue (1, .243, .003) times k, by operator, without our grade [V]:

| k | AgX | ACESFilmic | per channel 1-exp(-c) |
|---|---|---|---|
| 0.3 | 156,89,34 | 161,70,2 | |
| 1 | 211,146,89 | 239,158,40 | |
| 2 | 234,178,124 | 254,203,87 | 239,167,18 |
| 4 | 249,206,160 | 255,230,144 | 253,207,28 |

Do:
- Keep AgX for the scene. Tone-map the emissive effects separately and join them in display space:
  `F = 1 - exp(-fire * E)`, sRGB-encode, then `ldr = 1 - (1 - scene) * (1 - F)` (screen blend). `fxs` in `post.ts` mixes smoke and fire, so give fire its own MRT target or a second pass. [I]
- Cheap alternative with no new target: `t = smoothstep(0.6, 2.5, max(out.r - out.b, 0))`, `ldr = mix(AgX(out), ACESFilmic(out), t)`. It also repairs embers. [I]
- Make the flame additive: replace `al.mul(0.78)` by `al.mul(0.15)`; let only sooty tips (`heat < 0.2`) reach 0.25. Clean flame does not hide the bricks behind it. [I]
- Use a Planck ramp instead of hand colours. Linear sRGB, red = 1 [V, computed]:

| K | 1000 | 1200 | 1300 | 1500 | 1700 | 1900 | 2100 |
|---|---|---|---|---|---|---|---|
| G | .029 | .074 | .097 | .146 | .195 | .243 | .291 |
| B | 0 | 0 | 0 | 0 | 0 | .003 | .017 |
| Luminance vs 1300 K | .004 | .22 | 1 | 11.9 | 81 | 372 | |

- Our `blackbody()` gives (1, .455, .13) at 1273 K, much whiter than Planck's G of about .09. Lower G and B; get the hot look from intensity. Physical ratios are too steep for a display, so compress luminance with a power of about 0.35-0.5. [V numbers, I power]
- Shape: thin sheets, not a blob. Advect noise upward at 1.5-2.5 m/s, stretch it 3:1 vertically, erode with `smoothstep(0.35, 0.65, d)`, detach tongues in the top third, and stop the flame at the logs using scene depth. [I]
- three's `webgpu_volume_fire` is a useful reference: colours ffe68c / ff7305 / ff0000, ramps .35-.65 and .65-1, temperature raised to a power, buoyancy 3, cooling 1/s, dissipation .4/s, curl turbulence, 100x100x200 grid. It uses ACESFilmic. [V] Its compute grid is too heavy and WebGPU-only here; take the constants.

Cost: near zero; one extra target if fire is separated. Sources: https://github.com/mrdoob/three.js/blob/dev/examples/webgpu_volume_fire.html (MIT); `node_modules/three/src/nodes/display/ToneMappingFunctions.js` (MIT).

### 2.2 Exposure and grade: minutes, affects every pixel
Where: `post.ts build()`, last ten lines.
- S-curve mix `0.36` -> `0.12`. Exposure `1.6` -> about `1.2`. Then re-balance the sun (`7.6` in `view.ts`) by eye. [I, from V mid-grey 153]
- Vignette end value `0.58` -> `0.82`. At 0.58 it reads as a filter. [I]
- Bloom: feed it only emissive energy or raise threshold from `1.1` to about `2.5`, strength `0.10`; sunlit plaster and the white tray must not glow. [I]
- Slow eye adaptation: average log luminance, target = `0.18 / L^0.6`, clamp to +/-0.6 EV, time constant 0.8 s brightening and 0.3 s darkening. A simple per-station exposure is 90% as good and safer. [I]
- Keep: light grain (current level), shallow depth of field on close-ups, slight warm/cool split.
- Avoid: chromatic aberration, lens dirt, lens flares, heavy vignette, motion blur on tools. They look like cheap filters. [I]

### 2.3 Noise spectrum: the reason brick and cement look painted
Where: `src/render/noise.ts` tile, recipes in `src/render/materials.ts`.

I measured luminance contrast (standard deviation of ln Y) in octave bands on CC0 photo-scans, and on our current recipes ported to numpy. Feature size doubles in each column. The scans were only measured. [V]

| Band, blur radius in mm | about 1 | 2 | 4 | 8 | 16 | 32 |
|---|---|---|---|---|---|---|
| red_brick_03 (1 mm/px, with joints) | .12 | .14 | .15 | .18 | .17 | .13 |
| medieval_red_brick (2 mm/px, with joints) | .04 | .05 | .07 | .10 | .13 | .12 |
| **our clay** (0.5 mm/px, no joints) | .025 | .027 | .035 | .046 | .045 | .043 |
| scuffed_cement (1.6 mm/px) | .02 | .024 | .024 | .024 | .023 | .021 |
| **our stone** (0.8 mm/px) | .007 | .013 | .017 | .023 | .033 | .044 |

- Clay needs about **2-4x more contrast between 1 and 8 mm**. The wide bands of the scans include joints, so do not match those inside one brick.
- Cement is the opposite: **3x too little at 1 mm and 2x too much at 30 mm**. Real cement is flat across bands. That coarse excess is the marbling.
- Real overall contrast (sd ln Y): worn cement .09-.10, ours .15; brick wall .40-.67, ours .19 within a brick.
- fbm gain `g` gives a power spectrum near f^(-2 + 2 log2 g). Gain .5 means f^-4; photographs sit near f^-2 (scan slopes: -1.2 to -2.2). [V slopes, I derivation]

Do:
- Add a **second 1024 px tile**: R = fbm with gain **0.85** (7 octaves), G = white noise blurred by half a texel, B = a different-seed Worley at 48 cells, A = a different-seed ridged fbm. Use it for albedo and roughness. Keep the gain .52 tile for relief and large shapes.
- `stone`: narrow the `cloud` colour range from (.245-.355) to (.28-.33); multiply sand tone by `mix(0.80, 1.20, hiGain)`.
- `clay`: widen `mix(0.70, 1.26, ...)` to `mix(0.50, 1.50, ...)` driven by the high-gain channel; keep pits rarer.
- `micro()` samples at 13 tiles/m and the tile starts at 4 cycles, so its largest feature is 19 mm. Use about 60 tiles/m for true sand grain. [V arithmetic]
- Link roughness to albedo: darker = smoother where oiled, rougher where sooted. (Scans show -0.75 to -0.98 correlation, but their roughness maps may be derived from the colour maps, so do not copy the value.)

Cost: load time only; one extra texture where `micro()` uses it.
Source: https://polyhaven.com (CC0) via its public API; scan names above.

### 2.4 Break repetition with hex tiling
Where: new helper in `materials.ts`; use for `stone` (counter), `grass`, `plaster`, `wood` ground surfaces. Bricks already use a random offset per instance.
- Skew `[[1,-.57735],[0,1.15470]]`, `st = uv * 3.4641`; fetch three times with a hashed offset per hexagon; weights `w^7`, then normalise. [V]
- Multiply weights by luminance (mix .6), and sharpen colour with contrast r = .65-.75, normals r = .5. Rotate normal derivatives by the same angle if you rotate UVs. [V]
- Do not rotate `wood`; it has grain. Offsets only.

Cost: 3 fetches instead of 1 per map. Use on `media`/`alta`.
Sources: Mikkelsen, "Practical Real-Time Hex-Tiling", JCGT 2022, https://jcgt.org/published/0011/03/05/ ; code https://github.com/mmikk/hextile-demo (MIT).

### 2.5 Contact shadows and a real sun penumbra
Where: `post.ts` (new node), `view.ts` sun.
- `three/addons/tsl/display/SSSNode.js` traces short screen-space shadows toward one directional light. Inputs: prepass depth, camera, sun. Start with `maxDistance 0.06`, `thickness 0.008`, `quality 0.5`, `useTemporalFiltering true`, half resolution. The official example uses 0.2 / 0.01 / 0.5. [V API and example, I our values]
- Connect it with TSL `builtinShadowContext(shadow, sun, node)`, as `webgpu_postprocessing_sss` does. Pass the present SSGI/AO context as `node`, so both apply. This fixes meat on bars, tongs on board, bricks on joints.
- Sun penumbra: width = blocker distance x **0.0093** (sun is 0.53 degrees wide); use 0.015 for haze. Chain or grill 1 m above the board gives 9-15 mm blur; a sausage on a bar gives none. That contrast is what looks real. [V method, I haze value]
- three's `PCFShadowFilter` uses 5 taps with constant radius and has no PCSS. Write a `sun.shadow.filterNode`: 8 blocker taps, then 12 filter taps on a rotated disk; return lit if there are no blockers. [V]
- That should also remove the dither visible on the left bricks, because radius becomes small near contacts. If it stays, reduce noise radius before adding samples. [I]

Cost: SSS low at half resolution; PCSS about 4x current shadow taps. Give `baja` neither. Sources: https://threejs.org/examples/webgpu_postprocessing_sss (MIT); NVIDIA PCSS note https://developer.download.nvidia.com/shaderlibrary/docs/shadow_PCSS.pdf (text; use the maths).

### 2.6 Bounced light: bake probes, tune SSGI
Where: `view.ts` after `surroundings()`; `materials.ts` `skyVis` term; `post.ts` SSGI values.
- SSGI only sees what is on screen, and `media`/`baja` have none. `three/addons/lighting/LightProbeGrid.js` works with the WebGL2 fallback because it bakes by rasterising. [V]
- Start: `new LightProbeGrid(4, 2.2, 3, 12, 8, 10)`, centred on the counter; `bake(renderer, scene, { cubemapSize: 8, near: 0.02, far: 20, bounces: 1 })`. Bake with embers and flames hidden. The API can bake in slices during loading. [V API, I values]
- Then reduce the environment's **diffuse** share and remove `skyVis` darkening from materials inside the box, or light is counted twice. Keep the PMREM for reflections.
- 960 probes x 6 faces is 5,760 tiny renders per bounce. Spread them over the loading screen. [V arithmetic]
- SSGI: ours uses 2 slices / 8 steps, `giIntensity 5`, radius 12, thickness .25. In metres, thickness .25 makes tongs shade like walls. Try `thickness 0.06`, `radius 2-4`, `giIntensity 3` once probes exist. [I]
- Skip `LightMapper`, `RayTracedRadiosity` and `vxgi`: WebGPU only, or they ignore instancing. [V]

Cost: runtime is one 3D atlas read 7 times per pixel; low.
Source: https://threejs.org/examples/webgpu_lightprobes (MIT).

### 2.7 Meat, fat, crust
Where: `src/render/looks.ts` (colours), `src/render/meat.ts` (shading).

Measured colours, converted from CIELAB to linear sRGB. The second column removes 4% surface reflection, since these instruments probably include it. [V tables, I subtraction]

| Surface | Linear sRGB | Minus 4% | Source |
|---|---|---|---|
| Beef grilled at 150 C | .115,.072,.055 | .075,.032,.015 | PMC8495346, CC BY |
| Beef grilled at 230 C | .091,.059,.050 | .051,.019,.010 | PMC8495346 |
| Seared crust | .093,.067,.057 | .053,.027,.017 | PMC6957442, CC BY-NC |
| Inside, after searing | .316,.159,.118 | .276,.119,.078 | PMC6957442 |
| Inside, grilled 150 C | .331,.171,.115 | .291,.131,.075 | PMC8495346 |
| Beef fat | .650,.418,.290 | .610,.378,.260 | PMC11165636, CC BY |
| Fresh chorizo (deer) | .203,.109,.065 | .163,.069,.025 | PMC9956160 |

- Our dark crust, raw beef and fat are in range. The **cut faces are too bright and red** for a punto and cocido: ours (.45,.08,.056) and (.41,.125,.082) are a* 39 and 27; measured medium-plus is a* 13-15. Use about (.36,.10,.07) for a punto, (.29,.12,.078) for cocido. [V measured, I a punto]
- Chorizo raw (.47,.13,.07) is 2-3x too bright. Try (.22,.075,.032) plus white fat dots. Early crust (`b1M`, `b1F`) is too orange; pull 40% toward (.115,.072,.055).
- No measured data found for provolone or morcilla. For cheese use milk-like scattering (red travels farthest: 1.84 / 1.04 / .35) and tune by eye.
- **Bleeding per channel**: replace the grey wrap by `d = (N.L + w)/(1 + w)^2` with w = (.30, .10, .06) for raw meat, (.35,.28,.18) for fat, (.45,.38,.22) for melted cheese, near 0 for crust. The red edge on shadow lines is the cue that says "flesh". [I values; idea V in the sources]
- Better version: Hill-fitted spherical-gaussian light per channel, with sharpness = 1/scatter and curvature from the baked normals. [V]
- **Two gloss layers**: body roughness .45-.6, IOR about 1.35-1.4; oil coat IOR 1.47, roughness .08-.18, masked in droplets and pools, not uniform. Real grease is patchy: threshold high-gain noise times height so it sits in the low areas. [V IORs, I rest]
- **Thin edges glow**: `pow(saturate(dot(V, -(L + N * .1))), 2) * scale * thickness`, as in three's `MeshSSSNodeMaterial`. Use it on fat rims, casings and cheese strings. [V]
- **Side faces need fibres**: noise stretched 12:1 along the grain, plus 2-4 mm bundles in normal and tone; the sides are plain now.

Cost: wrap is free; SG about 30 instructions; coat already paid.
Sources: https://therealmjp.github.io/posts/sss-sg/ (no licence stated: use the maths); https://github.com/TheRealMJP/BakingLab (MIT, spherical-gaussian code); https://physicallybased.info (CC0 data).

### 2.8 Brick, mortar, soot
Where: `materials.ts brick()`, `scene.ts parrilla()`, `geo.ts brickGeometry()`.
- Reference albedo (linear): brick (.262,.095,.061) roughness .9 from physicallybased; (.296,.205,.178) from Filament. New concrete .51; charcoal .02. Our means are in range, so stop changing hue and work on detail. [V]
- Photographs of walls are read through **joints**: recess 3-8 mm with varied depth, sandy 0.5-2 mm grain, smears onto 10-20% of brick edges, a dark line of dirt under each brick. The recess and lumps exist; the material is still smooth cement. Give mortar its own recipe with sand from 2.3. [I]
- Replace marbling inside a brick by differences **between** bricks (tint range is good), a darker core/kiln mark on 1 in 6, and drag lines along the length.
- Soot: a gradient with torn vertical edges, roughness 1, specular halved, normals 50% flatter (soot fills pores). Burnt-clean pale patch directly behind the hottest embers. [I]

### 2.9 Grass and leaves
Where: `scene.ts garden()`; `materials.ts grass`.
- Ground grass is too dark. Ours .026-.105 red, .04-.125 green. Filament vegetation is (.198,.223,.076). Try base (.05,.065,.02), tips (.16,.19,.06), 10-15% dry blades (.30,.24,.10). [V reference, I values]
- Copy from GodotGrass / GDC talks [V README]: bend normals across the blade so it looks round; darken the base (height AO 0.35 -> 1); colour from base to tip; widen blades seen edge-on in view space; cluster with cellular noise (shared angle, height and bend per clump); scroll one noise field for wind.
- Back light: add `tip * sun * pow(saturate(dot(V, -L)), 4) * 0.6`. Low sun makes this the main reason lawns look alive. [I]
- Density: About 135,000 blades at full quality now, 55% in the near strip. Push the near share to 75% and beyond that use the ground texture with matching mean colour. Tint ground and blades from the same noise, so the border disappears. [I]
- Reference scale for desktop: 200-500 K blades with 5 segments; mobile 50-100 K. [V README, not tested]

Cost: neutral if density is only redistributed. Sources: https://github.com/2Retr0/GodotGrass (code MIT; bundled assets differ); https://github.com/CK42BB/procedural-grass-threejs (MIT).

### 2.10 Wood, embers, smoke
- three ships `materials/WoodNodeMaterial.js` with oak, walnut, teak, pine and more: rings, radial warp, cells, as solid 3D functions. Bake the board from it once: end grain and side grain then agree. One path uses WGSL-only code, so bake on WebGPU or port that function. [V] https://threejs.org/examples/webgpu_tsl_wood (MIT)
- Worn table scan: mean (.088,.029,.008), sd ln Y .29, flat bands .05-.07. Our board (.36,.175,.075 to .155,.06,.025) is lighter; fine for quebracho, but its tone bands should be this even. [V scan]
- Embers: more black. Ash-grey skin (.35-.45) over most faces, glow only in cracks and undersides, albedo .02-.03. Pulse areas slowly: `0.85 + 0.15 * noise(p * 3, t * 0.25)`, plus quick response to the fan. [I]
- Smoke already looks good. Light it from below with ember colour in the first 25 cm, then sun with forward scatter. [I]

### 2.11 Later, only if the budget allows
- `TAAUNode`, `RecurrentDenoiseNode`, `SSRNode` and `GodraysNode` exist in our three version. [V] SSR on the oiled board and knife has the best visual return; god rays only through smoke.

## 3. Mechanics worth borrowing from cooking games

- **Just Grill the Steak**: meat sticks if you turn it too early, thickness changes timing, too many flips are punished, and the wobble of the meat is part of the fun. [S] https://store.steampowered.com/app/3303530/
  - For us: sticking force from the crust state. Early: tongs lift 1-2 cm, the piece peels with a tear sound and loses a little crust. At the right time it releases cleanly. This teaches without text.
- **Cooking Simulator**: reviews complain about fiddly mouse handling and unpredictable physics. [S] Keep our assisted tools; never let a piece fall because of physics.
- **CyberCook** (Arm write-up): the money went to GGX + oil coat + skin-like scattering + depth of field on food. [V] https://developer.arm.com/community/arm-community-blogs/b/mobile-graphics-and-gaming-blog/posts/cybercook---rendering-realistic-food-on-mobile-gpus
- Rewards that suit this game [I]: the sizzle pitch as a heat gauge, finger-press test with visible spring-back, resting juices on the board, neighbours reacting to smell and smoke.

## 4. Animations

### 4.1 What feels heavy, in formulas

**Second-order follower** (frequency f, damping z, response r): [V formula]
`k1 = z/(PI f)`, `k2 = 1/(2 PI f)^2`, `k3 = r z/(2 PI f)`; `y += v*dt`; `v += dt*(x + k3*xd - y - k1*v)/k2`.
r < 0 anticipates, 0 eases in, 1 follows at once, above 1 overshoots. Stability: `k2 = max(k2, dt*dt/2 + dt*k1/2, dt*k1)`.
Our `Spring(k, z)` is the r = 0 case, with `f = sqrt(k)/(2 PI)`: k 120 = 1.7 Hz, k 60 = 1.2 Hz, k 620 = 4 Hz. Add an optional `r` to `Spring.to()` in `piece.ts`.

Starting values [I]:

| Thing | f Hz | z | r | Reason |
|---|---|---|---|---|
| Tongs position | 4.0 | .85 | .3 | Light, precise |
| Tongs carrying a vacio | 2.2 | .65 | 0 | Weight arrives late |
| Knife | 5.0 | 1.0 | .5 | No wobble near a blade |
| Shovel, empty / loaded | 2.4 / 1.6 | .8 / .7 | 0 | Long lever |
| Fan (abanico) | 3.0 | .55 | 0 | Paper overshoots |
| Tool rotation | 0.8 x position f | .6 | 0 | Tip trails the hand |
| Camera kick | 2.6 | .35 | 0 | Close to the present one |

Scale with load: `f = f0 / sqrt(1 + mass / toolMass)`, with toolMass .35 kg for tongs. One line gives different weight to a chorizo and a rack of ribs.

**Exact damper** for every follow: `x += (g - x) * (1 - exp(-0.6931 * dt / halflife))`. [V]
Replace each `Math.min(1, dt * k)` in `game.ts` (`jaw`, dt*14) and `rig.ts` (4, 3, 7, 5) by `1 - Math.exp(-dt * k)`. They now behave differently at 30 and 120 fps.
Source: https://theorangeduck.com/page/spring-roll-call ; code https://github.com/orangeduck/Spring-It-On (MIT).

**Timing of an action** [I]: anticipate 80-120 ms, move 120-250 ms, overshoot 4-10%, settle 200-350 ms. Heavy things have longer anticipation and less overshoot.

### 4.2 Tongs: squeeze, load, slip. `game.ts tools()`
Replace the single `jaw` value by a small state machine:
1. **Reach** 90 ms: jaws open to 1.25x piece thickness while moving in, 12 degree tilt.
2. **Close** 60 ms: jaw spring f 9 Hz, z .7. At contact play the click, `c.squash.v += 1.2`, and dent the meat locally.
3. **Load** 120 ms: hand rises 15 mm while the piece stays; tool pitch sags `atan(mass * 0.05)` rad, up to 7 degrees. Then `lift` starts. This delay is most of the feeling of weight.
4. **Hold**: tremor `noise(t * 9) * 0.4 mm * mass`; arms bow 1-2 degrees with load.
5. **Slip** when hand acceleration > 9 m/s2 or grip is off-centre by > 35%: piece turns 5-15 degrees about the jaw, a short scrape sound, player keeps it. Drop only if they repeat it.
6. **Release** 80 ms: jaws spring 20% past open, the tool rebounds 8 mm upward.
- `gap` moves only from 11 to 16 mm for all cuts. Tie it to `c.spec.thickness` or `W`, whichever side is gripped. Clack the empty jaws twice at random every 20-40 s; every cook does it.

### 4.3 Flip. `Cut` / `movePiece()` / `land()`
Existing: 90 ms dip, exponent 1.75, 0.44-0.70 s, stagger 0.42 s. Good base; add:
- **Stick and peel**: `stick = clamp(1 - crustReady)` from the simulation. For `t < 0.06 + 0.22*stick` the near edge rises while the far edge holds (`droop` target +60%), then release adds `droop.v` and a small bounce. A piece at the right point leaves the bars at once.
- **Arc**: during the turn, height = `4 h a (1 - a)` with `h = 0.5 * width + 0.03 m`, and move the pivot 25% of the width toward the gripped edge. Rotating about the centre looks like a menu card.
- **Landing**: far edge touches first; after 50-80 ms the near edge slaps down. Trigger smoke, sparks and sound per edge, not once.
- **Hold frames**: freeze only that piece and the tool for 35 ms at slap for mass > 0.6 kg. Do not stop fire, smoke or camera.
- **Squash**: keep `squash` 4 Hz for big cuts; small ones 7 Hz. Conserve volume: `sx = sz = 1/sqrt(1 - squash)`.
- **Burst**: sizzle gain jumps 9 dB and decays with a 0.7 s half-life; 60% of smoke in the first 120 ms along contact lines, moving outward at 0.3 m/s, then up; 3-8 fat drops with gravity; flare 150-400 ms later if fat hits embers.
- **Flip all**: stagger `0.42 s` -> random 0.30-0.50 s, speed up slightly, and vary arc height by 15%.

### 4.4 Soft meat. `Cut.droop/swing`, `MeatView.flex()`
- Two modes are enough: bend `y = -A s^2` and a travelling ripple `B sin(PI s - w t) e^(-t/tau)`, where s runs from grip to tip. Tip phase lags the grip by 60-120 ms.
- Raw vacio: 1.6 Hz, z .18. Raw matambre: 1.3 Hz, z .15. Ribs: 5 Hz, z .35. Chorizo string: a pendulum of its own. When cooked, multiply f by `1 + 0.8*brown` and z by `1 + brown`. Stiffening is a doneness cue the player can feel. [I]
- Drive it with acceleration in **x and z** too, not only vertical (`acc` uses `lift.v` alone).
- **Drips**: after a lift, 1-3 drops from the lowest edge at 0.2, 0.6 and 1.4 s, `v = 9.8 t`, a hiss 100 ms after impact. Board: small dark spots that stay.
- **Fat jiggle**: offset fat vertices by 0.8 mm at 7 Hz from the same acceleration.
- **Idle on the grill**: surface juice shimmer, bubbles (grow 0.3 s, pop), edges curling 2-4 mm as it cooks.

### 4.5 Hands and arms. `src/render/hands.ts`
The rigid arm now swings from a virtual shoulder. Next steps:
- **Two-bone IK**, shoulder at camera + (.24, -.42, .10), upper arm .30 m, forearm .27 m. In the plane shoulder-wrist-elbow hint [V]:
  `c2 = clamp((x^2 + y^2 - d1^2 - d2^2)/(2 d1 d2), -1, 1)`; `t2 = acos(c2)`; `s2 = sin(t2)`;
  `t1 = atan2(y(d1 + d2 c2) - x d2 s2, x(d1 + d2 c2) + y d2 s2)`. Elbow hint: down and 35 degrees outward, on a 2 Hz spring so it lags.
- **Never fully straight**: soften the last 5% of reach, `d = L - s*exp(-(x - (L - s))/s)` for `x > L - s`, s = .05 L. No elbow pop.
- **Wrist**: clamp bend to 55 degrees up/down and 25 sideways; pass 50% of roll to the forearm. The current limit (.95 rad in any direction) allows impossible sideways bends.
- **Fingers**: geometry is generated per pose and swapped by visibility, so hands snap. Use 3-4 poses as **morph targets**: build all from the same vertex set (mesh the neutral pose, assign vertices to bones, bend by curl). Blend in 120 ms, index first, little finger 40 ms later.
- Curl rule: `DIP = 2/3 * PIP`. [V, STAR report citing Rijpkema and Girard] Our poses are near .4-.55; `pinza` index .30/.72 should be about .48.
- **Grip force**: on squeeze add 4-6 degrees of curl, whiten knuckles (`tone.red` x .6), tighten the forearm 1.5%.
- **Glove or skin?** Bare skin invites comparison. A worn leather glove or a cloth wrapped round the shovel hand hides joints and is believable at a fire. Offer it as the default for the shovel; keep the bare hand for salt. [I]
- Arm must enter from the lower right edge and never show its end. Mirror a left hand for the plate, the fork and the board: one missing hand looks odd while cutting.
Sources: https://www.ryanjuckett.com/analytic-two-bone-ik-in-2d/ (code under a zlib-style licence); https://github.com/jsantell/THREE.IK (MIT, old; not needed).

### 4.6 Knife, salt, fan, shovel, press test
- **Knife** (static hover now): each stroke = 60 ms contact pause, pull 90-120 mm in 260 ms, push 70 mm in 200 ms, sinking `thickness / strokes`; 2 strokes for vacio, 5 for ribs with a stop at the bone. The slice follows after 80 ms: tips 0 -> 70 degrees on f 2 Hz, z .45. Juice line appears along the cut in 0.4 s.
- **Salt**: hand hovers at 22 cm, wrist oscillates 3.5 Hz, 8 degrees, with noise in amplitude; thumb rubs 6 mm. Emit grains in pulses on the down phase, not a constant 26/s. Finish with two finger flicks.
- **Fan**: a pure 17 rad/s sine now. Use an asymmetric beat: power stroke 40% of the period, return 60%, +/-8% period noise, blade bends `-0.25 * angular velocity`. Embers brighten 80 ms after each power stroke.
- **Shovel**: push resistance (target lags 40% inside the pile), sudden release, embers sliding off one side when tilted > 12 degrees, a 25 ms double clank on brick.
- **Press test**: index extends 150 ms, presses 4-9 mm by doneness, holds, meat returns with half-life `0.10 s` cooked, `0.45 s` raw; pull back quickly if it burns.

### 4.7 Camera. `src/gameplay/rig.ts`
- **Shake**: replace the two fixed sines. Keep `trauma` 0-1; `s = trauma^2`; rotate yaw/pitch/roll by `(0.4, 0.4, 0.8) deg * s * noise(seed, t * 16)`; `trauma -= 1.6 * dt`. Noise, not `random`, and mostly rotation. [V method: Eiserloh, GDC 2016; I amplitudes] Add a menu slider and obey reduced motion.
- **Breathing**: two unequal phases, in 40%, out 60%, with 10% drift in period: `phase += dt * 0.23 * (1 + 0.1*noise)`. Hands lag the camera by 120 ms and move 1.5x; this parallax makes them feel attached to a body.
- **Moving between stations**: look first, then walk. Start the target spring 100-140 ms before the position spring; lower the eyes 15 mm in the middle; roll at most 1 degree; focus arrives 150 ms late.
- **Steps**: tie to distance (0.65 m per step), sharp heel dip of 6 mm in 80 ms, and call the footstep sound there. `abs(sin)` alone gives a bouncing look.
- **Leaning in**: camera moves 3-5 cm toward the piece being pressed, cut or examined.

### 4.8 World motion: one wind, shared
Create one `wind(p, t)` uniform/function in `scene.ts`: base + gust front `noise(p.xz * 0.35 - dir * t * 1.2)`. Use it for grass, leaves, cloth, smoke, flame lean, hair and sound level, so a gust crosses the yard.
- **Grass**: three layers: sway 0.3 Hz / 25 mm, gust from the field / 40 mm, flutter 3-5 Hz / 3 mm at tips only. Now a single 6 mm sine. Leaves: branch 0.4 Hz, leaf flutter 2-4 Hz with own phase, flash of lighter back.
- **Chains and grill**: cranking gives acceleration to a pendulum: `th'' = -(g/L) th - 2 z w th' - a/L`; L .8 m = 0.56 Hz, z .06, amplitude at most 1.5 degrees; chain midpoints offset `sin(PI s) * 8 mm`, lagging. The two winding sides must stay in step. Add ratchet ticks of 3 mm and a click.
- **Cloth**: towel as 8x10 Verlet points, 3 constraint passes, 60 Hz, pinned on the hook; or vertex sway `amp * s^2 * (sin + noise)`. Impulse when the player passes. CPU cost negligible.
- **Smoke**: tilt with wind, split round the grill when it moves, and give a puff velocity from the tool that passed through.
- **Ash and sparks**: 3-6 flakes per minute that wander with curl noise (`three/addons/tsl/math/curlNoise.js`, MIT) and land. Sparks fade 1900 K -> 1000 K along table 2.1.

### 4.9 Background people
No figures exist now. Keep them 5 m or more away, partly behind foliage or furniture, out of focus.
- Body from 12-14 tapered capsules or a merged distance field like `hands.ts`; clothes hide joints.
- Idle = sum of slow independent noise: breathing 0.25 Hz (chest 4 mm), weight shift every 6-14 s (hips 3 cm, 1.2 s ease), head turn every 3-8 s (eyes first, head 80 ms later, chest 150 ms after), hand gesture while speaking.
- Two-bone IK for holding a glass or mate: lift 0.7 s, hold 1.2 s, lower 0.9 s.
- React: heads turn to a flare, a drop, or the verdict within 0.4-0.9 s, each with its own delay. Reactions matter more than detail. Never play the same cycle in phase.

### 4.10 Interface motion. `src/ui/hud.css`
- Enter 180-240 ms, `cubic-bezier(.2,.9,.3,1)`; exit 120 ms. Keep the 1.6 overshoot curve for rewards only; on every panel it feels like a toy.
- Doneness word change: old word drops 6 px and fades in 90 ms, new one rises in 160 ms, colour pulse once at 1.08x. Numbers count with a 150 ms half-life damper.
- Verdict: one item each 350-500 ms, plate and faces first, score last. Animate only `transform` and `opacity`.

## 5. Suggested order

1. 2.1 fire + 2.2 grade (same file, visible in every capture).
2. 2.3 second noise tile, then mortar and counter recipes.
3. 4.1 exact dampers + load-dependent springs, 4.7 shake.
4. 4.2 tongs + 4.3 flip, tested together with sound.
5. 2.5 contacts, then 2.7 meat colours and bleeding.
6. 4.5 IK and finger blending, then 4.6 knife and salt.
7. 2.6 probes, 2.9 grass with 4.8 shared wind, 4.9 people.

Capture the same five views before and after each step, at a fixed seed and time.

## 6. Repositories and licences

| Repository / page | Licence | Use |
|---|---|---|
| https://github.com/mrdoob/three.js (examples/jsm, already installed) | MIT [V] | Probes, SSS, SSGI, wood, curl noise, fire reference |
| https://github.com/mmikk/hextile-demo | MIT [V] | Hex tiling |
| https://github.com/TheRealMJP/BakingLab | MIT [V] | Spherical-gaussian maths |
| https://github.com/2Retr0/GodotGrass | MIT code [V]; assets differ | Grass shading |
| https://github.com/CK42BB/procedural-grass-threejs | MIT [V] | Grass and wind layers |
| https://github.com/orangeduck/Spring-It-On | MIT [V] | Springs and dampers |
| https://github.com/jsantell/THREE.IK | MIT [V] | Reference only |
| ryanjuckett.com two-bone IK | zlib-style [V] | IK code; keep the notice |
| https://physicallybased.info | CC0 [V] | Material values |
| https://polyhaven.com | CC0 [V] | Calibration only, never shipped |
| MJP blog, Arm blog, NVIDIA PCSS note | None or unclear | Read; do not copy code |
| Codrops hand demos, imported clips or models | Not applicable | Against our no-assets rule |

## 7. Not confirmed

- No measured colour for provolone, morcilla, or a beef cut at exactly a punto.
- Contrast of our recipes comes from a numpy port of the bake, without the runtime `micro()` grain and per-brick tint; the scans are whole walls. Treat ratios as direction, not exact targets.
- Raw albedo conversions assume sRGB/D65 without chromatic adaptation from the instruments' illuminant.
- Finger joint limits, all timings marked [I], and all GPU costs need a test in the game.
