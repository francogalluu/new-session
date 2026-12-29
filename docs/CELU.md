# Asado express en el celular

Rama `celu-express`, salida de `main` (`1aba770`). No está en main ni publicada.

**Lo que no sé todavía: a cuántos cuadros por segundo anda en un teléfono de verdad.** Acá no hay placa de video ni iPhone; todo se probó con Chromium emulando uno. Es lo primero para mirar.

## Qué cambió

**Entrada.** En un aparato sólo táctil la puerta ahora dice «Se juega con el dedo» y su botón grande entra directo al Asado express. El asado largo en calidad baja quedó abajo, como enlace («Pasear por el asado largo»). El menú, la pausa, la ayuda y el volumen del express tienen versión para dedo. La ayuda explica los colores de los anillos.

**Pantalla chica.**
- Vertical tiene cámaras propias (`TALL` en `src/gameplay/rig.ts`): entra toda la parrilla, con las piezas en dos filas.
- Hay botón de pausa. Los botones miden 44 px o más, y cada pieza acepta el toque a unos 46 px a la redonda.
- Los carteles se corren para no salirse ni taparse. Al armar los choripanes los anillos van intercalados.
- La mano se aparta después de cada toque, para no tapar.
- Se respetan el notch y la barra de abajo. Se puede girar el teléfono en plena partida.

**Carga.** De 20,5 MB en 84 archivos a **5,5 MB en 37** (la puerta avisa «unos 7 MB», contando el código). Usa copias reducidas en `public/celu/` y no baja lo que la cámara del express no muestra. En la mesa van Tincho y dos más, sorteados.

**Fluidez.** `src/render/ritmo.ts` mide los cuadros y ajusta solo la resolución y, si no alcanza, el humo y las sombras. Si achicar no ayuda (por ejemplo, con el ahorro de batería que fija 30 por segundo), devuelve la nitidez. Recuerda lo que eligió para la próxima. El dibujo hace una sola pasada en vez de dos, y usa siempre WebGL2.

### Cambia también en la compu, sólo en el Asado express
- Los panes salían unas 7 veces más grandes y tapaban la parrilla: corregido.
- «Empezar de nuevo» desde la pausa arrancaba el asado largo: ahora reinicia el express.
- El anillo y el punto de toque quedan sobre la pieza, no flotando arriba.

No se tocó `hands.ts`, ni los modelos o animaciones de la mano y del perro, ni las reglas del asado largo. De `wip/rendimiento-celu` no hizo falta nada: ya estaba en main.

## Qué se probó

`tools/celu.cjs` abre Chromium como iPhone, toca con el dedo emulado y decide leyendo sólo lo que muestra la pantalla:

```
sh tools/serve.sh 5301 celu
PORT=5301 node tools/celu.cjs prueba v 7          # vertical; h = acostado; al final: bueno | lento | puerta, y el aparato
```

Se jugaron nueve partidas enteras, de la puerta a las estrellas, todas sin errores. Las dos últimas son con el código final:

| Aparato | Jugador | Puntos | Estrellas |
|---|---|---|---|
| iPhone 13 acostado | bueno | 9371 | 3 |
| iPhone SE vertical | lento | 8251 | 3 |

Las siete anteriores (tres en iPhone 13 vertical, tres acostado, una en SE) dieron entre 8129 y 11374, también con 3 estrellas; entre una tanda y otra se corrigió lo que mostraban las capturas. En iPhone 13, en las dos posiciones, se probó además: «Otra vuelta», pausa, seguir, volver al menú, ayuda y jugar de nuevo.

También:
- **Tiempo real** (sin avance cuadro por cuadro): entrar, girar el teléfono, pausar, y ver al regulador bajar la resolución a 0,75. No se jugó una partida entera así: el dibujo por software va a un cuadro cada tanto.
- **Paseo por el asado largo** desde la puerta: abre y llega al menú.
- **Compu**: el asado largo descarga lo mismo que main (20,3 MB, 75 archivos). Tres vistas comparadas con main se ven iguales. El express se miró hasta poner las piezas; no se jugó entero en la compu, así que el arreglo de los panes sólo se vio en el celular.
- `npm test`: 137 de 137, con 17 nuevos en `tests/ritmo.test.ts`. `npm run build` pasa.

Las partidas avanzan cuadro por cuadro, a tiempo de juego fijo: prueban que se puede jugar, **no** la velocidad.

## Qué quedó flojo

- Al moverse la cámara, algún anillo cruza el borde de la pantalla por un instante.
- Si se dan vuelta varias piezas muy seguido, los «¡Justo!» pueden pisarse un instante.
- En vertical, al poner las piezas en la parrilla, los anillos de la tabla se pisan un poco. El toque elige la más cercana.
- Las tres estrellas salen fácil: hasta el jugador lento las saca. No toqué la dificultad.
- Los puntos de «Las vueltas» pesan mucho más que el resto en la cuenta final. Tampoco lo toqué.
- `public/celu/` son copias: si cambia un original (gente, texturas, humo), hay que correr `python3 tools/celu_livianos.py`. Nada avisa si quedan viejas.
- El paseo por el asado largo desde el celular sigue pesando 20 MB.

## Qué no se pudo comprobar

- Velocidad, calor, batería y memoria en un teléfono real. Los valores del regulador se probaron con teléfonos simulados en los tests; sobre la marcha sólo se vio que baja la resolución cuando va lento.
- Safari de iOS: esto es Chromium con medidas de iPhone. Falta ver el sonido, el notch y la barra del navegador al girar.
- El sonido se abre con el primer toque y queda andando, pero nadie lo escuchó.
- Android, salvo por compartir el mismo motor de navegador.
- WebGPU en el celular: no se usa, porque acá sólo se puede verificar WebGL2.
- Dedos de verdad: si 46 px alcanza y si se llega a tiempo, lo dice una persona jugando.
