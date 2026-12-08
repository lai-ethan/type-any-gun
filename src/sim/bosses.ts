// Data-driven bosses: one deterministic state machine runs any BossProgram (the
// progression layer's BossSpec fits it as it is, so the act's boss is data, not code).
//
//   rest ──(a pattern off cooldown)──▶ tell ──(tellOf(tune, tellS))──▶ act ──(its duration)──▶ rest
//
// - Every attack has a tell: a `bossTell` event when it starts (with the geometry a player,
//   or a bot, needs to read it: origin, locked aim, landing points) and a telegraph each step
//   until it fires. The aim locks when the tell starts, so moving during the tell is the dodge.
// - The boss holds still while telling and attacking (but for a stride or a charge), so what
//   the tell drew is what comes.
// - Phases rise with lost hp (BossPhaseDef.fromHp) and never fall; a phase change cancels the
//   attack under way and starts with a telegraphed burst (a ring with a gap toward the player).
// - Adds come telegraphed (queueSpawn), never past maxAlive, MAX_ENEMIES or the room's summonBudget.
// No randomness: everything follows from positions and time, so a run replays exactly.

import type { Sim } from './sim';
import type { SimEvent, Target, Vec3 } from './types';
import { tellOf, worldOf, type World } from './world';
import { BOSS_SHELL_GRACE_S, MAX_ENEMIES, ORB_RADIUS, PLAYER_RADIUS, hitPlayer, queueSpawn, setOrbSource, spawnOrb, unitsOf, type SpawnKind } from './enemies';

export type BossShape = 'ring' | 'fan' | 'spiral' | 'sweep' | 'line' | 'beam' | 'circles' | 'slam' | 'charge' | 'summon' | 'zone' | 'blink';

export interface BossPatternDef {
  id: string;
  shape: BossShape;
  /** Base wind-up, seconds (× RunTune.telegraphMul, floored at TELL_MIN_S). */
  tellS: number;
  cooldownS: number;
  params: Readonly<Record<string, number>>;
}

export interface BossPhaseDef {
  /** Enters at or below this fraction of max hp (the first phase is 1). */
  fromHp: number;
  /** Pattern ids it cycles, in order, cooldowns respected. */
  patterns: readonly string[];
  adds?: { kind: string; count: number; everyS: number; maxAlive: number };
}

export interface BossProgram {
  id: string;
  /** Walking speed between attacks, m/s (0: stationary). */
  speed: number;
  phases: readonly BossPhaseDef[];
  patterns: readonly BossPatternDef[];
}

/** Seconds between one attack's end and the next tell (RunTune.bossRestS when set). */
export const BOSS_REST_S = 0.7;
/** In a boss's calm opening (RunTune.bossCalmS): its rests last this many times longer, its tells this many. */
export const BOSS_CALM_REST = 2.5;
export const BOSS_CALM_TELL = 1.4;
/** A boss attack is told at least this long, whatever shortens tells (a tier, a curse): its marker can be read and left. */
export const BOSS_TELL_MIN_S = 0.8;
/** The lull after an attack, and the tell's length, for this boss now (its calm opening stretches both). */
const calmNow = (sim: Sim, b: BossBrain) => sim.time - b.bornS < worldOf(sim).tune.bossCalmS;
const restOf = (sim: Sim, b: BossBrain) => (worldOf(sim).tune.bossRestS || BOSS_REST_S) * (calmNow(sim, b) ? BOSS_CALM_REST : 1);
/** The phase-change burst: tell, orbs, gap (orbs left out toward the player), speed. */
// 18 orbs with a 75° gap toward the player: the phase change is a beat to read, not the fight's hardest moment.
export const PHASE_BURST: BossPatternDef = { id: 'phase-burst', shape: 'ring', tellS: 1, cooldownS: 0, params: { orbs: 18, gapDeg: 75, speed: 6 } };
/** Orbs in the slam's shock ring (gaps on aim + k·TAU/n, so a dash straight out along one is clear). */
export const SLAM_RING_ORBS = 12;
/** Spiral emissions before an arm points at where the player stood. */
const SPIRAL_LEAD = 4;
/** Seconds between the rings of a several-ring pattern. */
const RING_GAP_S = 0.6;
/** Orb speed when a pattern does not give one, m/s. */
const ORB_SPEED = 7;
/** Beams and trails reach this high: a jump clears a floor beam. */
const BEAM_TOP = 1.2;

