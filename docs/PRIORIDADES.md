# What hurts the player most (28 Dec 2026)

Owner, 28 Dec: "Prioriza vos cuáles son las cosas que tienen que mejorar del juego [...] si todo está bien explicado, si se entiende cómo jugar, si las animaciones son buenas. Siento que estoy muy enfocado en gráficos."
This list replaces the older "Next, in this order" in `HANDOFF.md`. Graphics compete with everything else on equal terms: the order is how much each point hurts a person playing, not how hard it is.

## How this was judged
- A whole run with real mouse and keyboard input (`tools/bot.cjs`, level 1, ten pieces), title to verdict, reading only what the screen says: it finishes in about 9 minutes of play, 6.9/10.
- Headless runs of the real game logic (`tests/runs.test.ts`, `PARTIDAS="1:bueno,1:descuidado,1:lento,1:bueno:s"`): a careful player, a careless one (no salt, everything on at once, carries the board badly), a slow one (waits 15 s before each hint) and one who goes through the butcher.
- The help screen, the verdict and the HUD at 1280x720 and 1024x600 (`tools/interfaz.cjs`), and a flip of the vacío frame by frame.
- Not checked: speed on a real graphics card, the sound (nobody has listened to it), a phone (the game shows a door instead), Don Cacho's and the family's motion over time.

## Answers to the owner's three questions
1. **Is it complete?** Yes, as a game: title, butcher, five tables that open one after another, difficulty, settings, pause (also when the window loses focus), help, a verdict, a saved notebook, a final message at the last table. What it lacks: a reason to replay a table beyond the best mark, and a phone version.
2. **Is it explained?** Mostly. The hint line walks a first-time player through every step and the help screen lists every tool and key. Two hints could trap a player for good (fixed today, below). The verdict said what went wrong but not what to change (fixed today). The fire is still where people get lost: following the hints you can start on a thin bed of embers, and the cook then drags (the slow player was still at it after 40 minutes).
3. **Are the animations good?** Acceptable, not good. The flip lifts the piece cleanly with no jumps, but the hand leaves the frame while the tongs hold the meat, the raw underside of the vacío shows bright red stripes, and the hands read as rubber. The family's idle motion at the table looks natural in stills; nothing was checked over time.

## The list, worst first
| # | What hurts | Area | State |
|---|---|---|---|
| 1 | Two hints could loop for ever: "lower the grill" when it was already at the bottom, and "flip it" for a piece burnt on both sides (the headless player flipped one 1,374 times) | Explained | Fixed 28 Dec |
| 2 | The verdict said what went wrong but never what to do next time | Explained | Fixed 28 Dec: a "Para la próxima" line for the piece or the table that pulled the mark down |
| 3 | The piece's label covered the hint at the top of the screen | Explained | Fixed 28 Dec: the label drops below the cursor |
| 4 | A thin bed of embers makes the cook drag: under the grill it stays at 1-1.5 kg, "pocas brasas" repeats for minutes, the slow player never finishes | Fire, explained | Open. Start threshold and the rake reaching the brasero's edges need work; try a stronger first bed and a hint that says how much is enough |
| 5 | Carrying the board to the table is a new skill taught by one line; a careless carry dropped 8 of 10 pieces | Explained | Softened: never a flat zero when food reached the table, and the verdict now says how to carry it. A short practice of the carry is still missing |
| 6 | The raw underside of the vacío shows bright red stripes when flipped | Animation, graphics | Open |
| 7 | During the flip the hand leaves the frame and the tongs float | Animation | Open |
| 8 | Hands read as rubber (orange, waxy); fingers do not wrap the tongs | Animation, graphics | Open |
| 9 | Sound never heard by a person; levels set by measurements only | Sound | Open, needs the owner |
| 10 | No reason to replay a table beyond the best mark (no stars, no per-table goals) | Complete | Open |
| 11 | Phones get a door, not a game | Complete | By design for now |
| 12 | Hung racks in the shop read as stacked rows; the uncut bife's rib is a pale strip; raw vacío still mostly white fat | Graphics | Open |
| 13 | Flames read as ribbons; smoke not reviewed | Graphics | Open |
| 14 | Faces still doll-like up close (critic 4-6/10) | Graphics | Open |

## Next batch, in order
4, 6, 7, then 10. Graphics items 12-14 after that, unless the owner says otherwise.
