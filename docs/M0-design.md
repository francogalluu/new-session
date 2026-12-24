# El Asador: M0 design

## Pillars
1. **The meat is the protagonist.** Every pixel of its look is a function of solver output. No timers.
2. **Heat is something you shape**, with a shovel and a crank, and read with eyes, ears and your hand.
3. **Sunday.** Low warm sun, backlit smoke, people who love you and cannot stop commenting.

## Architecture
```
main thread                                   worker
 gameplay (tools, state machine) --ToWorker-->  sim/ (fixed 60 Hz ticks)
 render + vfx  <------------- Snapshot --------  embers · radiosity · voxel heat · skin
 audio         <------------- Snapshot/events
 ui            <------------- gameplay state
```
- `src/shared/protocol.ts` is the only coupling between sim and the rest; `src/shared/vacio.ts` defines the cut once
  for both the solver and the mesh; `src/config/*` holds layout, tuning, fuels and cuts as typed data.
- The worker never free-runs: the main loop sends `step n` and gets one snapshot back. Live play and frame-exact
  capture therefore use the same path, and a run is reproducible from its seed plus its input log.
- Rendering interpolates poses between snapshots; tool motion is integrated on the main thread.

## Simulation (summary)
- **Bed:** individual embers (mass, temperature, ash, oxygen, moisture) coupled through neighbours. Radiosity
  εσT⁴ is binned in a 2D grid; view factors to the meat depend on grill height.
- **Meat:** 60×34×14 voxels, anisotropic explicit scheme (dt under the stability limit), per-voxel diffusivity by fat
  fraction, max-temperature memory. A thin skin layer at 2 mm resolution carries water, Maillard browning, char,
  fat and salt; bars conduct where their lips touch.
- **Time:** 1 real second = 10 simulated seconds.

## Rendering
- Three.js r188 `WebGPURenderer` (WebGL2 backend as fallback), TSL. MRT pass → GTAO → TRAA → haze → DoF → bloom →
  AgX, grain, vignette.
- **Embers as area light:** the radiosity grid is reduced to 12 emitting patches; every material evaluates their
  diffuse form factor and a rough specular lobe, so bricks, bars and meat are lit by the coals that are really there.
- Textures are baked once at load (GPU/CPU) with mips and anisotropy, not evaluated per pixel per frame.
- **Subsurface look:** low-frequency normals for diffuse, detailed normals only on the wet clear coat, plus wrap.

## Milestone 1 scope
Fire basket, ember bed, crank, one vacío (salt, place, move, flip, rest, cut and see the section), flare-ups, smoke,
haze, sparks, synthesised sound, debug states, tests, automated captures.
Not in M1: hands, characters, other cuts, butcher shop, events, career.

## Risks
| Risk | Mitigation |
|---|---|
| No GPU in the build container (SwiftShader only), so frame time cannot be measured here | GPU timestamp overlay, dynamic resolution, three presets; measured on the user's machine at the M1 gate |
| Procedural meat looks like plastic | Art critic loop on close-ups first; shared fat/fibre fields; wet coat separated from diffuse |
| WebGPU/WebGL2 divergence | Only features present in both; captures on both backends |
| TAA ghosting on smoke, sparks, flames | Transparent VFX composited after TRAA |
| Uncanny people (M3) | Seated, out of focus, posture over faces |
| Scope | Playable build after every milestone; data-driven cuts so M2 is content on a proven base |
