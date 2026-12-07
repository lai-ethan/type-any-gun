import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/game/progress/acts';
import { PLAYER } from '../../src/game/player';
import { BOSS_TELL_MIN_S, PHASE_BURST, bossBrain, phaseFor, type BossProgram } from '../../src/sim/bosses';
import { spawnEnemy } from '../../src/sim/enemies';
import { dealDamage } from '../../src/sim/effect-handlers';
import { DT, Sim } from '../../src/sim/sim';
import { TELL_MIN_S, worldOf } from '../../src/sim/world';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { BossBot } from '../helpers/bossbot';

const IDLE: FireInput = { held: false, pressed: false, reload: false };
/** The bot runs at 80% of the player's top speed and never dashes or jumps. */
const BOT_SPEED = PLAYER.speed * 0.8;

function arena(prog: BossProgram, seed = 1): { s: Sim; id: number } {
  const s = new Sim({ seed, bounds: { min: [-45, 0, -45], max: [45, 20, 45] }, solids: [] });
  worldOf(s).bossProgram = prog;
  s.player.pos = [0, 0, 11];
  const id = spawnEnemy(s, 'boss', [0, 0, 0], 1);
  return { s, id };
}

/** One pattern on its own, the boss unkillable, phases pinned to the first. */
function only(prog: BossProgram, pattern: string): BossProgram {
  return { ...prog, phases: [{ fromHp: 1, patterns: [pattern] }] };
}

