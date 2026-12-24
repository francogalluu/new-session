/** Recording script for real people: one line per row, tab separated, ready for a spreadsheet. */
import { LINES, TRIGGERS } from './lines';
import { NAMES } from './types';
import { VERDICT_PHRASES } from './verdict';

const OUTCOME: Record<string, string> = {
  incendio: 'quemada y con varias llamaradas', despareja: 'quemada afuera y cruda adentro', cruda: 'cruda', quemada: 'quemada', reseca: 'reseca', pasada: 'pasada de punto', salada: 'demasiado salada', sosa: 'sin sal',
  palida: 'sin costra', apurada: 'cortada sin descansar', tardia: 'muy tarde', floja: 'salió más o menos', bien: 'salió bien', gloria: 'salió perfecto',
};
export function exportScript(): string {
  const desc = new Map(TRIGGERS.map((t) => [t.id, t.desc])), answers = new Map<string, string>();
  for (const l of LINES) { if (l.then) answers.set(l.then, l.text); for (const r of l.replies ?? []) answers.set(r.then, r.label); }
  const rows = LINES.map((l) => [l.id, NAMES[l.who], l.trigger ? desc.get(l.trigger) ?? l.trigger : `Le contesta a: "${answers.get(l.id) ?? ''}"`, l.text]);
  for (const p of VERDICT_PHRASES) rows.push([p.id, NAMES[p.who], `Veredicto final: ${OUTCOME[p.outcome]}`, p.text]);
  return ['id\tpersonaje\tcuándo\ttexto', ...rows.map((r) => r.map((c) => c.replace(/[\t\n]+/g, ' ')).join('\t'))].join('\n') + '\n';
}
