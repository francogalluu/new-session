# Handoff (24 Dec 2026)
Read this, then `PROGRESS.md`. Design: `docs/M0-design.md`. Graphics research with sources: `docs/research-graphics.md`.
The owner's full brief is not in the repo; the essentials are in `PROGRESS.md`, the design document and "Brief, what is left" below.

## New since milestone 2 (all in `main`)
| Piece | Files | Seen or tested |
|---|---|---|
| Bounced light (SSGI, high only), contact shadows, sun penumbra, fire tone curve | `render/post.ts`, `render/sunshadow.ts`, `render/view.ts` | High seen only before penumbra, contact shadows and fire tone were added. Those three have not been looked at in medium/high |
| Materials: clay, stone, mortar, fine noise; meat colours from measurements | `render/materials.ts`, `render/noise.ts`, `render/looks.ts` | Seen in low |
| Hands (distance field, 4 poses, forearm, sleeve) | `render/hands.ts`, `tools/lab/mano.html` | Hands seen in the lab. Palm and salt seen in the game and good; the tongs hand sits at the edge of the picture and its fingers do not close fully round them; shovel, knife and fan grips never seen |
| Soft meat, flip with weight, springs, camera thumps, touch test | `gameplay/piece.ts`, `game.ts`, `rig.ts` | Logic only; motion never watched as video |
| Serving: carry the board, choose who eats what, seven guests with tastes | `gameplay/service.ts`, HUD `order()` | Seen in low; played by the bot (see results) |
| Events: rolling sausage, smoke, theft, ball | `gameplay/events.ts` | Logic only; never seen |
| Table, hedge, creeper | `render/table.ts` | Seen in low: the best looking part of the garden |
| Shop scene, UI and flow | `src/shop/*`, `tienda.html`, `tools/tienda.cjs` | One picture of the counter. UI and `ShopGame` never seen in a browser. NOT connected to the game |
| Family models | `render/people/*`, `tools/lab/gente.html` | Heads only, plain colours. No `People` class; bodies and hands have never run. NOT connected |

## Test results
- `npx tsc` clean. Unit tests: 62 of 63 passed in the full run; the other one hit its 5 s limit while the machine was busy and its file passes alone (19/19).
  `tests/shop-flow.test.ts` came later: 24/24 for both shop files, reported by its author.
- Bot, full run with real mouse and keyboard, cold hearth to verdict, ten pieces: 6/10 in 672 s of play. It ignores events, so it lost a morcilla and a chorizo;
  it carried the board without dropping anything and served five guests (5.8 to 6.9). Chorizos came out "hervidos" (core 63 to 70 °C, browning 0.04 to 0.21).
- That run found a dead end, now fixed: with anything left on the grill, Enter did nothing. Now it warns and a second Enter serves.
- Production build: opens and draws the fire without errors (low, WebGL2, software renderer).
- NOT tested: real GPU speed, WebGPU, sound by ear, medium quality (one attempt timed out at 90 s on a busy machine, cause unknown), high with the last changes.

## Next, in this order
1. **Look at the current tree** in low and high: grill, embers, board with each tool (hands!), title. Fix what looks wrong. Record a clip of a flip, a lift and a landing and judge the motion.
2. **Shop**: find why the first frame takes ~2 min in WebGL and never arrives in WebGPU here; see the UI; fix steel (looks like marble), chips, pale meat, contrast; if Cacho still looks like a doll, frame only apron and hands. Then connect in `main.ts`:
   `ShopView.create(renderer, mats, quality, { seed, onProgress })` + `resize`; `new ShopGame(view, host, sfx, { seed, quality, budget, guests, memory })` + `bind(canvas)`; per frame `game.update(dt)`, `view.render(dt)`;
   `await game.done` -> `Purchase` -> `init { pieces, fuel, lit: false }`; keep `game.memory()`; turn the main HUD off meanwhile (same keys). The shop lives at x = +40.
3. **Family**: move `cast.ts` to `SEATS`/`TABLE` from `config/layout.ts`; cut cost (heads are ~47k triangles each, target ~17k with hair); fix eyes too open, stray strips on Tincho, Caro's hair, helmet bob; then bodies, one shared skeleton, `People.update(dt, t, state)`, Pancho, contact sheet, integration in `view.ts`.
   `Service` already exposes `speaking` and `plates` for their reactions. The sun's shadow map moves to the table during the meal (`View.sunOn`).
4. **Balance**: sausages cook through before they brown over a normal fire. Check the solver's browning for cased cuts or the usual grill height.
5. **Rest of milestone 3**: hunger and fernet shown without bars, picada and choripán, five career levels with saves, reputation, a different mumble per character, final applause as a set piece, tongs slipping, sausage bursting, drizzle, salt lid.
6. **Graphics still open**: tira needs flat sawn faces with bone ovals; logs are identical tubes (split wedges with lifting bark); flames as separate tongues rooted on wood; coals with more black and ash and glow only in cracks; waxier fat; far lawn is too pale; patio tiles are a perfect grid; tree leaves float with no branches.
7. **Clarity still open**: the order line sits over the picture in narrow windows; left-most pieces under the tool rail; F means match and flip; `shop/talk.ts` and `lines.ts` have gender and stock mistakes ("Lo llevo" for tira/morcilla/molleja; lines that say there are no mollejas when there are).
8. Independent art critique and QA (they review work they did not write, 1 to 10, target 9), rebuild the playable page, commit after each verified improvement.

Last critique, before this work: board 6, basket 5, embers 7, grill 5, garden 5.

## Brief, what is left
Never two disasters that make a run unwinnable. All text in Argentine Spanish with voseo. 60 fps at 1080p on a mid-range laptop is the goal and **has never been measured on a real GPU**.
Career: 1 El asado en familia, 2 Vienen los pibes, 3 Conociendo al suegro, 4 El cumple de la abuela, 5 El asado para 30.
Real voices, if any, go in `/voices/<character>/<line-id>.mp3`; the script is exported by `gameplay/dialogue/script.ts`.

## Working here
- Software renderer only: low opens in 45 to 90 s, then 3 to 5 s per frame; high needs ~4 min for the first picture. Run captures in the background with `tools/cap.sh`; it writes to `shots/` (ignored by git).
- `tools/serve.sh` does not watch files: restart it after edits. Under load, tests can hit their 5 s limit; rerun alone before believing a failure.
- To drive a capture: `asador.game.phase='cocinando'`, then `setTool`, `setView`, `aim`. Specs cannot contain "/" inside the script.
