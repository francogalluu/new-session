/** Tool and control icons, 48x48, drawn as brush strokes so they belong to the same sign painter. */
import { stroke, svgEl, P } from './brush';

/** f = filled shape path, s = "width:points" strokes separated by ';'. */
const I: Record<string, { s?: string; f?: string }> = {
  // long tongs, slightly open, tips down-left
  pinza: { s: '3.6:41,4 26,12 13,23 5,33 8,37;3.6:44,7 35,21 24,33 14,42 10,39;5:38,3 45,4 45,10;2.4:28,13 33,21' },
  // flat shovel with ember
  pala: { s: '3.4:44,4 33,15 22,26;3:40,3 45,8', f: 'M20 21 L28 29 L20 41 Q15 45 10 44 Q5 43 5 38 Q4 33 9 29 Z' },
  // pinch of coarse salt falling from a small bowl
  sal: { s: '3.6:6,12 24,15 42,12;3.6:7,13 13,25 24,28 35,25 41,13;4:14,35 16,38;4:23,33 25,36;4:32,35 34,38;4:18,42 20,45;4:28,42 30,45' },
  // hand fan
  abanico: { s: '3.4:5,25 10,13 24,7 38,13 43,25;2.6:5,25 24,41;2.4:13,13 24,41;2.4:24,8 24,41;2.4:35,13 24,41;2.6:43,25 24,41;2.4:13,30 18,25 24,23 30,25 35,30;4:23,41 24,45' },
  // open hand, palm down over the heat
  mano: { s: '3:15,30 9,23 5,21 4,25 11,35 17,43 32,43 37,34 38,18 36,14 33,18 32,26;3:32,26 32,9 29,5 26,9 26,24;3:26,24 25,6 22,3 19,7 20,24;3:20,24 18,11 15,8 13,12 15,30' },
  // cook's knife
  cuchillo: { s: '6.4:45,4 34,15', f: 'M28 15 L34 21 Q29 37 3 46 Q12 32 28 15 Z' },
  manija: { s: '3.8:3,38 21,38;4.6:19,41 28,11;7:27,12 44,12;2.8:36,24 38,31 36,38 31,42;2.8:32,28 36,23 41,27' },
  diario: { s: '3.2:14,14 24,8 34,13 39,24 34,35 23,39 12,34 8,23 14,14;2.4:14,14 21,20 34,13;2.4:21,20 19,30 12,34;2.4:19,30 29,29 34,35;2.4:29,29 32,22 39,24' },
  astillas: { s: '3:8,36 34,10;3:14,40 38,18;3:7,26 40,30;3:16,9 28,40;2.4:30,8 20,38' },
  fosforo: { s: '3.4:10,40 28,20;4:28,20 26,13 32,6 36,14 34,21 28,20;2.2:31,17 32,12' },
  lenio: { s: '3.4:9,20 32,11 38,12;3.4:14,38 38,28;3.4:9,20 5,26 7,34 14,38 17,31 15,23 9,20;3:10,26 12,31;3.4:38,12 43,19 38,28;2.4:21,22 32,18;2.4:22,28 28,26' },
  pausa: { s: '5.4:16,8 16,40;5.4:32,8 32,40' },
  sigue: { f: 'M14 7 Q13 24 14 41 Q28 34 40 24 Q28 13 14 7 Z' },
  termo: { s: '3:19,30 19,8 24,4 29,8 29,30;3:19,30 14,37 18,44 24,45 30,44 34,37 29,30;5:24,38 24,20;8:23,37 25,38' },
};
export type IconName = 'pinza' | 'pala' | 'sal' | 'abanico' | 'mano' | 'cuchillo' | 'manija' | 'lenio' | 'diario' | 'astillas' | 'fosforo' | 'pausa' | 'sigue' | 'termo';
export function icon(name: IconName): SVGSVGElement {
  const s = svgEl('svg', { viewBox: '0 0 48 48', class: 'eh-i', 'aria-hidden': 'true', focusable: 'false' });
  const d = I[name]!;
  let p = d.f ?? '';
  for (const q of (d.s ?? '').split(';').filter(Boolean)) {
    const [w, pts] = q.split(':') as [string, string];
    p += stroke(P(pts), { width: Number(w), contrast: 0.25, taperOut: 0.12, wobble: 0.3 });
  }
  s.append(svgEl('path', { d: p }));
  return s;
}
