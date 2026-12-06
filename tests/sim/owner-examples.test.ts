// The owner's four examples end to end: typed text through the real matcher (with the concept
// engine), then the recipe it gives played in the Sim. Each does what the owner pictured.
import { describe, expect, it } from 'vitest';
import { matchDetailed } from '../../src/interpret/matcher';
import { parseModel } from '../../src/recipe/model';
import type { Recipe } from '../../src/recipe/schema';
import { Sim, type SimConfig } from '../../src/sim/sim';
import { igniteAt } from '../../src/sim/matter';
import type { FireInput, SimEvent, Target, Vec3 } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: true, reload: false };
const IDLE: FireInput = { held: false, pressed: false, reload: false };
const config = (over: Partial<SimConfig> = {}): SimConfig => ({ seed: 7, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [], ...over });

function play(r: Recipe, over: Partial<SimConfig> = {}): Sim {
  const s = new Sim(config(over));
  s.setRecipe(r);
  return s;
}
function run(s: Sim, input: FireInput, n: number): SimEvent[] {
  const out: SimEvent[] = [];
  for (let i = 0; i < n; i++) out.push(...s.step(input));
  return out;
}
function add(s: Sim, pos: Vec3, hp = 800, kind: 'chaser' | 'dummy' = 'chaser'): Target {
  return s.targets[s.addTarget({ kind, pos, hp }) - 1]!;
}
const matterOf = (ev: SimEvent[], kind: string) => ev.filter((e): e is Extract<SimEvent, { t: 'matter' }> => e.t === 'matter' && e.kind === kind);

describe('mario bros shell launcher', () => {
  it('the shell drops to the floor, slides, bounces off a wall and knocks an enemy down', async () => {
    const d = await matchDetailed('mario bros shell launcher');
    const r = d.recipe;
    expect(r.projectile.flight).toContain('sliding');
    expect(r.look.hold).toBe('launcher');
    expect(parseModel(r.projectile.model)).not.toBeNull();
    const s = play(r, { solids: [{ min: [-6, 0, -16], max: [6, 3, -15] }] });
    s.player.aim = [0, -0.1, -1];
    const foe = add(s, [0, 0.6, -8]);
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 20));
    const shell = s.shots.find((x) => x.recipe === r || x.recipe.projectile.flight.includes('sliding'));
    expect(shell, 'the shell is still going').toBeDefined();
    expect(shell!.pos[1], 'down on the floor').toBeLessThan(0.5);
    const rest = run(s, IDLE, 150);
    const all = [...ev, ...rest];
    expect(all.some((e) => e.t === 'bounce'), 'off the wall').toBe(true);
    expect(matterOf(all, 'knockDown').some((e) => e.target === foe.id), 'knocked down').toBe(true);
    expect(foe.hp).toBeLessThan(800);
  });
});

describe('poop launcher', () => {
  // One intrinsic effect per typed noun: poop alone brings its stink; "sticky" and "slippery" typed bring the glue and the puddle.
  it('a lobbed blob splats into a puddle that slows and slips enemies, and its stink keeps them off', async () => {
    const r = (await matchDetailed('sticky slippery poop launcher')).recipe;
    expect(r.emitter.kind).toBe('thrown');
    expect(r.projectile.gravity).toBeGreaterThan(0);
    expect(parseModel(r.projectile.model)?.material).toBe('goo');
    const s = play(r);
    s.player.aim = [0, 0, -1];
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 120));
    expect(matterOf(ev, 'puddle').length, 'splats into a puddle').toBeGreaterThan(0);
    const puddle = s.patches.find((p) => p.kind === 'puddle');
    expect(puddle, 'the puddle lingers').toBeDefined();
    expect(puddle!.pos[1]).toBeLessThan(0.2);
    // An enemy walking through it slows and slips.
    const foe = add(s, [puddle!.pos[0], 0, puddle!.pos[2] - 0.2]);
    run(s, IDLE, 10);
    expect((foe.status.slow ?? 0) > 0 || (foe.status.slip ?? 0) > 0 || (foe.status.glue ?? 0) > 0, 'slowed or slipping').toBe(true);
  });

  it('a direct hit glues the enemy and the stink drives the rest away', async () => {
    const r = (await matchDetailed('sticky slippery poop launcher')).recipe;
    expect(r.rules.some((x) => x.effect.kind === 'glue')).toBe(true);
    expect(r.rules.some((x) => x.effect.kind === 'repelAura')).toBe(true);
    const s = play(r);
    const near = add(s, [0, 1.2, -5], 5000, 'dummy');
    s.player.aim = [0, -0.06, -1];
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 20));
    expect(ev.some((e) => e.t === 'hit' && e.target === near.id), 'hits').toBe(true);
    expect(near.status.glue, 'glued').toBeGreaterThan(0);
    const ring = s.patches.find((p) => p.kind === 'repel');
    expect(ring, 'a stink ring').toBeDefined();
    // A chaser coming in turns away at the ring's edge.
    const foe = add(s, [ring!.pos[0], 0, ring!.pos[2] - ring!.radius - 1]);
    let closest = Infinity;
    for (let i = 0; i < 90; i++) { s.step(IDLE); closest = Math.min(closest, Math.hypot(foe.pos[0] - ring!.pos[0], foe.pos[2] - ring!.pos[2])); }
    expect(closest, 'kept off').toBeGreaterThan(ring!.radius * 0.5);
  });
});

