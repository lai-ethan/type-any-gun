// Named items the interpreter reads as fixed shapes behave that way in the sim once armed at an
// Act I budget: a katana is one strong slash, a bolt action is one heavy round, a tripwire is a
// line of three posts that trips and snags, a meteor shower is six strikes from above, and a held
// shield blocks the next hit and bashes back.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { armFor } from '../../src/game/arm';
import { ACT_SPECS } from '../../src/game/progress/acts';
import { DT, EYE_HEIGHT, Sim } from '../../src/sim/sim';
import { hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import { AIRDROP_HEIGHT } from '../../src/sim/flight';
import type { Recipe } from '../../src/recipe/schema';
import type { FireInput, SimEvent, Target } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const PRESS: FireInput = { held: true, pressed: true, reload: false };
const BUDGET = ACT_SPECS[1].budget0;

async function armed(text: string): Promise<Recipe> {
  return armFor((await interpret(text, undefined, {})).recipe, BUDGET);
}

function sim(r: Recipe): Sim {
  const s = new Sim({ seed: 3, bounds: { min: [-40, 0, -40], max: [40, 20, 40] }, solids: [] });
  s.setRecipe(r);
  s.player.pos = [0, 0, 0];
  s.player.invulnS = 1e9;
  return s;
}

function enemyAt(s: Sim, z: number): Target {
  const id = spawnEnemy(s, 'chaser', [0, 0, z], 1);
  const t = s.targets.find((x) => x.id === id)!;
  const dy = t.pos[1] - EYE_HEIGHT;
  const l = Math.hypot(dy, z);
  s.player.aim = [0, dy / l, z / l];
  return t;
}

describe('named items in the sim', () => {
  it('a katana is one strong slash: under two a second, and one swing kills a basic chaser', async () => {
    const r = await armed('katana');
    expect(r.emitter.kind).toBe('melee');
    expect(r.emitter.rate).toBeLessThanOrEqual(1.6);
    const s = sim(r);
    const t = enemyAt(s, -2.2);
    s.step(PRESS);
    for (let i = 0; i < 20; i++) s.step(IDLE);
    expect(t.alive).toBe(false);
  });

  it('a bolt action holds one round and one round kills a basic chaser at 20 m', async () => {
    const r = await armed('bolt action rifle');
    expect(r.emitter.magazine).toBe(1);
    expect(r.emitter.count).toBe(1);
    const s = sim(r);
    const t = enemyAt(s, -20);
    s.step(PRESS);
    for (let i = 0; i < 30 && t.alive; i++) s.step(IDLE);
    expect(t.alive).toBe(false);
  });

  // One obvious effect per typed thing (owner ruling): a tripwire trips.
  it('a tripwire lays three posts in a line across the aim; an enemy walking in is tripped', async () => {
    const r = await armed('tripwire');
    expect(r.emitter.trap).toBe(1);
    const s = sim(r);
    s.player.aim = [0, 0, -1];
    s.step(PRESS);
    const posts = s.shots.filter((x) => x.trap && !x.dead);
    expect(posts.length).toBe(3);
    // Side by side along x, at the same depth.
    const zs = posts.map((p) => p.pos[2]);
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(0.05);
    expect(Math.max(...posts.map((p) => p.pos[0])) - Math.min(...posts.map((p) => p.pos[0]))).toBeGreaterThan(1.5);
    for (let i = 0; i < 40; i++) s.step(IDLE);
    const t = enemyAt(s, -9);
    t.hp = t.maxHp = 1e4;
    const kinds = new Set<string>();
    for (let i = 0; i < 300; i++) for (const e of s.step(IDLE)) if (e.t === 'effect' || e.t === 'matter') kinds.add(e.kind);
    expect(kinds.has('knockDown')).toBe(true);
  });

  it('a meteor shower is six strikes falling from above', async () => {
    const r = await armed('meteor shower');
    const s = sim(r);
    enemyAt(s, -12);
    s.step(PRESS);
    const strikes = s.shots.filter((x) => !x.hostile && !x.dead);
    expect(strikes.length).toBe(6);
    for (const x of strikes) {
      expect(x.pos[1]).toBeGreaterThan(AIRDROP_HEIGHT * 0.8);
      expect(x.vel[1]).toBeLessThan(0);
    }
  });

  it('a held shield, raised, blocks a hit from the front and bashes what it hits back', async () => {
    const r = await armed('shield');
    expect(r.emitter.kind).toBe('melee');
    const s = sim(r);
    s.player.invulnS = 0;
    const t = enemyAt(s, -2.2);
    t.hp = t.maxHp = 1e4;
    const ev: SimEvent[] = [];
    let pushed = false;
    for (const e of s.step(PRESS)) if (e.t === 'effect' && e.kind === 'push') pushed = true;
    for (let i = 0; i < 6 && !pushed; i++) for (const e of s.step(IDLE)) if (e.t === 'effect' && e.kind === 'push') pushed = true;
    expect(pushed).toBe(true);
    // Was: any hit absorbed by an onFire shield buff. Now a held shield (Emitter.guard) raised by aim blocks a bite from the front.
    s.step({ ...IDLE, ads: true });
    expect(s.guardUp).toBe(true);
    const p = s.player.pos;
    hitPlayer(s, ev, [p[0], p[1] + 1, p[2] - 1]);
    expect(ev.some((e) => e.t === 'guard')).toBe(true);
    expect(s.player.pips).toBe(5);
    void DT;
  });
});
