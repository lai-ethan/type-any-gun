// LAVA TIDE and act III's challenges are hard but fair (the judge: three health gone in 18 s in an act III challenge
// of 29 enemies; five to none in 49 s in an act II lava-tide room). The tide is told before it burns and always leaves
// most of the floor, the start among it; a lava room keeps fewer alive at once and sends no bombers (a shell's ring
// pushing toward the lava is two floors to read); act III's challenges keep at most ACT3_CHALLENGE_LIVE alive, fire
// further apart and take one health in ACT3_CHALLENGE_BURST_S at most. A player who moves loses little in them.

import { describe, expect, it } from 'vitest';
import { ARENA_TUNE, BIOMES, LAVA_GRACE_S, LAVA_WARN_S, lavaTideState, lavaTideWidth, liveCapAt } from '../../src/game/progress/index';
import { ACT3_CHALLENGE_BURST_S, ACT3_CHALLENGE_LIVE, ACT3_CHALLENGE_UNITS, LAVA_LIVE_LESS, Run, lavaStrips } from '../../src/game/run';
import { ARENA_BOUNDS, LAYOUTS } from '../../src/game/rooms';
import { worldOf } from '../../src/sim/world';
import { fakeHud, makeSim } from './fakes';
import { DECENT_SKILL, playRun, type BotResult } from '../helpers/bot';

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const line = (r: BotResult) => { const l = r.rooms[0]!; return `${r.gun} s${r.seed} ${l.objective ?? l.kind}[${l.mods}]: lost ${l.pipsLost} in ${l.seconds.toFixed(0)} s, most alive ${l.maxAlive}${r.died ? ' DIED' : ''}`; };

async function room(act: 2 | 3, type: 'fight' | 'challenge', objective?: 'survive' | 'noHit' | 'carrier' | 'holdPad', mods: string[] = []): Promise<Run> {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(4, 0);
  await run.answer('pistol');
  run.debugJump(act, type, 3, undefined, mods as Parameters<Run['debugJump']>[4], objective);
  return run;
}

describe('LAVA TIDE is told and leaves ground', () => {
  it('every strip burns only after its edge was drawn LAVA_WARN_S ahead and it glowed LAVA_GRACE_S', () => {
    for (let s = 0; s <= ARENA_TUNE.lavaFullS + 10; s += 0.05) {
      const now = lavaTideState(s);
      // What burns now was the coming edge LAVA_WARN_S + LAVA_GRACE_S ago.
      expect(lavaTideState(s - LAVA_WARN_S - LAVA_GRACE_S).warn + 1e-9).toBeGreaterThanOrEqual(now.armed);
      expect(now.shown).toBeGreaterThanOrEqual(now.armed);
    }
    expect(lavaTideWidth(1e9)).toBe(ARENA_TUNE.lavaMaxM);
  });

  it('at its widest the tide leaves most of every act II and III arena standable, the start well clear of it', () => {
    const names = new Set(BIOMES.filter((b) => b.act >= 2).flatMap((b) => b.layouts));
    const strips = lavaStrips(ARENA_TUNE.lavaMaxM);
    for (const l of LAYOUTS.filter((x) => names.has(x.name))) {
      const st = l.playerStart;
      const inLava = (x: number, z: number, m = 0) => strips.some((h) => x > h.min[0] - m && x < h.max[0] + m && z > h.min[1] - m && z < h.max[1] + m);
      expect(inLava(st[0], st[2], 1), l.name).toBe(false);
      let open = 0, all = 0;
      for (let x = ARENA_BOUNDS.min[0] + 0.5; x < ARENA_BOUNDS.max[0]; x += 1) for (let z = ARENA_BOUNDS.min[2] + 0.5; z < ARENA_BOUNDS.max[2]; z += 1) {
        all++;
        if (inLava(x, z)) continue;
        if ((l.hazards ?? []).some((h) => x > h.min[0] && x < h.max[0] && z > h.min[1] && z < h.max[1])) continue;
        if (l.solids.some((b) => x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2] && b.min[1] < 1)) continue;
        open++;
      }
      expect(open / all, l.name).toBeGreaterThan(0.5);
    }
  });
});