type State = 'rest' | 'tell' | 'act';

export interface BossBrain {
  phase: number;
  cursor: number;
  state: State;
  /** Seconds left in this state. */
  leftS: number;
  pattern: BossPatternDef | null;
  /** Locked aim (yaw, atan2(dx, dz) from the origin to the player) and origin. */
  aim: number;
  ox: number;
  oz: number;
  oy: number;
  /** Locked target point (slam centre, stride end). */
  tx: number;
  tz: number;
  /** Landing points, x,z pairs (circles). */
  points: number[];
  /** Seconds into the act. */
  actT: number;
  /** Seconds to the next emission in a stream. */
  emitS: number;
  /** A continuous hit (beam, trail) already landed this act. */
  hit: boolean;
  /** Sim time each pattern is ready again. */
  ready: Map<string, number>;
  /** Seconds to the next add call. */
  addsS: number;
  /** Sim time the boss first stepped (its calm opening counts from here). */
  bornS: number;
}

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const EPS = 1e-9;

function brainOf(w: World, t: Target): BossBrain {
  let b = w.bosses.get(t.id);
  if (!b) {
    b = {
      phase: 0, cursor: 0, state: 'rest', leftS: 1, pattern: null, aim: 0, ox: 0, oz: 0, oy: 0, tx: 0, tz: 0, points: [],
      actT: 0, emitS: 0, hit: false, ready: new Map(), addsS: 0, bornS: -Infinity,
    };
    w.bosses.set(t.id, b);
  }
  return b;
}

/** The boss's brain (for the renderer and tests), or null. */
export function bossBrain(sim: Sim, id: number): Readonly<BossBrain> | null {
  return worldOf(sim).bosses.get(id) ?? null;
}

/** Phase index for hp fraction `frac`, never below `prev`. */
export function phaseFor(p: BossProgram, frac: number, prev: number): number {
  let ph = 0;
  p.phases.forEach((x, i) => { if (frac <= x.fromHp + EPS) ph = i; });
  return Math.max(prev, ph);
}

/** What the boss's body does this step: hold still, walk freely, or stride to (tx, tz) at `speed`. */
export type BossMove = { t: 'hold' } | { t: 'free' } | { t: 'stride'; x: number; z: number; speed: number };
const HOLD: BossMove = { t: 'hold' };
const FREE: BossMove = { t: 'free' };

/** One step of boss `t` under program `prog`. */
export function stepBossProgram(sim: Sim, prog: BossProgram, t: Target, dt: number, events: SimEvent[]): BossMove {
  const w = worldOf(sim);
  const b = brainOf(w, t);
  if (b.bornS === -Infinity) { b.bornS = sim.time; b.leftS = Math.max(b.leftS, restOf(sim, b)); }
  const ph = phaseFor(prog, t.hp / t.maxHp, b.phase);
  if (ph > b.phase) {
    b.phase = ph;
    b.cursor = 0;
    // Its weak point moves with the phase (enemies.ts BOSS_WEAK_ZONES).
    t.weak = ph;
    w.feed.push({ t: 'phase', pos: [t.pos[0], t.pos[1], t.pos[2]], value: ph + 1 });
    events.push({ t: 'bossPhase', target: t.id, phase: ph + 1 });
    startTell(sim, w, t, b, PHASE_BURST, events);
  }
  stepAdds(sim, w, prog, t, b, dt, events);
  b.leftS -= dt;
  // The renderer's wind-up glow (robots.ts windup) reads fireS: the tell's time left, 0 otherwise.
  if (t.ai) t.ai.fireS = b.state === 'tell' ? Math.max(0, b.leftS) : 0;
  if (b.state === 'rest') {
    if (b.leftS > EPS) return prog.speed > 0 ? FREE : HOLD;
    const next = nextPattern(sim, prog, b);
    if (!next) { b.leftS = 0.2; return prog.speed > 0 ? FREE : HOLD; }
    startTell(sim, w, t, b, next, events);
    return HOLD;
  }
  if (b.state === 'tell') {
    if (b.leftS > EPS) return HOLD;
    b.state = 'act';
    b.actT = 0;
    b.emitS = 0;
    b.hit = false;
    setOrbSource(causeFor(b.pattern!));
    b.leftS = fire(sim, t, b, b.pattern!, events);
    events.push({ t: 'bossAttack', target: t.id, pattern: b.pattern!.id });
  } else {
    b.actT += dt;
    setOrbSource(causeFor(b.pattern!));
    stream(sim, t, b, b.pattern!, dt, events);
  }
  const p = b.pattern!;
  if (b.leftS <= EPS) {
    b.state = 'rest';
    b.leftS = restOf(sim, b);
    if (p !== PHASE_BURST) b.ready.set(p.id, sim.time + p.cooldownS);
    return HOLD;
  }
  if (p.shape === 'zone') return { t: 'stride', x: b.tx, z: b.tz, speed: p.params.speed ?? 7 };
  return HOLD;
}

