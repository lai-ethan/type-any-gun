// A scripted dodger that reads boss tells (the bossTell event) and nothing else:
// for each attack shape it walks, at a human run speed, to the spot the tell says is
// safe. It never sees orbs or blasts, so a pattern it survives is one a player who
// reads the tell can survive.

import type { BossPatternDef, BossProgram } from '../../src/sim/bosses';
import { SLAM_RING_ORBS, latticeAngle, spiralAngle } from '../../src/sim/bosses';
import { DT, type Sim } from '../../src/sim/sim';
import type { SimEvent } from '../../src/sim/types';

type Tell = Extract<SimEvent, { t: 'bossTell' }>;

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

export class BossBot {
  private tell: Tell | null = null;
  private def: BossPatternDef | null = null;
  /** Seconds since the tell started. */
  private s = 0;
  /** Where it is heading for this tell (fixed when the tell is read, except the lattice, which turns). */
  private goal: [number, number] | null = null;

  constructor(private readonly prog: BossProgram, private readonly speed: number, private readonly keep = 11) {}

  /**
   * For a player bot (bot.ts): reads this step's events and returns where to walk to dodge the attack being told
   * (null when no tell is being dodged). Moves nothing: the caller walks there with its own controls.
   */
  steer(sim: Sim, events: readonly SimEvent[], bossId: number): [number, number] | null {
    for (const e of events) {
      if (e.t === 'bossTell' && e.target === bossId) {
        this.tell = e;
        this.def = this.prog.patterns.find((p) => p.id === e.pattern) ?? { id: e.pattern, shape: e.shape as BossPatternDef['shape'], tellS: 1, cooldownS: 0, params: { orbs: 24, gapDeg: 60, speed: 6 } };
        this.s = 0;
        this.goal = this.plan(sim);
      }
    }
    this.s += DT;
    if (!this.tell) return null;
    const p = sim.player.pos;
    let goal = this.goal;
    if (this.def?.shape === 'line') {
      const act = Math.max(0, this.s - this.tell.leftS);
      const q = this.def.params;
      const a = latticeAngle(this.tell.aim, q, 0, act) - (Math.PI / Math.max(1, q.lines ?? 3)) * 0.5;
      const r = Math.hypot(p[0] - this.tell.pos[0], p[2] - this.tell.pos[2]);
      goal = [this.tell.pos[0] + Math.sin(a) * r, this.tell.pos[2] + Math.cos(a) * r];
    }
    if (this.s > this.tell.leftS + this.after()) { this.tell = null; this.goal = null; return null; }
    return goal;
  }

  /** Reads this step's events, then moves the player one step toward safety. */
  step(sim: Sim, events: readonly SimEvent[], bossId: number): void {
    for (const e of events) {
      if (e.t === 'bossTell' && e.target === bossId) {
        this.tell = e;
        this.def = this.prog.patterns.find((p) => p.id === e.pattern) ?? { id: e.pattern, shape: e.shape as BossPatternDef['shape'], tellS: 1, cooldownS: 0, params: { orbs: 24, gapDeg: 60, speed: 6 } };
        this.s = 0;
        this.goal = this.plan(sim);
      }
    }
    this.s += DT;
    const p = sim.player.pos;
    let goal = this.goal;
    const boss = sim.targets.find((t) => t.id === bossId);
    if (this.tell && this.def?.shape === 'line') {
      // Walk with the lattice's turn, staying mid-gap.
      const act = Math.max(0, this.s - this.tell.leftS);
      const q = this.def.params;
      const a = latticeAngle(this.tell.aim, q, 0, act) - (Math.PI / Math.max(1, q.lines ?? 3)) * 0.5;
      const r = Math.hypot(p[0] - this.tell.pos[0], p[2] - this.tell.pos[2]);
      goal = [this.tell.pos[0] + Math.sin(a) * r, this.tell.pos[2] + Math.cos(a) * r];
    }
    if (!goal && boss) {
      // Between attacks: keep `keep` metres from the boss.
      const dx = p[0] - boss.pos[0];
      const dz = p[2] - boss.pos[2];
      const d = Math.hypot(dx, dz) || 1;
      if (Math.abs(d - this.keep) > 0.5) goal = [boss.pos[0] + (dx / d) * this.keep, boss.pos[2] + (dz / d) * this.keep];
    }
    if (goal) {
      const dx = goal[0] - p[0];
      const dz = goal[1] - p[2];
      const d = Math.hypot(dx, dz);
      const m = Math.min(d, this.speed * DT);
      if (d > 1e-6) { p[0] += (dx / d) * m; p[2] += (dz / d) * m; }
    }
    // A tell is done with once its attack has had time to pass.
    if (this.tell && this.s > this.tell.leftS + this.after()) { this.tell = null; this.goal = null; }
  }

