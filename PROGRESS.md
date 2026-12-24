# El Asador: progress

Brief: first-person 3D asado simulator in the browser (Three.js r188 WebGPU/TSL + WebGL2 fallback, TypeScript strict, Vite,
no external assets). Everything the player sees or hears is Rioplatense Spanish. Design and risks: `docs/M0-design.md`.

## Owner's priorities (24 Dec 2026)
1. Graphics must look more realistic: today they look half hand-painted.
2. The player must always understand what to do; it has to be playable and fun.
M1 was approved on 24 Dec; M2 (all cuts, fire management, butcher shop) is in progress.

## Status: M0 done, M1 approved and playable start to finish, M2 in progress
| Area | State |
|---|---|
| Simulation (`src/sim`) | Finished for M1. 44 tests pass in 10 files (about 95 s). About 0.6-0.8 ms per 60 Hz step |
| Gameplay (`src/gameplay`) | A bot with real mouse/keyboard events salts, cooks, flips, rests, cuts and serves |
| UI and dialogue (`src/ui`, `src/gameplay/dialogue`) | Integrated; 324 lines plus verdict phrases |
| QA | Independent pass done, 20 of 23 findings fixed and the main ones re-checked on the production build |
| Render, vfx, post (`src/render`, `src/vfx`) | Three independent critiques so far: about 5, 5.7 and 6.4 out of 10 (target 9). Inside-out swept geometry fixed after the third, not re-scored yet |
| Audio (`src/audio`) | Integrated, measured from spectrograms; nobody has listened to it yet |

## Known limits
- Only a software renderer here: frame time on a real GPU has never been measured. WebGPU was only seen on a small test frame.
- Seconds per frame in captures; the first drawn frame takes 50-90 s (shader compilation on CPU).
- Low, medium and high presets exist, but only medium and low have been looked at in the real game.

## Milestone 2: where it stopped (24 Dec 2026, usage limit close)
| Part | State |
|---|---|
| Contracts (`src/shared/cuts.ts`, `protocol.ts`) | Done: 7 cuts as height fields, `Piece`, `FuelLoad`, `Snapshot.meats[]`, `Snapshot.fire`, per-piece `id` in messages |
| Simulation (`src/sim`, `src/config/{cuts,fuels}.ts`) | Many pieces and the lighting of the fire are written; per-cut calibration and new tests are missing |
| Drawing (`src/render/meat.ts`, `looks.ts`, `view.ts`) | `View.meats` map and `setPieces()`; shader with bone, casing, burst, melting, knots, provoleta dish. The new cuts have NOT been looked at yet |
| Realism (`materials`, `post`, `scene`, `geo`, `lighting`) | Neutral light and grade, sharpening, chipped bricks, real grass blades, split logs, sharper fat and crust. No independent score yet |
| Shop (`src/shop`) | Logic only: stock, prices, family list, basket, Cacho's lines, own tests. No 3D scene, no UI, not connected |
| Gameplay (`src/gameplay/game.ts`) | Still one piece |

## Next steps
1. Look at the seven cuts with a small lab page that feeds painted `MeatSnap`s to `View` (no solver needed), fix what looks wrong.
2. `game.ts`: per-piece state (pose, springs, flips, rest, cut), pick the piece under the cursor, no overlapping on the grill, a tray for raw pieces next to the board; paper, sticks, match and log verbs to light the fire.
3. Per piece: smoke plume (`vfx.ts`, centre and spread weighted by `rates.smoke`), sound position (`audio/engine.ts`), family lines (`director.ts`), verdict per cut.
4. Clarity and fun: state of each piece in words under the cursor, short guidance, forgiving controls, quick order "Dame lo de siempre" at the shop.
5. Shop scene and UI: `Shop`, `ShopUi`, `Purchase` into `init { pieces, fuel, lit: false }`.
6. Calibrate each cut, bot run shop -> fire -> cooking -> verdict, independent art critique (photo or painting?) and QA, then show the owner.
Still open from M1: real GPU frame time, listening to the sound, far-left meat under the tool rail in narrow windows.

## Commands
`npm install` · `npm run dev` · `npm test` · `npm run build`
- `tools/serve.sh [port] [name]`: capture server without hot reload; restart it to pick up edits.
- `tools/bot.cjs [prefix] [w] [h] [query]`: plays a whole run. `SIN_FOTOS=1` skips pictures (about a minute).
- `tools/captura.cjs "<query>" w h name=estado/camara[/frames[/js]] ...`: stills. `tools/clip.cjs`: video segment with sound.
- Page parameters: `?estado= &camara= &calidad= &semilla= &webgl=1 &debug=1 &limpio=1 &captura=1`