function nextPattern(sim: Sim, prog: BossProgram, b: BossBrain): BossPatternDef | null {
  const ids = prog.phases[b.phase]!.patterns;
  // Just after the player was hit no shell is told to land on them (enemies.ts BOSS_SHELL_GRACE_S): the volley waits.
  const grace = sim.time - worldOf(sim).playerHitAt < BOSS_SHELL_GRACE_S - EPS;
  for (let k = 0; k < ids.length; k++) {
    const i = (b.cursor + k) % ids.length;
    const p = prog.patterns.find((x) => x.id === ids[i]);
    if (!p || (b.ready.get(p.id) ?? 0) > sim.time + EPS) continue;
    if (grace && p.shape === 'circles' && (p.params.shells ?? 3) > 1) continue;
    b.cursor = (i + 1) % ids.length;
    return p;
  }
  return null;
}

/** Locks the aim and the points, and starts the wind-up. */
function startTell(sim: Sim, w: World, t: Target, b: BossBrain, p: BossPatternDef, events: SimEvent[]): void {
  const pl = sim.player.pos;
  b.state = 'tell';
  b.pattern = p;
  b.leftS = Math.max(BOSS_TELL_MIN_S, tellOf(w.tune, p.tellS) * (calmNow(sim, b) ? BOSS_CALM_TELL : 1));
  b.ox = t.pos[0]; b.oz = t.pos[2]; b.oy = t.pos[1];
  b.aim = Math.atan2(pl[0] - b.ox, pl[2] - b.oz);
  b.tx = pl[0]; b.tz = pl[2];
  b.points = [];
  const q = p.params;
  if (p.shape === 'circles') {
    b.points.push(...mortarPoints(sim, pl[0], pl[2], b.aim, Math.max(1, q.shells ?? 3), q.radius ?? 2.5));
  } else if (p.shape === 'slam') {
    b.points.push(pl[0], pl[2]);
  } else if (p.shape === 'zone') {
    // The stride ends past the player, so the trail runs through where they stood.
    const d = (q.speed ?? 7) * (q.strideS ?? 2);
    b.tx = b.ox + Math.sin(b.aim) * d;
    b.tz = b.oz + Math.cos(b.aim) * d;
  }
  events.push({ t: 'bossTell', target: t.id, pattern: p.id, shape: p.shape, leftS: b.leftS, pos: [b.ox, b.oy, b.oz], aim: b.aim, points: [...b.points] });
}

/** Metres of open floor between a mortar volley's rings (the judge's round: the Lamplighter's volleys walled players in). */
export const MORTAR_GAP_M = 1.4;

/**
 * A mortar volley's landing points (x, z pairs) round the player at (px, pz), the boss's aim `aim`: one on the player,
 * the rest MORTAR_GAP_M clear of it and of each other, in front, behind and to one side, so a clear way out (the other
 * side, the one with more room inside the arena) always stays open: a sidestep of one ring's width is the dodge.
 */
