/**
 * The door for touch-only devices. The long asado needs a mouse and a keyboard; the express one is played with a finger, so that is what a phone
 * is offered, before anything heavy is downloaded. The long one stays as a way in to look around. Decided by what the device can do; the user agent only breaks one tie (phones with a stylus).
 */
import './celular.css';
import { lettering } from './brush';
import { filete, sign, swoosh } from './filete';

/** What the browser says about how it is pointed at. */
export interface Caps { touch: boolean; fine: boolean; hover: boolean; phone: boolean }
/**
 * True when there is nothing to play with but fingers. No touch at all always plays (a remote desktop may report no pointer);
 * a touch laptop or an iPad with a trackpad has a fine pointer that hovers, so it plays. Stylus phones claim that too, hence `phone`.
 */
export const onlyFingers = (c: Caps): boolean => c.touch && (c.phone || !(c.fine && c.hover));
export function caps(w: Window & typeof globalThis = window): Caps {
  const n = w.navigator as Navigator & { userAgentData?: { mobile?: boolean } }, q = (s: string): boolean => w.matchMedia?.(s).matches ?? false;
  return { touch: n.maxTouchPoints > 0 || q('(any-pointer: coarse)'), fine: q('(any-pointer: fine)'), hover: q('(any-hover: hover)'), phone: n.userAgentData?.mobile ?? /iPhone|iPod|Android.+Mobile/.test(n.userAgent) };
}
/** normal: play as always. express: fingers only, straight to the express asado with the light load. visita: fingers only, came in to look around the long one. */
export type Entry = 'normal' | 'express' | 'visita';
const FLAG = 'asador.visita', mem = (f: (s: Storage) => string | null | void): string | null => { try { return f(sessionStorage) ?? null; } catch { return null; } };

/** The one call for main.ts: resolves at once on a computer. `root` keeps data-visita so the HUD knows. */
export async function entry(root: HTMLElement, c: Caps = caps()): Promise<Entry> {
  if (!onlyFingers(c)) return 'normal'; const e = await door(root); if (e === 'visita') root.dataset.visita = ''; if (e === 'express') { root.dataset.celu = ''; wholeScreen(); } return e;
}
/** The picture goes under the notch and the rounded corners; express.css keeps the controls clear of them. */
function wholeScreen(): void { const m = document.querySelector('meta[name=viewport]'); m?.setAttribute('content', 'width=device-width, initial-scale=1, viewport-fit=cover'); }
export function door(root: HTMLElement): Promise<Entry> {
  const E = (tag: string, cls: string, ...kids: (Node | string)[]): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
  return new Promise((done) => {
    const again = mem((s) => s.getItem(FLAG)) !== null, go = E('button', 'eh-btn pu-go', swoosh(6), lettering('Asado express', 16, 9)) as HTMLButtonElement, look = E('button', 'eh-btn pu-look', 'Pasear por el asado largo') as HTMLButtonElement; go.type = look.type = 'button';
    const box = E('main', 'eh pu', E('div', 'pu-in', E('div', 'pu-sign', sign()), E('div', 'pu-text',
      E('h1', '', lettering('Se juega con el dedo', 17, 5)),
      E('p', 'pu-lead', 'Cuatro minutos: avivás el fuego, das vuelta los chorizos cuando brillan y armás los choripanes antes de que llegue el Tincho.'),
      filete(), go,
      E('p', 'pu-note', again ? 'Si recién se cerró solo, el teléfono se quedó sin memoria: cerrá otras pestañas y probá de nuevo.' : 'Son unos 7 MB. La calidad se ajusta sola a tu teléfono.'),
      E('p', 'pu-long', 'El asado largo pide mouse y teclado: jugalo en una compu. Desde acá se puede mirar, son 20 MB. ', look),
      E('p', 'pu-keys', '¿Tenés un teclado o un mouse conectado? Tocá una tecla o movelo, y arrancamos en serio.'))));
    box.lang = 'es-AR'; root.append(box);
    const off = new AbortController(), O = { signal: off.signal, capture: true }, leave = (e: Entry): void => { if (off.signal.aborted) return; off.abort(); if (e !== 'normal') mem((s) => s.setItem(FLAG, '1')); box.remove(); done(e); };
    go.addEventListener('click', () => leave('express'), O); look.addEventListener('click', () => leave('visita'), O);
    // proof of a real keyboard or mouse beats whatever the browser claimed. Enter, space and Tab may be somebody working the button with a switch
    window.addEventListener('keydown', (e) => { if (!['Enter', ' ', 'Tab', 'Unidentified'].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) leave('normal'); }, O);
    window.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && e.isTrusted) leave('normal'); }, O);
  });
}
