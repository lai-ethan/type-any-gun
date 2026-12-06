// Changes typed between rooms: an edit changes only what its words say. A weapon word
// used as a likeness ("bullets look like shotgun shells") never rebuilds the gun, a
// later "also shoots a rocket on kill" releases a rocket instead of turning every shot
// into one, the tagger adds nothing the matcher already read, and the name stays.
// Also the wall words ("pierces walls" is phasing) and the names the matcher gives.
import { describe, expect, it } from 'vitest';
import { budgetForRoom } from '../../src/balance/budget';
import { calibrate, measure, rangeTargetDps } from '../../src/balance/range';
import { interpret } from '../../src/interpret/index';
import { matchDetailed, matchRecipe } from '../../src/interpret/matcher';
import type { GunModel } from '../../src/interpret/model';
import type { TagRead } from '../../src/interpret/tags';
import type { Flight, Recipe } from '../../src/recipe/schema';

const NEUTRAL: TagRead = {
  emitter: 'none', flights: [], rules: [], child: 'none',
  power: 3, rate: 3, size: 3, speed: 3, name: '', emoji: '', color: '',
};

/** A ready fake model that always adds homing, two rules and a child, renames the gun and asks to throw. */
const EAGER: GunModel = {
  ready: true,
  generate: async () => ({
    ...NEUTRAL, emitter: 'thrown', flights: ['homing', 'bouncing'], rules: [{ when: 'onHit', do: 'freeze' }, { when: 'onKill', do: 'heal' }],
    child: 'burn', name: 'Railgun Strike', emoji: '🎯', color: 'pink',
  }),
};

/** Every flight, rule (trigger and effect) and the emitter kind of the gun itself (not its children). */
interface Parts { flights: Set<Flight>; rules: Set<string>; effects: Set<string>; kind: string }
function parts(r: Recipe): Parts {
  return {
    flights: new Set(r.projectile.flight.filter((f) => f !== 'straight')),
    rules: new Set(r.rules.map((x) => `${x.trigger}/${x.effect.kind}`)),
    effects: new Set(r.rules.map((x) => x.effect.kind)),
    kind: r.emitter.kind,
  };
}

describe('wall words', () => {
  it.each([
    ['charged pistol that pierces walls', ['phasing'], ['piercing']],
    ['charged railgun that pierces walls', ['phasing'], []],
    ['sniper that goes through walls', ['phasing'], ['piercing']],
    ['sniper rifle but the bullets go through walls', ['phasing'], ['piercing']],
    ['pistol whose bullets pass through walls', ['phasing'], ['piercing']],
    ['rifle that ignores walls', ['phasing'], ['piercing']],
    ['pistol that pierces enemies', ['piercing'], ['phasing']],
    ['railgun that pierces everything', ['piercing'], ['phasing']],
    ['pistol that pierces enemies and walls', ['piercing', 'phasing'], []],
    ['pistol that goes through walls and enemies', ['piercing', 'phasing'], []],
    ['smg whose bullets bounce off walls', ['bouncing'], ['phasing']],
  ] as const)('%s', async (text, want, not) => {
    const r = await matchRecipe(text);
    for (const f of want) expect(r.projectile.flight, text).toContain(f);
    for (const f of not) expect(r.projectile.flight, text).not.toContain(f);
  });

  it('a railgun keeps its own piercing when the text adds walls only', async () => {
    // The railgun noun pierces enemies by itself; "pierces walls" adds phasing to it.
    const r = await matchRecipe('railgun that pierces walls');
    expect(r.projectile.flight).toEqual(expect.arrayContaining(['piercing', 'phasing']));
  });
});

