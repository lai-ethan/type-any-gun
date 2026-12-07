// The words that name a mechanic must build that mechanic: bombs that go off on any
// impact, ricochets that bounce off walls, blades that cut, mines that wait.
import { describe, expect, it } from 'vitest';
import { matchRecipe } from '../../src/interpret/matcher';
import { fitToBudget } from '../../src/balance/budget';
import type { EffectKind, Recipe, Trigger } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import type { SimEvent } from '../../src/sim/types';

const has = (r: Recipe, trigger: Trigger, kind: EffectKind) => r.rules.some((x) => x.trigger === trigger && x.effect.kind === kind);
const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);
/** Goes off on an enemy, a wall, the floor and at the end of its life. */
const explodesOnImpact = (r: Recipe) => has(r, 'onHit', 'explode') && has(r, 'onExpire', 'explode');
const blast = (r: Recipe) => Math.max(...r.rules.filter((x) => x.effect.kind === 'explode').map((x) => x.effect.radius));
const spawnChild = (r: Recipe) => r.rules.find((x) => x.effect.kind === 'spawn')?.effect.child;
/** No rule and plain straight flight: the gun does nothing the words named. */
const dead = (r: Recipe) => r.rules.length === 0 && r.projectile.flight.length === 1 && r.projectile.flight[0] === 'straight';

describe('bombs and grenades are thrown, big, and explode on any impact', () => {
  it.each(['shoots bombs', 'bomb gun', 'shoot bomb', 'bomb', 'dynamite', 'shoots dynamite', 'tnt', 'shoots tnt', 'grenade',
    'shoots grenades', 'grenade launcher', 'hand grenade', 'bomb launcher', 'dynamite launcher', 'throws bombs'])('%s', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    expect(r.projectile.gravity).toBeGreaterThan(0);
    expect(r.emitter.kind).toBe('thrown');
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.3);
    expect(blast(r)).toBeGreaterThanOrEqual(3);
    expect(kinds(r)).not.toContain('spawn');
  });

  it('a shotgun that shoots bombs keeps its spread and lobs exploding pellets', async () => {
    const r = await matchRecipe('a shotgun that shoots bombs');
    expect(r.emitter.kind).toBe('spread');
    expect(explodesOnImpact(r)).toBe(true);
    expect(r.projectile.gravity).toBeGreaterThan(0);
  });

  it('bombs that explode when they land still explode on an enemy too', async () => {
    const r = await matchRecipe('bombs that explode when they land');
    expect(explodesOnImpact(r)).toBe(true);
  });

  it('the bomb glyph is drawn big, not as a small bomb picture', async () => {
    const r = await matchRecipe('shoots bombs');
    expect(r.projectile.shape).toBe('glyph');
    expect(r.projectile.glyph).toBe('💣');
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.3);
  });
});

describe('rockets and missiles fly straight and fast and explode on any impact', () => {
  it.each(['shoot rockets', 'shoots rockets', 'rocket gun', 'rocket launcher', 'bazooka', 'rpg', 'shoots missiles', 'missile gun',
    'missile launcher'])('%s', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    expect(r.emitter.kind).not.toBe('thrown');
    expect(r.projectile.gravity).toBe(0);
    expect(r.projectile.speed).toBeGreaterThanOrEqual(40);
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.3);
  });

  it.each(['missile launcher', 'homing missiles', 'guided missile'])('%s home in', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toContain('homing');
    expect(explodesOnImpact(r)).toBe(true);
  });

  // Owner ruling: a typed thing brings one effect; a missile's is its blast. Homing only when asked ("guided").
  it.each(['shoots missiles', 'missile gun'])('%s: a blast, no homing nobody asked for', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).not.toContain('homing');
    expect(explodesOnImpact(r)).toBe(true);
  });

  it('rocket jump is still a rocket jump', async () => {
    expect(has(await matchRecipe('rocket jump gun'), 'onFire', 'recoilJump')).toBe(true);
  });
});

