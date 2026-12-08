// The late bosses' fairness rules (the judge's round): the Lamplighter's mortar volleys leave a clear way out and
// wait out the grace after a hit, its bombers' shells are spaced and never land in that grace; the Foundry Mind's
// sniper escorts take turns (one aims at a time, longer, and none for a while after one lands a round).

import { describe, expect, it } from 'vitest';
import { BOSS_BY_ID } from '../../src/game/progress/acts';
import { MORTAR_GAP_M, mortarPoints } from '../../src/sim/bosses';
import { ACT_TELL, BOSS_LOB_GAP_S, BOSS_SHELL_GRACE_S, BOSS_SNIPER_REST_S, BOSS_SNIPER_TELL_MUL, SNIPER_TELL_S, hitPlayer, spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const arena = () => new Sim({ seed: 3, bounds: { min: [-22, 0, -22], max: [22, 20, 22] }, solids: [] });

describe('the Lamplighter\'s mortar volley', () => {
  it('rings sit a clear gap apart, and one side of the player is always open', () => {
    const s = arena();
    const mortar = BOSS_BY_ID.get('lamplighter')!.patterns.find((p) => p.id === 'lamp-mortar')!;
    const r = mortar.params.radius!;
    const n = mortar.params.shells!;
    for (const [px, pz] of [[0, 0], [15, 3], [-18, -18], [20, 0], [0, -19]] as const) {
      for (let k = 0; k < 16; k++) {
        const aim = (k / 16) * Math.PI * 2;
        const pts = mortarPoints(s, px, pz, aim, n, r);
        expect(pts.length).toBe(2 * n);
        expect(pts[0]).toBe(px);
        // Every two rings keep MORTAR_GAP_M of floor between them.
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const d = Math.hypot(pts[2 * i]! - pts[2 * j]!, pts[2 * i + 1]! - pts[2 * j + 1]!);
          expect(d).toBeGreaterThanOrEqual(2 * r + MORTAR_GAP_M - 1e-9);
        }
        // A sidestep out of the centre ring is clear on at least one side (no ring in a 120° sector), and it is the side
        // with more room before the wall.
        const side = [aim + Math.PI / 2, aim - Math.PI / 2].find((a) => {
          for (let i = 1; i < n; i++) {
            const b = Math.atan2(pts[2 * i]! - px, pts[2 * i + 1]! - pz);
            let da = Math.abs(((b - a) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
            if (da < Math.PI / 3) return false;
            da = 0;
          }
          return true;
        });
        expect(side, `at ${px},${pz} aim ${aim.toFixed(2)}`).toBeDefined();
        const out = [px + Math.sin(side!) * (r + 1), pz + Math.cos(side!) * (r + 1)];
        expect(Math.abs(out[0]!)).toBeLessThan(22);
        expect(Math.abs(out[1]!)).toBeLessThan(22);
      }
    }
  });

  it('no volley is told in the grace after a hit', () => {
    const s = arena();
    const prog = BOSS_BY_ID.get('lamplighter')!;
    const w = worldOf(s);
    w.bossProgram = { ...prog, phases: [{ fromHp: 1, patterns: ['lamp-mortar', 'lamp-trail'] }] };
    w.tune.bossRestS = 0.5;
    s.player.pos = [0, 0, 10];
    spawnEnemy(s, 'boss', [0, 0, 0], 12);
    let hitAt = -Infinity;
    const bad: string[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      // The player is hit every 6 s.
      if (i % 360 === 100) { s.player.invulnS = 0; s.player.pips = 9; hitPlayer(s, []); hitAt = s.time; }
      for (const e of s.step(IDLE)) if (e.t === 'bossTell' && e.pattern === 'lamp-mortar' && s.time - hitAt < BOSS_SHELL_GRACE_S - 1e-6) bad.push(`told ${(s.time - hitAt).toFixed(2)} s after a hit`);
    }
    expect(bad).toEqual([]);
  });

  it('a boss room\'s bombers lob one shell at a time, BOSS_LOB_GAP_S apart, none in the grace after a hit', () => {
    const s = arena();
    const w = worldOf(s);
    w.bossProgram = { id: 'test', speed: 0, phases: [{ fromHp: 1, patterns: [] }], patterns: [] };
    s.player.pos = [0, 0, 0];
    s.player.invulnS = 1e9;
    for (let i = 0; i < 4; i++) spawnEnemy(s, 'bomber', [Math.sin(i * 1.6) * 14, 0, Math.cos(i * 1.6) * 14], 12);
    const lobs: number[] = [];
    for (let i = 0; i < 60 * 30; i++) {
      if (i === 60 * 15) w.playerHitAt = s.time;
      const before = s.orbs.filter((o) => o.blast).length;
      const ev: SimEvent[] = s.step(IDLE);
      void ev;
      if (s.orbs.filter((o) => o.blast).length > before) lobs.push(s.time);
    }
    expect(lobs.length).toBeGreaterThan(3);
    for (let i = 1; i < lobs.length; i++) expect(lobs[i]! - lobs[i - 1]!).toBeGreaterThanOrEqual(BOSS_LOB_GAP_S - 0.05);
    for (const t of lobs) expect(t >= 15 && t < 15 + BOSS_SHELL_GRACE_S - 0.05, `a lob at ${t.toFixed(2)}`).toBe(false);
  });
});

describe('the Foundry Mind\'s sniper escorts', () => {
  it('one aims at a time, for longer, and none starts within BOSS_SNIPER_REST_S of a sniper hit', () => {
    const s = arena();
    const w = worldOf(s);
    w.bossProgram = { id: 'test', speed: 0, phases: [{ fromHp: 1, patterns: [] }], patterns: [] };
    s.player.pos = [0, 0, 0];
    for (let i = 0; i < 3; i++) spawnEnemy(s, 'sniper', [Math.sin(i * 2.1) * 25, 0, Math.cos(i * 2.1) * 25], 14);
    let maxAiming = 0;
    let aimStarts: number[] = [];
    let hits = 0;
    let lastHit = -Infinity;
    const bad: string[] = [];
    for (let i = 0; i < 60 * 60; i++) {
      s.player.pips = 9;
      for (const e of s.step(IDLE)) {
        if (e.t === 'enemyWindup' && e.kind === 'sniper') {
          aimStarts.push(s.time);
          expect(e.s).toBeCloseTo(SNIPER_TELL_S * BOSS_SNIPER_TELL_MUL, 6);
          if (s.time - lastHit < BOSS_SNIPER_REST_S - 0.05) bad.push(`aim at ${s.time.toFixed(2)}, ${(s.time - lastHit).toFixed(2)} s after a sniper hit`);
        }
        if (e.t === 'playerHurt' && !e.absorbed && e.cause === 'SNIPER') { hits++; lastHit = s.time; }
      }
      const aiming = s.targets.filter((t) => t.alive && t.kind !== 'dummy' && t.ai?.act === ACT_TELL).length;
      maxAiming = Math.max(maxAiming, aiming);
    }
    expect(bad).toEqual([]);
    expect(maxAiming).toBe(1);
    expect(hits).toBeGreaterThan(0);
    expect(hits).toBeLessThanOrEqual(Math.ceil(60 / BOSS_SNIPER_REST_S));
    aimStarts = [];
  });
});