export function mortarPoints(sim: Sim, px: number, pz: number, aim: number, n: number, radius: number): number[] {
  const out = [px, pz];
  if (n <= 1) return out;
  // The open side: of the two sideways directions, the one with more room before the arena's wall.
  const bd = sim.cfg.bounds;
  const room = (a: number) => {
    const dx = Math.sin(a), dz = Math.cos(a);
    const tx = dx > 1e-6 ? (bd.max[0] - px) / dx : dx < -1e-6 ? (bd.min[0] - px) / dx : Infinity;
    const tz = dz > 1e-6 ? (bd.max[2] - pz) / dz : dz < -1e-6 ? (bd.min[2] - pz) / dz : Infinity;
    return Math.min(tx, tz);
  };
  const open = room(aim + Math.PI / 2) >= room(aim - Math.PI / 2) ? 1 : -1;
  // The closed directions, in order: ahead (away from the boss), behind (toward it), the closed side.
  const dirs = [aim, aim + Math.PI, aim - open * (Math.PI / 2)];
  const step = 2 * radius + MORTAR_GAP_M;
  for (let i = 1; i < n; i++) {
    const a = dirs[(i - 1) % dirs.length]!;
    const d = step * (1 + Math.floor((i - 1) / dirs.length));
    out.push(px + Math.sin(a) * d, pz + Math.cos(a) * d);
  }
  return out;
}

/** The attack fires: instant shapes act now; the rest return how long they run. */
function fire(sim: Sim, t: Target, b: BossBrain, p: BossPatternDef, events: SimEvent[]): number {
  const q = p.params;
  const w = worldOf(sim);
  switch (p.shape) {
    case 'ring': {
      const n = q.orbs ?? 16;
      const gap = q.gapDeg ? Math.max(1, Math.round((q.gapDeg * DEG) / (TAU / n))) : 0;
      // Rings of several (Overload) follow RING_GAP_S apart, the gap still toward the aim.
      ringAt(sim, t, b, n, q.speed ?? ORB_SPEED, b.aim, gap, events);
      b.emitS = RING_GAP_S;
      b.actT = 0;
      return (Math.max(1, q.rings ?? 1) - 1) * RING_GAP_S + 0.05;
    }
    case 'fan': {
      const n = Math.max(1, q.orbs ?? 5);
      const spread = (q.spreadDeg ?? 30) * DEG;
      let k = 0;
      for (let i = 0; i < n; i++) {
        const a = b.aim + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread);
        if (orb(sim, t, b, a, q.speed ?? ORB_SPEED)) k++;
      }
      if (k > 0) events.push({ t: 'enemyFire', target: t.id, pos: [b.ox, b.oy, b.oz], count: k });
      return 0.01;
    }
    case 'circles':
    case 'slam': {
      const r = p.shape === 'slam' ? (q.radius ?? 3) : (q.radius ?? 2.5);
      for (let i = 0; i < b.points.length; i += 2) w.blasts.push({ pos: [b.points[i]!, 0.5, b.points[i + 1]!], radius: r, leftS: 0, damage: 0, src: causeFor(p), floor: true });
      // Arm Slam's shock ring: a low, slow ring from the impact (jumpable).
      if (p.shape === 'slam' && (q.shockRing ?? 0) > 0) {
        const n = SLAM_RING_ORBS;
        setOrbSource('SHOCKWAVE');
        for (let i = 0; i < n; i++) {
          const a = b.aim + (i + 0.5) * (TAU / n);
          spawnOrb(sim, b.points[0]! + Math.sin(a) * r, 0.5, b.points[1]! + Math.cos(a) * r, Math.sin(a) * 5, 0, Math.cos(a) * 5);
        }
      }
      return 0.01;
    }
    case 'charge': {
      // A heavy orb down the lane (Lantern Toss).
      const s = q.speed ?? 16;
      const r = Math.max(ORB_RADIUS, q.radius ?? 1) * 0.6;
      if (spawnOrb(sim, b.ox + Math.sin(b.aim) * t.radius, b.oy, b.oz + Math.cos(b.aim) * t.radius, Math.sin(b.aim) * s, 0, Math.cos(b.aim) * s, r)) {
        events.push({ t: 'enemyFire', target: t.id, pos: [b.ox, b.oy, b.oz], count: 1 });
      }
      return q.returnS ?? 1;
    }
    case 'spiral': return q.durationS ?? 4;
    case 'sweep': return q.periodS ?? 3;
    case 'line': return q.durationS ?? 2.5;
    case 'beam': return q.durationS ?? 1.4;
    case 'zone': return q.strideS ?? 2;
    default: return 0.01;
  }
}

