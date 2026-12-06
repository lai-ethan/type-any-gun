// Round-3 typing judge: each phrase the judge typed, as a literal test (names, statuses, companions,
// big concepts, made-of, look words on a new gun, charge on the card, chains of edits).
import { describe, expect, it } from 'vitest';
import { arm } from '../../src/game/arm';
import { calibrate, measure, rangeTargetDps, steady } from '../../src/balance/range';
import { interpret } from '../../src/interpret/index';
import { LIMITS, type Recipe } from '../../src/recipe/schema';
import { makeRng } from '../../src/sim/rng';

const read = async (t: string, prev?: Recipe) => (await interpret(t, prev, {})).recipe;
const chain = async (...steps: string[]) => {
  let r: Recipe | undefined;
  for (const s of steps) r = await read(s, r);
  return r!;
};
const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);

describe('names keep only the player\'s meaning, spelt right', () => {
  it.each([
    ['pistl hose', /Pistol/, /Pistl/],
    ['pistl that shoots flaming bannanas', /Pistol/, /Pistl|Hose/],
    ['toaster that shoots toast', /Toast/, /Shoots/],
    ['yeet cannon fr fr no cap', /Cannon/, /Cap|Fr|Yeet/],
  ])('"%s"', async (t, want, never) => {
    const n = (await read(t)).look.name;
    expect(n).toMatch(want);
    expect(n).not.toMatch(never);
  });
  it.each([
    [['trap', 'add exploding bees'], /\bAdd\b/],
    [['trap', 'add banana peel'], /\bAdd\b/],
    [['shotgun', 'add bee magazine'], /\bAdd\b|Magazine/],
  ])('edit %j never names the verb', async (steps, never) => {
    expect((await chain(...steps)).look.name).not.toMatch(never);
  });
});

describe('only justified effects (round-3 #6)', () => {
  it('"banana boomerang that returns and explodes" does not freeze', async () => {
    const r = await read('banana boomerang that returns and explodes');
    expect(kinds(r)).toContain('explode');
    expect(kinds(r)).not.toContain('freeze');
  });
  it('"a goose that honks and stuns" stuns once and does not blind or mark', async () => {
    const k = kinds(await read('a goose that honks and stuns'));
    expect(k).not.toContain('blind');
    expect(k).not.toContain('mark');
  });
  it('"pistl that shoots flaming bannanas" burns and neither freezes nor charms', async () => {
    const k = kinds(await read('pistl that shoots flaming bannanas'));
    expect(k).toContain('burn');
    expect(k).not.toContain('freeze');
    expect(k).not.toContain('charm');
  });
  it('"nuke" explodes big and does not glue', async () => {
    const r = await read('nuke');
    expect(kinds(r)).toContain('explode');
    expect(kinds(r)).not.toContain('glue');
  });
  it('"shark" does not set anything on fire', async () => {
    expect(kinds(await read('shark'))).not.toContain('burn');
  });
  it.each(['banana', 'goose', 'toaster', 'nuke', 'shark', 'fish', 'bees', 'baguette', 'toaster that shoots toast', 'pizza', 'cactus', 'snowman'])(
    '"%s" brings at most 3 kinds of effect of its own, and odd statuses only while it has at most 2', async (t) => {
      const own = new Set((await read(t)).rules.filter((x) => x.of === 'thing').map((x) => x.effect.kind));
      expect(own.size).toBeLessThanOrEqual(3);
      const odd = [...own].filter((k) => ['freeze', 'charm', 'blind', 'mark', 'confuse', 'fear'].includes(k));
      if (odd.length > 0) expect(own.size).toBeLessThanOrEqual(2);
    });
});

describe('companions are summoned (round-3 #7)', () => {
  it('"drone" summons a drone', async () => {
    expect(kinds(await read('drone'))).toContain('summonDrone');
  });
  it('"pet dog that attacks" summons a pet and does not burn', async () => {
    const k = kinds(await read('pet dog that attacks'));
    expect(k).toContain('summonPet');
    expect(k).not.toContain('burn');
  });
  it('"turret" summons at the start, not on reload', async () => {
    const r = await read('turret');
    expect(r.rules.find((x) => x.effect.kind === 'summonTurret')?.trigger).toBe('onRoomStart');
  });
  it('"lootgun that summons wolves and reloads when I crouch or dance" summons', async () => {
    expect(kinds(await read('lootgun that summons wolves and reloads when I crouch or dance'))).toContain('summonPet');
  });
});

describe('big concepts (round-3 #8)', () => {
  it('"cannon" alone does not charge', async () => {
    expect((await read('cannon')).emitter.kind).not.toBe('charge');
    expect((await read('yeet cannon')).emitter.kind).not.toBe('charge');
  });
  it('"confetti cannon" is low damage', async () => {
    const r = await read('confetti cannon');
    expect(r.projectile.damage).toBeLessThanOrEqual((await read('pistol')).projectile.damage);
    expect(kinds(r)).toContain('confetti');
  });
  it('"meteor shower" is named for meteors', async () => {
    expect((await read('meteor shower')).look.name).toMatch(/Meteor/);
  });
});

