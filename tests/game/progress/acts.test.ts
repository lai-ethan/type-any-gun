import { describe, expect, it } from 'vitest';
import {
  MUTATORS, affixUnits, bossHp, roomUnitsAt, ACTS, ACT_SPECS, AFFIXES, BIOMES, BOSSES, LIVE_CAP, MAX_ROOM_UNITS, MAX_SWARM_GROUPS, ROSTER_KINDS, SPLIT_COUNT, STEPS_PER_ACT, SWARM_GROUP,
  actBudget, bossFor, bossPhaseAt, composeRoom, roomThreat, scalingRoom, unitsOf, unitsPerWave, type CombatNode, type RoomPlan,
} from '../../../src/game/progress/acts';
import { CLAMPS, TELL_MIN_S } from '../../../src/game/progress/mods';
import { makeRng } from '../../../src/game/progress/rng';
import { ENEMY_KINDS, SPLIT_COUNT as SIM_SPLIT, SWARM_GROUP as SIM_SWARM } from '../../../src/sim/enemies';
import { LAYOUTS, BOSS_ARENAS, LIVE_CAP as RUN_LIVE_CAP, MODIFIERS, wavesFor } from '../../../src/game/rooms';

const NODES: CombatNode[] = ['fight', 'elite', 'challenge', 'boss'];
const plans = (n = 200) => {
  const out: { act: 1 | 2 | 3; step: number; node: CombatNode; plan: RoomPlan }[] = [];
  for (const act of ACTS) for (let step = 0; step <= STEPS_PER_ACT; step++) for (const node of NODES) {
    for (let s = 0; s < n; s++) out.push({ act, step, node, plan: composeRoom(makeRng(s * 31 + step), { act, step, node }) });
  }
  return out;
};

describe('acts: constants agree with the sim and the rooms', () => {
  it('kinds, swarm group, split count, live cap', () => {
    for (const k of ROSTER_KINDS) expect(ENEMY_KINDS).toContain(k);
    expect(SWARM_GROUP).toBe(SIM_SWARM);
    expect(SPLIT_COUNT).toBe(SIM_SPLIT);
    expect(LIVE_CAP).toBe(RUN_LIVE_CAP);
  });

  it('biomes use real layouts and every layout is in some base biome', () => {
    const names = new Set(LAYOUTS.map((l) => l.name));
    for (const b of BIOMES) {
      for (const l of b.layouts) expect(names.has(l), `${b.id}: ${l}`).toBe(true);
      if (b.modifierBias) expect(MODIFIERS as readonly string[]).toContain(b.modifierBias);
    }
    const used = new Set(BIOMES.filter((b) => !b.unlock).flatMap((b) => b.layouts));
    for (const n of names) expect(used.has(n), n).toBe(true);
    for (const a of ACTS) expect(BIOMES.filter((b) => b.act === a && !b.unlock).length).toBeGreaterThanOrEqual(1);
    // Each boss fights in its own arena (rooms.ts BOSS_ARENAS), never in an ordinary room.
    const arenas = new Set(BOSS_ARENAS.map((l) => l.name));
    for (const boss of BOSSES) { expect(arenas.has(boss.arena), boss.id).toBe(true); expect(names.has(boss.arena), boss.id).toBe(false); }
    expect(new Set(BOSSES.map((b) => b.arena)).size).toBe(BOSSES.length);
  });
});