/** Streams and beams, every step of the act. */
function stream(sim: Sim, t: Target, b: BossBrain, p: BossPatternDef, dt: number, events: SimEvent[]): void {
  const q = p.params;
  const w = worldOf(sim);
  switch (p.shape) {
    case 'ring': {
      const rings = Math.max(1, q.rings ?? 1);
      b.emitS -= dt;
      if (b.emitS <= EPS && Math.round(b.actT / RING_GAP_S) < rings) {
        b.emitS += RING_GAP_S;
        const n = q.orbs ?? 16;
        const gap = q.gapDeg ? Math.max(1, Math.round((q.gapDeg * DEG) / (TAU / n))) : 0;
        ringAt(sim, t, b, n, q.speed ?? ORB_SPEED, b.aim, gap, events);
      }
      return;
    }
    case 'spiral': {
      b.emitS -= dt;
      while (b.emitS <= EPS) {
        b.emitS += q.every ?? 0.12;
        const k = Math.round(b.actT / (q.every ?? 0.12));
        const a = spiralAngle(b.aim, q, k);
        let n = 0;
        if (orb(sim, t, b, a, q.speed ?? ORB_SPEED * 0.95)) n++;
        if (orb(sim, t, b, a + Math.PI, q.speed ?? ORB_SPEED * 0.95)) n++;
        if (n > 0) events.push({ t: 'enemyFire', target: t.id, pos: [b.ox, b.oy, b.oz], count: n });
      }
      return;
    }
    case 'sweep': {
      b.emitS -= dt;
      while (b.emitS <= EPS) {
        b.emitS += q.every ?? 0.08;
        const a = sweepAngle(b.aim, q, b.actT);
        if (orb(sim, t, b, a, q.speed ?? ORB_SPEED * 1.2)) events.push({ t: 'enemyFire', target: t.id, pos: [b.ox, b.oy, b.oz], count: 1 });
      }
      return;
    }
    case 'line': {
      if (b.hit) return;
      const n = Math.max(1, q.lines ?? 3);
      for (let i = 0; i < n; i++) {
        const a = latticeAngle(b.aim, q, i, b.actT);
        if (onRay(sim, b.ox, b.oz, a, 60, 0.35, true) && hitPlayer(sim, events, [b.ox, b.oy, b.oz], undefined, causeFor(p))) { b.hit = true; return; }
      }
      return;
    }
    case 'beam': {
      if (b.hit) return;
      const a = beamAngle(b.aim, q, b.actT / (q.durationS ?? 1.4));
      if (onRay(sim, b.ox, b.oz, a, q.range ?? 14, 0.6, false) && hitPlayer(sim, events, [b.ox, b.oy, b.oz], undefined, causeFor(p))) b.hit = true;
      return;
    }
    case 'zone': {
      // Embers behind the stride: short fuses along the path (the 'fuse' telegraph shows each).
      b.emitS -= dt;
      if (b.emitS <= EPS) {
        b.emitS += 0.25;
        w.blasts.push({ pos: [t.pos[0], 0.4, t.pos[2]], radius: (q.width ?? 1.6) / 2 + 0.3, leftS: 0.9, damage: 0, src: 'EMBERS' });
      }
      return;
    }
    default:
  }
}

/** A pattern's hit as the HUD names it ("HIT · LASER"): by id where the shape alone says too little, else by shape. */
const CAUSE_BY_ID: Readonly<Record<string, string>> = {
  'mind-lattice': 'LASER', 'mind-rivets': 'RIVETS', 'mind-slam': 'SLAM', 'mind-overload': 'OVERLOAD', 'lamp-mortar': 'MORTAR', 'lamp-trail': 'EMBERS',
  'lamp-sweep': 'FLAME', 'lamp-toss': 'LANTERN', 'phase-burst': 'BURST', 'warden-stomp': 'STOMP',
};
const CAUSE_BY_SHAPE: Readonly<Record<BossShape, string>> = {
  ring: 'RING', fan: 'FAN', spiral: 'SPIRAL', sweep: 'SWEEP', line: 'LASER', beam: 'FLAME', circles: 'MORTAR', slam: 'SLAM', charge: 'CHARGE',
  summon: 'BOSS', zone: 'EMBERS', blink: 'BOSS',
};
export function causeFor(p: Pick<BossPatternDef, 'id' | 'shape'>): string {
  return CAUSE_BY_ID[p.id] ?? CAUSE_BY_SHAPE[p.shape] ?? 'BOSS';
}

// ---------------------------------------------------------------- geometry (shared with the tells and tests)