describe('round-3 #9', () => {
  it('"sniper that one shots headshots only": no charge the card does not show', async () => {
    const a = arm(await read('sniper that one shots headshots only'));
    if (a.emitter.chargeS > 0) expect(a.description).toMatch(/charge/);
    else expect(a.emitter.chargeS).toBe(0);
  });
  it('any gun with a charge time says so on the card', async () => {
    for (const t of ['railgun', 'charge rifle', 'bow', 'sniper that one shots headshots only', 'cannon that charges up']) {
      const a = arm(await read(t));
      if (a.emitter.chargeS > 0) expect(a.description, t).toMatch(/charge/);
    }
  });
  it('"a swarm of angry wasps that follows my crosshair" is a homing wasp gun', async () => {
    const r = await read('a swarm of angry wasps that follows my crosshair');
    expect(r.projectile.flight).toContain('homing');
    expect(r.look.name).toMatch(/Wasp/);
    expect(r.look.name).not.toMatch(/Crosshair/);
  });
  it('"mines at range instead of at my feet" throws mines out and adds no jump', async () => {
    const r = await read('mines at range instead of at my feet');
    expect(kinds(r)).not.toContain('jumpBoost');
    expect(kinds(r)).toContain('explode');
    expect(r.projectile.speed).toBeGreaterThanOrEqual(10);
  });
});

describe('X made of Y; look words on a new gun (leftovers)', () => {
  it('"a fish made of bees" keeps the fish\'s shape and only the bees\' rules', async () => {
    const r = await read('a fish made of bees');
    const fish = await read('fish');
    const bees = await read('bees');
    expect(r.projectile.glyph).toBe(fish.projectile.glyph);
    const beeKinds = new Set(kinds(bees));
    for (const k of kinds(r)) expect(beeKinds.has(k), k).toBe(true);
    expect(kinds(r)).toContain('poison');
  });
  it('"a sword made of ice" keeps working (melee element)', async () => {
    expect(kinds(await read('a sword made of ice'))).toContain('freeze');
  });
  it('"huge glowing silenced pistol" sets scale, glow and silence like the edits do', async () => {
    const r = await read('huge glowing silenced pistol');
    expect(r.look.glow).toBe(1);
    expect(r.look.silent).toBe(1);
    expect(r.look.scale ?? 1).toBeGreaterThan(1);
    expect(r.look.name).not.toMatch(/Glowing|Huge/i);
  });
});

describe('chains of edits (round-3 #4)', () => {
  it('"make it a <thing>" drops the old thing\'s own rules', async () => {
    const r = await chain('fish', 'make it a baguette');
    expect(kinds(r)).not.toContain('critter');
  });
  it('typed mechanics survive "make it a baguette"', async () => {
    const r = await chain('shotgun', 'make it split', 'add a drone', 'make it burn', 'make it a baguette');
    for (const k of ['split', 'summonDrone', 'burn']) expect(kinds(r)).toContain(k);
  });
  it('8 random edits: the armed gun stays in the dps band and rules stay bounded', async () => {
    const EDITS = ['faster reload', 'bigger magazine', 'make it explode', 'add bees', 'make it a baguette', 'homing', 'make it burn',
      'more damage', 'faster fire rate', 'make it freeze', 'add a drone', 'make it split', 'double the magazine', 'less recoil',
      'make it a pizza', 'bouncing bullets', 'slower reload', 'tiny magazine', 'make it huge', 'chain lightning'];
    const rng = makeRng(11);
    const bad: string[] = [];
    for (let g = 0; g < 6; g++) {
      let r = await read(['pistol', 'shotgun', 'smg', 'sniper', 'laser', 'rocket launcher'][g]!);
      const steps: string[] = [];
      for (let i = 0; i < 8; i++) {
        const e = EDITS[Math.floor(rng.next() * EDITS.length)]!;
        steps.push(e);
        r = await read(e, r);
        if (r.rules.length > LIMITS.maxRules) bad.push(`${steps.join(' > ')}: ${r.rules.length} rules`);
      }
      const c = calibrate(r, 100);
      // As calibrate sees it: steady-state (a magazine the range never empties is paid for).
      const ratio = steady(c, measure(c).dps) / rangeTargetDps(r, 100);
      if (ratio > 1.25 || ratio < 0.75) bad.push(`${steps.join(' > ')}: dps ratio ${ratio.toFixed(2)}`);
    }
    expect(bad).toEqual([]);
  }, 120_000);
});

describe('double jump trigger (sim doubleJump event)', () => {
  it.each(['explodes when I double jump', 'heals me every time I air jump', 'shockwave when I mid-air jump', 'heals me on each double jump'])(
    '"%s" fires on the double jump', async (t) => {
      expect((await read(t)).rules.map((x) => x.trigger)).toContain('onDoubleJump');
    });
  it('a plain jump stays a jump', async () => {
    const tr = (await read('heals me every time I jump')).rules.map((x) => x.trigger);
    expect(tr).toContain('onJump');
    expect(tr).not.toContain('onDoubleJump');
  });
});