describe('fart spray', () => {
  it('a short cone that leaves a lingering cloud enemies flee, which goes up if fire touches it', async () => {
    const r = (await matchDetailed('fart spray')).recipe;
    expect(r.emitter.kind).toBe('spread');
    expect(r.look.hold).toBe('sprayer');
    const reach = r.projectile.speed * r.projectile.lifeS;
    expect(reach, 'short range').toBeLessThan(14);
    const s = play(r);
    const foe = add(s, [0, 0, -12]);
    const ev = run(s, HOLD, 1).concat(run(s, IDLE, 60));
    expect(matterOf(ev, 'cloud').length).toBeGreaterThan(0);
    const cloud = s.patches.find((p) => p.kind === 'cloud')!;
    expect(cloud.fuel).toBe(true);
    // An enemy that walks into it turns and runs.
    foe.pos = [cloud.pos[0], 0, cloud.pos[2] - 0.5];
    run(s, IDLE, 30);
    expect(foe.status.fear ?? 0, 'flees').toBeGreaterThan(0);
    // It lingers.
    run(s, IDLE, 60);
    expect(s.patches.some((p) => p.kind === 'cloud'), 'still there 2.5 s later').toBe(true);
    // Fire goes through it: it ignites.
    const fire: SimEvent[] = [];
    const c = s.patches.find((p) => p.kind === 'cloud')!;
    igniteAt(s, c.pos, 1, fire);
    expect(matterOf(fire, 'ignite').length).toBeGreaterThan(0);
  });
});

describe('bite with my mouth', () => {
  it('nothing flies: a lunge at the enemy in front that bites it and heals', async () => {
    const r = (await matchDetailed('bite with my mouth')).recipe;
    expect(r.emitter.kind).toBe('melee');
    expect(r.look.hold).toBe('teeth');
    expect(r.projectile.model).toBeUndefined();
    const s = play(r);
    s.player.pips = Math.max(1, s.player.pips - 1);
    const pips = s.player.pips;
    const foe = add(s, [0, 1.2, -5], 2000, 'dummy');
    const ev: SimEvent[] = [];
    for (let k = 0; k < 6; k++) { ev.push(...run(s, HOLD, 1)); ev.push(...run(s, IDLE, 40)); }
    expect(matterOf(ev, 'lunge').length, 'lunges').toBeGreaterThan(0);
    expect(s.player.pos[2]).toBeLessThan(-1.5);
    expect(foe.hp).toBeLessThan(2000);
    expect(s.player.pips, 'heals').toBeGreaterThan(pips);
    // Melee: no shot outlives the swing.
    expect(s.shots.every((x) => x.age < 0.5)).toBe(true);
  });
});

describe('banana peel trap', () => {
  it('lies on the floor until an enemy walks up, then knocks it over', async () => {
    const r = (await matchDetailed('banana peel trap')).recipe;
    expect(r.projectile.flight).toContain('sticky');
    const s = play(r);
    s.player.aim = [0, -0.3, -1];
    run(s, HOLD, 1);
    run(s, IDLE, 90);
    const peel = s.shots.find((x) => x.recipe.projectile.flight.includes('sticky'));
    expect(peel, 'still waiting').toBeDefined();
    expect(peel!.pos[1], 'on the floor').toBeLessThan(0.5);
    const foe = add(s, [peel!.pos[0], 0, peel!.pos[2] - 6]);
    const ev = run(s, IDLE, 180);
    expect(matterOf(ev, 'knockDown').some((e) => e.target === foe.id), 'slips and goes down').toBe(true);
  });
});