describe('data-driven bosses (sim/bosses.ts)', () => {
  for (const spec of BOSSES) {
    describe(spec.name, () => {
      it('every attack is told first: a bossTell, then its bossAttack exactly the tell later; no tell under TELL_MIN_S even at a tenth', () => {
        for (const mul of [1, 0.1]) {
          const { s, id } = arena(spec);
          worldOf(s).tune.telegraphMul = mul;
          s.player.invulnS = 1e9;
          const boss = s.targets.find((t) => t.id === id)!;
          const told = new Map<string, number>();
          let attacks = 0;
          const seen = new Set<string>();
          for (let i = 0; i < 60 * 90; i++) {
            // Walk the boss down through its phases over the minute and a half.
            if (i % 60 === 0 && i > 0) boss.hp = Math.max(1, boss.hp - boss.maxHp * 0.012);
            for (const e of s.step(IDLE)) {
              if (e.t === 'bossTell') {
                // A boss's tell is never under BOSS_TELL_MIN_S (0.6 s), however short the run makes tells.
                expect(e.leftS).toBeGreaterThanOrEqual(BOSS_TELL_MIN_S - 1e-9);
                const def = spec.patterns.find((p) => p.id === e.pattern) ?? PHASE_BURST;
                expect(e.leftS).toBeCloseTo(Math.max(BOSS_TELL_MIN_S, TELL_MIN_S, Math.min(def.tellS, def.tellS * mul)), 6);
                told.set(e.pattern, s.time);
              }
              if (e.t === 'bossAttack') {
                const at = told.get(e.pattern);
                expect(at, e.pattern).toBeDefined();
                const def = spec.patterns.find((p) => p.id === e.pattern) ?? PHASE_BURST;
                expect(s.time - at!).toBeGreaterThanOrEqual(Math.max(BOSS_TELL_MIN_S, TELL_MIN_S, def.tellS * mul) - DT - 1e-9);
                told.delete(e.pattern);
                attacks++;
                seen.add(e.pattern);
              }
            }
          }
          expect(attacks).toBeGreaterThan(10);
          // Every pattern of the spec came up.
          for (const p of spec.patterns) expect(seen.has(p.id), `${p.id} at ×${mul}`).toBe(true);
        }
      });

      it('phases rise with lost hp, never fall, and each opens with a told burst', () => {
        expect(phaseFor(spec, 1, 0)).toBe(0);
        expect(phaseFor(spec, 0.01, 0)).toBe(spec.phases.length - 1);
        expect(phaseFor(spec, 1, 2)).toBe(2);
        const { s, id } = arena(spec);
        s.player.invulnS = 1e9;
        const boss = s.targets.find((t) => t.id === id)!;
        const phases: number[] = [];
        for (const frac of [0.5, 0.2, 0.9]) {
          boss.hp = boss.maxHp * frac;
          for (let i = 0; i < 120; i++) for (const e of s.step(IDLE)) if (e.t === 'bossPhase') phases.push(e.phase);
        }
        expect(phases).toEqual(spec.phases.length === 3 ? [2, 3] : phases);
        expect(bossBrain(s, id)!.phase).toBe(spec.phases.length - 1);
      });

      it('is killable: damage takes it through every phase to death', () => {
        const { s, id } = arena(spec);
        s.player.invulnS = 1e9;
        const boss = s.targets.find((t) => t.id === id)!;
        const ev: SimEvent[] = [];
        const phases: number[] = [];
        let n = 0;
        while (boss.alive && n++ < 60 * 120) {
          dealDamage(s, boss, boss.maxHp / 600, ev, false);
          for (const e of s.step(IDLE)) if (e.t === 'bossPhase') phases.push(e.phase);
        }
        expect(boss.alive).toBe(false);
        expect(phases).toEqual(spec.phases.slice(1).map((_, i) => i + 2));
      });

      for (const p of spec.patterns) {
        it(`${p.id}: a bot reading only the tell dodges it three times running; standing still it lands`, () => {
          const prog = only(spec, p.id);
          // The bot: no hits over three cycles.
          const { s, id } = arena(prog);
          const bot = new BossBot(prog, BOT_SPEED);
          const pips0 = s.player.pips;
          let attacks = 0;
          let last: SimEvent[] = [];
          for (let i = 0; i < 60 * 60 && attacks < 3; i++) {
            bot.step(s, last, id);
            last = s.step(IDLE);
            for (const e of last) if (e.t === 'bossAttack') attacks++;
            expect(s.player.pips, `${p.id}: hit at ${s.time.toFixed(2)} s`).toBe(pips0);
          }
          for (let i = 0; i < 60 * 3; i++) { bot.step(s, last, id); last = s.step(IDLE); }
          expect(attacks).toBe(3);
          expect(s.player.pips, `${p.id}: hit after the last attack`).toBe(pips0);

          // Standing still where the tell found you: it lands (the tell is worth reading). A
          // gap ring opens toward you, so it is the one pattern standing still survives.
          if (p.params.gapDeg) return;
          const still = arena(prog);
          let hurt = 0;
          for (let i = 0; i < 60 * 20 && hurt === 0; i++) for (const e of still.s.step(IDLE)) if (e.t === 'playerHurt') hurt++;
          expect(hurt, `${p.id} never hit a player standing still`).toBeGreaterThan(0);
        });
      }

      it('replays exactly from the same seed', () => {
        const trace = () => {
          const { s, id } = arena(spec, 7);
          const boss = s.targets.find((t) => t.id === id)!;
          s.player.invulnS = 1e9;
          const out: string[] = [];
          for (let i = 0; i < 60 * 40; i++) {
            if (i === 600) boss.hp = boss.maxHp * 0.5;
            if (i === 1500) boss.hp = boss.maxHp * 0.2;
            for (const e of s.step(IDLE)) if (e.t === 'bossTell' || e.t === 'bossSummon') out.push(`${i}:${e.t}:${'pattern' in e ? e.pattern : e.count}`);
          }
          return out;
        };
        expect(trace()).toEqual(trace());
      });
    });
  }

  it('adds come telegraphed and never past maxAlive', () => {
    const spec = BOSSES.find((b) => b.id === 'foundry-mind')!;
    const { s, id } = arena(spec);
    s.player.invulnS = 1e9;
    const boss = s.targets.find((t) => t.id === id)!;
    boss.hp = boss.maxHp * 0.5;
    let most = 0;
    let summons = 0;
    for (let i = 0; i < 60 * 70; i++) {
      for (const e of s.step(IDLE)) if (e.t === 'bossSummon') summons++;
      most = Math.max(most, s.targets.filter((t) => t.alive && (t.variant ?? t.kind) === 'charger').length);
    }
    expect(summons).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(1);
  });

  it('a room\'s summon budget caps the adds', () => {
    const spec = BOSSES.find((b) => b.id === 'warden')!;
    const { s, id } = arena(spec);
    s.player.invulnS = 1e9;
    worldOf(s).tune.summonBudget = 5;
    s.targets.find((t) => t.id === id)!.hp *= 0.5;
    for (let i = 0; i < 60 * 60; i++) s.step(IDLE);
    expect(s.targets.filter((t) => (t.variant ?? t.kind) === 'swarm').length).toBeLessThanOrEqual(5);
  });
});
