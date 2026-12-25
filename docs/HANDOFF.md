# Handoff (25 Dec 2026)
Read this, then `PROGRESS.md`. Design: `docs/M0-design.md`. Graphics research with sources: `docs/research-graphics.md`.
The owner's full brief is not in the repo; the essentials are in `PROGRESS.md`, the design document and "Brief, what is left" below.

## What happened on 25 Dec
The 24-25 Dec session finished the shop connection, the career, a graphics pass and the family, then stopped on a usage limit before pushing.
Its work was rebuilt from its transcript, edit by edit, merged the way it was planned, checked (`tsc` clean, 77 of 77 tests, the full path title -> shop -> yard played in the browser) and pushed to `main` (4 commits, also on branch `recuperado`).

## State of each piece (all in `main`)
| Piece | Files | Seen or tested |
|---|---|---|
| Shop connected: title "Jugar" -> Don Cacho -> yard with what was bought; "Directo al fuego" skips it | `main.ts`, `shop/*`, `audio/shop.ts` | Played in the browser by `tools/recorrido.cjs`: list, "lo de siempre", bill, yard with the bought pieces and a cold hearth. Hint no longer covers the blackboard |
| Career: five levels with saves, level picker, verdict says what is new | `gameplay/career.ts`, `ui/hud.ts` | 6 unit tests; title menu seen in 720p (fits) |
| Family at the table: bodies, one skeleton, gaze, blinks, breathing, talking hands, Pancho the dog | `render/people/*`, `view.ts` | Seen at the table from the title and the "mesa" camera in low: readable, faces still rough, the boy's face is odd |
| Graphics: tira with bone ovals, flanks per cut, split firewood, ember bed glowing in its gaps, flame tongues, trees with branches, terracotta, ash, spalled bricks | `render/geo.ts`, `wood.ts`, `embers.ts`, `vfx/tongues.ts`, `scene.ts` | Embers and grill seen in low and good. High never seen with these |
| Vacío flank browns over its whole height, not only next to the grill | `render/meat.ts` | Seen cooked in low: no longer reads as bread |
| Chorizo and morcilla casing browns at lower temperatures | `config/cuts.ts` (`CASED_BROWN`) | Solver trace: weak fire (grill at 0.42 m) now 0.59 browning at core 65 °C, was 0.12; strong fire unchanged |
| Match moved to P; F only flips | `gameplay/game.ts`, `ui/hud.ts`, `tools/bot.cjs` | Bot played a whole run with it |
| The family reacts: the one who talks (during cooking and at the table) moves mouth and hands, plates empty, everyone keeps an eye on the cook | `gameplay/game.ts` (`voice`, family block in `update`) | Seen still at the table; motion not watched as video |
| Hunger without bars and the choripán: the table gets hungrier with the wait (faster for an impatient level) and it shows on their faces; C on a done chorizo on the board sends it to the table in bread (two at most), takes most of the hunger away and shortens the wait the verdict counts (130 s each, 240 s at most); the chorizo still counts in the verdict | `gameplay/game.ts` (`hunger`, `choripan`), hint, help screen, `tools/bot.cjs` | Bot made one in a full run (6.8/10); faces with hunger not seen |
| Narrow windows: shots keep their width of view (taller picture, capped at 72°); the order at the table is a compact strip | `gameplay/rig.ts` (`fitFov`), `ui/hud.css` | Grill seen at 900×760: whole width in view, rail clear of it. Order strip not seen |
| Tongs: darker, glossier steel | `render/scene.ts` | Seen in low: now grey steel with highlights |

## Test results
- `npx tsc` clean. `npm test`: 77 of 77 in 14 files (about 60 s).
- Bot full run (25 Dec, `SIN_FOTOS=1`, "Directo al fuego"): 6.7/10 in 624 s of play. Chorizos 9 ("con la piel dorada", were "hervidos"), morcilla 10, molleja 9, vacío 8, tira 6 (pale: the bot flips it late), provoleta 6. It still ignores events (lost a morcilla and a chorizo).
- NOT tested: real GPU speed, WebGPU, sound by ear, medium and high quality with the new graphics and the family.

