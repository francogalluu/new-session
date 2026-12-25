# Changelog
## Shop, career and family (25 Dec 2026)
- From the title, "Jugar" goes to Don Cacho's shop and the yard starts with what you bought; "Directo al fuego" skips it.
- Five career Sundays with saved progress; the verdict tells what changed since last time.
- The family sits at the table and is alive: gaze, blinks, breathing, gestures, the dog Pancho.
- Graphics: tira with sawn bones, real flanks, split firewood, glowing gaps in the ember bed, flame tongues, branches on the trees, laid terracotta.
- The vacío's side browns all the way up; chorizos and morcillas brown even on a gentle fire.
- Choripán: a done chorizo on the board goes to the table in bread with C, and the family waits better. Hunger shows on their faces, never as a bar.
- The match is on P; F only flips. The shop hint no longer covers the blackboard.

## Realism, animation and the meal, work in progress (24 Dec 2026)
- Light: screen-space bounced light in high, reflections captured from the finished yard, contact shadows and a layered sun penumbra; fire keeps its colour through the tone curve.
- Materials: new clay, stone and mortar, a fine noise tile for close views, calmer steel, measured meat colours.
- The cook has hands: skin meshed from a distance field, four poses, forearm, leather bracelet and rolled flannel sleeve.
- Weight: the meat droops, swings and squashes; flips anticipate and land; the camera steps, thumps and shakes; tongs close to the thickness of the piece.
- Touch test: press a piece with a finger to judge how done it is.
- The meal: carry the board to the table keeping it level, then choose who eats what; the table's opinion is part of the score.
- Events with fair warning: a sausage rolls away, smoke in the face, somebody steals from the board, the ball lands on the grill.
- The garden table is laid: draped checked cloth, china, cutlery, wine, soda siphon, bread, salad; clipped hedge and creeper.

## Milestone 2, work in progress (24 Dec 2026)
- The whole asado is playable: vacío, tira, four chorizos, two morcillas, molleja and provoleta, each with its own state, flip, rest, cut and mark.
- The run starts with a cold hearth: newspaper, sticks, logs and a match, then raking the embers. Hints lead through it.
- HUD: label under the cursor, list of what is cooking, fire state, serve button.
- Contracts, solver and shaders for seven cuts and many pieces at once; lighting the fire with paper, sticks and a match in the solver.
- Shop logic (stock, prices, list, basket, Cacho's lines) with its own tests; no scene yet.
- Realism pass: neutral light and grade, sharpening, chipped bricks, grass blades, split logs, finer fat, crust and steel.

## 0.1.0 (in progress)
- M0: design, shared sim/render contract, scaffold.
- M1 WIP: renderer, coals as area light, procedural vacío, volumetric fire, smoke, haze, sparks, synthesised audio, gameplay loop.
- Simulation calibrated and tested; neglecting the fire now costs a pale second side.
- HUD, dialogue and verdict integrated. Fixed: raw piece missing in a new game, meat could not be carried to the board.
- The cut opens toward the player. Art pass: mahogany crust, fibrous cut, angular coals, thin flames, dark steel, smoke ribbons.
- Independent QA (23 findings): overcooked meat no longer scores as "a punto", pale sides and long waits cost points, Esc pauses, the fire waits on the title, hints follow priorities, a stray click no longer resets the rest, "Otra vez" restarts in place, hard mode adds gusts, saved settings are validated, lost worker or GPU shows an error screen.
- The vacío has real relief: lumps, cross-grain puckers and an uneven outline that grow as it contracts; the cut shows the seared edge the solver stored.
- Art passes after critiques 2 and 3 (5.7, then 6.4 out of 10): crisp seared crust, carbonised state, one volumetric smoke column, juice on the board, long-grain board, steel tongs that grip, nearer camera that follows the piece.
- Fixed: every swept shape (grill channels, frame, chains, tongs, handles) was drawn inside out.
- Fixed: the shovel's rod went through the grill; the flip now lifts the near edge with the tongs and rolls the piece away from the cook.
