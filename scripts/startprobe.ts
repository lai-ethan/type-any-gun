// Start-gun probe: reads each prompt as the run's first gun (interpret + start cap) and prints its rows.
//   npx tsx scripts/startprobe.ts "prompt" ...
import { interpret } from '../src/interpret/index';
import { capStartGun } from '../src/interpret/startcap';
import type { Recipe } from '../src/recipe/schema';
import { budgetPanel } from '../src/game/hudmodel';
import { BUDGET_TOTAL } from '../src/balance/ledger';
import { nextLedger, ledgerAt } from '../src/game/gunbudget';

function rules(r: Recipe): string {
  return r.rules.map((x) => `${x.trigger}:${x.effect.kind}(p${x.effect.power.toFixed(2)} n${x.effect.count})`).join(' ');
}
function show(r: Recipe): string {
  const e = r.emitter; const p = r.projectile; const l = r.look;
  return `  "${l.name}" ${e.kind} x${e.count} sp${e.spreadDeg.toFixed(0)} rate${e.rate.toFixed(2)} mag${e.magazine}${(e.hands ?? 1) > 1 ? ` HANDS${e.hands}` : ""}${l.silent ? ' SILENT' : ''}${l.scale ? ` scale${l.scale.toFixed(2)}` : ''} | ${p.shape} ${p.model ?? '-'} thing:${p.thing ?? '-'} dmg${p.damage.toFixed(2)} size${p.size.toFixed(2)} [${p.flight.join(',')}] | ${rules(r)} | hold ${l.hold ?? '-'} body ${l.body} ${l.primary} F:${l.frame ?? '-'} B:${l.barrels ?? '-'} O:${l.object ?? '-'} M:${l.material ?? '-'}`;
}

for (const t of process.argv.slice(2).filter((x) => !x.startsWith('--'))) {
  const read = (x: string) => interpret(x, undefined, {});
  const { result, held } = await capStartGun(t, await read(t), read);
  console.log(`> ${t}`);
  console.log(show(result.recipe));
  console.log(`  rows: ${(result.readback ?? []).map((x) => `[${x.text}|${x.status}: ${x.became}]`).join(' ')}`);
  if (held.length) console.log(`  held: ${held.map((h) => `${h.text}=${h.say}`).join(', ')}`);
  if (result.readNotes.length && process.argv.includes('--notes')) console.log(`  notes: ${result.readNotes.join('; ')}`);
  const ledger = nextLedger(null, result.budget, false, BUDGET_TOTAL, result.replaced ?? []);
  const p = budgetPanel({ readback: result.readback, budget: ledgerAt(ledger, BUDGET_TOTAL) ?? undefined }, t, null, result.recipe);
  if (p) console.log(`  PANEL: ${p.items.map((i) => `${i.words} | ${i.said}`).join(' ;; ')}${p.heldWords?.length ? ` || HELD FOR LATER · ${p.heldWords.join(' · ')}` : ''}${p.later.length ? ` || ${p.later.join(' ; ')}` : ''}${p.notes.length ? ` || notes: ${p.notes.map((n) => n.said).join(' ; ')}` : ''}${p.unknown.length ? ` || NOT BUILT ${p.unknown.join(', ')}` : ''}`);
}
