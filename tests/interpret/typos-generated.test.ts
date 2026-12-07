// Misspellings made by machine, not by hand: each of the reader's commonest words mutated the four ways
// players slip (a letter dropped, two neighbours swapped, a letter doubled, one vowel for another), read in a
// prompt as typed, must build what the right spelling builds at least 90% of the time. A mutation that is
// itself a word the reader knows is left out (a real word is never "corrected").

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { knowsWord } from '../../src/interpret/matcher';
import { lookup } from '../../src/interpret/concepts/knowledge';
import { normalize, type Recipe } from '../../src/recipe/schema';

/** The reader's commonest words, each in a prompt it is read in. */
const VOCAB: readonly (readonly [string, string])[] = [
  ['pistol', '%'], ['revolver', '%'], ['shotgun', '%'], ['rifle', 'sniper %'], ['sniper', '%'], ['minigun', '%'], ['crossbow', '%'],
  ['launcher', 'rocket %'], ['rocket', '% launcher'], ['grenade', '% launcher'], ['cannon', '%'], ['laser', '%'], ['blaster', '%'],
  ['flamethrower', '%'], ['railgun', '%'], ['bazooka', '%'], ['katana', '%'], ['sword', '%'], ['hammer', '%'], ['harpoon', '%'],
  ['boomerang', '%'], ['slingshot', '%'], ['gatling', '% gun'], ['explosive', '% pistol'], ['homing', '% pistol'], ['freezing', '% pistol'],
  ['burning', '% pistol'], ['poison', '% pistol'], ['lightning', '% rifle'], ['bouncing', '% pistol'], ['piercing', '% rifle'],
  ['vampire', '% shotgun'], ['electric', '% pistol'], ['bouncy', '% pistol'], ['giant', '% pistol'], ['silent', '% pistol'],
  ['banana', '%'], ['pizza', '%'], ['chicken', '% cannon'], ['penguin', '% launcher'], ['dragon', '% pistol'], ['spider', '% gun'],
  ['tornado', '% gun'], ['toaster', '%'], ['guitar', '%'], ['trombone', '%'], ['umbrella', '%'], ['cactus', '%'], ['pumpkin', '%'],
  ['octopus', '% launcher'], ['skeleton', '% gun'], ['golden', '% pistol'], ['purple', '% shotgun'], ['orange', '% rifle'],
  ['rainbow', '% pistol'], ['silver', '% revolver'], ['magnum', '%'], ['shotguns', 'two %'], ['missiles', 'pistol that fires %'],
  ['bullets', 'pistol that fires fast %'],
];

const VOWELS = 'aeiou';
/** The four slips of `w`, at a place chosen from the word itself (never its first letter). */
function mutations(w: string): string[] {
  const at = (k: number) => 1 + ((w.length * 7 + k * 3) % (w.length - 2));
  const out: string[] = [];
  const i = at(1);
  out.push(w.slice(0, i) + w.slice(i + 1));
  const j = at(2);
  out.push(w.slice(0, j) + w[j + 1]! + w[j]! + w.slice(j + 2));
  const k = at(3);
  out.push(w.slice(0, k) + w[k]! + w.slice(k));
  const v = [...w].findIndex((c, n) => n > 0 && VOWELS.includes(c));
  if (v > 0) out.push(w.slice(0, v) + VOWELS[(VOWELS.indexOf(w[v]!) + 1) % 5]! + w.slice(v + 1));
  // A mutation that is a real word ("canon", "hoping") is that word, never corrected.
  return [...new Set(out)].filter((m) => m !== w && !knowsWord(m) && !(['n', 'a', 'v', 'w'] as const).some((p) => lookup(m, p) !== undefined));
}

const play = (r: Recipe) => {
  const n = normalize(r);
  return JSON.stringify({ e: n.emitter, p: n.projectile, r: n.rules, f: n.look.frame ?? '', o: n.look.object ?? '' });
};

describe('machine-made misspellings build what the right spelling builds', () => {
  it('at least 90% of mutations of the top 60 words', async () => {
    await interpret('pistol', undefined, {}); // loads the knowledge base the real-word check reads
    const cases: { typo: string; right: string }[] = [];
    for (const [w, frame] of VOCAB) for (const m of mutations(w)) cases.push({ typo: frame.replace('%', m), right: frame.replace('%', w) });
    expect(cases.length).toBeGreaterThanOrEqual(40);
    const wrong: string[] = [];
    const want = new Map<string, string>();
    for (const c of cases) {
      if (!want.has(c.right)) want.set(c.right, play((await interpret(c.right, undefined, {})).recipe));
      const got = play((await interpret(c.typo, undefined, {})).recipe);
      if (got !== want.get(c.right)) wrong.push(`${c.typo} ≠ ${c.right}`);
    }
    const share = 1 - wrong.length / cases.length;
    expect(share, `${wrong.length}/${cases.length} wrong:\n${wrong.join('\n')}`).toBeGreaterThanOrEqual(0.9);
  }, 900_000);
});