describe('other explosives', () => {
  it.each(['nuke', 'shoots nukes', 'atom bomb', 'nuke launcher'])('%s: a big slow bomb with a huge blast', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    expect(blast(r)).toBeGreaterThanOrEqual(8);
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.5);
  });

  it.each(['cannonball', 'shoots cannonballs', 'fireball', 'shoots fireballs'])('%s explodes on impact', async (p) => {
    expect(explodesOnImpact(await matchRecipe(p))).toBe(true);
  });

  it.each(['meteor', 'shoots meteors', 'meteor gun', 'asteroid launcher', 'comet'])('%s: a big slow falling shot that explodes', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    expect(r.projectile.gravity).toBeGreaterThan(0);
    expect(r.projectile.size).toBeGreaterThanOrEqual(0.5);
  });

  it.each(['cluster bomb', 'shoots cluster bombs', 'cluster grenade'])('%s: explodes and scatters smaller bombs that explode', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    const child = spawnChild(r)!;
    expect(child).toBeDefined();
    expect(has(r, 'onHit', 'spawn') && has(r, 'onExpire', 'spawn')).toBe(true);
    expect(explodesOnImpact(child)).toBe(true);
    expect(child.projectile.size).toBeLessThan(r.projectile.size);
    expect(child.emitter.spreadDeg).toBeGreaterThanOrEqual(30);
    expect(r.rules.find((x) => x.effect.kind === 'spawn')!.effect.count).toBeGreaterThanOrEqual(3);
  });

  // One obvious effect per typed thing (owner ruling): a firework bursts; a molotov leaves a pool of fire.
  it.each(['shoots fireworks', 'firework launcher', 'fireworks'])('%s: bursts', async (p) => {
    const r = await matchRecipe(p);
    expect(explodesOnImpact(r)).toBe(true);
    expect([...new Set(kinds(r))]).toEqual(['explode']);
  });

  it.each(['molotov', 'molotov cocktail', 'shoots molotovs', 'firebomb'])('%s: a thrown bottle that leaves fire wherever it breaks', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.gravity).toBeGreaterThan(0);
    expect(has(r, 'onHit', 'zone') && has(r, 'onExpire', 'zone')).toBe(true);
    expect([...new Set(kinds(r))]).toEqual(['zone']);
  });
});

describe('mines sit and wait', () => {
  it.each(['mines', 'shoots mines', 'land mines', 'proximity mine', 'mine launcher', 'landmine gun'])('%s', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toContain('sticky');
    // A laid trap (B8) blows up when it springs (its onHit); a fired mine on impact and on expiry.
    expect(r.emitter.trap ? has(r, 'onHit', 'explode') !== undefined : explodesOnImpact(r)).toBe(true);
    expect(r.projectile.lifeS).toBeGreaterThanOrEqual(5);
  });

  it.each(['sticky bomb', 'c4', 'sticky grenade', 'time bomb'])('%s sticks and blows', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toContain('sticky');
    expect(has(r, 'onExpire', 'explode')).toBe(true);
  });

  it('"mine" as a word of the player\'s does not make a mine', async () => {
    expect((await matchRecipe('a pistol of mine')).projectile.flight).not.toContain('sticky');
  });

  it('a gun that sticks to walls', async () => {
    expect((await matchRecipe('a gun that sticks to walls')).projectile.flight).toContain('sticky');
  });
});

describe('bounce words bounce off walls', () => {
  // Coins are money's look (owner, round 12: a thing brings an effect only when any player expects it).
  it.each(['ricochet', 'ricochet gun', 'ricochet pistol', 'bullets ricochet off walls', 'a gun that ricochets', 'pinball gun'])('%s: bounces off walls and ricochets to enemies', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toContain('bouncing');
    expect(has(r, 'onHit', 'ricochet')).toBe(true);
  });

  it.each(['rebounding discs', 'a gun that rebounds', 'rubber bullets', 'bouncy gun', 'shoots discs', 'frisbee gun',
    'bouncing bombs'])('%s bounces', async (p) => {
    expect((await matchRecipe(p)).projectile.flight).toContain('bouncing');
  });
});

