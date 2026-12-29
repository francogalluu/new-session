/**
 * The light load, for a phone that comes to play the express asado: only what its camera sees, from the small copies in public/celu
 * (made by tools/celu_livianos.py). Set once, before the first View; everything else in the game keeps the full files.
 */
export const light: { on: boolean; cast: string[] } = { on: false, cast: [] };
const SMALL = new Set(['env/qwantani_patio_1k.hdr', 'vfx/humo_columna.webp', 'vfx/humo_bocanada.webp',
  ...['carbon', 'carbon_n', 'lenas', 'lenas_n'].map((f) => `models/fuego/${f}.webp`), ...['pasto', 'pasto_n', 'pared', 'pared_n', 'revoque', 'revoque_n', 'ligustro', 'ligustro_n'].map((f) => `models/patio/${f}.webp`),
  ...['tincho', 'viejo', 'vieja', 'ruben', 'abuela', 'caro', 'primo'].map((f) => `models/people/${f}.glb`), 'models/mano3/mano.glb', 'models/perro/pancho.glb', 'models/perro/pancho.json']);   // hand and dog: tools/livianos_mano_perro.mjs
/** Where a file of public/ is fetched from: its small copy when there is one and the light load is on. */
export const asset = (path: string): string => `${import.meta.env.BASE_URL}${light.on && SMALL.has(path) ? 'celu/' : ''}${path}`;
/** Goes to the light load. Three at the table: Tincho, who walks about, and two more, different each time the page opens. */
export function goLight(rnd: () => number = Math.random, open: readonly string[] = ['viejo', 'vieja', 'ruben', 'abuela', 'caro', 'primo']): void {
  const rest = ['viejo', 'vieja', 'ruben', 'abuela', 'caro', 'primo'].filter((id) => open.includes(id)).map((id) => [rnd(), id] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  light.on = true; light.cast = ['tincho', rest[0]!, rest[1]!];
}