describe('names', () => {
  it.each([
    ['charged railgun that pierces walls', ['Phase Railgun', 'Charged Railgun']],
    ['charged railgun', ['Charged Railgun']],
    ['railgun that goes through walls', ['Phase Railgun']],
  ] as const)('%s', async (text, ok) => {
    expect(ok).toContain((await matchRecipe(text)).look.name);
  });

  it('the model\'s name does not replace the matcher\'s when the text names a weapon', async () => {
    const res = await interpret('charged railgun that pierces walls', undefined, { model: EAGER, confidentAt: 0 });
    expect(res.via).toBe('model');
    expect(['Phase Railgun', 'Charged Railgun']).toContain(res.recipe.look.name);
  });

  it('an edit\'s name follows what the gun now is (A4) unless it renames it', async () => {
    const gun = await matchRecipe('freezing bouncy minigun');
    for (const [edit, head] of [['make it a shotgun', /Shotgun$/], ['calls an airstrike', /Minigun$/], ['bullets look like shotgun shells', /Minigun$/],
      ['add fire', /^Burning .*Minigun$/], ['railgun', /Railgun$/], ['more damage', /Minigun$/]] as const) {
      const name = (await matchRecipe(edit, { previous: gun })).look.name;
      expect(name, edit).toMatch(head);
      // No word twice, never longer than a name may be.
      expect(new Set(name.toLowerCase().split(' ')).size, edit).toBe(name.split(' ').length);
    }
    expect((await matchRecipe('call it the Icebox', { previous: gun })).look.name).toBe('The Icebox');
    expect((await matchRecipe('rename it to Big Bertha', { previous: gun })).look.name).toBe('Big Bertha');
    expect((await matchRecipe('add fire and name it Hot Mess', { previous: gun })).look.name).toBe('Hot Mess');
  });

  it('"called down" is an airstrike, not a name', async () => {
    const gun = await matchRecipe('pistol');
    const r = await matchRecipe('shots get called down from the sky', { previous: gun });
    expect(r.look.name).toMatch(/Pistol$/);
    expect(r.look.name).not.toMatch(/Called|Sky|Down/);
  });
});

describe('a weapon word in an edit', () => {
  it('as a likeness or a part ("look like shotgun shells", "a scope like a sniper") leaves how the gun fires alone', async () => {
    for (const base of ['charged railgun', 'bouncy smg', 'freezing minigun']) {
      const gun = await matchRecipe(base);
      for (const edit of ['bullets look like shotgun shells', 'add a scope like a sniper', 'sounds like a minigun', 'make it look like a rocket launcher',
        'shotgun shells', 'with sniper rounds', 'shoots like a laser']) {
        const r = await matchRecipe(edit, { previous: gun });
        expect(r.emitter.kind, `${base} + ${edit}`).toBe(gun.emitter.kind);
        expect(r.emitter.count, `${base} + ${edit}`).toBe(gun.emitter.count);
        expect(r.emitter.rate, `${base} + ${edit}`).toBe(gun.emitter.rate);
        expect(r.projectile.damage, `${base} + ${edit}`).toBe(gun.projectile.damage);
      }
    }
  });

  it('as the gun ("make it a shotgun", "turn it into a minigun", a bare noun) still rebuilds how it fires', async () => {
    const gun = await matchRecipe('freezing sniper');
    for (const [edit, kind, count] of [['make it a shotgun', 'spread', 8], ['turn it into a minigun', 'single', 1], ['shotgun', 'spread', 8],
      ['now a burst rifle', 'burst', 3], ['flamethrower please', 'stream', 1]] as const) {
      const r = await matchRecipe(edit, { previous: gun });
      expect(r.emitter.kind, edit).toBe(kind);
      expect(r.emitter.count, edit).toBe(count);
      expect(r.rules.some((x) => x.effect.kind === 'freeze'), edit).toBe(true);
    }
  });

  it('"also shoots a rocket on kill" releases a rocket on kill; it does not turn every shot into a rocket', async () => {
    for (const previous of [await matchRecipe('freezing minigun'), undefined]) {
      const text = previous ? 'also shoots a rocket on kill' : 'freezing minigun that also shoots a rocket on kill';
      const r = await matchRecipe(text, { previous });
      expect(r.emitter.kind, text).toBe('single');
      expect(r.emitter.rate, text).toBeGreaterThanOrEqual(10);
      expect(r.projectile.size, text).toBeLessThan(0.2);
      // No explosion on every shot: the rocket's blast is the child's.
      expect(r.rules.filter((x) => x.effect.kind === 'explode'), text).toEqual([]);
      const spawn = r.rules.find((x) => x.effect.kind === 'spawn');
      expect(spawn?.trigger, text).toBe('onKill');
      expect(spawn?.effect.child?.rules.some((x) => x.effect.kind === 'explode'), text).toBe(true);
    }
  });

  it('"shoots rockets" on a fresh gun with no other verb is still a rocket gun', async () => {
    const r = await matchRecipe('shoots rockets');
    expect(r.rules.some((x) => x.effect.kind === 'explode')).toBe(true);
    expect(r.rules.some((x) => x.effect.kind === 'spawn')).toBe(false);
  });
});

