// The owner's effect allowlist (allow.ts), checked over the whole vocabulary: a word that is no explicit effect word
// (ASK), no thing with one obvious effect (THING), no weapon noun and no owner-curated signature builds a gun with
// NO effect and NO flight beyond straight, whatever a reader makes of it. Then the judge's own prompts of round 12.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';
import { knowledge } from '../../src/interpret/concepts/knowledge';
import { ARCHETYPES, LEXICON } from '../../src/interpret/lexicon';
import { SIGNATURES } from '../../src/interpret/signatures';
import { ASK, ASK_DELIVERY, ASK_FLIGHT, THING, withoutNotAsk } from '../../src/interpret/allow';
import { capStartGun } from '../../src/interpret/startcap';
import { SYNONYMS } from '../../src/interpret/ladder';
import { OVERLOADED } from './overloaded';
import { powerfulUnitsOf } from '../../src/interpret/startcap';
import { powerfulExtras } from '../../src/interpret/powerful';
import { intrinsicUnit, sigUnits } from '../../src/interpret/trace';
import { signatureIn } from '../../src/interpret/signatures';
import type { Recipe } from '../../src/recipe/schema';

const gun = async (t: string): Promise<Recipe> => (await interpret(t, undefined, {})).recipe;
/** Every effect unit and every flight that is not straight (a melee swing's cut-through is the swing's own). */
const extras = (r: Recipe): string[] => [...new Set([...toName(r), ...r.projectile.flight.filter((f) => f !== 'straight' && !(f === 'piercing' && r.emitter.kind === 'melee')).map((f) => `flight:${f}`)])];

const any = (res: Iterable<RegExp>, w: string) => [...res].some((re) => new RegExp(re.source, 'i').test(w));
const WEAPON = new Set(ARCHETYPES.flatMap((a) => a.phrases));
const SIGNED = new Set(SIGNATURES.flatMap((s) => s.phrases));
/** Lexicon entries that are mechanics in themselves (a firing mode, an effect), not things or describing words. */
const MECHANIC = new Set(LEXICON.filter((e) => (e.apply.addRules?.length ?? 0) > 0 || (e.apply.projectile?.flight?.length ?? 0) > 0).flatMap((e) => e.phrases));

/** True when the word may bring an effect: an asking word, a listed thing, a weapon noun, a signature, a mechanic entry or slang for one. */
function allowed(w: string, depth = 0): boolean {
  if (WEAPON.has(w) || SIGNED.has(w) || MECHANIC.has(w)) return true;
  // A word of the curated slang table asks what it stands for ("frigid" → ice, "noxious" → poison).
  const slang = SYNONYMS.get(w)?.replace(/\*$/, '');
  if (slang && depth === 0 && allowed(slang, 1)) return true;
  const masked = withoutNotAsk(w);
  return any(Object.values(ASK), masked) || any(Object.values(ASK_FLIGHT), masked) || any(Object.values(ASK_DELIVERY), w) || any(Object.values(THING), w);
}

/** Every single word the knowledge data knows (nouns, describing words, verbs). */
function vocabulary(): string[] {
  const k = knowledge();
  const out = new Set<string>();
  for (const pos of ['n', 'a', 'v'] as const) for (const w of k.byPos[pos].keys()) if (!w.includes('_') && !w.includes(' ')) out.add(w);
  return [...out].sort();
}

describe('the effect allowlist holds over the whole vocabulary', () => {
  it('a word outside the allowlist builds no effect and no flight', async () => {
    const words = vocabulary().filter((w) => !allowed(w));
    expect(words.length).toBeGreaterThan(3000);
    const leaks: string[] = [];
    for (const w of words) {
      const x = extras(await gun(w));
      if (x.length > 0) leaks.push(`${w}: ${x.join(',')}`);
    }
    expect(leaks).toEqual([]);
  }, 600_000);

  it('300 sampled describing words, abstract nouns, places and times build no effect on a gun', async () => {
    const k = knowledge();
    const adjs = [...k.byPos.a.keys()].filter((w) => !w.includes('_') && !w.includes(' ') && !allowed(w));
    // A fixed spread over the list, so the sample is the same every run.
    const sample = Array.from({ length: 240 }, (_, i) => adjs[Math.floor((i * adjs.length) / 240)]!);
    const abstract = ['love', 'hate', 'joy', 'sadness', 'regret', 'hope', 'freedom', 'justice', 'peace', 'chaos', 'destiny', 'courage',
      'friendship', 'jealousy', 'boredom', 'nostalgia', 'today', 'tomorrow', 'yesterday', 'monday', 'friday', 'summer', 'winter', 'midnight',
      'morning', 'tower', 'castle', 'cave', 'city', 'school', 'church', 'library', 'kitchen', 'paris', 'london', 'forest', 'beach', 'desert',
      'hello', 'goodbye', 'thanks', 'please', 'bang', 'boom', 'pow', 'whoosh', 'weather', 'party', 'birthday', 'music', 'silence', 'dream',
      'nightmare', 'luckless', 'gold', 'money', 'treasure', 'king', 'queen', 'knight', 'wizard', 'princess'];
    const leaks: string[] = [];
    for (const w of [...sample, ...abstract]) for (const t of [w, `${w} gun`].filter((x) => !SIGNED.has(x))) {
      const x = extras(await gun(t));
      if (x.length > 0) leaks.push(`${t}: ${x.join(',')}`);
    }
    expect(leaks).toEqual([]);
  }, 300_000);
});

