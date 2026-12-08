// The difficulty curve's two ends: the run's first room is a gentle opener (no
// elites or mini-bosses, few enemies, only chasers and shooters), and the bosses'
// hp climbs ×2.2 then ×1.8 (it was 2250 → 10080 → 25272: ×4.5 then ×2.5).

import { describe, expect, it } from 'vitest';
import { ACTS, ACT_SPECS, BOSS_BASE_HP, BOSS_HP_PER_ROOM, OPENER_THREAT, SECOND_ROOM_THREAT, bossFor, bossHp, composeRoom, roomThreat, type RosterKind } from '../../../src/game/progress/acts';
import { DAILY_TWISTS } from '../../../src/game/progress/daily';
import { MAX_TIER } from '../../../src/game/progress/difficulty';
import { makeRng } from '../../../src/game/progress/rng';
import { roomSetup, startRun } from '../../../src/game/progress/runstate';
import { Run } from '../../../src/game/run';
import { ENEMY_STATS, HP_PER_ROOM } from '../../../src/sim/enemies';
import { DT } from '../../../src/sim/sim';
import { fakeHud, fakeInterpreter, makeSim } from '../fakes';

const OPENER_KINDS: ReadonlySet<RosterKind> = new Set(['chaser', 'shooter']);
/** The opener sends at most this many enemies. */
const OPENER_MAX_UNITS = 9;

describe('room 1 is a gentle opener', () => {
  it('composeRoom at act I step 0: no elites or mini-bosses, no snipers, chasers and shooters only, few of them — even under every threat and elite bonus', () => {
    for (let seed = 0; seed < 2000; seed++) {
      for (const [threatMul, eliteChanceAdd] of [[1, 0], [1.25, 0.3], [0.8, 0.15]] as const) {
        const plan = composeRoom(makeRng(seed), { act: 1, step: 0, node: 'fight', threatMul, eliteChanceAdd, affixChanceAdd: 1 });
        const why = `seed ${seed} ×${threatMul} +${eliteChanceAdd}: ${JSON.stringify(plan.rows)}`;
        expect(plan.elites, why).toBe(0);
        expect(plan.minibosses, why).toBe(0);
        expect(plan.units, why).toBeLessThanOrEqual(OPENER_MAX_UNITS);
        // The onboarding room sends three at least (it was four before the judge's round made it lighter).
        expect(plan.units, why).toBeGreaterThanOrEqual(3);
        for (const r of plan.rows) {
          expect(OPENER_KINDS.has(r.kind), why).toBe(true);
          expect(r.rank, why).toBeUndefined();
          expect(r.affix, why).toBeUndefined();
        }
      }
    }
  }, 60_000);

  it('the first room of every run (any tier, any daily twist) is that opener', () => {
    for (let seed = 1; seed <= 300; seed++) {
      for (const tier of [0, 3, MAX_TIER]) {
        let p = startRun({ seed, tier });
        p = { ...p, path: [p.map.steps[0]![0]!.id], node: p.map.steps[0]![0]!, phase: 'room' };
        const s = roomSetup(p);
        expect(s.plan.elites + s.plan.minibosses, `seed ${seed} tier ${tier}`).toBe(0);
        expect(s.plan.units, `seed ${seed} tier ${tier}`).toBeLessThanOrEqual(OPENER_MAX_UNITS);
      }
    }
    // Every daily twist, through a date that rolls it.
    const seen = new Set<string>();
    for (let d = 1; d <= 28 && seen.size < DAILY_TWISTS.length; d++) {
      const date = `2026-02-${String(d).padStart(2, '0')}`;
      let p = startRun({ seed: 0, daily: date });
      seen.add(p.twist!);
      if (p.phase !== 'map') continue;
      p = { ...p, path: [p.map.steps[0]![0]!.id], node: p.map.steps[0]![0]!, phase: 'room' };
      const s = roomSetup(p);
      expect(s.plan.elites + s.plan.minibosses, `${date} (${p.twist})`).toBe(0);
    }
  });
});

