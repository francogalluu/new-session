# Handoff (26 Dec 2026, night)
Read this, then `docs/PRIORIDADES.md` (what to do next, 28 Dec), then `PROGRESS.md`. Design: `docs/M0-design.md`. Graphics research with sources: `docs/research-graphics.md`.
The owner's full brief is not in the repo; the essentials are in `PROGRESS.md`, the design document and "Brief, what is left" below.

## What happened 25-26 Dec (latest first)
- Night of 26 Dec, milestone 3 nearly closed: final applause as a set piece (the family claps, glasses up), salt lid comes off once a game, tongs slip on a heavy piece swung fast, a picada on the table that gets eaten as they wait, a passing drizzle (coals lose ~1.5 kW/m2 when open to the sky, rain streaks, rain sound, a cloud over the sun and a grey grade), each family member mumbles their lines in their own voice (one syllable per vowel through Spanish formants, `AudioEngine.mumble`), the cook's fernet drains over 30 real minutes (`Backyard.setFernet`), reputation is mentioned by Don Cacho and by the verdict when the title changes.
- Later that night, two more fresh critiques (4.5/10 each) and fixes: raw vacío fat cap in islands (the cream top was the baked detail map's `cap`, `render/meat.ts`), grey band under the crust on cut faces (a `//` comment had swallowed the well-done colour steps), scrubbed grey board, deeper raw beef, hand skin pores at real scale, flames as broad translucent sheets, embers capped lower with half the frame-to-frame sparkle, soot over grill and brasero, contact shadows on medium, skin tones spread apart, mother's hand on her hip, fan hand in view.
- Morning 26 Dec (Fran's call: use ready-made models): the whole family and Don Cacho are Microsoft Rocketbox avatars (MIT), converted by `tools/blender/rocketbox.py` and driven by the existing rigs through `src/render/people/avatar.ts` (Cacho through `driveStanding`). Clothes recoloured per character, boina/gorro/apron modelled here, the abuela aged by `tools/blender/abuela_tex.py`. Chairs and the wine bottle are Poly Haven (CC0) via `src/render/props.ts`. Every third-party file and its licence: `docs/ASSETS.md`. Source FBX/TGA are not in the repo (download from raw.githubusercontent.com/microsoft/Microsoft-Rocketbox).
- Early 26 Dec: code review fixes (drizzle never sticks after serving or restarting; fair moment before the tongs drop; mumbles cut each other off), Don Cacho's apron holes (SDF shell thinner than its sampling step), cut face smoother and wetter, crust grain gone, embers matte with ash on top, family heads turn at most ~55°. Open: Rubén shows real holes round his eye sockets and a nostril (finer face grid and longer lids didn't fix it).
- Toward morning: slices lie nearly flat with the cut face up (they stood on edge and read as firewood), crust darker with a rendered-fat film, family hands rest on the cloth, vacío edges taper, sixth critique 5/10.
- Faces: Don Cacho carries his head 2 cm higher over an open collar with a skin neck; no loose strands beside the cheeks; skin back faces seen through gaps are dark.
- Raw vacío: a thin fat cap lets the lean show (render only; changing the sim's `fatCapAt` broke the flare and preset tests).
- 25-26 Dec, graphics passes with fresh critiques after each: baked Blender models for the hanging rib rack and flank in the shop (`tools/blender/*.py`, `public/models`), grill marks, cut colour thresholds, embers capped near 1000 °C with sharper cracks, Cacho's head from the family's face builder (`shop/cachohead.ts`), eye catchlights, up to four slices laid over on the board, sausages with yaw, scale and curl, molleja lobes.
- Audio harness (`tools/audio/render.mjs`) has scenes `voces` and `llovizna`; it renders offline and prints levels and spectrograms.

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
- `npx tsc` clean. `npm test`: 77 of 77 (26 Dec). Earlier counts of 216 included stale copies in `.claude/worktrees`, now excluded by `vitest.config.ts`.
- Bot full run (25 Dec, `SIN_FOTOS=1`, "Directo al fuego"): 6.7/10 in 624 s of play. Chorizos 9 ("con la piel dorada", were "hervidos"), morcilla 10, molleja 9, vacío 8, tira 6 (pale: the bot flips it late), provoleta 6. It still ignores events (lost a morcilla and a chorizo).
- NOT tested: real GPU speed, WebGPU, sound by ear, medium and high quality with the new graphics and the family.

## Next, in this order
**Superseded 28 Dec by `docs/PRIORIDADES.md`** (one list for the whole game, ranked by how much each point hurts the player). The old graphics list below is kept for reference.

1. Flames read as ribbons: rebuild `vfx/tongues.ts` toward rooted, turbulent, translucent tongues; logs share one lava texture.
2. Ember sparkle between frames (~1.7% of pixels jump more than 30 levels), edge crawl on low (TRAA jitter).
3. Faces still doll-like (viejo's lumpy cheeks, flat grey side hair on Cacho, black nostrils); cut face reads ham-like, slice sides bark; cooked crust uniform.
4. Drizzle: not yet seen as a whole event in play (paving now wets and dries; the grill does not). Mumble levels set by the harness only, never heard.
5. A fresh independent critique of a normal game from start to verdict, then QA by someone who did not write the code.
6. Older open items: shovel hand out of frame, order strip in narrow windows, sausages browning fast on a strong fire.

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

## Scenery and objects (branch `wip/escenario`, paused 27 Dec 06:45 UTC)
First pass of the three areas, merged together on this branch, NOT on `main`. `tsc` is clean; the tests and pictures of the merged game were cut off, so run them before merging.
- Table (`render/tableprops.ts`): scanned bread, salad, ham, siphon, sauces, glass, cutlery. Seen with the family in place: good.
- Shop (`shop/dress.ts`, `room.ts`, `goods.ts`): steel and enamel trays, thicker hanging sausages, turn number, clock, cash register, cold-room door, scanned vegetables, firewood. Seen once in medium. Weak: shelf a bit dark, steel trays show blotches, firewood too black.
- Yard (`render/yardprops.ts`): photographed sky, scanned walls and lawn, hedge and trees from real leaves, neighbours' house, clothesline, pots, charcoal sack, new board. Weak: the left wall ends in view, log pile cut faces look like loose half moons, purple tree too dark blue, right wall reads as mud.
- `public` grew from 18 MB to about 23 MB.
Tools: `tools/blender/prop_prep.py`, `tools/prop_pack.sh`, `tools/lab.sh` (fast bench). Next: tests, same-angle pictures, fix the weak list, then fresh critics until 8/10.

## Integration, 27 Dec (meat thread)
- On main now: scenery (wip/escenario), embers/logs/smoke (wip/fuego), meat from photo-scans (wip/carne-vitrina, wip/carne-parrilla), the new cut Bife con hueso (wip/carne-bife). Molleja and provoleta in the shop are procedural again (the baked models looked worse). Racks on the rail vary in size and angle. After a bife is cut its rib is hidden.
- Known weak: hung rib racks still read as stacked rows; the bife's rib, when uncut, is a long pale strip along one side; slices of the bife are good; a stray TSL "no stack" warning remains from some `.toVar()` outside a `Fn` (embers/smoke/sparks), harmless.
- wip/familia (people thread) is merged: see People below.

## People (27 Dec, people thread)
- Each person is a recipe in `tools/blender/gente/<id>.py`, built with `python tools/blender/gente.py tools/blender/gente/<id>.py public/models/people/<id>.glb` (Blender as a Python module; sources from a sparse clone of Microsoft-Rocketbox). `_hombres.py` is the shared pipeline: body of one avatar plus head of another, neck joined, textures repainted in OKLab, wrinkles, planted hair tufts, straps, hats, `resize` for proportions. `_prev.py` renders previews.
- Movement: `src/render/people/mocap.ts` plays captured clips (`clips.bin`, packed by `tools/blender/clips.py`); `avatar.ts` puts hands on the cloth and on glasses; `skin.ts` has the skin, eye, hair and cloth shaders. The old procedural rig still decides who looks, talks, drinks and claps.
- Seats: the boy sits in the middle of the far side, Caro to his left; la vieja stands behind them (`stand` in `cast.ts`), her place in front of the cook is empty.
- `tools/lab/gente.html` shows them without the game (about 10 s a picture): `node tools/lab/gente.cjs <port> out.png "ver=mesa|caras|cuerpos&t=4&habla=tincho&brinda=3&aplauso=1"`. `tools/gente_cap.sh` takes them in the real game.
- Critic (fresh, pictures only) before the last fixes: viejo 6, Caro, Tincho, Rubén, abuela and Cacho 5, vieja 4.5, primo 4; movement 4.5. Fixed after it: the boy's proportions, apron straps, Cacho's collar, softer moustache and beard, less shine, wider smiles when they clap, the abuela's dress and arms. Not scored again.
- Weak: hair up close (cards), faces move little when they talk, dark slits inside the collars of the boy and the abuela, la vieja looks younger than 58.

## Whole-game review, 28 Dec (meat thread)
- Merged the unfinished playtest branches: `wip/rendimiento-juego` (verdict counts what reached the table, hints follow the table's doneness, fire warnings, back to title, headless player `tests/player.ts` + `tests/runs.test.ts`) and `wip/rendimiento-celu` (complete help screen, keys by place, pause on lost focus, touch-only door, reduced motion). Both are now in `main`; the branches can be deleted.
- Fixed two endless hints, added the "Para la próxima" line to the verdict, label no longer covers the hint. Ranked list and the answers to the owner's questions: `docs/PRIORIDADES.md`.
- Headless runs: `PARTIDAS="1:bueno,1:descuidado,1:lento" VER=1 npx vitest run tests/runs.test.ts`. Only `1:bueno` runs by default and must finish; the slow player still gets stuck on a thin bed of embers (item 4).

## Night of 28 Dec (meat thread)
- Hand: the cook's hand is the scanned Rocketbox `Male_Adult_14` hand (MIT), cut at the wrist with its photo texture. `tools/blender/mano.py` poses the four grips on the avatar's finger bones and writes `public/models/mano/`; `mano_tex.py` crops the texture; `agarre.py` fitted the tongs grip on the game's own tongs (then slid half way down so the camera sees the fist). The old distance-field hand is gone. `look.html` takes `tongs`, `grip` and `orbit` to look at it fast (`tools/look.cjs`).
- Each table its own Sunday: `src/gameplay/tables.ts` (`SHOWS`): cast, opening (`frio` or `brasas`, the second a settled bed from the sim's new `ready` setup), the table's own trouble (always first, then its other kinds), intro lines, host of the verdict, a tag on the levels card. People not at the table vanish (`People.only`, `PersonRig.away`). The director only lets present people speak and lines can be kept to a table (`Line.table`).
- New trouble in `events.ts`: `suegro` (Don Héctor watches 30 s: a second turn of a piece or a flare costs) and `abuela` (a picada within 90 s, only once everything has been on the fire). They leave `bonus` (+0.3 / -0.2 at most) on the verdict as a line of their own.
- Don Héctor (`suegro`): `tools/blender/gente/suegro.py` (body `Business_Male_06`, head `Male_Adult_14`), sits in Rubén's chair at the head, served first, gives the verdict at his table. Sources need a Rocketbox checkout in `$RB` (default `/root/w/rocketbox-src/Assets/Avatars`).
- Shop: `src/shop/dato.ts` (Don Cacho's tip per table, said on entering; following it is +0.3 and a verdict line), haggling (`¿Me hacés precio?`, one try: a regular gets 8 %, the family promise 5 %, calling it expensive loses the yapa), the yapa (a free chorizo at the door if you chatted or filled the bags). `tienda.html?mesa=<id>` loads the shop for a table.
- Lines that mention the vacío stay quiet when the piece in view is something else; new lines key on what is really on the grill (`Facts.has`).
- Headless runs, seed 7, careful player: familia 647 s, pibes ~490 s, suegro 610 s, abuela ~460 s (pass lowered 6.8 -> 6.5 with the ready embers), treinta 766 s.

Later the same night (09:30 UTC):
- Hands: the scanned Rocketbox hand melted every fist into a small mitten that the forearm hid from the cook's eye. Fists (tongs, knife, shovel, fan) are the sculpted distance-field hand again, with leaner fingers and creases on the palm side only (the ring all round read as painted smudges). The scan stays for the pinch of salt and the open palm; the forearm widens 7-9 % under it (hands.ts hold()).
- Fire: vfx.ts shows flame levels on a pow(level, 0.55) curve, so the first minute of kindling shows tongues and not only glowing sticks. look.ts takes small= to picture it.
- tools/bot.cjs cannot run the 30-guest table to the verdict: it keeps trying to put a piece on a full grill. The headless player does (6.9).

Second pass, morning of 28 Dec (10:00-11:20 UTC):
- tools/bot.cjs now places a second piece of a kind beside the first and waits when it does not fit; it finishes the 30-guest table (7.1). It writes shots/<prefix>_dichos.txt.
- Dialogue: 30 more lines of each table's own (table lines score +0.5), 30 more shared reactions where pools were 3-4 lines. director.ts keeps a list of lines heard lately (localStorage asado.oidas, 160 ids) and scores them -0.7, so a new Sunday picks what you have not heard. Tests share that memory inside one process.
- tests: DICHOS=1 with PARTIDAS writes /tmp/dichos_<item>.txt; across the five tables ~27 of ~200 lines still appear in three or more.
- People: Scene.laugh (game sets it for ~2 s after a line; urgent or exclaimed lines excluded); a third of the guests only smile.
- Shop: gossip runs along one fixed order, three further each visit, with TABLE_GOSSIP first; haggling and yapa answers rotate by visit; the father-in-law table has its own haggling answer.
- Events: suegro and abuela scenes at most twice a Sunday.
