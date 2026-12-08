// Names in the player's own words (typedname.ts), generated over 200+ prompts: every word of a new gun's name is a
// word typed (spelt right, any plural), the name word of an effect the gun has, a role noun (one at most), a maker's
// kind, or a count; never a negator, a verb, a quantity word or filler. Plus counts (magazine, huge counts) and chatter.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { EFFECT_ADJ, FLIGHT_ADJ, singular } from '../../src/interpret/name';
import { SIGNATURES } from '../../src/interpret/signatures';
import { ARCHETYPES } from '../../src/interpret/lexicon';
import { capStartGun } from '../../src/interpret/startcap';

const read = (t: string) => interpret(t, undefined, {});

const MODS = ['', 'tiny', 'giant', 'red', 'freezing', 'explosive', 'homing', 'golden', 'rusty', 'silent'];
const HEADS = ['pistol', 'shotgun', 'bee launcher', 'banana', 'crossbow', 'toaster', 'snake gun', 'minigun', 'violin', 'boomerang axe launcher',
  'dagger thrower', 'rubber duck', 'sword', 'laser harpoon', 'uzi', 'frisbee', 'cat cannon', 'wooden spoon', 'fish', 'pineapple'];
const TAILS = ['', ' that bounces', ' that does not explode', ' but not a rifle'];

/** Every generated prompt: a modifier × a head × a tail, spread so the list stays near 200. */
function prompts(): string[] {
  const out: string[] = [];
  let i = 0;
  for (const m of MODS) for (const h of HEADS) for (const t of TAILS) {
    if (i++ % 4 !== 0) continue;
    out.push(`${m ? `${m} ` : ''}${h}${t}`);
  }
  return out;
}

const ROLE = /^(?:gun|launcher|blaster|shooter|thrower|cannon|spitter|lobber|toss|hose|spray|ray|dropper|layer|spawner|summoner|scattergun|burster)$/i;
const ALLOWED = new Set(['gun', 'twin', 'double', 'triple', 'quad', 'of', 'the', 'smg', 'pistol', 'rifle', 'sniper', 'shotgun', 'revolver', 'shaped',
  ...Object.values(EFFECT_ADJ).map((w) => w.toLowerCase()), ...Object.values(FLIGHT_ADJ).map((w) => w.toLowerCase()),
  ...SIGNATURES.flatMap((s) => s.name.toLowerCase().split(/\s+/)), ...ARCHETYPES.flatMap((a) => (a.name ?? '').toLowerCase().split(/\s+/))]);
const NEVER = /^(?:not|no|never|does|doesnt|without|but|that|bounces|explodes|one|single|a|an|the|and|thousand|hello)$/i;

const typedOk = (w: string, typed: string[]): boolean => {
  const n = w.toLowerCase();
  return n.split('-').every((p) => typed.some((t) => t === p || singular(t) === singular(p) || (p.length >= 4 && t.length >= 4 && (t.startsWith(p.slice(0, 4)) || p.startsWith(t.slice(0, 4))))));
};

describe('a new gun is named in the words typed', () => {
  const all = prompts();
  it('there are 200 prompts', () => expect(all.length).toBeGreaterThanOrEqual(200));
  it('every name word is typed, an effect it has, one role noun, a kind or a count; never a negator, verb or filler', async () => {
    const bad: string[] = [];
    for (const t of all) {
      const name = (await read(t)).recipe.look.name;
      const typed = t.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      const ws = name.split(/\s+/);
      if (ws.filter((w) => ROLE.test(w)).length > 1) bad.push(`${t} → ${name}: two role nouns`);
      for (const w of ws) {
        if (NEVER.test(w) && !(w.toLowerCase() === 'the' && ws[0] === w)) bad.push(`${t} → ${name}: "${w}"`);
        else if (!typedOk(w, typed) && !ALLOWED.has(w.toLowerCase()) && !ROLE.test(w) && !/^\d+$/.test(w)) bad.push(`${t} → ${name}: "${w}" not typed`);
      }
    }
    expect(bad).toEqual([]);
  }, 300_000);

  it("the judge's names: no doubled role noun, no verb, no quantity word, the typed weapon kept", async () => {
    const cases: [string, RegExp, RegExp][] = [
      ['dagger thrower launcher', /^Dagger (?:Thrower|Launcher)$/, /Thrower Launcher/],
      ['gun that does not explode', /^Gun$/, /Not|Explode/],
      ['one single enormous bullet', /Enormous/, /One|Single/],
      ['7 shotguns taped together', /7 Shotguns|Taped/, /Akimbo/],
      ['a thousand tiny needles', /Needle/, /Venomous|Thousand/],
      ['boomerang axe launcher', /^Boomerang Axe Launcher$/, /Axe Boomerang/],
      ['silent silver dagger thrower', /Dagger/, /Burning/],
    ];
    for (const [t, want, never] of cases) {
      const n = (await read(t)).recipe.look.name;
      expect(n, t).toMatch(want);
      expect(n, t).not.toMatch(never);
    }
  }, 60_000);

  it('a maker name keeps the house name, and its base row says the kind ("UZI · SMG")', async () => {
    const r = await read('uzi');
    expect(r.recipe.look.name).toBe('SMG');
    expect(r.readback!.some((x) => /UZI · SMG/.test(x.became))).toBe(true);
  }, 30_000);
});

describe('counts', () => {
  it.each([['10 round revolver', 10], ['a 30 round rifle', 30], ['50 round minigun', 50], ['revolver with a 10 round magazine', 10], ['clip of 20 pistol', 20], ['6 shot revolver', 6]] as const)(
    '%s: a magazine of %i, never a shot count', async (t, n) => {
      const r = (await read(t)).recipe;
      expect(r.emitter.magazine).toBe(n);
      expect(r.emitter.count).toBeLessThanOrEqual(3);
    }, 30_000);

  it('a huge count is a thousand, ×3 now and the most later, said whole on its row', async () => {
    const t = 'a thousand tiny needles';
    const { result } = await capStartGun(t, await read(t), read);
    expect(result.recipe.emitter.count).toBe(3);
    // Needles pierce (their one obvious effect, allow.ts THING), said after the count.
    expect(result.readback!.some((x) => /^1000 NEEDLES · ×3 NOW · ×\d+ MAX LATER(?: · PIERCING)?$/.test(x.became))).toBe(true);
  }, 30_000);
});

describe('chatter builds the plain gun, every word not built', () => {
  it.each(['what is the weather', 'hello how are you today', 'hi', 'is it raining', 'why is the sky blue', 'good morning'])('%s', async (t) => {
    const r = await read(t);
    expect(r.recipe.look.name).toBe('Gun');
    expect(r.recipe.rules).toEqual([]);
    expect(r.recipe.projectile.flight).toEqual(['straight']);
    expect(r.recipe.emitter.kind).toBe('single');
    expect(r.readback!.some((x) => x.status === 'unknown')).toBe(true);
  }, 30_000);

  it('a question about a gun is still read: "how do i make a gun that shoots bees"', async () => {
    expect((await read('how do i make a gun that shoots bees')).recipe.projectile.thing).toBe('bee');
  }, 30_000);
});