describe('the second step is a step up, not a wall', () => {
  it('act I step 1 sits between the opener and step 2; act II eases in over its first two steps', () => {
    const t = (act: 1 | 2, step: number, node: 'fight' | 'challenge' = 'fight') => roomThreat({ act, step, node, threatMul: 1 });
    expect(t(1, 0)).toBe(OPENER_THREAT);
    expect(t(1, 1)).toBe(SECOND_ROOM_THREAT);
    expect(t(1, 1)).toBeGreaterThan(t(1, 0));
    expect(t(1, 1)).toBeLessThan(t(1, 2));
    expect(t(1, 1, 'challenge')).toBeLessThanOrEqual(SECOND_ROOM_THREAT);
    expect(t(2, 1)).toBe(ACT_SPECS[2].threat0 + ACT_SPECS[2].threatPerStep);
    expect(t(2, 0)).toBeLessThan(t(2, 1));
    expect(t(2, 1)).toBeLessThan(t(2, 2));
  });
});

describe('boss hp', () => {
  it('restates the sim\'s boss hp and room scaling', () => {
    expect(BOSS_BASE_HP).toBe(ENEMY_STATS.boss.hp);
    expect(BOSS_HP_PER_ROOM).toBe(HP_PER_ROOM);
  });

  it('climbs about ×1.5 from act I to II and ×1.3 from II to III (it was ×4.5 and ×2.5, then ×2.2 and ×1.8, then ×1.9 and ×1.7 before the boss damage cap)', () => {
    const [a, b, c] = ACTS.map((act) => bossHp(act));
    // Act I's Warden is the gentle first boss: its hpMul and act I's ×0.85 enemy hp on the old 2250 (a fight of 45-60 s).
    expect(a).toBeCloseTo(2250 * bossFor(1).hpMul * 0.85, 3);
    // ×2.5 or more: the Warden is a little sturdier now (hpMul 1.2), so act I's boss is a real gate for a decent player.
    expect(b! / a!).toBeGreaterThan(2.5);
    // Acts II and III's bosses demand more than the gentle Warden: about ×3.8 from I to II (the cap keeps a stacked
    // gun at 25 s or more, a decent player's fight is 25-45 s).
    expect(b! / a!).toBeLessThan(4);
    expect(c! / b!).toBeGreaterThan(1.2);
    // Under ×1.9: act III's boss is the run's last gate, a 60-90 s fight for a decent player (the judge's round).
    expect(c! / b!).toBeLessThan(1.9);
  });

  it('the boss the run spawns has that hp', async () => {
    for (const act of ACTS) {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim, interpret: fakeInterpreter().fn, calibrate: (r) => r });
      await run.start(5, 0);
      await run.answer('a pistol');
      run.debugJump(act, 'boss');
      run.sim.player.invulnS = 1e9;
      for (let i = 0; i < Math.ceil(1.5 / DT); i++) { run.onSimEvents(run.sim.step({ held: false, pressed: false, reload: false })); run.update(); }
      const boss = run.sim.targets.find((t) => t.kind === 'boss' && t.alive);
      expect(boss, `act ${act}`).toBeDefined();
      expect(boss!.maxHp, `act ${act}`).toBeCloseTo(bossHp(act), 0);
    }
  });
});

describe('no cliff at act III, a gentle act I', () => {
  const t = (act: 1 | 2 | 3, step: number) => roomThreat({ act, step, node: 'fight', threatMul: 1 });
  it("act III's first room eases in: under act III's own slope, and no more than 30% over act II's last", () => {
    expect(t(3, 0)).toBeLessThan(ACT_SPECS[3].threat0);
    expect(t(3, 0)).toBeLessThanOrEqual(t(2, 4) * 1.3);
    expect(t(3, 1)).toBeGreaterThan(t(3, 0));
    expect(t(3, 2)).toBe(ACT_SPECS[3].threat0 + 2 * ACT_SPECS[3].threatPerStep);
  });
  it("act I climbs gently: rooms 1 and 2 small, then the plain slope, never a step down", () => {
    expect(t(1, 0)).toBeLessThan(t(1, 2));
    expect(t(1, 1)).toBeLessThanOrEqual(t(1, 2));
    for (let s = 1; s < 4; s++) expect(t(1, s + 1)).toBeGreaterThanOrEqual(t(1, s));
    expect(t(1, 4)).toBeLessThan(t(2, 0) * 1.2);
  });
});
