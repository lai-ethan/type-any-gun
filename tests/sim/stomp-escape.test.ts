// The Warden's STOMP is fair (the judge's round: a strafe-only bot was still hit). Its ring is drawn where the player
// stands; a player who walks steadily out of it from its centre once the wind-up starts, any way, at full stick or
// a little over half, is never hit, however short the run makes its tells. One who stands is. The ring that hurts is
// the ring drawn: feet outside it are safe (the body's width no longer reaches past the drawn edge).

import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/game/progress/acts';
import { PLAYER, resetMotion, stepPlayer, syncToSim, type MoveInput } from '../../src/game/player';
import { BOSS_TELL_MIN_S, type BossProgram } from '../../src/sim/bosses';
import { spawnEnemy } from '../../src/sim/enemies';
import { DT, Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';
import type { AABB, FireInput, PlayerState } from '../../src/sim/types';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
const BOUNDS: AABB = { min: [-45, 0, -45], max: [45, 20, 45] };
const WARDEN = BOSSES.find((b) => b.id === 'warden')!;
const STOMP = WARDEN.patterns.find((p) => p.id === 'warden-stomp')!;

/** A Warden that only stomps; the player 11 m off. */
function arena(telegraphMul: number): Sim {
  const s = new Sim({ seed: 3, bounds: BOUNDS, solids: [] });
  const prog: BossProgram = { ...WARDEN, phases: [{ fromHp: 1, patterns: ['warden-stomp'] }] };
  worldOf(s).bossProgram = prog;
  worldOf(s).tune.telegraphMul = telegraphMul;
  s.player.pos = [0, 0, 11];
  spawnEnemy(s, 'boss', [0, 0, 0], 1);
  return s;
}

/**
 * Waits for the stomp's wind-up, then walks along (dx, dz) at `stick` of full speed (with the player's real
 * acceleration) until it lands. Returns the health lost to it and the ring's centre and radius.
 */
function stomp(dir: number, stick: number, telegraphMul: number): { lost: number; tellS: number } {
  const s = arena(telegraphMul);
  const me: PlayerState = { pos: [...s.player.pos], vel: [0, 0, 0], aim: [0, 0, -1], pips: s.player.pips, airborne: false, shieldS: 0, invulnS: 0 };
  resetMotion(me);
  let tellS = -1;
  let walking = false;
  const start = s.player.pips;
  for (let i = 0; i < 60 * 30; i++) {
    // yaw 0 looks along −z: fwd moves along (−sin yaw, −cos yaw).
    const move: MoveInput = { fwd: walking ? stick : 0, right: 0, jump: false, dash: false, yaw: dir, pitch: 0 };
    stepPlayer(me, move, [], BOUNDS, DT);
    syncToSim(me, s.player);
    for (const e of s.step(IDLE)) {
      if (e.t === 'playerMove') { me.pos = [e.pos[0], e.pos[1], e.pos[2]]; me.vel = [e.vel[0], e.vel[1], e.vel[2]]; }
      if (e.t === 'bossTell' && e.pattern === STOMP.id && !walking) {
        // The ring is centred on the player's feet now.
        expect(Math.hypot(e.points[0]! - s.player.pos[0], e.points[1]! - s.player.pos[2])).toBeLessThan(1e-6);
        tellS = e.leftS;
        walking = stick > 0;
        if (stick === 0) walking = true; // stands: fwd stays 0
      }
      if (e.t === 'bossAttack' && e.pattern === STOMP.id && tellS > 0) {
        // Let the blast resolve.
        for (let k = 0; k < 3; k++) s.step(IDLE);
        return { lost: start - s.player.pips, tellS };
      }
    }
  }
  throw new Error('no stomp in 30 s');
}

describe('the Warden\'s stomp can always be walked out of', () => {
  it('ring radius, wind-up and walk speed leave a margin: the ring is crossed in well under the shortest wind-up', () => {
    const r = STOMP.params.radius!;
    // Full speed from a standstill (acceleration 120 m/s²) crosses the ring in about r / speed + 0.04 s.
    const cross = r / PLAYER.speed + PLAYER.speed / PLAYER.groundAccel / 2;
    expect(cross).toBeLessThan(BOSS_TELL_MIN_S * 0.5);
    // At a little over half stick too.
    expect(r / (PLAYER.speed * 0.6)).toBeLessThan(BOSS_TELL_MIN_S * 0.75);
  });

  for (const mul of [1, 0.85, 0.1]) {
    it(`walking out from its centre any way, at full or 0.6 stick, is never hit (tells ×${mul})`, () => {
      for (let k = 0; k < 8; k++) {
        const dir = (k / 8) * Math.PI * 2;
        for (const stick of [1, 0.6]) {
          const { lost, tellS } = stomp(dir, stick, mul);
          expect(tellS, `dir ${k} stick ${stick}`).toBeGreaterThanOrEqual(BOSS_TELL_MIN_S - 1e-9);
          expect(lost, `dir ${k}/8 stick ${stick} tells ×${mul}`).toBe(0);
        }
      }
    });
  }

  it('standing in the ring is hit', () => {
    expect(stomp(0, 0, 1).lost).toBe(1);
  });

  it('feet just outside the drawn ring are safe; just inside are hit', () => {
    for (const [d, hit] of [[STOMP.params.radius! + 0.05, false], [STOMP.params.radius! - 0.1, true]] as const) {
      const s = arena(1);
      worldOf(s).blasts.push({ pos: [0, 0.5, 0], radius: STOMP.params.radius!, leftS: 0, damage: 0, src: 'STOMP', floor: true });
      s.player.pos = [d, 0, 0];
      const start = s.player.pips;
      s.step(IDLE);
      expect(start - s.player.pips, `feet ${d.toFixed(2)} m from the centre`).toBe(hit ? 1 : 0);
    }
  });
});
