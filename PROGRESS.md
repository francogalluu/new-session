# El Asador: progress

Brief: first-person 3D asado simulator in the browser (Three.js r188 WebGPU/TSL + WebGL2 fallback, TypeScript strict, Vite,
no external assets). Everything the player sees or hears is Rioplatense Spanish. Design and risks: `docs/M0-design.md`.

## Owner's priorities (24 Dec 2026; on 28 Dec: "Siento que estoy muy enfocado en gráficos", so the whole game comes first, see docs/PRIORIDADES.md)
1. Much better, realistic graphics ("necesito muchos mejores gráficos").
2. Animation with weight: hands, tools, meat, camera.
3. The player must always understand what to do; playable and fun.
4. Keep going without asking or stopping: graphics, the remaining milestones, playability, details, web research.
5. How to work (owner, 25 Dec, on top of the above): study references of the real thing first and compare captures with them side by side;
   spend most of the time looking at what you made (zoom in, fix whatever looks worst, look again; small background details count);
   check consecutive frames for flicker and strange motion and play it like the owner would; if a piece still looks off after a few tweaks,
   throw it out and rebuild it; treat "done" as a first draft: a fresh subagent critiques the frames like a picky expert, then another full pass;
   quick previews while working, sharp final captures at the end, looked over too; commit to main as pieces are ready;
   report plainly what is still weak and what could not be checked (real GPU speed, sound).
Owner, 25 Dec: "tenés mi ok para todo": keep working on the game without asking; note each choice here.
Rules still in force: no downloaded models, HDRIs or audio. Owner, 25 Dec: CC0 scanned photo textures from Poly Haven are allowed ("Te doy permiso"); their hosts are blocked from this environment until the network setting is changed, so none are used yet.
Models and maps made by us in Blender (`tools/blender/*.py`, output in `public/models/`) count as our own work, not external assets. The repo is public: no keys, no personal data. Push to `main`, no pull request. Talk to the owner in Rioplatense Spanish.

## START HERE: handoff to a new session
**What to do next: `docs/PRIORIDADES.md`** (28 Dec, whole game ranked by harm to the player; replaces the older orders here and in the handoff).
`docs/HANDOFF.md` says what is new, what was really seen or tested, what is broken and what comes next, in order.

## Status: M0 done, M1 approved, M2 playable with the shop, M3 nearly done (events, family, career, reputation)
| Area | State |
|---|---|
| Simulation (`src/sim`) | Finished for M1. 44 tests pass in 10 files (about 95 s). About 0.6-0.8 ms per 60 Hz step |
| Gameplay (`src/gameplay`) | A bot with real mouse/keyboard events salts, cooks, flips, rests, cuts and serves |
| UI and dialogue (`src/ui`, `src/gameplay/dialogue`) | Integrated; 324 lines plus verdict phrases |
| QA | Independent pass done, 20 of 23 findings fixed and the main ones re-checked on the production build |
| Render, vfx, post (`src/render`, `src/vfx`) | Three independent critiques so far: about 5, 5.7 and 6.4 out of 10 (target 9). Inside-out swept geometry fixed after the third, not re-scored yet |
| Audio (`src/audio`) | Integrated, measured from spectrograms; nobody has listened to it yet |