describe('blades, swords and other objects do what they are', () => {
  // Chainsaws no longer bounce (the chainsaw is a swing that stays in the hand). Owner, round 12: a shot one has no
  // effect of its own nobody typed (a blade is no bleed unless "bleeds" is typed).
  it.each(['shoots chainsaws'])('%s: the chainsaw, nothing else', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).not.toContain('piercing');
    expect(r.rules).toEqual([]);
  });
  // One obvious effect per typed thing (owner ruling): a saw cuts through; a blade leaves them bleeding.
  it.each(['shoots saw blades', 'saw gun', 'buzzsaw launcher'])('%s: cuts through, nothing else', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toEqual(['piercing']);
    expect(r.rules).toEqual([]);
  });
  it('bleeding blades bleed and nothing else', async () => {
    const r = await matchRecipe('bleeding blades');
    expect(kinds(r)).toEqual(['burn']);
    expect(r.projectile.flight).not.toContain('bouncing');
  });

  it.each(['shoots swords', 'shoots scythes'])('%s: thrown blades that cut through, not a swing', async (p) => {
    const r = await matchRecipe(p);
    expect(r.emitter.kind).not.toBe('melee');
    expect(r.projectile.flight).toContain('piercing');
    expect(r.projectile.lifeS).toBeGreaterThan(0.4);
    // A plain blade has no fire of its own (round 5: "one strong slash").
    expect(has(r, 'onHit', 'burn')).toBe(false);
  });

  it.each(['sword gun', 'katana gun'])('%s: a wide short arc that pierces', async (p) => {
    const r = await matchRecipe(p);
    expect(r.projectile.flight).toContain('piercing');
    expect(r.emitter.count).toBeGreaterThanOrEqual(3);
    expect(r.emitter.spreadDeg).toBeGreaterThanOrEqual(30);
    expect(r.projectile.lifeS).toBeLessThanOrEqual(0.4);
    expect(has(r, 'onHit', 'burn')).toBe(false);
  });

  it.each(['shoots drones', 'drone swarm', 'drone gun'])('%s home in', async (p) => {
    expect((await matchRecipe(p)).projectile.flight).toContain('homing');
  });

  it.each(['deploys turrets', 'shoots turrets', 'turret launcher'])('%s: places a turret that shoots enemies', async (p) => {
    expect(kinds(await matchRecipe(p))).toContain('summonTurret');
  });

  // One obvious effect per typed thing (owner ruling): a tornado pulls enemies in.
  it.each(['tornado gun', 'shoots tornadoes', 'hurricane launcher'])('%s pulls enemies in', async (p) => {
    const r = await matchRecipe(p);
    expect(kinds(r)).toEqual(['pull']);
  });

  it.each([
    ['a gun that bleeds', 'burn'], ['a gun that cuts', 'burn'], ['shoots rocks', 'push'],
    ['shoots hammers', 'push'], ['shoots eggs', 'spawn'], ['a gun that blinds', 'blind'], ['shoots bowling balls', 'push'],
  ] as const)('%s → %s', async (p, kind) => {
    expect(kinds(await matchRecipe(p))).toContain(kind);
  });

  // Owner, round 12: things with no effect any player would expect bring none (a knife is no bleed, a bat no
  // lifesteal, a skull no mark, a crystal no split, a vine no pull, a shark no mark, a bubble no float).
  it.each(['shoots knives', 'axe gun', 'shoots bubbles', 'shoots bats', 'shoots skulls', 'shoots crystals', 'shoots vines', 'shoots sharks'])(
    '%s: the thing, with no effect nobody typed', async (p) => {
      expect(kinds(await matchRecipe(p))).toEqual([]);
    });

  it.each([['shoots arrows', 'piercing'], ['arrow gun', 'piercing'], ['shoots nails', 'piercing'], ['nail gun', 'piercing'],
    ['shoots spears', 'piercing'], ['shoots birds', 'straight'], ['shoots stars', 'straight'], ['shuriken gun', 'piercing'],
    ['shoots cards', 'piercing']] as const)('%s → %s', async (p, flight) => {
    expect((await matchRecipe(p)).projectile.flight).toContain(flight);
  });

  it('shoots lasers is a laser gun, not a pistol that spawns lasers', async () => {
    const r = await matchRecipe('shoots lasers');
    expect(r.emitter.kind).toBe('beam');
    expect(kinds(r)).not.toContain('spawn');
  });

  it('a minigun that shoots grenades still spawns grenades from its bullets', async () => {
    const child = spawnChild(await matchRecipe('a minigun that shoots grenades'));
    expect(child?.emitter.kind).toBe('thrown');
    expect(explodesOnImpact(child!)).toBe(true);
  });
});

