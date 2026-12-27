/** What the player pressed, whatever the layout, the caps lock or the number pad say. */
export interface KeyLike { key: string; code?: string; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; getModifierState?(k: string): boolean }
/**
 * Lower-case name of a key. Digits go by their place on the board, so 1 to 9 work with shift held (! " · in Spanish), on the
 * number pad without Num Lock and on layouts that keep symbols there (French); letters go by what is printed on them.
 * A dead key (´ on a Spanish board) or a letter of another alphabet falls back to its place.
 */
export function keyOf(e: KeyLike): string {
  const d = /^(?:Digit|Numpad)([0-9])$/.exec(e.code ?? ''); if (d) return d[1]!;
  const k = e.key.toLowerCase(); if (k.length === 1 && k >= 'a' && k <= 'z') return k;
  const l = /^Key([A-Z])$/.exec(e.code ?? ''); if (l && (k === 'dead' || k === 'unidentified' || k === 'process' || (k.length === 1 && k !== 'ñ'))) return l[1]!.toLowerCase();
  return k;
}
/** Browser and system shortcuts are not for the game. AltGr reports ctrl + alt on Windows: that is not one either way. */
export const shortcut = (e: KeyLike): boolean => !!(e.ctrlKey || e.metaKey || e.altKey);

/**
 * One turn of the wheel in notches. A mouse sends one event a notch; a trackpad sends dozens of small ones, and counting each
 * as a notch would throw the grill from end to end with one swipe. A small step that comes alone still counts whole: slow wheels on a Mac send those.
 */
export function notches(e: { deltaY: number; deltaMode: number }, sinceMs: number): number {
  const a = Math.abs(e.deltaY); if (!a) return 0; const s = Math.sign(e.deltaY); if (e.deltaMode || a >= 50 || sinceMs > 200) return s; return s * Math.min(1, a / 40);
}
/** The system asks for less motion: no camera shake, sway or motion blur. */
export const calm = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
