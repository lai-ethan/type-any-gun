// The mechanics sweep (tests/interpret/sweep.ts) run in full, and every prompt it
// caught failing before as a literal case, so a regression names the prompt.
import { describe, expect, it } from 'vitest';
import { matchDetailed, matchRecipe } from '../../src/interpret/matcher';
import { budgetForRoom, fitToBudget } from '../../src/balance/budget';
import { calibrate } from '../../src/balance/range';
import { CHARGE_MIN_S, normalize, type Recipe } from '../../src/recipe/schema';
import { EDIT_BASES, allRows, collisions, editFault, editPairs, unseen, damageCheck, damageFails, missing, signature, unsaid } from './sweep';

const spawnChild = (r: Recipe): Recipe | undefined => r.rules.find((x) => x.effect.kind === 'spawn' && x.effect.child)?.effect.child;

describe('the sweep, in full', () => {
  const all = allRows();
  const rows: { prompt: string; meant: string; recipe: Recipe }[] = [];

  it('has at least 1500 prompts: weapon nouns in combination, free-form, new vocabulary, conditions, several ideas, typos and slang', async () => {
    expect(all.length).toBeGreaterThanOrEqual(1500);
    for (const p of all) rows.push({ ...p, recipe: await matchRecipe(p.prompt) });
  }, 60_000);

  it('(a) every mechanic word builds its mechanic (a typo or slang word: what it means)', () => {
    const bad = rows.map((x) => [x.prompt, missing(x.meant, x.recipe)] as const).filter(([, m]) => m.length > 0);
    expect(bad).toEqual([]);
  });

  it('(b) no two prompts naming different mechanics build the same gun', () => {
    expect(collisions(rows.map((x) => ({ prompt: x.meant, recipe: x.recipe })))).toEqual([]);
  });

  it('(c) every gun fitted to room 1 damages a dummy at 10 m, and at 25 m unless short-range by design', () => {
    const bad = rows.filter((x) => damageFails(damageCheck(x.recipe))).map((x) => x.prompt);
    expect(bad).toEqual([]);
  }, 30_000); // 1,539 guns, each fired at a dummy: seconds under a loaded parallel run

  it('(e) every rule of every gun shows itself when its trigger fires', () => {
    const bad = rows.map((x) => [x.prompt, unseen(x.recipe)] as const).filter(([, u]) => u.length > 0);
    expect(bad).toEqual([]);
  });

  it('(f) every word is read: nothing unread, a read note for each word outside the lexicon', async () => {
    const bad: string[] = [];
    for (const x of rows) {
      const d = await matchDetailed(x.prompt);
      if (d.unreadWords.length > 0) bad.push(x.prompt);
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it('(d) every description names every mechanic of its gun', () => {
    // A gun with six rules or more has more to say than 140 characters hold: describe() cuts it with an ellipsis by design.
    const bad = rows.map((x) => fitToBudget(x.recipe, 100)).filter((r) => unsaid(r).length > 0 && !(r.rules.length >= 6 && r.description.includes('…')))
      .map((r) => [r.look.name, unsaid(r), r.description]);
    expect(bad).toEqual([]);
  });
});

/** Prompts that missed a mechanic word before this sweep's fixes (check (a)). */
const MISSED_A: readonly string[] = [
  'charged pistol', 'pistol that gets stronger the lower my health', 'acid burst fire pistol', 'burst fire revolver',
  'revolver whose bullets speed up', 'revolver that knocks enemies back', 'rapid fire magnum',
  'magnum that shoots through walls', 'hold to charge ricochet magnum', 'derringer that calls in an airstrike',
  'wind up magnetic derringer', 'acid shotgun that gets stronger the lower my health', 'full auto gravity shotgun',
  'shrinking hold to charge shotgun', 'hold to charge double barrel', 'vampire double barrel whose bullets speed up',
  'charged homing double barrel', 'freezing wind up double barrel', 'wind up sniper rifle',
  'holy sniper rifle that shoots through walls', 'burst fire bouncing sniper rifle', 'explosive full auto sniper rifle',
  'full auto musket', 'musket that gets stronger the lower my health', 'musket that knocks enemies back',
  'lava musket that calls in an airstrike', 'rapid fire piercing musket', 'burning charged musket', 'lava railgun',
  'magnetic railgun', 'charged railgun', 'explosive homing railgun', 'railgun whose bullets speed up',
  'railgun that makes enemies float', 'railgun that heals me when I reload',
  'shrinking railgun that swaps places with the target', 'railgun that fires smaller grenade launchers',
  'akimbo splitting railgun', 'electric burst fire railgun', 'sticky railgun that pulls enemies in', 'shrinking gauss rifle',
  'gravity gauss rifle', 'burst fire gauss rifle', 'burning bouncing gauss rifle', 'gauss rifle that shoots through walls',
  'gauss rifle that slows time on hit', 'gauss rifle that freezes enemies on hit',
  'freezing gauss rifle that chains lightning between enemies', 'gauss rifle that fires smaller ray guns',
  'double boomerang gauss rifle', 'poison rapid fire gauss rifle', 'orbiting gauss rifle that teleports me where it lands',
  'minigun that calls in an airstrike', 'hold to charge sticky minigun',
  'ricochet minigun that gets stronger the lower my health', 'burning gatling gun that knocks enemies back',
  'wind up orbiting gatling gun', 'magnetic gatling gun whose bullets speed up', 'holy hold to charge machine gun',
  'gravity machine gun that shoots through walls', 'hold to charge smg', 'charged magnetic smg', 'lava wind up smg',
  'homing smg that calls in an airstrike', 'wind up uzi', 'uzi that knocks enemies back',
  'uzi that gets stronger the lower my health', 'burst fire gravity uzi', 'tommy gun whose bullets speed up',
  'freezing charged tommy gun', 'charged assault rifle', 'assault rifle that shoots through walls',
  'burst rifle that calls in an airstrike', 'boomerang burst rifle that knocks enemies back',
  'carbine that fires smaller gauss rifles', 'hold to charge splitting carbine', 'wind up boomerang grenade launcher',
  'mortar that gets stronger the lower my health', 'full auto sticky mortar', 'acid hold to charge mortar',
  'hold to charge rocket launcher', 'rocket launcher whose bullets speed up', 'rocket launcher that knocks enemies back',
  'charged orbiting rocket launcher', 'vampire wind up rocket launcher', 'wind up missile launcher',
  'missile launcher that shoots through walls', 'burst fire ricochet missile launcher', 'holy full auto missile launcher',
  'full auto bazooka', 'bazooka that calls in an airstrike', 'rapid fire magnetic bazooka', 'lava charged bazooka',
  'charged laser', 'acid laser that gets stronger the lower my health', 'shrinking burst fire laser', 'burst fire blaster',
  'vampire blaster whose bullets speed up', 'holy ray gun that shoots through walls', 'hold to charge bouncing ray gun',
  'plasma rifle that gets stronger the lower my health', 'plasma rifle that knocks enemies back',
  'lava plasma rifle that calls in an airstrike', 'plasma rifle that fires smaller flak cannons',
  'wind up piercing plasma rifle', 'bow whose bullets speed up', 'bow that fires smaller blowguns', 'full auto splitting bow',
  'crossbow that shoots through walls', 'cannon that calls in an airstrike', 'burst fire sticky cannon', 'acid full auto cannon',
  'ricochet cannon that gets stronger the lower my health', 'full auto hand cannon',
  'burning hand cannon that knocks enemies back', 'rapid fire orbiting hand cannon', 'vampire charged hand cannon',
  'magnetic hand cannon whose bullets speed up', 'burning flak cannon', 'piercing flak cannon', 'charged flak cannon',
  'acid boomerang flak cannon', 'flak cannon that chains lightning between enemies', 'flak cannon that charms enemies',
  'flak cannon that pulls enemies in', 'electric flak cannon that makes enemies float',
  'flak cannon that fires smaller plasma rifles', 'akimbo ricochet flak cannon', 'holy burst fire flak cannon',
  'gravity flak cannon that shoots through walls', 'burst fire flamethrower', 'homing flamethrower that calls in an airstrike',
  'water gun that gets stronger the lower my health', 'hold to charge gravity water gun', 'slingshot whose bullets speed up',
  'wind up homing slingshot', 'wand that shoots through walls', 'explosive hold to charge wand', 'hold to charge nail gun',
  'nail gun that calls in an airstrike', 'charged piercing nail gun', 'burning wind up nail gun',
  'boomerang nail gun that knocks enemies back', 'burst fire splitting harpoon gun', 'electric full auto harpoon gun',
  'gun that shoots faster the lower my health', 'burst fire smg', 'railgun that pierces everything', 'flak cannon',
  'bouncing betty', 'airstrike', 'orbital laser', 'bullets that split when they hit a wall', 'sword that shoots beams',
  'holy water pistol', 'flamethrower that leaves fire on the ground', 'bullets that speed up', 'accelerating bullets',
  'ghost bullets that go through walls', 'wallhack rifle', 'phasing sniper', 'artillery strike', 'call down meteors',
  'bombs from the sky', 'orbital strike cannon', 'rain of arrows', 'gun that gets stronger as I get hurt',
  'berserker axe that hits harder the lower my health', 'desperation pistol', 'last stand shotgun', 'no reload smg',
];

/** Prompts whose gun did no damage at 10 m before (check (c)). */
const NO_DAMAGE_C: readonly string[] = ['boomerang laser', 'boomerang water gun', 'katana'];

/** Prompts whose description missed a mechanic before (check (d)). */
const UNSAID_D: readonly string[] = [
  'shrinking bow that swaps places with the target', 'freezing crossbow that chains lightning between enemies',
  'explosive cannon that leaves a poison cloud', 'ricochet cannon that gets stronger the lower my health',
];

/** Groups of prompts that built the same gun before though they name different mechanics (check (b)). */
const COLLIDED_B: readonly (readonly string[])[] = [
  ['bouncing revolver', 'bouncing betty', 'frisbee gun'],
  ['revolver that knocks enemies back', 'a gun that shoots cats', 'a gun that shoots fish', 'banana gun', 'money gun', 'golden gun', 'desperation pistol'],
  ['piercing magnum', 'magnum that shoots through walls'],
  ['double shotgun', 'double barrel', 'last stand shotgun'],
  ['sniper rifle that teleports me where it lands', 'phasing sniper'],
  ['railgun whose bullets speed up', 'gauss rifle that shoots through walls', 'railgun that pierces everything'],
  ['piercing missile launcher', 'missile launcher that shoots through walls'],
  ['vampire blaster whose bullets speed up', 'vampire ray gun'],
  ['orbiting ray gun', 'orbital laser'],
  ['flak cannon', 'artillery strike'],
];

describe('prompts the sweep caught, fixed', () => {
  it.each(MISSED_A)('%s builds every mechanic it names', async (p) => {
    expect(missing(p, await matchRecipe(p))).toEqual([]);
  });

  it.each(NO_DAMAGE_C)('%s damages a dummy at 10 m', async (p) => {
    expect(damageFails(damageCheck(await matchRecipe(p)))).toBe(false);
  });

  it.each(UNSAID_D)('%s says every mechanic', async (p) => {
    expect(unsaid(fitToBudget(await matchRecipe(p), 100))).toEqual([]);
  });

  it.each(COLLIDED_B.map((g) => [g.join(' / '), g] as const))('%s are different guns', async (_, group) => {
    const rows = await Promise.all(group.map(async (prompt) => ({ prompt, recipe: await matchRecipe(prompt) })));
    expect(collisions(rows)).toEqual([]);
  });
});

describe('charge words make a real charge gun', () => {
  it.each(['charged railgun', 'railgun', 'gauss rifle', 'gauss cannon', 'coil gun', 'mass driver', 'charged pistol', 'charge up rifle',
    'hold to charge blaster', 'wind up cannon', 'charged shot sniper', 'plasma cannon charge shot', 'supercharged laser'])('%s', async (p) => {
    const r = await matchRecipe(p);
    expect(r.emitter.kind).toBe('charge');
    expect(r.emitter.chargeS).toBeGreaterThanOrEqual(CHARGE_MIN_S);
    expect(r.description).toMatch(/to charge/);
  });

  it('a charge gun keeps at least CHARGE_MIN_S of charge after calibration at every room', async () => {
    for (const p of ['plasma cannon charge shot', 'charged railgun', 'gauss rifle that kills everything instantly']) {
      const r = await matchRecipe(p);
      for (let room = 1; room <= 10; room++) {
        const c = calibrate(r, budgetForRoom(room));
        expect(c.emitter.kind, `${p} room ${room}`).toBe('charge');
        expect(c.emitter.chargeS, `${p} room ${room}`).toBeGreaterThanOrEqual(CHARGE_MIN_S);
      }
    }
  });

  it('normalize lifts a charge emitter with 0 charge to CHARGE_MIN_S and leaves other emitters alone', async () => {
    const r = await matchRecipe('plasma cannon charge shot');
    expect(normalize({ ...r, emitter: { ...r.emitter, chargeS: 0 } }).emitter.chargeS).toBe(CHARGE_MIN_S);
    const pistol = await matchRecipe('pistol');
    expect(normalize({ ...pistol, emitter: { ...pistol.emitter, chargeS: 0 } }).emitter.chargeS).toBe(0);
  });
});

describe('"<A> that fires <smaller> <B>": the parent keeps its own emitter, the child is a small B', () => {
  const NOUNS = ['pistol', 'magnum', 'shotgun', 'sniper rifle', 'railgun', 'minigun', 'smg', 'rifle', 'grenade launcher', 'rocket launcher',
    'laser', 'bow', 'cannon', 'flamethrower', 'crossbow', 'revolver', 'water gun', 'nail gun', 'uzi', 'machine gun', 'blaster', 'bazooka'];
  const VERBS = ['fires', 'shoots'];
  const SMALL = ['smaller', 'tiny', 'mini', 'baby'];
  const plural = (b: string): string => (b.endsWith('s') ? b : `${b}s`);

  it('minigun that fires smaller shotguns: a minigun whose child is a small shotgun spread', async () => {
    const minigun = await matchRecipe('minigun');
    const shotgun = await matchRecipe('shotgun');
    for (const previous of [undefined, shotgun, await matchRecipe('pistol')]) {
      const r = await matchRecipe('minigun that fires smaller shotguns', { previous });
      expect(r.emitter.kind).toBe(minigun.emitter.kind);
      expect(r.emitter.count).toBe(minigun.emitter.count);
      expect(r.emitter.rate).toBeGreaterThanOrEqual(minigun.emitter.rate * 0.5);
      const child = spawnChild(r)!;
      expect(child.emitter.kind).toBe('spread');
      expect(child.emitter.count).toBeGreaterThan(1);
      expect(child.projectile.size).toBeLessThanOrEqual(shotgun.projectile.size);
    }
  });

  it(`every pair over ${NOUNS.length} nouns, ${VERBS.length} verbs and ${SMALL.length} size words, fresh and as an edit`, async () => {
    const solo = new Map<string, Recipe>();
    for (const n of NOUNS) solo.set(n, await matchRecipe(n));
    const previous = [undefined, solo.get('shotgun'), solo.get('pistol')];
    const bad: string[] = [];
    for (const a of NOUNS) for (const b of NOUNS) for (const verb of VERBS) for (const small of SMALL) {
      const text = `${a} that ${verb} ${small} ${plural(b)}`;
      for (const prev of previous) {
        if (prev && small !== 'smaller') continue; // the edit path once per pair is enough
        const r = await matchRecipe(text, { previous: prev });
        const child = spawnChild(r);
        const want = solo.get(a)!.emitter;
        const ok = r.emitter.kind === want.kind && r.emitter.count === want.count && child?.emitter.kind === solo.get(b)!.emitter.kind;
        if (!ok) bad.push(`${text}${prev ? ' (edit)' : ''}: ${r.emitter.kind}×${r.emitter.count} child ${child?.emitter.kind}`);
      }
    }
    expect(bad).toEqual([]);
  }, 60_000); // ~2,900 readings: ~9 s alone, more under a loaded parallel run
});

describe('signature', () => {
  it('ignores the look', async () => {
    const r = await matchRecipe('banana gun');
    expect(signature({ ...r, look: { ...r.look, name: 'x', primary: '#000000' } })).toBe(signature(r));
  });
});

describe(`the edit sweep: ${EDIT_BASES.length} guns, every change`, () => {
  it('has at least 600 edits; each changes the gun or names only what it already has at most; each builds what it names', async () => {
    const pairs = editPairs();
    expect(pairs.length).toBeGreaterThanOrEqual(600);
    const bases = new Map<string, Recipe>();
    const faults: string[] = [];
    for (const { base, edit } of pairs) {
      if (!bases.has(base)) bases.set(base, await matchRecipe(base));
      const previous = bases.get(base)!;
      const after = await matchRecipe(edit, { previous });
      const fault = await editFault(previous, edit, after);
      if (fault) faults.push(`${base} + "${edit}": ${fault}`);
      if (!/\b(?:no|remove|without)\b/.test(edit)) for (const m of missing(edit, after)) faults.push(`${base} + "${edit}": ${m} missing`);
    }
    expect(faults).toEqual([]);
  }, 120_000);
});
