// A typed thing plays like what it is (the owner, after the judge's top complaint: "spider", "cat" and "rubber
// chicken" all handled like a pistol). Over the audit list of things players type as a bare gun:
//   - at most a small stated share (10%) keep the plain pistol's exact handling;
//   - heavy things are slow, few, big, arcing and hit hard; swarm things fast, many, small and light; long thin
//     things fly fast and straight; round bouncy things are lobbed (handling by rule from properties, nature.ts);
//   - no thing gains more than one intrinsic effect;
//   - the thing's row says its handling in terse caps.

import { beforeAll, describe, expect, it } from 'vitest';
import { interpret, type InterpretResult } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { unitsOf } from '../../src/interpret/trace';
import { natureKind, natureOf } from '../../src/interpret/nature';
import { emptyProps } from '../../src/interpret/concepts/ontology';
import { STARTER, type Recipe } from '../../src/recipe/schema';
import { NATURE_AUDIT } from './nature-things';

const read = (x: string) => interpret(x, undefined, {});
async function start(t: string): Promise<InterpretResult> {
  const { result } = await capStartGun(t, await read(t), read);
  return result;
}

const P = STARTER;
/** The plain pistol's exact handling. */
function pistolHandling(r: Recipe): boolean {
  const e = r.emitter, p = r.projectile;
  return e.kind === P.emitter.kind && e.rate === P.emitter.rate && e.magazine === P.emitter.magazine && e.count === P.emitter.count
    && p.speed === P.projectile.speed && p.size === P.projectile.size && p.gravity === P.projectile.gravity;
}

/** The most of the audit list that may keep the pistol's exact handling (everyday hand-sized things: a laptop, a toaster). */
const PISTOL_SHARE_MAX = 0.1;

describe('a typed thing plays like what it is', () => {
  const guns = new Map<string, InterpretResult>();
  beforeAll(async () => {
    for (const t of NATURE_AUDIT) guns.set(t, await start(t));
  }, 300_000);
  const gun = (t: string) => guns.get(t)!.recipe;
  const row = (t: string) => (guns.get(t)!.readback ?? []).map((x) => x.became).join(' | ');

  it(`at most ${PISTOL_SHARE_MAX * 100}% of the audit list share the plain pistol's exact handling`, () => {
    const same = NATURE_AUDIT.filter((t) => pistolHandling(gun(t)));
    expect(same.length / NATURE_AUDIT.length, same.join(', ')).toBeLessThanOrEqual(PISTOL_SHARE_MAX);
  });

  it.each(['fridge', 'piano', 'anvil', 'cow', 'elephant', 'brick'])('heavy: %s is slow, few, big, arcing and hits hard', (t) => {
    const r = gun(t);
    expect(r.emitter.rate).toBeLessThan(P.emitter.rate / 2);
    expect(r.emitter.magazine).toBeLessThan(P.emitter.magazine);
    expect(r.projectile.size).toBeGreaterThan(P.projectile.size);
    expect(r.projectile.speed).toBeLessThan(P.projectile.speed);
    expect(r.projectile.gravity).toBeGreaterThan(0);
    expect(r.projectile.damage).toBeGreaterThan(P.projectile.damage * 2);
    expect(row(t)).toMatch(/HEAVY · SLOW · HITS HARD/);
  });

  it.each(['bee', 'bees', 'spider', 'wasp', 'mosquito', 'scorpion'])('swarm: %s is fast, many, small and light', (t) => {
    const r = gun(t);
    expect(r.emitter.rate).toBeGreaterThan(P.emitter.rate * 1.5);
    expect(r.emitter.magazine).toBeGreaterThan(P.emitter.magazine * 2);
    expect(r.projectile.size).toBeLessThan(P.projectile.size);
    expect(r.projectile.damage).toBeLessThan(P.projectile.damage);
    expect(row(t)).toMatch(/SWARM · FAST · LIGHT/);
  });

  it.each(['snake', 'pencil', 'needle', 'worm'])('long and thin: %s flies fast and straight', (t) => {
    const r = gun(t);
    expect(r.projectile.speed).toBeGreaterThan(P.projectile.speed * 1.5);
    expect(r.projectile.gravity).toBe(0);
    expect(row(t)).toMatch(/LONG · FAST SHOTS/);
  });

  it.each(['balloon', 'football', 'basketball'])('round and bouncy: %s is lobbed', (t) => {
    const r = gun(t);
    expect(r.projectile.gravity).toBeGreaterThan(0.3);
    expect(r.projectile.speed).toBeLessThan(P.projectile.speed);
    expect(row(t)).toMatch(/LOBBED/);
  });

  it('the classes differ the expected way from one another', () => {
    const pulls = (r: Recipe) => r.emitter.rate;
    expect(pulls(gun('fridge'))).toBeLessThan(pulls(gun('guitar')));
    expect(pulls(gun('guitar'))).toBeLessThan(pulls(gun('cat')));
    expect(pulls(gun('cat'))).toBeLessThan(pulls(gun('bee')));
    expect(gun('fridge').projectile.size).toBeGreaterThan(gun('cat').projectile.size);
    expect(gun('cat').projectile.size).toBeGreaterThan(gun('bee').projectile.size);
    expect(gun('snake').projectile.speed).toBeGreaterThan(gun('cat').projectile.speed);
  });

  it('no thing gains more than one intrinsic effect', () => {
    const many = NATURE_AUDIT.filter((t) => unitsOf(gun(t)).length > 1).map((t) => `${t}: ${unitsOf(gun(t)).join(', ')}`);
    expect(many).toEqual([]);
  });

  it('each owner example brings its one obvious effect', () => {
    const units = (t: string) => unitsOf(gun(t));
    expect(units('spider')).toEqual(['glue']);
    expect(units('cat')).toEqual(['knockDown']);
    expect(units('rubber chicken')).toEqual(['stunDance']);
    expect(units('bee')).toEqual(['poison']);
    expect(units('snake')).toEqual(['poison']);
    expect(units('frog')).toEqual(['flight:bouncing']);
    // A frog hops once; it is no bouncy ball.
    expect(gun('frog').projectile.bounces).toBe(1);
    // A thing with no obvious effect brings none.
    for (const t of ['dog', 'bird', 'chicken', 'duck', 'book', 'chair']) expect(units(t), t).toEqual([]);
  });

  it('"rubber chicken" is the Rubber Chicken: the gun is the chicken, named whole', () => {
    const r = gun('rubber chicken');
    expect(r.look.name).toBe('Rubber Chicken');
    expect(r.look.object).toBe('rubber chicken');
    expect(row('rubber chicken')).toMatch(/SMALL · QUICK · LIGHT/);
  });
});

