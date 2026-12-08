// Start-gun probe: reads each prompt as the run's first gun (interpret + start cap) and prints its rows.
//   npx tsx scripts/startprobe.ts "prompt" ...
//   npx tsx scripts/startprobe.ts --audit [things ...]   one line per thing (the judge's audit list by default): handling,
//                                                         effects, the thing's row; P marks the plain pistol's exact handling
import { interpret } from '../src/interpret/index';
import { capStartGun } from '../src/interpret/startcap';
import type { Recipe } from '../src/recipe/schema';
import { budgetPanel } from '../src/game/hudmodel';
import { BUDGET_TOTAL } from '../src/balance/ledger';
import { nextLedger, ledgerAt } from '../src/game/gunbudget';
import { STARTER } from '../src/recipe/schema';
import { NATURE_AUDIT } from '../tests/interpret/nature-things';

function rules(r: Recipe): string {
  return r.rules.map((x) => `${x.trigger}:${x.effect.kind}(p${x.effect.power.toFixed(2)} n${x.effect.count})`).join(' ');
}
function show(r: Recipe): string {
  const e = r.emitter; const p = r.projectile; const l = r.look;
  return `  "${l.name}" ${e.kind} x${e.count} sp${e.spreadDeg.toFixed(0)} rate${e.rate.toFixed(2)} mag${e.magazine}${(e.hands ?? 1) > 1 ? ` HANDS${e.hands}` : ""}${l.silent ? ' SILENT' : ''}${l.scale ? ` scale${l.scale.toFixed(2)}` : ''} | ${p.shape} ${p.model ?? '-'} thing:${p.thing ?? '-'} dmg${p.damage.toFixed(2)} size${p.size.toFixed(2)} [${p.flight.join(',')}] | ${rules(r)} | hold ${l.hold ?? '-'} body ${l.body} ${l.primary} F:${l.frame ?? '-'} B:${l.barrels ?? '-'} O:${l.object ?? '-'} M:${l.material ?? '-'}`;
}

/** The plain pistol's exact handling (kind, rate, magazine, shots, shot speed, size, drop). */
function pistolHandling(r: Recipe): boolean {
  const e = r.emitter, p = r.projectile, s = STARTER;
  return e.kind === s.emitter.kind && e.rate === s.emitter.rate && e.magazine === s.emitter.magazine && e.count === s.emitter.count
    && p.speed === s.projectile.speed && p.size === s.projectile.size && p.gravity === s.projectile.gravity;
}

async function audit(things: readonly string[]): Promise<void> {
  let same = 0;
  for (const t of things) {
    const read = (x: string) => interpret(x, undefined, {});
    const { result } = await capStartGun(t, await read(t), read);
    const r = result.recipe, e = r.emitter, p = r.projectile;
    const pistol = pistolHandling(r);
    if (pistol) same++;
    const h = `${e.kind} rate${e.rate.toFixed(2)} mag${e.magazine} x${e.count} speed${p.speed.toFixed(0)} size${p.size.toFixed(2)} drop${p.gravity.toFixed(2)} dmg${p.damage.toFixed(1)}`;
    const fx = [...p.flight.filter((f) => f !== 'straight'), ...r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)].join(',') || '-';
    console.log(`${pistol ? 'P' : ' '} ${t.padEnd(14)} ${r.look.name.padEnd(22)} ${h.padEnd(66)} ${fx.padEnd(24)} ${(result.readback ?? []).map((x) => x.became).join(' | ')}`);
  }
  console.log(`pistol-identical handling: ${same}/${things.length}`);
}

const words = process.argv.slice(2).filter((x) => !x.startsWith('--'));
if (process.argv.includes('--audit')) await audit(words.length > 0 ? words : NATURE_AUDIT);
else for (const t of words) {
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
