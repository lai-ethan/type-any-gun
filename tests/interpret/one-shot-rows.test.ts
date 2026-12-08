// A gun fires one kind of thing (index.sayOneShot): in a prompt of several things, only the words of the thing fired
// say "<THING> SHOT"; every other thing word says what of its own was built, or NOT BUILT. Never two words claiming
// the same built shot. Generated over pairs and triples of things, with and without a weapon.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';

const read = (t: string) => interpret(t, undefined, {});

const THINGS = ['rocket', 'bomb', 'bees', 'cats', 'fireballs', 'snowballs', 'arrows', 'toasters', 'sharks', 'bananas', 'wasps', 'spiders'];
const WEAPONS = ['', ' laser', ' shotgun', ' pistol'];

const cases: string[] = [];
for (let i = 0; i < THINGS.length; i++) for (let j = i + 1; j < THINGS.length; j += 3) {
  cases.push(`${THINGS[i]} ${THINGS[j]}${WEAPONS[(i + j) % WEAPONS.length]}`);
  const k = (j + 4) % THINGS.length;
  if (k !== i && k !== j) cases.push(`${THINGS[i]} ${THINGS[j]} ${THINGS[k]}${WEAPONS[(i + k) % WEAPONS.length]}`);
}
cases.push('rocket bomb bees fire ice laser split bounce');

describe('only the thing fired says it is the shot', () => {
  it.each(cases)('%s', async (t) => {
    const { result } = await capStartGun(t, await read(t), read);
    const rows = result.readback ?? [];
    const claims = new Map<string, string[]>();
    for (const x of rows) for (const p of x.became.split(' · ')) {
      const m = / ?([A-Z' -]+) SHOT$/.exec(p);
      if (m && !/^(?:SMALLER|BIGGER|FASTER|SLOWER|NEW|QUIET)$/.test(m[1]!)) claims.set(m[1]!, [...(claims.get(m[1]!) ?? []), x.text]);
    }
    for (const [thing, words] of claims) {
      // Each claim of a shot comes from one phrase only.
      expect(new Set(words).size, `${t}: ${thing} SHOT claimed by ${words.join(', ')}`).toBe(1);
    }
    // Every typed thing word has a row that says something (built, LATER, or NOT BUILT).
    for (const w of t.split(' ')) {
      const row = rows.find((x) => x.text.toLowerCase().split(/\s+/).includes(w));
      expect(row, `${t}: ${w}`).toBeDefined();
      expect(row!.status === 'filler' && row!.became === '', `${t}: ${w} silent`).toBe(false);
    }
  }, 30_000);
});