/** Spiral orb k's angle: two arms starting SPIRAL_LEAD steps behind the aim (the arm comes round onto the player), turning `step` rad per emission. */
export function spiralAngle(aim: number, q: Readonly<Record<string, number>>, k: number): number {
  return aim + (k - SPIRAL_LEAD) * (q.step ?? 0.35);
}

/** The sweep's stream angle `s` seconds in: aim ± halfDeg on a sine over periodS. */
export function sweepAngle(aim: number, q: Readonly<Record<string, number>>, s: number): number {
  return aim + (q.halfDeg ?? 50) * DEG * Math.sin((TAU * s) / (q.periodS ?? 3));
}

/** Lattice line i's angle `s` seconds in: lines through the origin, the first a half-gap off the aim, turning rotateDegPerS. */
export function latticeAngle(aim: number, q: Readonly<Record<string, number>>, i: number, s: number): number {
  const n = Math.max(1, q.lines ?? 3);
  return aim + (Math.PI / n) * (i + 0.5) + (q.rotateDegPerS ?? 20) * DEG * s;
}

/** The flame beam's angle at fraction u of its sweep: from aim − arc/2 to aim + arc/2. */
export function beamAngle(aim: number, q: Readonly<Record<string, number>>, u: number): number {
  return aim + ((q.arcDeg ?? 120) * DEG) * (Math.min(1, Math.max(0, u)) - 0.5);
}

/** Is the player within `half` (+ their radius) of the ray (or the full line, both ways) from (x, z) at yaw `a`, length `len`, below BEAM_TOP? */
function onRay(sim: Sim, x: number, z: number, a: number, len: number, half: number, both: boolean): boolean {
  const p = sim.player.pos;
  if (p[1] > BEAM_TOP) return false;
  const dx = p[0] - x;
  const dz = p[2] - z;
  const ux = Math.sin(a);
  const uz = Math.cos(a);
  const along = dx * ux + dz * uz;
  if (!both && (along < 0 || along > len)) return false;
  if (both && Math.abs(along) > len) return false;
  return Math.abs(dx * uz - dz * ux) <= half + PLAYER_RADIUS;
}

function orb(sim: Sim, t: Target, b: BossBrain, a: number, speed: number): boolean {
  const dx = Math.sin(a);
  const dz = Math.cos(a);
  return spawnOrb(sim, b.ox + dx * t.radius, b.oy, b.oz + dz * t.radius, dx * speed, 0, dz * speed);
}

function ringAt(sim: Sim, t: Target, b: BossBrain, n: number, speed: number, a0: number, gap: number, events: SimEvent[]): void {
  const step = TAU / n;
  let k = 0;
  for (let i = 0; i < n; i++) {
    const a = a0 + i * step;
    if (gap > 0) {
      let da = Math.abs((((a - a0) % TAU) + TAU) % TAU);
      if (da > Math.PI) da = TAU - da;
      if (da < (gap * step) / 2 + EPS) continue;
    }
    if (orb(sim, t, b, a, speed)) k++;
  }
  if (k > 0) events.push({ t: 'enemyFire', target: t.id, pos: [b.ox, b.oy, b.oz], count: k });
}

/** The phase's adds: `count` every `everyS`, telegraphed, under maxAlive, MAX_ENEMIES and the summon budget. */
function stepAdds(sim: Sim, w: World, prog: BossProgram, t: Target, b: BossBrain, dt: number, events: SimEvent[]): void {
  const adds = prog.phases[b.phase]!.adds;
  if (!adds) return;
  b.addsS -= dt;
  if (b.addsS > EPS) return;
  b.addsS = adds.everyS;
  let alive = 0;
  let same = 0;
  for (const o of sim.targets) {
    if (!o.alive || o.kind === 'dummy') continue;
    alive++;
    if ((o.variant ?? o.kind) === adds.kind) same++;
  }
  for (const s of w.spawns) if (s.kind === adds.kind) same += s.units;
  // A swarm call is one group of SWARM_GROUP: count, caps and the budget are in units.
  const per = unitsOf(adds.kind as SpawnKind);
  let pending = 0;
  for (const s of w.spawns) pending += s.units;
  const n = Math.floor(Math.max(0, Math.min(adds.count, adds.maxAlive - same, MAX_ENEMIES - alive, w.tune.summonBudget, w.tune.liveCap - alive - pending)) / per);
  if (n <= 0) return;
  w.tune.summonBudget -= n * per;
  const room = t.ai?.room ?? 1;
  for (let i = 0; i < n; i++) {
    const a = b.aim + Math.PI + (i - (n - 1) / 2) * 0.6;
    const r = t.radius + 2.5;
    const pos: Vec3 = [t.pos[0] + Math.sin(a) * r, 0, t.pos[2] + Math.cos(a) * r];
    queueSpawn(sim, adds.kind as SpawnKind, pos, room);
  }
  events.push({ t: 'bossSummon', target: t.id, count: n * per });
}