describe('composeRoom', () => {
  const all = plans();

  it('never sends more than MAX_ROOM_UNITS, never more than LIVE_CAP in one wave, at most MAX_SWARM_GROUPS swarm', () => {
    // Plain checks gathered into one list: thousands of expect() calls would be slow.
    const bad: string[] = [];
    const check = (ok: boolean, what: string) => { if (!ok && bad.length < 20) bad.push(what); };
    for (const { act, step, node, plan } of all) {
      const tag = `act ${act} step ${step} ${node}`;
      check(plan.units <= MAX_ROOM_UNITS, `${tag}: ${plan.units} units`);
      check(plan.rows.reduce((s, r) => s + r.count * (unitsOf(r.kind) + affixUnits(r.affix)), 0) === plan.units, `${tag}: unit count`);
      for (const w of unitsPerWave(plan)) check(w <= LIVE_CAP, `${tag}: wave of ${w}`);
      const swarm = plan.rows.filter((r) => r.kind === 'swarm');
      for (const r of swarm) check(r.count % SWARM_GROUP === 0, `${tag}: swarm ${r.count}`);
      check(swarm.reduce((s, r) => s + r.count, 0) / SWARM_GROUP <= MAX_SWARM_GROUPS, `${tag}: swarm groups`);
      for (const r of plan.rows) {
        check(r.count > 0, `${tag}: empty row`);
        check((ACT_SPECS[act].roster[r.kind] ?? 0) > 0, `${tag}: ${r.kind} not in roster`);
        if (r.rank) check(r.count === 1, `${tag}: ranked row of ${r.count}`);
        if (r.kind === 'swarm') check(r.rank === undefined, `${tag}: ranked swarm`);
        // Plain elites roll affixes by act; an Elite node's mini-boss always carries a mutator.
        if (r.affix) {
          check((r.rank === 'elite' && AFFIXES[r.affix].minAct <= act) || (r.rank === 'miniboss' && node === 'elite' && MUTATORS.includes(r.affix)),
            `${tag}: affix ${r.affix}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it('stays inside the caps even at the top threat multiplier and elite bonus', () => {
    for (let s = 0; s < 300; s++) {
      for (const act of ACTS) {
        const plan = composeRoom(makeRng(s), { act, step: 4, node: 'elite', threatMul: CLAMPS.threatMul[1], eliteChanceAdd: 0.5, affixChanceAdd: 1 });
        expect(plan.units).toBeLessThanOrEqual(MAX_ROOM_UNITS);
        for (const w of unitsPerWave(plan)) expect(w).toBeLessThanOrEqual(LIVE_CAP);
      }
    }
  });

  it('replaces the old scaling: late rooms are harder by mix, not by head count', () => {
    // The old table grows head count without limit in overtime (room 20: 149 enemies, twice that with 'double').
    const total = (room: number) => wavesFor(room).reduce((s, e) => s + e.count, 0);
    expect(total(11)).toBeGreaterThan(MAX_ROOM_UNITS);
    expect(total(20)).toBeGreaterThan(2 * MAX_ROOM_UNITS);
    const avg = (act: 1 | 2 | 3, f: (p: RoomPlan) => number) => {
      const xs = all.filter((x) => x.act === act && x.node === 'fight' && x.step === 4).map((x) => f(x.plan));
      return xs.reduce((a, b) => a + b, 0) / xs.length;
    };
    const heavy = (p: RoomPlan) => p.rows.filter((r) => ['shield', 'sniper', 'charger', 'healer', 'bomber'].includes(r.kind)).reduce((s, r) => s + r.count, 0);
    expect(avg(3, (p) => p.threat)).toBeGreaterThan(avg(2, (p) => p.threat));
    expect(avg(2, (p) => p.threat)).toBeGreaterThan(avg(1, (p) => p.threat));
    expect(avg(3, (p) => p.elites)).toBeGreaterThan(avg(1, (p) => p.elites));
    expect(avg(3, heavy)).toBeGreaterThan(avg(1, heavy) * 1.5);
    expect(avg(3, (p) => p.units)).toBeLessThanOrEqual(MAX_ROOM_UNITS);
    // Rooms are not empty either: act 1 step 0 (the onboarding room: three or four enemies since the judge's round, it
    // was five) has at least 3.5 enemies on average, step 1 at least 8.
    const first = all.filter((x) => x.act === 1 && x.node === 'fight' && x.step === 0).map((x) => x.plan.units);
    expect(first.reduce((a, b) => a + b, 0) / first.length).toBeGreaterThanOrEqual(3.5);
    const second = all.filter((x) => x.act === 1 && x.node === 'fight' && x.step === 1).map((x) => x.plan.units);
    expect(second.reduce((a, b) => a + b, 0) / second.length).toBeGreaterThanOrEqual(8);
  });

  it('elite rooms always have a mini-boss (with a mutator), closing the room; act 1 plain elites have no affixes', () => {
    for (const { act, node, plan } of all) {
      if (node === 'elite') {
        expect(plan.minibosses).toBe(1);
        const last = Math.max(...plan.rows.map((r) => r.atS));
        expect(plan.rows.find((r) => r.rank === 'miniboss')!.atS).toBe(last);
      }
      if (act === 1) expect(plan.rows.some((r) => r.affix && r.rank !== 'miniboss')).toBe(false);
      if (node === 'elite') expect(MUTATORS).toContain(plan.rows.find((r) => r.rank === 'miniboss')!.affix);
    }
  });

  it('spends about its threat budget', () => {
    // Act I's elites (lighter: ACT1_RISK_THREAT) are their mini-boss and a few more: the mini-boss alone can be over that budget.
    for (const { act, step, node, plan } of all.filter((x, i) => i % 7 === 0 && !(x.act === 1 && x.node === 'elite'))) {
      const t = roomThreat({ act, step, node });
      expect(plan.threat).toBeLessThanOrEqual(t + 1.5);
      // Never far under, unless the unit cap stopped it.
      if (plan.units < Math.min(MAX_ROOM_UNITS, roomUnitsAt(act, step)) - 3) expect(plan.threat).toBeGreaterThan(t * 0.75 - 1);
    }
  });

  it('is deterministic for an rng seed', () => {
    for (let s = 0; s < 50; s++) {
      expect(composeRoom(makeRng(s), { act: 2, step: 3, node: 'fight' })).toEqual(composeRoom(makeRng(s), { act: 2, step: 3, node: 'fight' }));
    }
  });

  it('a boss room\'s escorts arrive after 20 s and are light', () => {
    for (const { node, plan } of all) {
      if (node !== 'boss') continue;
      for (const r of plan.rows) expect(r.atS).toBeGreaterThanOrEqual(20);
      expect(plan.units).toBeLessThanOrEqual(MAX_ROOM_UNITS / 2);
    }
  });
});

describe('budget and scaling', () => {
  it('the gun budget rises every step and jumps at each act', () => {
    let last = 0;
    for (const act of ACTS) {
      for (let s = 0; s <= STEPS_PER_ACT; s++) { expect(actBudget(act, s)).toBeGreaterThan(last); last = actBudget(act, s); }
    }
    expect(actBudget(1, 0)).toBe(100);
    expect(actBudget(2, 0) - actBudget(1, STEPS_PER_ACT)).toBeGreaterThan(15);
    expect(actBudget(3, 0) - actBudget(2, STEPS_PER_ACT)).toBeGreaterThan(15);
  });

  it('scalingRoom maps acts onto the sim\'s room scaling, 1–18', () => {
    expect(scalingRoom(1, 0)).toBe(1);
    expect(scalingRoom(1, 5)).toBe(6);
    expect(scalingRoom(2, 0)).toBe(7);
    expect(scalingRoom(3, 5)).toBe(18);
  });
});

describe('bosses', () => {
  it('three distinct bosses, one per act', () => {
    expect(BOSSES.length).toBe(3);
    expect(new Set(BOSSES.map((b) => b.id)).size).toBe(3);
    for (const a of ACTS) expect(bossFor(a).act).toBe(a);
  });

  it('phases start at full hp, descend, and name real patterns; every pattern is used', () => {
    for (const b of BOSSES) {
      expect(b.phases[0]!.fromHp).toBe(1);
      for (let i = 1; i < b.phases.length; i++) expect(b.phases[i]!.fromHp).toBeLessThan(b.phases[i - 1]!.fromHp);
      const ids = new Set(b.patterns.map((p) => p.id));
      expect(ids.size).toBe(b.patterns.length);
      for (const ph of b.phases) {
        expect(ph.patterns.length).toBeGreaterThan(0);
        for (const id of ph.patterns) expect(ids.has(id), `${b.id}: ${id}`).toBe(true);
        if (ph.adds) expect(ph.adds.maxAlive).toBeLessThanOrEqual(LIVE_CAP);
      }
      for (const p of b.patterns) expect(b.phases.some((ph) => ph.patterns.includes(p.id)), `${b.id}: ${p.id} unused`).toBe(true);
    }
  });

  it('every pattern is telegraphed by sight and sound, readable even at the shortest tells', () => {
    for (const b of BOSSES) {
      for (const p of b.patterns) {
        expect(p.tellVisual.length, p.id).toBeGreaterThan(10);
        expect(p.tellAudio.length, p.id).toBeGreaterThan(2);
        expect(p.counterplay.length, p.id).toBeGreaterThan(10);
        expect(p.tellS * CLAMPS.telegraphMul[0], p.id).toBeGreaterThanOrEqual(TELL_MIN_S - 1e-9);
        expect(p.damagePips).toBe(1);
      }
    }
  });

  it('later bosses are tougher', () => {
    // The act's enemy hp and the room scaling carry most of it (hpMul alone may fall): the hp itself rises.
    expect(bossHp(2)).toBeGreaterThan(bossHp(1));
    expect(bossHp(3)).toBeGreaterThan(bossHp(2));
  });

  it('bossPhaseAt only rises', () => {
    const b = bossFor(1);
    expect(bossPhaseAt(b, 1)).toBe(0);
    expect(bossPhaseAt(b, 0.6)).toBe(1);
    expect(bossPhaseAt(b, 0.2)).toBe(2);
    expect(bossPhaseAt(b, 0.9, 2)).toBe(2);
  });
});

describe('act I risk rooms', () => {
  it('an act I challenge sends no shields or bombers, is lighter than a fight, and its timers are short', async () => {
    const { ACT1_CHALLENGE_SKIP: skip } = await import('../../../src/game/progress/acts');
    const { OBJECTIVES: obj } = await import('../../../src/game/progress/objectives');
    for (let seed = 1; seed <= 40; seed++) {
      for (const step of [2, 3, 4]) {
        const plan = composeRoom(makeRng(seed), { act: 1, step, node: 'challenge' });
        for (const r of plan.rows) expect(skip.includes(r.kind), `seed ${seed} step ${step}: ${r.kind}`).toBe(false);
      }
    }
    for (const step of [2, 3, 4]) {
      expect(roomThreat({ act: 1, step, node: 'challenge' })).toBeLessThan(roomThreat({ act: 1, step, node: 'fight' }));
      expect(roomThreat({ act: 1, step, node: 'elite' })).toBeLessThan(roomThreat({ act: 1, step, node: 'fight' }) * 1.15);
    }
    expect(obj.survive.goal(1)).toBeLessThanOrEqual(25);
    expect(obj.holdPad.goal(1)).toBeLessThanOrEqual(15);
  });
});