  /** Seconds after the tell the bot keeps to its plan. */
  private after(): number {
    const q = this.def!.params;
    switch (this.def!.shape) {
      case 'spiral': return (q.durationS ?? 4) + 2;
      case 'sweep': return (q.periodS ?? 3) + 2;
      case 'line': return q.durationS ?? 2.5;
      case 'beam': return (q.durationS ?? 1.4) + 0.3;
      case 'zone': return (q.strideS ?? 2) + 1.2;
      case 'ring': return (Math.max(1, q.rings ?? 1) - 1) * 0.6 + 2.5;
      default: return 2.2;
    }
  }

  private plan(sim: Sim): [number, number] | null {
    const t = this.tell!;
    const q = this.def!.params;
    const p = sim.player.pos;
    const [ox, , oz] = t.pos;
    const r = Math.max(8, Math.hypot(p[0] - ox, p[2] - oz));
    const cur = Math.atan2(p[0] - ox, p[2] - oz);
    const at = (a: number, rr = r): [number, number] => [ox + Math.sin(a) * rr, oz + Math.cos(a) * rr];
    const nearest = (cands: number[]) => cands.reduce((best, a) => (angDist(a, cur) < angDist(best, cur) ? a : best), cands[0]!);
    switch (this.def!.shape) {
      case 'ring': {
        if (q.gapDeg) return at(t.aim);
        const step = TAU / (q.orbs ?? 16);
        return at(nearest([t.aim + step / 2, t.aim - step / 2]));
      }
      case 'fan': {
        const half = ((q.spreadDeg ?? 30) * DEG) / 2 + 1.6 / r;
        return at(nearest([t.aim + half, t.aim - half]));
      }
      case 'spiral': {
        const step = q.step ?? 0.35;
        const base = spiralAngle(t.aim, q, 0) + step / 2;
        const cands: number[] = [];
        for (let k = -12; k <= 12; k++) cands.push(base + k * step);
        return at(nearest(cands));
      }
      case 'sweep': return at(t.aim - ((q.halfDeg ?? 50) * DEG + 1.8 / r));
      case 'line': return null;
      case 'beam': return at(cur, (q.range ?? 14) + 2.5);
      case 'charge': {
        const off = Math.max(0.6, q.radius ?? 1) + 1.8;
        return [p[0] + Math.cos(t.aim) * off, p[2] - Math.sin(t.aim) * off];
      }
      case 'zone': {
        const off = (q.width ?? 1.6) / 2 + 3.2;
        return [p[0] + Math.cos(t.aim) * off, p[2] - Math.sin(t.aim) * off];
      }
      case 'slam': {
        // Out along a gap of the shock ring, past the shadow.
        const [cx, cz] = [t.points[0]!, t.points[1]!];
        const step = TAU / SLAM_RING_ORBS;
        const rad = (q.radius ?? 3) + 1.3;
        const cands: number[] = [];
        for (let k = 0; k < SLAM_RING_ORBS; k++) cands.push(t.aim + k * step);
        // Prefer away from the boss (aim + π points back at it from the player).
        const away = t.aim;
        const a = cands.reduce((best, x) => (angDist(x, away) < angDist(best, away) ? x : best), cands[0]!);
        return [cx + Math.sin(a) * rad, cz + Math.cos(a) * rad];
      }
      case 'circles': {
        const rad = (q.radius ?? 2.5) + 1;
        let best: [number, number] | null = null;
        let bestD = Infinity;
        for (let ring = 1; ring <= 12; ring++) {
          for (let k = 0; k < 24; k++) {
            const a = (k / 24) * TAU;
            const x = p[0] + Math.sin(a) * ring;
            const z = p[2] + Math.cos(a) * ring;
            let ok = true;
            for (let i = 0; i < t.points.length; i += 2) if (Math.hypot(x - t.points[i]!, z - t.points[i + 1]!) < rad) { ok = false; break; }
            if (ok && ring < bestD) { bestD = ring; best = [x, z]; }
          }
          if (best) break;
        }
        return best;
      }
      default: return null;
    }
  }
}

function angDist(a: number, b: number): number {
  const d = Math.abs((((a - b) % TAU) + TAU) % TAU);
  return d > Math.PI ? TAU - d : d;
}