/**
 * The boss's warnings for the renderer (buildTelegraphs calls it): `push(kind, x, y, z, radius, leftS, tx?, tz?)`.
 * boss  a flare round the boss (rings, spirals, sweeps: their aim drawn as an 'aim' line)
 * aim   a floor line from the boss along an attack's path
 * bomb  a landing circle (mortars, the slam's shadow)
 * charge  the lantern's lane
 */
export function bossTelegraphs(
  sim: Sim,
  push: (kind: 'boss' | 'aim' | 'bomb' | 'charge', x: number, y: number, z: number, radius: number, leftS: number, tx?: number, tz?: number) => void,
): void {
  const w = worldOf(sim);
  for (const [id, b] of w.bosses) {
    const t = sim.targets.find((x) => x.id === id);
    if (!t || !t.alive || b.state !== 'tell' || !b.pattern) continue;
    const p = b.pattern;
    const q = p.params;
    const ray = (a: number, len: number, half: number) => push('aim', b.ox, 0.06, b.oz, half, b.leftS, b.ox + Math.sin(a) * len, b.oz + Math.cos(a) * len);
    switch (p.shape) {
      case 'ring':
        push('boss', b.ox, 0.06, b.oz, t.radius + 1.5, b.leftS);
        if (q.gapDeg) ray(b.aim, 12, 0.4);
        break;
      case 'fan': {
        const half = ((q.spreadDeg ?? 30) * DEG) / 2;
        ray(b.aim - half, 16, 0.1); ray(b.aim + half, 16, 0.1); ray(b.aim, 18, 0.05);
        break;
      }
      case 'spiral':
        push('boss', b.ox, 0.06, b.oz, t.radius + 1.2, b.leftS);
        ray(spiralAngle(b.aim, q, 0), 10, 0.15); ray(spiralAngle(b.aim, q, 0) + Math.PI, 10, 0.15);
        break;
      case 'sweep': {
        const half = (q.halfDeg ?? 50) * DEG;
        ray(b.aim - half, 14, 0.1); ray(b.aim + half, 14, 0.1);
        break;
      }
      case 'line':
        for (let i = 0; i < Math.max(1, q.lines ?? 3); i++) {
          const a = latticeAngle(b.aim, q, i, 0);
          ray(a, 30, 0.08); ray(a + Math.PI, 30, 0.08);
        }
        break;
      case 'beam':
        ray(beamAngle(b.aim, q, 0), q.range ?? 14, 0.2);
        break;
      case 'circles':
      case 'slam': {
        const r = p.shape === 'slam' ? (q.radius ?? 3) : (q.radius ?? 2.5);
        for (let i = 0; i < b.points.length; i += 2) push('bomb', b.points[i]!, 0, b.points[i + 1]!, r, b.leftS);
        break;
      }
      case 'charge':
        push('charge', b.ox, 0, b.oz, Math.max(0.6, q.radius ?? 1), b.leftS, b.ox + Math.sin(b.aim) * 30, b.oz + Math.cos(b.aim) * 30);
        break;
      case 'zone':
        push('charge', b.ox, 0, b.oz, (q.width ?? 1.6) / 2, b.leftS, b.tx, b.tz);
        break;
      default:
        push('boss', b.ox, 0.06, b.oz, t.radius + 1, b.leftS);
    }
    // Incoming: a thin line from the boss to the player's feet, so a tell off-screen is still seen
    // (at the player's feet, whichever way they look) and points back at the boss.
    const pl = sim.player.pos;
    push('aim', t.pos[0], 0.06, t.pos[2], INCOMING_HALF_M, b.leftS, pl[0], pl[2]);
  }
}

/** Half-width of the incoming line every boss tell draws to the player (bossTelegraphs), m. */
export const INCOMING_HALF_M = 0.06;

// ---------------------------------------------------------------- hit shapes