## Choices made on 25 Dec
- Recovered work went to branch `recuperado` first, then to `main` once it compiled, passed the tests and the shop path played in the browser.
- Match key is P (prender); F was both match and flip.
- Casing browning: a casing is a thin collagen film frying in fat, so cased cuts brown from about 96 °C (reference 112 °C) instead of 104/146.
- Shop hint sits left of centre and wraps, so it never covers the blackboard.
- Narrow windows keep the 16:9 width of view instead of cropping the sides (vertical FOV grows, capped at 72°).
- Hunger: starts after 150 s of play, full after another 600 s (times the level's hurry); a choripán leaves a quarter of it. Mood on the faces = 0.62 - 0.5 x hunger.
- Choripán on C, only a done chorizo already on the board, two per run; each takes 130 s off the wait the verdict counts.
- The family hears every line: whoever speaks gets about 1.2 s plus 55 ms a character of talking animation.
- Shop hanging meat is modelled in Blender (`tools/blender/costillar.py`, `tools/blender/vacio.py`): a 350k-triangle sculpt baked to a 5k-triangle mesh with 1024 colour, object-space normal and AO maps (about 1.2 MB each model). `?sinmodelos` falls back to the old procedural pieces. No downloaded assets are used yet.
- Grill marks on cooked meat sear unevenly: high spots mark fully, hollows keep about 40%.
- Cut face colour: rosy up to about 68 °C peak temperature, grey from 71 to 86 °C (a little later than the textbook 63/76), so a vacío taken off at 58-60 °C in the core reads as a punto.
- Ember glow is capped near 1100 °C: fresh coals glow yellow-orange and never bloom into white haze.
- Don Cacho's head comes from the family's face builder (`src/shop/cachohead.ts`): the whole man is sculpted once and only what rides on the head bones is kept; the old solid cap stays and hides the crown. `?sinmodelos` keeps the old head.
- Eyes: a small catchlight on the cornea, placed relative to the viewer (a wet eye always shows a window of sky). Lids take the face's tone and occlusion.
- Next, in this order: open slices on the board when the vacío is cut (today one cut opens it like a book), display-case meat (straight identical sausages, pale blob mollejas), family hair cards and the dark ragged rim round the eye sockets, Cacho's narrow moustache.
- Cutting a flat cut keeps the book-open view and lays up to four 1.9 cm strips past the cut, shingled on the board (masked copies of the piece with their own caps, `MeatView.setCut`).
- Critique round 3 (26 Dec): embers 6, sliced 4, hands 4, the rest unchanged (grill 6, flames 4, cooked 5, raw 4, family 4, shop 4). Next: faces (Cacho's neck, hair through chins, nostrils), raw vacío shows too much fat on top, flames, ash and soot on the hearth, ember sparkle, edge crawl on low quality.
- Critique round 2 (26 Dec, consecutive frames): ember sparkle (fixed with pixel-size fading of the cracks), board mirror (fixed), meat floats and dead eyes (contact shadows and screen-space GI only run on high quality; eyes still weak), flat ribbon flames, no fanned slices on the board, shop case meat still plain.
- Critique 26 Dec (fresh reviewer, before the fixes above): grill 6, embers 5, cooked meat 4, sliced 3, raw shop meat 4, hands 4, family 4, shop 4. Still weak after the fixes: family faces and eyes, hands and tongs, cooked vacío side band (pita look), grill bar moiré at a distance, blurry board texture, no contact shadow under meat on the grill.

## Choices made on 26 Dec (night)
- Events are once-a-game surprises, announced, beatable, never on easy: salt lid (lump enough for that piece, shaker out 2 s), tongs slip (warning wobble first, then a drop in place, heavy pieces only), drizzle (75 s, coals open to the sky lose 1.5 kW/m2, which is light rain heating and boiling water; gathering coals and lowering the grill is the answer).
- Picada and fernet are clocks without bars: the picada empties over about 7 minutes scaled by the table's hurry; the fernet drains over 30 real minutes.
- Mumbles instead of voices: one syllable per vowel of the subtitle through that vowel's first two formants, per-character pitch, pace, tract length and vibrato; questions rise at the end. Real recorded voices would still win.
- Reputation shows through people: Don Cacho remarks on a good (fame 45+) or bad (under 10) name; the verdict says when the barrio's title for you changes.
- Raw vacío fat cap: thin areas show the lean in the render only; the simulation keeps its cap so cooking balance and tests stay as they were.
- Don Cacho: head 2 cm higher over an open collar with a skin neck, rather than re-sculpting his body.

## Known limits
- Only a software renderer here: frame time on a real GPU has never been measured. WebGPU was only seen on a small test frame.
- Seconds per frame in captures; the first drawn frame takes 50-90 s (shader compilation on CPU).
- Low, medium and high presets exist, but only medium and low have been looked at in the real game.

## Milestone 2: state (24 Dec 2026)
| Part | State |
|---|---|
| Simulation | Many pieces and lighting the fire from nothing work. Cooking times and browning measured per cut over 2.9 kg of embers; cased cuts brown faster, kindling is forgiving. No unit tests for the new cuts or the kindling yet |
| Gameplay (`game.ts`, `piece.ts`, `cuts.ts`) | Ten pieces, each with its own state; tray, stacking, no overlap on the grill, flip one (F) or all (G), per-piece salt, cut and rest, serve (Enter), verdict per cut. Paper, sticks, logs and match in the embers view; the neighbour lends more when the pile is empty |
| HUD | Label with the state of the piece under the cursor, list of what is on the grill, fire state, fuel buttons with the next step highlighted |
| Drawing | Raw cuts looked at on the tray; the basket shows real paper, sticks and logs |
| Shop (`src/shop`) | Logic only, own tests. No 3D scene, no UI, not connected |
| Bot | Full run from a cold hearth to the verdict with ten pieces: 7.8/10, 555 s of play, fire ready after 102 s |

## Next steps (older list; `docs/HANDOFF.md` wins)
1. Shop scene and UI: `Shop`, `Purchase` into `init { pieces, fuel, lit: false }`, with a quick order "Dame lo de siempre".
2. Unit tests for kindling (no paper or no sticks = no fire; damp wood) and for each cut's browning and core times.
3. Sausages can still end pale if the fire is weak: check with a human-like bot. Family lines know only the main piece.
4. Independent art critique (photo or painting?) and QA, then rebuild the playable page (it still shows milestone 1).
Still open from M1: real GPU frame time, listening to the sound, far-left meat under the tool rail in narrow windows.

## Commands
`npm install` · `npm run dev` · `npm test` · `npm run build`
- `tools/serve.sh [port] [name]`: capture server without hot reload; restart it to pick up edits.
- `tools/cap.sh <port> <log> "<query>" w h specs...`: server plus stills in one go, for the background; the log ends with FIN.
- `tools/bot.cjs [prefix] [w] [h] [query]`: plays a whole run. `SIN_FOTOS=1` skips pictures (about a minute).
- `tools/captura.cjs "<query>" w h name=estado/camara[/frames[/js]] ...`: stills. `tools/clip.cjs`: video segment with sound.
- Page parameters: `?estado= &camara= &calidad= &semilla= &webgl=1 &debug=1 &limpio=1 &captura=1`
