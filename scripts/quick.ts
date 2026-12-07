// Quick reading: each prompt's name, emitter, flights and rules (matcher + interpret, no start cap).
//   npx tsx scripts/quick.ts "prompt" ...
import { interpret } from '../src/interpret/index';

for (const t of process.argv.slice(2)) {
  const res = await interpret(t, undefined, {});
  const r = res.recipe;
  const rules = r.rules.map((x) => `${x.trigger}:${x.effect.kind}${x.of ? `(${x.of})` : ''}`).join(' ');
  console.log(`${t.padEnd(44)} | ${r.look.name} | ${r.emitter.kind}x${r.emitter.count} | [${r.projectile.flight.join(',')}] | ${rules}`);
  if (process.argv.includes('--rows')) console.log(`   ${(res.readback ?? []).map((x) => `[${x.text}|${x.status}: ${x.became}]`).join(' ')}`);
}
