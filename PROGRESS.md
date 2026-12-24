# El Asador: progress

Brief: first-person 3D asado simulator in the browser (Three.js r188 WebGPU/TSL + WebGL2 fallback, TypeScript strict, Vite,
no external assets). Everything the player sees or hears is Rioplatense Spanish. Design and risks: `docs/M0-design.md`.

## Status: M0 done, M1 in progress (vertical slice: embers, grill, one vacío)
| Area | State |
|---|---|
| Render, vfx, post (`src/render`, `src/vfx`) | Working on WebGL2 with a painted snapshot; look still being tuned |
| Simulation (`src/sim`) | All modules present, calibration and tests in progress |
| Audio (`src/audio`) | Built and measured from spectrograms; nobody has listened to it yet |
| UI and dialogue (`src/ui`, `src/gameplay/dialogue`) | In progress |
| Gameplay loop (`src/gameplay/game.ts`, `src/main.ts`) | Written, not yet verified in the browser |

## Known problems
- `tools/captura.cjs` (real game + real sim) opens and steps, but the screenshot times out. Not diagnosed yet.
- No real GPU here, only SwiftShader: frame time on a laptop GPU has never been measured.
- WebGPU has only been seen rendering a small test frame; day-to-day captures use WebGL2.

## Next steps
1. Fix the capture timeout, look at every sim preset, tune meat against real solver data.
2. Finish sim tests and calibration, integrate audio and HUD, play a full run with a bot.
3. Independent art critic and QA passes; then show M1 and WAIT for the user's OK before M2.

## Commands
`npm install` · `npm run dev` · `npm test` · `npm run build` · `tools/serve.sh` + `tools/look.cjs` / `tools/captura.cjs` for captures