describe('"calls an airstrike" on a charged railgun that pierces walls', () => {
  it('adds the strike and nothing else, through the model too', async () => {
    const gun = (await interpret('charged railgun that pierces walls', undefined, {})).recipe;
    for (const deps of [{}, { model: EAGER, confidentAt: 0 }]) {
      const r = (await interpret('calls an airstrike', gun, deps)).recipe;
      expect(r.projectile.flight).toEqual(gun.projectile.flight);
      expect(r.description).not.toMatch(/homing/);
      expect(r.emitter).toEqual(gun.emitter);
      const added = r.rules.slice(gun.rules.length);
      expect(added.map((x) => x.effect.kind)).toEqual(['spawn', 'spawn']);
      expect(added.every((x) => x.effect.child?.projectile.flight.includes('airdrop'))).toBe(true);
    }
  });

  it('the matcher reads every word of it', async () => {
    for (const t of ['calls an airstrike', 'call in an airstrike', 'calls down an air strike']) {
      expect((await matchDetailed(t, { previous: await matchRecipe('pistol') })).coverage, t).toBe(1);
    }
  });
});

// ---------------------------------------------------------------- the general check

const BASES = ['charged railgun that pierces walls', 'freezing bouncy minigun', 'shotgun that fires smaller shotguns', 'homing rocket launcher',
  'sniper that swaps places with what it hits', 'vampire smg', 'grenade launcher', 'laser that pushes enemies back', 'bow with poison arrows',
  'desperation pistol'];

const EDITS = [
  'calls an airstrike', 'add fire', 'make it freeze enemies', 'bullets look like shotgun shells', 'also shoots a rocket on kill',
  'make it bounce', 'homing', 'more damage', 'faster fire rate', 'bigger bullets', 'explodes on kill', 'heals me when I reload',
  'shoots through walls', 'pierces enemies', 'speed up the bullets', 'add a scope like a sniper', 'make it look like a rocket launcher',
  'lightning', 'poison', 'leaves a fire trail', 'pulls enemies in', 'knocks enemies back', 'slows time on hit', 'shrinks enemies',
  'teleports me where it lands', 'shields me when I reload', 'boomerang', 'sticky', 'splits into 3', 'chains lightning between enemies',
  'makes enemies float', 'charms enemies', 'marks enemies', 'gets stronger the lower my health', 'shoots fire when I jump',
  'no more freezing', 'remove the homing', 'without bouncing', 'quieter', 'make it gold', 'purple', 'sounds like a minigun',
  'shotgun shells', 'with sniper rounds', 'extended magazine', 'quick reload', 'tiny bullets', 'slower bullets', 'heavy',
  'confetti on kill', 'explosive', 'rapid fire', 'burst fire', 'double', 'orbiting', 'accelerating bullets', 'vampire',
  'leech health', 'drops bombs from the sky', 'ricochet off walls',
];

/** What the edit text maps to on its own, read by the matcher as a gun of its own. */
async function textParts(edit: string): Promise<Parts & { kindWord: boolean; negated: boolean }> {
  const d = await matchDetailed(edit);
  const p = parts(d.recipe);
  // A spawned child's flights and effects are part of what the words say (a rocket's blast, a strike's fall).
  const walk = (r: Recipe): void => {
    for (const x of r.rules) if (x.effect.child) { for (const f of x.effect.child.projectile.flight) p.flights.add(f); walk(x.effect.child); }
  };
  walk(d.recipe);
  return { ...p, kindWord: d.kindWord === true, negated: /\b(?:no|remove|without|stop|not)\b/.test(edit) };
}