## Next, in this order
1. Shovel: its hand is out of the picture. Fan never seen with its hand. Clip of a flip, a lift and a landing to judge the motion (`tools/clip.cjs`).
2. Family polish: faces (eyes, the boy), cost per head, reactions to `Service.speaking` and `plates` during the meal.
3. Watch for sausages browning too fast on a strong fire (full browning in about 2 min at 0.24 m); raise `CASED_BROWN.refC` if players burn them. Capture the order strip in a narrow window.
4. Rest of milestone 3: fernet shown without bars, picada, reputation, a different mumble per character, final applause as a set piece, tongs slipping, sausage bursting, drizzle, salt lid.
5. Graphics still open: flames rooted on wood in high, waxier fat, far lawn pale, Cacho a bit doll-like.
6. Clarity still open: the order line sits over the picture in narrow windows; left-most pieces under the tool rail.
7. Work down the critique list below; then a QA pass by someone who did not write the code; rebuild the playable page after each step.

Independent critique, 25 Dec (low quality, software renderer): grill 6, embers 4, meat 3, hands and tools 4, prep counter 5, family 3, butcher shop 3, brasero 6. Its list, in order of gain:
1. People look like mannequins: one flat skin tone, eyes without catchlight, stiff poses; Don Cacho is a simple toon (`shop/cacho.ts`, a separate SDF head, not the family's system).
2. Meat: the vacío reads puffy, like bread, with painted-looking marks; raw cuts on the tray and in the shop look like soap or marble; the shop's hanging cuts are flat cards.
3. Embers: pale grey chunks glowing only at their base; should be black char with a thin ash film, glowing in cracks and gaps, brightest at the centre.
4. Hands waxy (they do have nails and veins, too small to see); fingers hover beside the tongs instead of wrapping them; the shovel is a plank.
5. The ember glow barely lights the undersides of bars, meat and hand (`EmberLight.gain` was 0.5); objects on the table lack contact shadows.
6. Grill bars too clean and silver; brasero rust is even orange blotches.
Done after it: duller, darker bars and darker embers with thinner ash, ember light gain 0.5 -> 0.68 (all seen in low; the gain barely shows from above). The rest is open.
The playable page (claude.ai artifact) was rebuilt from `main` with everything above.

## Brief, what is left
Never two disasters that make a run unwinnable. All text in Argentine Spanish with voseo. 60 fps at 1080p on a mid-range laptop is the goal and **has never been measured on a real GPU**.
Career: 1 El asado en familia, 2 Vienen los pibes, 3 Conociendo al suegro, 4 El cumple de la abuela, 5 El asado para 30.
Real voices, if any, go in `/voices/<character>/<line-id>.mp3`; the script is exported by `gameplay/dialogue/script.ts`.

## Working here
- No browser download here: Playwright's Chromium comes from the npm package `@sparticuz/chromium` (unpacks to `/tmp/chromium`), linked into a private `PLAYWRIGHT_BROWSERS_PATH`. WebGL2 works through SwiftShader; WebGPU does not.
- Two captures at once take ~20 s a frame each; one alone ~7-9 s. Use `limpio=1` or the title menu covers the picture.
- Software renderer only: low opens in 45 to 90 s, then 3 to 5 s per frame; high needs ~4 min for the first picture. Run captures in the background with `tools/cap.sh`; it writes to `shots/` (ignored by git).
- `tools/serve.sh` does not watch files: restart it after edits. Under load, tests can hit their 5 s limit; rerun alone before believing a failure.
- To drive a capture: `asador.game.phase='cocinando'`, then `setTool`, `setView`, `aim`. Specs cannot contain "/" inside the script.
