// Probe: how the reader turns phrases (and edits) into guns.
//   npx tsx scripts/probe.ts "phrase" ["base >> edit" ...] [--arm]
// "a >> b >> c" reads a, then b as an edit on it, then c. --arm also fits each to room 1 and measures it.
import { interpret } from '../src/interpret/index';
import { arm } from '../src/game/arm';
import { measure } from '../src/balance/range';
import type { Recipe } from '../src/recipe/schema';

const args = process.argv.slice(2);
const ARM = args.includes('--arm');

function rules(r: Recipe, d = 0): string {
  return r.rules.map((x) => `${x.trigger}:${x.effect.kind}(p${x.effect.power.toFixed(2)} r${x.effect.radius.toFixed(1)} n${x.effect.count})${x.effect.child && d < 1 ? `{${x.effect.child.emitter.kind} ${x.effect.child.projectile.model ?? x.effect.child.projectile.glyph} ${rules(x.effect.child, d + 1)}}` : ''}`).join(' ');
}
export function show(r: Recipe): string {
  const e = r.emitter; const p = r.projectile;
  return `  "${r.look.name}" ${e.kind} x${e.count} sp${e.spreadDeg.toFixed(0)} rate${e.rate.toFixed(2)} mag${e.magazine} rl${e.reloadS.toFixed(2)} ch${e.chargeS.toFixed(2)}${e.trap ? ' TRAP' : ''}${r.cls ? ` cls:${r.cls}` : ''}${r.look.glow ? ' GLOW' : ''}${r.look.silent ? ' SILENT' : ''}${r.look.scale ? ` scale${r.look.scale.toFixed(2)}` : ''} | ${p.shape}${p.glyph ? `'${p.glyph}'` : ''} ${p.model ?? '-'} dmg${p.damage.toFixed(2)} spd${p.speed.toFixed(0)} size${p.size.toFixed(2)} [${p.flight.join(',')}] | ${rules(r)} | hold ${r.look.hold ?? '-'} body ${r.look.body} trail ${r.look.trail ?? "-"} ${r.look.primary} F:${r.look.frame ?? "-"} B:${r.look.barrels ?? "-"} A:${(r.look.attach ?? []).join("+")} O:${r.look.object ?? "-"} P:${r.look.paint ?? "-"}${process.argv.includes("--desc") ? `\n  "${r.description}"` : ""}`;
}
for (const a of args.filter((x) => !x.startsWith('--'))) {
  let prev: Recipe | undefined;
  for (const step of a.split('>>').map((s) => s.trim())) {
    const res = await interpret(step, prev, {});
    console.log(`${prev ? '  >> ' : ''}${step}`);
    console.log(show(res.recipe));
    if (res.readNotes.length) console.log(`  notes: ${res.readNotes.join('; ')}`);
    if ((res as { noChange?: string }).noChange) console.log(`  NOCHANGE: ${(res as { noChange?: string }).noChange}`);
    if (args.includes('--read')) {
      console.log(`  read: ${(res.readback ?? []).map((x) => `[${x.text}|${x.status}${x.became ? `: ${x.became}` : ''}]`).join(' ')}`);
      const b = res.budget;
      if (b) console.log(`  budget ${b.spent}/${b.total}: ${b.items.map((i) => `${i.words} ${i.cost > 0 ? '+' : ''}${i.cost} (${i.kind})`).join(' · ')}`);
      console.log(`  ms ${res.ms.toFixed(0)}`);
    }
    if (ARM) { const g = arm(res.recipe); const m = measure(g); console.log(`  armed: dps ${m.dps.toFixed(1)}${show(g).split('\n')[0]}`); }
    prev = res.recipe;
  }
}
