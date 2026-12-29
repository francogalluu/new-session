# Prioridades (desde el 28 dic 2026)

El orden de abajo reemplaza al anterior, que queda al final como historia. Los números de vueltas y puntos salen de una partida del bot en main (1aba770); el reparto final se decide probando partidas.

Pedido de Fran: "evalua en que vale la pena trabajar, arma prioridades". Criterio: qué hace que alguien juegue otra partida. El Asado express es el juego principal; el asado largo queda como está.

## Lo que se vio en el código y en la partida de prueba del 28 dic (rama main, 1aba770)
- En la partida del bot, "Las vueltas" dio 7.600 de los 9.933 puntos (76 vueltas a 100). Dar vuelta es casi todo el juego, y los demás pasos pesan poco.
- El express no guarda récord, no tiene dificultad que suba y no desbloquea nada: no hay motivo para otra partida.
- Hay tres tipos de lío (pelota, Tincho, Pancho) y dos medidores casi iguales (orégano y chimichurri: parar la aguja en el verde).
- La cocción siempre es de chorizo, morcilla y provoleta. El juego largo ya tiene vacío, tira, molleja, sal y cuchillo.
- La dificultad para una persona no se conoce: sólo jugó el bot, y Fran habló de la mano y del perro.

## Orden
1. **Mano y Pancho** (en curso, rama mano-perro). Es lo que más molestó a Fran. Tope: si después de esta vuelta y la siguiente la mano no convence, avisar a la coordinadora con opciones en vez de seguir puliendo.
2. **Que el express sea variado.** Menos vueltas y más valiosas (del orden de 2 o 3 por pieza), y pasos con gestos distintos: salar, cortar en la tabla, prender el fuego, armar el chori y llevar la tabla a la mesa. Que ningún paso pase de un tercio del puntaje. Sumar un corte de carne (tira o vacío) para que haya algo que cortar.
3. **Motivo para otra partida.** Récord guardado, dificultad que sube con cada asado ganado, y cosas que se desbloquean: cortes, invitados, líos.
4. **Más líos y más humor.** Líos nuevos con reacción propia (se larga a llover, se va el gas del fernet, el suegro opina, un vecino se asoma) y reacciones exageradas de la familia, que se vean y no sólo se lean.
5. **Que se entienda sin leer.** Primera partida guiada con las manos, anillos más grandes, avisos claros. Coordinar con lo que traiga la rama celu-express.
6. **Celular.** Lo hace la sesión de Claude Code en la rama celu-express. Se junta después de revisarlo.

## No vale la pena ahora
- Más pasadas de gráficos de caras, carnicería y humo.
- Voces (Fran las dejó afuera por ahora).
- Mesas nuevas o cambios en el asado largo. El asado de la abuela más corto ya está hecho en wip/mano-brazo: se suma cuando haya lugar.

## Cómo se decide que un paso está listo
Partidas enteras con el bot jugando bien, mal y lento; un crítico nuevo que mira los cuadros seguidos y contesta "¿jugarías otra?"; y nada se sube a la página hasta que lo vea la coordinadora.

---

## Orden anterior (27 dic), reemplazado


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
| 4 | A thin bed of embers makes the cook drag: under the grill it stays at 1-1.5 kg, "pocas brasas" repeats for minutes, the slow player never finishes | Fire, explained | Fixed 28 Dec (batch 2): the hint says how far along the bed is and when it is enough; "few embers" scales with what is cooking and waits 30 s after a pass of the shovel; it only counts embers the shovel can reach. Careful, slow and careless headless players all reach the verdict (default test). The slow one still takes about 40 minutes: it waits 15 s before every hint by design |
| 5 | Carrying the board to the table is a new skill taught by one line; a careless carry dropped 8 of 10 pieces | Explained | Fixed 28 Dec (batch 2): a spirit level on screen while carrying (red ring = sliding), and before the first step the board tips with the mouse but nothing slides, with a hint to try it |
| 6 | The raw underside of the vacío shows bright red stripes when flipped | Animation, graphics | Not a game problem: it only happens in a debug state that puts raw meat on cold bars. In real play and in the `mitad` state the underside shows golden grill marks |
| 7 | During the flip the hand leaves the frame and the tongs float | Animation | Softened 28 Dec: the tongs tilt up much less while turning. With a piece near the left of the view the hand still sits at the right edge |
| 8 | Hands read as rubber (orange, waxy); fingers do not wrap the tongs | Animation, graphics | Night of 28 Dec: a scanned Rocketbox hand was tried and melted fists into a mitten; fists are the sculpted hand again with leaner fingers and creases on the palm side only (no painted rings); the scan stays for the salt pinch and open palm |
| 9 | Sound never heard by a person; levels set by measurements only | Sound | Open, needs the owner |
| 10 | No reason to replay a table beyond the best mark (no stars, no per-table goals) | Complete | Fixed 28 Dec (batch 3): three requests per table (`GOALS` in `career.ts`), shown in the levels menu, said at the start and ticked on the verdict; saved as bits in the career, old saves read as none met |
| 11 | Phones get a door, not a game | Complete | By design for now |
| 12 | Hung racks in the shop read as stacked rows; the uncut bife's rib is a pale strip; raw vacío still mostly white fat | Graphics | Open |
| 13 | Flames read as ribbons; smoke not reviewed | Graphics | Night of 28 Dec: young kindling shows flame (levels on a gentler curve) and grease flare-ups leap up through the bars round the meat. Small tongues can still read as ribbons; smoke not reviewed |
| 14 | Faces still doll-like up close (critic 4-6/10) | Graphics | Open |
| 15 | Don Cacho barely moves while he talks (mouth a few millimetres, no visible gestures: his hands are behind the counter) | Animation | Batch 3: jaw opens more and his talking gesture is more than twice as strong |
| 16 | The family's idle motion at the table is smooth, with no jumps, but very still: small head turns only | Animation | Batch 3: each one now does a captured gesture every 8-22 s (was 20-45 s) from a wider set of the clips already in the game |
| 17 | In the shop, at 800 px wide, the hint touches the price blackboard | Explained | Batch 3: in small frames the hint sits left of the board |

| 18 | Every table felt the same: same people, same lines, same opening | Fun | Night of 28 Dec: each table has its own cast, opening (cold fire or embers ready), trouble first, intro lines and ~10 own lines; Don Héctor sits at the father-in-law's table; lines heard on recent Sundays are picked last |
| 19 | The butcher was a list to tick | Fun | Night of 28 Dec: a tip per table that counts in the verdict, one haggle, a free chorizo if you chatted, gossip that moves on each Sunday, answers that change by visit |

## Next batch, in order
Batch 2 (28 Dec) did 4, 5, 6, 7 and looked at people in motion (15-17). Next: 8 (hands), 10 (reasons to replay), 15-16, then graphics 12-14.

Batch 3 (28 Dec) did 10, 8 (partly), 15, 16, 17 and added `tools/check-dist.cjs` (every file the build names is in the upload folder; `--like dist` compares byte for byte) plus 404 logging in captures. It also fixed the levels menu, which batch 2 broke by reusing the class name `eh-level`. Next: hands for real (a scanned hand), then graphics 12-14.

Also found in batch 2: the shopping test that failed once was timing (about 5 s of work against vitest's 5 s default); it now has 60 s.