describe('pressure is capped where the floor or the goal already presses', () => {
  it('a lava room keeps LAVA_LIVE_LESS fewer alive; act III\'s challenges ACT3_CHALLENGE_LIVE at most, ACT3_CHALLENGE_UNITS all told', async () => {
    const lava = await room(2, 'fight', undefined, ['lavaTide']);
    expect(lava.liveCap()).toBe(liveCapAt(2, 3) - LAVA_LIVE_LESS);
    const plain = await room(2, 'fight');
    expect(plain.liveCap()).toBe(liveCapAt(2, 3));
    const fight3 = await room(3, 'fight');
    for (const o of ['survive', 'noHit', 'carrier'] as const) {
      const c = await room(3, 'challenge', o);
      expect(c.liveCap(), o).toBeLessThanOrEqual(ACT3_CHALLENGE_LIVE);
      expect(c.roomUnitCap(), o).toBeLessThanOrEqual(ACT3_CHALLENGE_UNITS);
      expect(worldOf(c.sim).tune.burstWindowS, o).toBeGreaterThanOrEqual(ACT3_CHALLENGE_BURST_S);
      expect(worldOf(c.sim).tune.volleyGapS, o).toBeGreaterThan(worldOf(fight3.sim).tune.volleyGapS);
    }
    // Act II's challenges keep their act's cap.
    expect((await room(2, 'challenge', 'survive')).liveCap()).toBe(liveCapAt(2, 3));
  });

  it('a lava room sends no bombers', async () => {
    const run = await room(3, 'fight', undefined, ['lavaTide']);
    const kinds = new Set<string>();
    for (let i = 0; i < 60 * 90 && run.state.phase === 'fighting'; i++) {
      run.sim.player.pips = 5;
      run.sim.player.invulnS = 1;
      const ev = run.sim.step({ held: false, pressed: false, reload: false });
      for (const e of ev) if (e.t === 'enemySpawn') kinds.add(e.kind);
      run.onSimEvents(ev);
      run.update();
      // Thin the room so the waves keep coming.
      if (i % 120 === 0) { const k: never[] = []; run.sim.killEnemies(k as unknown as Parameters<typeof run.sim.killEnemies>[0]); }
    }
    expect(kinds.size).toBeGreaterThan(1);
    expect(kinds.has('bomber')).toBe(false);
  });

  it('a player who moves loses little in lava rooms and act III\'s challenges', async () => {
    const picks: Record<2 | 3, string[]> = { 2: ['damage', 'rate', 'reload', 'big', 'homing'], 3: ['damage', 'rate', 'reload', 'big', 'homing', 'damage', 'rate', 'pierce'] };
    const lava: BotResult[] = [];
    const ch: BotResult[] = [];
    for (const gun of ['pistol', 'pump shotgun', 'smg']) for (const seed of [1, 2]) {
      for (const act of [2, 3] as const) lava.push(await playRun(gun, seed, { skill: DECENT_SKILL, cards: picks[act], jump: { act, type: 'fight', step: 3, mods: ['lavaTide'] }, stopAfterRooms: 1, maxSimS: 240 }));
      for (const objective of ['survive', 'noHit', 'carrier', 'holdPad'] as const) {
        ch.push(await playRun(gun, seed, { skill: DECENT_SKILL, cards: picks[3], jump: { act: 3, type: 'challenge', step: 3, objective }, stopAfterRooms: 1, maxSimS: 240 }));
      }
    }
    const t = [...lava, ...ch].map(line).join('\n');
    expect(mean(lava.map((r) => r.rooms[0]!.pipsLost)), t).toBeLessThanOrEqual(2);
    expect(lava.filter((r) => r.died).length, t).toBeLessThanOrEqual(1);
    expect(mean(ch.map((r) => r.rooms[0]!.pipsLost)), t).toBeLessThanOrEqual(1.4);
    expect(ch.filter((r) => r.died).length, t).toBe(0);
    for (const r of ch) expect(r.rooms[0]!.maxAlive, t).toBeLessThanOrEqual(ACT3_CHALLENGE_LIVE);
  }, 900_000);
});
