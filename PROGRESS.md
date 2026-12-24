# El Asador: progress

Brief: first-person 3D asado simulator in the browser (Three.js r188 WebGPU/TSL + WebGL2 fallback, TypeScript strict, Vite,
no external assets). Everything the player sees or hears is Rioplatense Spanish. Design and risks: `docs/M0-design.md`.

## Status: M0 done, M1 playable start to finish, being reviewed (embers, grill, one vacío)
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

## Next steps
1. Re-score; keep working on the lowest items: cut section, cooked crust, flames, metal.
2. Measure frame time on a real GPU (`?debug=1`) and listen to the sound.
   Open from QA: narrow windows push the far-left meat under the tool rail; the family goes quiet if nothing is touched for 7 minutes; `target` is always "a punto".
3. Show M1 to the user and WAIT for their OK before M2 (all cuts, fire management, butcher shop).

## Commands
`npm install` · `npm run dev` · `npm test` · `npm run build`
- `tools/serve.sh [port] [name]`: capture server without hot reload; restart it to pick up edits.
- `tools/bot.cjs [prefix] [w] [h] [query]`: plays a whole run. `SIN_FOTOS=1` skips pictures (about a minute).
- `tools/captura.cjs "<query>" w h name=estado/camara[/frames[/js]] ...`: stills. `tools/clip.cjs`: video segment with sound.
- Page parameters: `?estado= &camara= &calidad= &semilla= &webgl=1 &debug=1 &limpio=1 &captura=1`
