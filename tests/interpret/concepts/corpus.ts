// Deterministic samples of the knowledge base for the generated tests.
import { knowledge } from '../../../src/interpret/concepts/knowledge';

/** Every `step`-th headword of a part of speech (sorted), up to `n`. */
export function sample(pos: 'n' | 'v' | 'a', n: number, offset = 0): string[] {
  // Body parts are left out: "my trunk" / "a trunk" rightly become the body, not a payload
  // (body readings have their own tests in ideas.ts).
  const heads = [...new Set([...knowledge().byPos[pos].values()])]
    .filter((e) => pos !== 'n' || !e.chain.includes('body part')).map((e) => e.word).sort();
  const step = Math.max(1, Math.floor(heads.length / n));
  const out: string[] = [];
  for (let i = offset % step; i < heads.length && out.length < n; i += step) out.push(heads[i]!);
  return out;
}

export const TEMPLATES: readonly string[] = [
  '{m} {n} launcher', 'throw {m} {n} at them', '{m} {n} gun', 'spray {m} {n}', '{m} {n} hose', '{m} {n} cannon',
  'gun that shoots {m} {n}', '{m} {n} trap', 'rain {m} {n}', '{m} {n} ray', 'a {m} {n}', '{m} {n} bazooka',
  'fling {m} {n}', '{m} {n} blaster', 'lob {m} {n}', '{m} {n} catapult', 'shoot {m} {n}', '{m} {n} slingshot',
  'my {m} {n}', '{m} {n} staff',
];

/** 2,000 delivery × noun × modifier combos. */
export function combos(): string[] {
  const nouns = sample('n', 100);
  const mods = sample('a', 100, 3);
  const out: string[] = [];
  TEMPLATES.forEach((t, ti) => {
    nouns.forEach((n, ni) => out.push(t.replace('{m}', mods[(ni * 7 + ti * 13) % mods.length]!).replace('{n}', n).replace(/\s+/g, ' ').trim()));
  });
  return out;
}