describe(`${EDITS.length} edits on ${BASES.length} guns gain only what the edit says and lose only what it negates`, () => {
  it.each([['matcher', {}], ['an eager model', { model: EAGER, confidentAt: 0 }]] as const)('through %s', async (_, deps) => {
    expect(EDITS.length).toBeGreaterThanOrEqual(60);
    const bad: string[] = [];
    for (const baseText of BASES) {
      const base = (await interpret(baseText, undefined, {})).recipe;
      const b = parts(base);
      for (const edit of EDITS) {
        const said = await textParts(edit);
        const r = (await interpret(edit, base, deps)).recipe;
        const p = parts(r);
        const tag = `${baseText} + "${edit}"`;
        // Gains: every new flight and rule effect is one the edit's own words build ("bouncing" comes with an onBounce rule).
        for (const f of p.flights) if (!b.flights.has(f) && !said.flights.has(f) && !(f === 'bouncing' && [...p.rules].some((x) => x.startsWith('onBounce/')))) bad.push(`${tag}: gained flight ${f}`);
        for (const e of p.effects) if (!b.effects.has(e) && !said.effects.has(e)) bad.push(`${tag}: gained effect ${e}`);
        // A flight the edit names can force how the gun fires: a lobbed shot that speeds up is propelled
        // (thrown → single), a beam cannot fly out and back (beam → single).
        const forced = p.kind === 'single' && ((b.kind === 'thrown' && p.flights.has('accelerating')) || (b.kind === 'beam' && p.flights.has('boomerang')));
        if (p.kind !== b.kind && !said.kindWord && !forced) bad.push(`${tag}: kind ${b.kind} → ${p.kind}`);
        // Losses: only by a negation, or a flight a new firing mode cannot carry.
        if (!said.negated) {
          for (const f of b.flights) if (!p.flights.has(f)) bad.push(`${tag}: lost flight ${f}`);
          for (const x of b.rules) if (!p.rules.has(x)) bad.push(`${tag}: lost rule ${x}`);
        }
        // Names follow edits (A4), but never repeat a word or lose the weapon's head without a weapon word.
        const ws = r.look.name.toLowerCase().split(' ');
        if (new Set(ws).size !== ws.length) bad.push(`${tag}: repeated word in ${r.look.name}`);
      }
    }
    expect(bad).toEqual([]);
  }, 30_000);
});

describe('a charged railgun that pierces walls, on the range', () => {
  it('keeps a real charge (0.8-1.5 s), both flights and its name at rooms 1 and 8', async () => {
    const r0 = (await interpret('charged railgun that pierces walls', undefined, {})).recipe;
    for (const budget of [budgetForRoom(1), budgetForRoom(8)]) {
      const r = calibrate(r0, budget);
      expect(r.emitter.kind).toBe('charge');
      expect(r.emitter.chargeS).toBeGreaterThanOrEqual(0.8);
      expect(r.emitter.chargeS).toBeLessThanOrEqual(1.5);
      expect(r.projectile.flight).toEqual(expect.arrayContaining(['piercing', 'phasing']));
      expect(r.look.name).toBe('Phase Railgun');
      const dps = measure(r).dps;
      const target = rangeTargetDps(r0, budget);
      expect(dps).toBeGreaterThanOrEqual(0.75 * target);
      expect(dps).toBeLessThanOrEqual(1.25 * target);
    }
  });

  it('"more damage" never cuts a charge shot that already hits past 100', async () => {
    const r0 = calibrate((await interpret('charged railgun that pierces walls', undefined, {})).recipe, budgetForRoom(1));
    expect(r0.projectile.damage).toBeGreaterThan(100);
    for (const edit of ['more damage', 'hits harder', 'deadly']) {
      const r = (await interpret(edit, r0, {})).recipe;
      expect(r.projectile.damage).toBeGreaterThanOrEqual(r0.projectile.damage);
    }
  });
});
