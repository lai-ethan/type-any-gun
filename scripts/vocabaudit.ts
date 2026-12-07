// Vocabulary audit: reads every single vocabulary word alone and prints what it builds beyond the look
// (effects, special flights, emitter changes), one tab-separated line a word.
//   npx tsx scripts/vocabaudit.ts [--all] > out.tsv
import { interpret, toName } from '../src/interpret/index';
import { knowledge } from '../src/interpret/concepts/knowledge';
import { LEXICON, ARCHETYPES } from '../src/interpret/lexicon';
import { SIGNATURES } from '../src/interpret/signatures';
import { STARTER } from '../src/recipe/schema';

const words = new Set<string>();
const k = knowledge();
for (const pos of ['n', 'a', 'v'] as const) for (const w of k.byPos[pos].keys()) words.add(w.replace(/_/g, ' '));
for (const e of LEXICON) for (const p of e.phrases) words.add(p.replace(/\*$/, ''));
for (const e of ARCHETYPES) for (const p of e.phrases) words.add(p);
for (const s of SIGNATURES) for (const p of s.phrases) words.add(p);
const list = [...words].filter((w) => w.length > 1).sort();
for (const w of list) {
  const r = (await interpret(w, undefined, {})).recipe;
  const units = toName(r);
  const e = r.emitter;
  const em: string[] = [];
  if (e.kind !== STARTER.emitter.kind) em.push(`kind:${e.kind}`);
  if (e.count > 1) em.push(`count:${e.count}`);
  if ((e.hands ?? 1) > 1) em.push('hands');
  if (r.projectile.flight.some((f) => f === 'airdrop' || f === 'phasing')) em.push(`flight:${r.projectile.flight.join('+')}`);
  if (units.length || em.length || process.argv.includes('--all')) console.log(`${w}\t${units.join(',')}\t${em.join(',')}\t${r.cls ?? ''}\t${r.look.name}`);
}
