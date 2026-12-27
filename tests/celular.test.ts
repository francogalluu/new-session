import { describe, expect, it } from 'vitest';
import { caps, entry, onlyFingers, type Caps } from '../src/ui/celular';
import { keyOf, notches, shortcut } from '../src/ui/teclas';

const C = (touch: boolean, fine: boolean, hover: boolean, phone = false): Caps => ({ touch, fine, hover, phone });
describe('who gets the "use a computer" screen', () => {
  it.each<[string, Caps, boolean]>([
    ['iPhone', C(true, false, false, true), true], ['Android phone', C(true, false, false, true), true], ['phone with a stylus that claims to hover', C(true, true, true, true), true],
    ['iPad, fingers only', C(true, false, false), true], ['iPad with a pencil', C(true, true, false), true], ['Android tablet', C(true, false, false), true],
    ['iPad with a trackpad', C(true, true, true), false], ['touch laptop', C(true, true, true), false], ['desktop', C(false, true, true), false], ['remote desktop without a pointer', C(false, false, false), false],
  ])('%s', (_, c, out) => { expect(onlyFingers(c)).toBe(out); });
  const win = (o: { n?: object; on?: string[] }) => ({ navigator: { maxTouchPoints: 0, userAgent: '', ...o.n }, matchMedia: (q: string) => ({ matches: (o.on ?? []).some((x) => q.includes(x)) }) }) as unknown as Window & typeof globalThis;
  it('reads what the browser says', () => {
    expect(caps(win({ n: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Mobile/15E148 Safari/604.1' }, on: ['coarse'] }))).toEqual(C(true, false, false, true));
    expect(caps(win({ n: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15' }, on: ['coarse'] }))).toEqual(C(true, false, false, false));   // an iPad says it is a Mac
    expect(caps(win({ n: { maxTouchPoints: 5, userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) Mobile Safari', userAgentData: { mobile: true } }, on: ['coarse', 'fine', 'hover'] })).phone).toBe(true);
    expect(caps(win({ n: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' }, on: ['fine', 'hover'] }))).toEqual(C(false, true, true, false));
  });
  it('lets a computer straight in, without touching the page', async () => { await expect(entry(null as unknown as HTMLElement, C(true, true, true))).resolves.toBe('normal'); });
});
describe('keys', () => {
  it('ignores caps lock and shift', () => { expect(keyOf({ key: 'F', code: 'KeyF' })).toBe('f'); expect(keyOf({ key: '"', code: 'Digit2' })).toBe('2'); expect(keyOf({ key: '·', code: 'Digit3' })).toBe('3'); expect(keyOf({ key: 'End', code: 'Numpad1' })).toBe('1'); });
  it('goes by the printed letter, and by the place when there is none', () => { expect(keyOf({ key: 'a', code: 'KeyQ' })).toBe('a'); expect(keyOf({ key: 'ф', code: 'KeyA' })).toBe('a'); expect(keyOf({ key: 'Dead', code: 'KeyE' })).toBe('e'); expect(keyOf({ key: 'ñ', code: 'Semicolon' })).toBe('ñ'); });
  it('keeps named keys and does not trip on a missing code', () => { expect(keyOf({ key: 'Enter', code: 'NumpadEnter' })).toBe('enter'); expect(keyOf({ key: 'ArrowUp', code: 'ArrowUp' })).toBe('arrowup'); expect(keyOf({ key: '4' })).toBe('4'); });
  it('leaves system shortcuts alone', () => { expect(shortcut({ key: 'l', ctrlKey: true })).toBe(true); expect(shortcut({ key: 'l' })).toBe(false); });
});
describe('wheel', () => {
  it('counts a mouse notch as one, in pixels or lines', () => { expect(notches({ deltaY: 100, deltaMode: 0 }, 30)).toBe(1); expect(notches({ deltaY: -3, deltaMode: 1 }, 30)).toBe(-1); expect(notches({ deltaY: 4, deltaMode: 0 }, 400)).toBe(1); });
  it('does not turn a trackpad swipe into forty notches', () => { let n = 0; for (let i = 0; i < 40; i++) n += notches({ deltaY: 12 * (1 - i / 40), deltaMode: 0 }, i ? 16 : 900); expect(n).toBeGreaterThan(3); expect(n).toBeLessThan(9); });
});