/** Weapon-like prompts from the sweep that read as nothing before. */
const SWEEP = [
  'shoots molotovs', 'shoots swords', 'shoots arrows', 'shoots bubbles', 'shoots nails', 'shoots drones', 'shoots knives',
  'shoots axes', 'shoots spears', 'shoots rocks', 'shoots discs', 'shoots needles', 'shoots hammers', 'shoots spikes',
  'shoots bats', 'shoots skulls', 'shoots darts', 'shoots frisbees', 'shoots bowling balls', 'shoots crystals', 'shoots stars',
  'shoots asteroids', 'shoots vines', 'shoots thorns', 'shoots sharks', 'shoots piranhas', 'shoots eggs',
  'shoots coins', 'shoots cards', 'shoots scythes', 'shoots cleavers', 'shoots chainsaws', 'sword gun', 'drone gun', 'nail gun',
  'bubble gun', 'arrow gun', 'shuriken gun', 'shuriken launcher', 'disc gun', 'molotov gun', 'turret gun', 'turret launcher',
  'axe gun', 'knife gun', 'a gun that rebounds', 'a gun that blinds', 'a gun that bleeds', 'a gun that cuts', 'a gun that slices',
  'a gun that stabs', 'a gun that sticks to walls', 'rebounding discs', 'cannonball', 'drone swarm',
];

describe('no weapon-like prompt from the sweep is dead', () => {
  // Owner, round 12: a thing with no obvious effect is still built: it fires the thing typed (its look), no more.
  it.each(SWEEP)('%s', async (p) => {
    const r = await matchRecipe(p);
    expect(dead(r) && r.projectile.thing === undefined && r.projectile.model === undefined && r.projectile.glyph === undefined).toBe(false);
  });
});

describe('in the sim, the guns these words build do the thing', () => {
  /** Fires one trigger pull of the prompt's gun (fitted to room 1) in an open arena; returns every event. */
  async function fire(p: string, steps: number, setup: (s: Sim) => void = () => {}): Promise<{ s: Sim; ev: SimEvent[] }> {
    const s = new Sim({ seed: 3, bounds: { min: [-30, 0, -40], max: [30, 12, 10] }, solids: [] });
    s.setRecipe(fitToBudget(await matchRecipe(p), 100));
    setup(s);
    const ev = [...s.step({ held: true, pressed: true, reload: false })];
    for (let i = 0; i < steps; i++) ev.push(...s.step({ held: false, pressed: false, reload: false }));
    return { s, ev };
  }
  const booms = (ev: SimEvent[]) => ev.filter((e) => e.t === 'effect' && e.kind === 'explode').length;

  it('shoots bombs: a bomb that misses everything still explodes on the floor', async () => {
    expect(booms((await fire('shoots bombs', 240)).ev)).toBe(1);
  });

  it('shoot rockets: a rocket that misses explodes on the far wall', async () => {
    expect(booms((await fire('shoot rockets', 240)).ev)).toBe(1);
  });

  it('cluster bomb: one throw sets off the bomb and its bomblets', async () => {
    expect(booms((await fire('cluster bomb', 300)).ev)).toBeGreaterThanOrEqual(4);
  });

  it('mines: the mine sits on the floor, then goes off when an enemy walks up', async () => {
    const { s, ev } = await fire('mines', 120);
    expect(booms(ev)).toBe(0);
    expect(s.shots).toHaveLength(1);
    const at = s.shots[0]!.pos;
    s.addTarget({ kind: 'dummy', pos: [at[0] + 1, 0.5, at[2]] });
    const later = s.step({ held: false, pressed: false, reload: false });
    expect(booms(later)).toBe(1);
    expect(s.targets[0]!.hp).toBeLessThan(100);
  });

  it('bullets ricochet off walls: the shot bounces off the far wall', async () => {
    expect((await fire('bullets ricochet off walls', 240)).ev.some((e) => e.t === 'bounce')).toBe(true);
  });
});