describe('a thing\'s nature gives way to what the player said', () => {
  it('a weapon noun keeps its own handling ("spider shotgun" is a shotgun)', async () => {
    const r = (await start('spider shotgun')).recipe;
    expect(r.emitter.kind).toBe('spread');
    expect(r.emitter.count).toBeGreaterThan(1);
  }, 30_000);

  it('a typed number scales the nature ("big magazine fridge" holds more than a fridge, and is still heavy)', async () => {
    const fridge = (await start('fridge')).recipe;
    const big = (await start('big magazine fridge')).recipe;
    expect(big.emitter.magazine).toBeGreaterThan(fridge.emitter.magazine);
    expect(big.emitter.rate).toBe(fridge.emitter.rate);
  }, 30_000);
});

describe('nature by rule from properties', () => {
  const props = (o: Partial<ReturnType<typeof emptyProps>>) => ({ ...emptyProps(), ...o });
  it('reads the kind from size, mass, shape and traits, not from the word', () => {
    expect(natureKind(props({ size: 5, mass: 5, shape: 'box' }))).toBe('heavy');
    expect(natureKind(props({ size: 1, mass: 1, shape: 'creature', traits: ['alive', 'swarm'] }))).toBe('swarm');
    expect(natureKind(props({ size: 4, mass: 2, shape: 'stick', traits: ['alive'] }))).toBe('thin');
    expect(natureKind(props({ size: 3, mass: 1, shape: 'ball', surface: ['bouncy'] }))).toBe('lobbed');
    expect(natureKind(props({ size: 3, mass: 3, shape: 'box' }))).toBeUndefined();
    // A gas or a liquid is no shot of its own nature (it is sprayed, puffed or poured).
    expect(natureKind(props({ size: 3, mass: 1, material: 'gas' }))).toBeUndefined();
  });

  it('keeps each kind about the pistol\'s damage a second (the fitting moves little), and the heavy ones pull often enough', () => {
    for (const p of [props({ size: 5, mass: 5 }), props({ size: 3, mass: 4 }), props({ size: 1, mass: 1, traits: ['swarm'] }), props({ size: 4, mass: 3 })]) {
      const n = natureOf(p)!;
      const dps = n.emitter.rate * n.projectile.damage;
      expect(dps).toBeGreaterThan(P.emitter.rate * P.projectile.damage * 0.85);
      expect(dps).toBeLessThan(P.emitter.rate * P.projectile.damage * 1.15);
      // balance/handling.ts PULL_FLOOR: a start gun pulls at least 1.1 times a second, reload included.
      const gap = 1 / n.emitter.rate;
      expect(n.emitter.magazine / ((n.emitter.magazine - 1) * gap + Math.max(n.emitter.reloadS, gap))).toBeGreaterThanOrEqual(1.1);
    }
  });
});
