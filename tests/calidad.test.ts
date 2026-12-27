import { describe, expect, it } from 'vitest';
import { Governor, cleanGpu, firstPreset, isSoftware, type State, type Verdict } from '../src/render/calidad';

const LIM = { min: 0.5, max: 1, levels: 4 }, H = { mobile: false, cores: 8, memory: 8 };
/** A pretend card: how long a frame takes for a given state, never faster than the display. */
const cost = (base: number, vsync = 16.7) => (s: State): number => Math.max(vsync, base * (0.25 + 0.75 * s.scale * s.scale) * (1 - 0.09 * s.level));
function play(g: Governor, ms: (s: State) => number, seconds: number): { log: Verdict[]; changes: number; at: number[] } {
  const log: Verdict[] = [], at: number[] = []; let t = 0; while (t < seconds * 1000) { const f = ms(g.state) * (0.97 + 0.06 * Math.abs(Math.sin(t))); t += f; const v = g.frame(f); if (v.do !== 'nada') { log.push(v); at.push(t / 1000); } } return { log, changes: log.filter((v) => v.do === 'cambiar').length, at };
}
describe('calidad automática: por dónde empezar', () => {
  const p = (gpu: string, o = {}) => firstPreset({ ...H, gpu, ...o }).preset;
  it('no arranca pesado donde no corresponde', () => {
    expect(p('Google SwiftShader')).toBe('baja'); expect(p('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe('baja'); expect(p('Adreno (TM) 740', { mobile: true })).toBe('baja'); expect(p('Apple GPU', { mobile: true })).toBe('baja');
    expect(p('Intel(R) UHD Graphics 620')).toBe('baja'); expect(p('AMD Radeon(TM) Graphics')).toBe('baja'); expect(p('NVIDIA GeForce RTX 3060', { cores: 2 })).toBe('baja');
  });
  it('aprovecha lo que hay', () => {
    expect(p('NVIDIA GeForce RTX 3060')).toBe('alta'); expect(p('AMD Radeon RX 6700 XT')).toBe('alta'); expect(p('Apple M3 Max')).toBe('alta');
    expect(p('NVIDIA GeForce GTX 1650')).toBe('media'); expect(p('Apple M1')).toBe('media'); expect(p('Intel(R) Iris(R) Xe Graphics')).toBe('media'); expect(p('')).toBe('media');
  });
  it('lee el nombre de la placa', () => {
    expect(cleanGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('NVIDIA GeForce RTX 3060'); expect(cleanGpu('ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)')).toBe('Apple M1 Pro');
    expect(cleanGpu('ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe('Intel UHD Graphics 620'); expect(cleanGpu('Mali-G78')).toBe('Mali-G78');
    expect(isSoftware('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')).toBe(true); expect(isSoftware('NVIDIA GeForce RTX 3060')).toBe(false);
  });
});
describe('calidad automática: mientras se juega', () => {
  it('si anda bien no toca nada', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, cost(12), 120); expect(r.log).toEqual([]); });
  it('primero cede nitidez, después efectos, y recién al final ofrece bajar', () => {
    const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, cost(90), 90), s = r.log.filter((v) => v.do === 'cambiar').map((v) => (v as { state: State }).state);
    expect(s[0]!.scale).toBeLessThan(1); expect(s[0]!.level).toBe(0); const firstFx = s.findIndex((q) => q.level > 0); expect(s[firstFx]!.scale).toBeCloseTo(0.72, 2); expect(s.at(-1)).toEqual({ scale: 0.5, level: 4 }); expect(r.log.at(-1)!.do).toBe('ofrecer'); expect(r.log.filter((v) => v.do === 'ofrecer').length).toBe(1);
  });
  it('para donde alcanza', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, cost(26), 40); expect(cost(26)(g.state)).toBeLessThan(20.5); expect(g.state.level).toBe(0); expect(r.log.some((v) => v.do === 'ofrecer')).toBe(false); });
  it('no sube y baja sin parar', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, cost(30), 600); expect(r.changes).toBeLessThan(18); const late = r.at.filter((t) => t > 300).length; expect(late).toBeLessThanOrEqual(6); });
  it('recupera lo que cedió cuando sobra', () => { const g = new Governor({ scale: 0.6, level: 3 }, LIM); play(g, cost(8), 200); expect(g.state).toEqual({ scale: 1, level: 0 }); });
  it('con un tope de 30 por segundo devuelve lo que sacó y se queda quieto', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, () => 33.3, 120); expect(g.state).toEqual({ scale: 1, level: 0 }); expect(r.changes).toBeLessThanOrEqual(10); expect(r.at.at(-1)).toBeLessThan(60); expect(r.log.some((v) => v.do === 'ofrecer')).toBe(false); });
  it('si el que no da es el procesador, devuelve la imagen y ofrece bajar', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), r = play(g, () => 70, 120); expect(g.state).toEqual({ scale: 1, level: 0 }); expect(r.log.filter((v) => v.do === 'ofrecer').length).toBe(1); });
  it('una pantalla que solo sabe de 60 o 30 no lo hace rendirse antes de tiempo', () => { const g = new Governor({ scale: 1, level: 0 }, LIM), c = cost(28); play(g, (s) => (c(s) > 16.7 ? 33.4 : 16.7), 60); expect(c(g.state)).toBeLessThanOrEqual(16.7); });
  it('ignora la carga, la pestaña tapada y los tirones sueltos', () => {
    const g = new Governor({ scale: 1, level: 0 }, LIM); for (let i = 0; i < 25; i++) expect(g.frame(110).do).toBe('nada'); expect(g.frame(60000).do).toBe('nada'); for (let i = 0; i < 20; i++) expect(g.frame(120).do).toBe('nada');
    const q = new Governor({ scale: 1, level: 0 }, LIM); for (let i = 0; i < 4000; i++) expect(q.frame(i % 40 ? 16.7 : 90).do).toBe('nada');
  });
  it('una pantalla rápida no lo confunde', () => { const g = new Governor({ scale: 1, level: 0 }, LIM); expect(play(g, cost(10, 6.9), 60).log).toEqual([]); });
});