describe("the judge's round-12 prompts", () => {
  it('silent, silver, love, bang, weather, needles, greetings and towers invent no effect', async () => {
    for (const t of ['silent silver dagger thrower', 'love', 'bang', 'what is the weather', 'a thousand tiny needles', 'hello how are you today']) {
      const r = await gun(t);
      expect(r.rules.map((x) => x.effect.kind), t).toEqual([]);
      expect(r.projectile.flight.filter((f) => f !== 'straight' && f !== 'piercing'), t).toEqual([]);
    }
  }, 60_000);

  it('a rambling sentence builds its one thing (the dragon burns), never a turret from "tower" or loot from "treasure"', async () => {
    const r = await gun('a knight rides into the dragon cave and climbs the tower to find treasure');
    expect(r.rules.map((x) => x.effect.kind)).toEqual(['burn']);
  }, 30_000);

  it('a thing on the list keeps its one effect: fire burns, a bee stings, a bomb explodes, a magnet pulls', async () => {
    for (const [t, k] of [['fire gun', 'burn'], ['bee launcher', 'poison'], ['bomb launcher', 'explode'], ['magnet gun', 'pull'], ['ice gun', 'freeze'], ['tesla gun', 'shock']] as const) {
      expect((await gun(t)).rules.map((x) => x.effect.kind), t).toContain(k);
    }
  }, 60_000);

  it('the start gun of an overloaded prompt carries at most one powerful extra', async () => {
    const t = 'minigun that teleports, pierces, chain lightnings and explodes';
    const read = (x: string) => interpret(x, undefined, {});
    const { result, held } = await capStartGun(t, await read(t), read);
    expect(extras(result.recipe).length).toBeLessThanOrEqual(1);
    expect(held.length).toBeGreaterThanOrEqual(3);
  }, 60_000);
});

/** Overloaded prompts made by machine: a look, two or three effects and a weapon, in a fixed spread. */
function piled(n: number): string[] {
  const fx = ['exploding', 'teleporting', 'homing', 'bouncing', 'freezing', 'burning', 'poison', 'piercing', 'vampire', 'electric', 'sticky', 'shielded'];
  const looks = ['golden', 'tiny', 'giant', 'rusty', 'neon'];
  const nouns = ['shotgun', 'pistol', 'crossbow', 'minigun', 'bee launcher', 'snake gun', 'dragon', 'banana', 'fire gun', 'bomb launcher'];
  return Array.from({ length: n }, (_, i) => `${looks[i % 5]} ${fx[i % 12]} ${fx[(i * 5 + 3) % 12]} ${nouns[i % 10]} that ${['explodes', 'freezes', 'homes in', 'bounces', 'burns', 'poisons'][(i * 7) % 6]}`);
}

describe('the one-extra cap holds at its choke point', () => {
  /** The powerful extras of a start gun beyond its weapon's parts, its thing's one effect and a signature's nature. */
  function extrasOf(t: string, r: Recipe): string[] {
    const ws = t.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
    const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
    const own = new Set<string>(sig ? [...sigUnits(sig.sig)] : []);
    const units = powerfulUnitsOf(r).filter((u) => !own.has(u));
    const intrinsic = intrinsicUnit(units, t);
    return [...units.filter((u) => u !== intrinsic), ...powerfulExtras(r.emitter).filter((x) => x !== 'hands' || (r.emitter.hands ?? 1) > 1)];
  }
  it('every overloaded start gun (hand-written and generated) carries at most one powerful extra', async () => {
    const bad: string[] = [];
    for (const t of [...OVERLOADED, ...piled(80)]) {
      const read = (x: string) => interpret(x, undefined, {});
      const { result } = await capStartGun(t, await read(t), read);
      const x = extrasOf(t, result.recipe);
      if (x.length > 1) bad.push(`${t}: ${x.join(', ')}`);
    }
    expect(bad).toEqual([]);
  }, 600_000);
});