/**
 * Each act boss's body as drawn (render/bossrigs.ts), as spheres beside its 1.5 m body
 * sphere: [x, y, z, r] in the rig's pose space (metres at the standard boss radius
 * ENEMY_STATS.boss.radius, +z forward, origin on the body centre), scaled by the
 * target's radius and turned with its facing. A shot touching any of them hits the boss,
 * so visible armour, pauldrons, chimneys and the Foundry Mind's arms are all hittable;
 * the weak point stays HEAD_ZONES.boss (where every rig draws its eye, lantern or core).
 * `arm`: the Foundry Mind's arm turrets (hits there are body hits).
 */
export const BOSS_HIT_SHAPES: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  warden: [
    [0, 0.65, -0.2, 1.05], [-1.8, 1.0, -0.2, 0.68], [1.8, 1.0, -0.2, 0.68], [-1.7, -0.65, 0, 0.55], [1.7, -0.65, 0, 0.55],
    [0, -0.8, -0.2, 1.15], [0, 1.45, 0, 0.55], [-0.4, 1.55, -0.95, 0.45], [0.4, 1.55, -0.95, 0.45], [0, -1.35, -0.2, 0.75],
  ],
  lamplighter: [
    [0, 1.0, -0.2, 0.75], [0, 2.15, 0.05, 0.6], [-0.95, 1.62, -0.08, 0.45], [0.95, 1.62, -0.08, 0.45],
    [-0.3, 1.8, -0.7, 0.42], [0.3, 1.8, -0.7, 0.42], [-0.42, -1.1, -0.2, 0.5], [0.42, -1.1, -0.2, 0.5], [0, 2.7, 0, 0.4],
  ],
  'foundry-mind': [
    [-1.3, -1.35, -0.3, 1.2], [1.3, -1.35, -0.3, 1.2], [-1.05, 0.4, -0.8, 0.8], [1.05, 0.4, -0.8, 0.8],
    [-2.45, 0.35, 0.1, 0.78], [2.45, 0.35, 0.1, 0.78], [-2.7, 1.1, 1.0, 0.55], [2.7, 1.1, 1.0, 0.55], [-2.2, -0.45, -0.1, 0.5], [2.2, -0.45, -0.1, 0.5],
    [0, 1.35, 0.3, 0.75], [0, 2.2, 0.2, 0.5],
    // The plinth's corners and edges, the arm muzzles.
    [-2.1, -1.45, 1.35, 0.8], [2.1, -1.45, 1.35, 0.8], [-2.1, -1.45, -1.95, 0.8], [2.1, -1.45, -1.95, 0.8],
    [0, -1.5, 1.4, 0.9], [0, -1.5, -2.0, 0.9], [-2.75, 1.1, 1.6, 0.55], [2.75, 1.1, 1.6, 0.55], [-2.7, 1.15, 0.3, 0.5], [2.7, 1.15, 0.3, 0.5],
  ],
};
/** The standard boss radius the shapes are written at (ENEMY_STATS.boss.radius). */
export const BOSS_SHAPE_RADIUS = 1.5;

/** The hit shapes of boss target `t` in `sim` (its program's id; the Warden's without one). */
export function bossShapes(sim: Sim, t: Target): readonly (readonly [number, number, number, number])[] {
  if (t.kind !== 'boss') return NO_SHAPES;
  return BOSS_HIT_SHAPES[worldOf(sim).bossProgram?.id ?? 'warden'] ?? NO_SHAPES;
}
const NO_SHAPES: readonly (readonly [number, number, number, number])[] = [];

/** Writes shape `s` of target `t` into `out` (world space) and returns its radius. */
export function shapeAt(t: Target, s: readonly [number, number, number, number], out: Vec3): number {
  const k = t.radius / BOSS_SHAPE_RADIUS;
  const f = t.facing;
  const fl = Math.hypot(f[0], f[2]);
  const fx = fl > 1e-6 ? f[0] / fl : 0;
  const fz = fl > 1e-6 ? f[2] / fl : 1;
  // Pose +x (right) is (fz, 0, -fx) when +z turns to the facing.
  out[0] = t.pos[0] + (s[0] * fz + s[2] * fx) * k;
  out[1] = t.pos[1] + s[1] * k;
  out[2] = t.pos[2] + (-s[0] * fx + s[2] * fz) * k;
  return s[3] * k;
}
