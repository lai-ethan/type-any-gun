// The maths behind the enemy rigs' motion (robots.ts), kept apart from three.js
// so it can be tested: a gait whose steps match the ground actually covered (no
// foot sliding), lean into acceleration and turns, the direction a hit shoves a
// body, the death a kill earns, and the string-keyed state poses (frozen,
// dancing, polymorphed, afraid, launched...) that any status the sim sets can
// drive. Pure: no three.js, no DOM, no clock, no allocation per call where it
// matters (callers pass `out` objects).

// ---------------------------------------------------------------- gait

/** One gait: leg length (hip to sole, m, at the rig's built size), the swing limits and the knee lift. */
export interface Gait {
  /** Hip-to-sole length, m. */
  legM: number;
  /** Hip swing amplitude (rad) at a walk and at full speed. */
  ampWalk: number;
  ampRun: number;
  /** Speed (m/s, built size) at which the swing reaches ampRun. */
  runSpeed: number;
  /** Knee bend during the swing phase, rad. */
  knee: number;
  /** Body bob per step, m. */
  bob: number;
}

/** Hip swing amplitude for a ground speed: ampWalk from a crawl, up to ampRun at runSpeed, 0 standing. */
export function gaitAmplitude(g: Gait, speed: number): number {
  if (!(speed > 0.05)) return 0;
  const u = Math.min(1, speed / g.runSpeed);
  return g.ampWalk + (g.ampRun - g.ampWalk) * u;
}

/**
 * Metres a planted foot sweeps under the hip in one step (half a cycle) at swing
 * amplitude `amp`: the sole goes from L·sin(amp) ahead to L·sin(amp) behind.
 */
export function strideM(g: Gait, amp: number): number {
  return 2 * g.legM * Math.sin(Math.max(0, amp));
}

/**
 * The gait phase after moving `dist` metres over the ground (in built-size metres:
 * world metres / the rig's scale). Advances π per step, and a step is exactly as
 * long as the planted foot's sweep, so the feet never slide. With no amplitude
 * (standing) the phase eases back toward the nearest stance (feet together).
 */
export function gaitAdvance(g: Gait, phase: number, dist: number, amp: number, dt: number): number {
  const stride = strideM(g, amp);
  if (stride > 1e-4 && dist > 0) return phase + (Math.PI * dist) / stride;
  // Settling: move toward the next multiple of π (both feet under the body).
  const rest = Math.round(phase / Math.PI) * Math.PI;
  const k = 1 - Math.exp(-8 * Math.max(0, dt));
  return phase + (rest - phase) * k;
}

const TAU = Math.PI * 2;
/** The leg's place in its cycle, 0..2π: stance (planted) from π/2 to 3π/2, swing (lifted, coming forward) the rest. */
function cyc(phase: number, offset: number): number {
  const c = (phase + offset) % TAU;
  return c < 0 ? c + TAU : c;
}

/**
 * Hip angle (rad, + forward) of a leg `offset` into the cycle. While planted the
 * sole moves back under the hip at a constant rate (so with gaitAdvance it stays
 * put on the ground); through the swing it eases forward again.
 */
export function hipAngle(phase: number, amp: number, offset = 0): number {
  if (amp <= 0) return 0;
  const c = cyc(phase, offset);
  const sa = Math.sin(amp);
  let s: number;
  if (c >= Math.PI / 2 && c <= 1.5 * Math.PI) s = sa * (1 - (2 * (c - Math.PI / 2)) / Math.PI);
  else s = -sa * Math.cos(c >= 1.5 * Math.PI ? c - 1.5 * Math.PI : c + Math.PI / 2);
  return Math.asin(Math.max(-1, Math.min(1, s)));
}

/** True while the leg `offset` into the cycle is planted. */
export function planted(phase: number, offset = 0): boolean {
  const c = cyc(phase, offset);
  return c >= Math.PI / 2 && c <= 1.5 * Math.PI;
}

/** Knee bend (rad, ≤ 0): bent through the swing (foot lifted and coming forward), straight while planted. */
export function kneeAngle(g: Gait, phase: number, amp: number, offset = 0): number {
  if (planted(phase, offset) || amp <= 0) return 0;
  const c = cyc(phase, offset);
  const u = c >= 1.5 * Math.PI ? c - 1.5 * Math.PI : c + Math.PI / 2; // 0..π through the swing
  return -g.knee * Math.sin(u) * Math.min(1, amp / Math.max(1e-3, g.ampWalk));
}

/** Body bob (m, ≥ 0): up at mid-swing, down as each foot lands (twice a cycle). */
export function gaitBob(g: Gait, phase: number, amp: number): number {
  return g.bob * Math.abs(Math.cos(phase)) * Math.min(1, amp / Math.max(1e-3, g.ampWalk));
}

// ---------------------------------------------------------------- lean

/** Most lean (rad) into acceleration and into turns. */
export const LEAN_MAX = 0.32;
/** Lean (rad) per m/s² of forward acceleration, and per m/s² of centripetal acceleration (speed × turn rate). */
export const LEAN_PER_ACCEL = 0.035;
export const LEAN_PER_TURN = 0.03;

/**
 * Lean for a body accelerating `fwdAccel` m/s² along its facing and turning at
 * `yawRate` rad/s while moving at `speed` m/s: pitch (+ forward) into the
 * acceleration, roll (+ toward its left) into the turn. Clamped to ±LEAN_MAX.
 */
export function leanFor(fwdAccel: number, speed: number, yawRate: number, out: { pitch: number; roll: number }): { pitch: number; roll: number } {
  const c = (x: number) => (x > LEAN_MAX ? LEAN_MAX : x < -LEAN_MAX ? -LEAN_MAX : Number.isFinite(x) ? x : 0);
  out.pitch = c(fwdAccel * LEAN_PER_ACCEL);
  out.roll = c(-speed * yawRate * LEAN_PER_TURN);
  return out;
}

// ---------------------------------------------------------------- hit reactions

/**
 * The shove of a hit landing at `hx, hz` (world) on a body at `bx, bz` facing
 * `facing` (rad, atan2(fx, fz)): `pitch` (rad/s impulse, + leans forward, so a hit
 * on the front leans it back), `roll` (+ leans left) and `twist` (yaw) from a hit
 * off the centre line. `strength` scales it (damage-based).
 */
export function hitShove(hx: number, hz: number, bx: number, bz: number, facing: number, strength: number,
  out: { pitch: number; roll: number; twist: number }): { pitch: number; roll: number; twist: number } {
  let dx = bx - hx, dz = bz - hz;
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) { dx = -Math.sin(facing); dz = -Math.cos(facing); } else { dx /= l; dz /= l; }
  // Into the rig's frame: forward = (sin f, cos f), left = (cos f, -sin f).
  const s = Math.sin(facing), c = Math.cos(facing);
  const fwd = dx * s + dz * c;
  const left = dx * c - dz * s;
  out.pitch = fwd * strength;
  out.roll = left * strength;
  out.twist = -left * strength * 0.6;
  return out;
}

/** Shove strength (rad/s) for a hit of `damage` on a body with `maxHp`: bigger hits and frailer bodies rock more. */
export function shoveStrength(damage: number, maxHp: number, crit: boolean): number {
  const frac = Math.max(0, damage) / Math.max(1, maxHp);
  return Math.min(9, 2.2 + 10 * Math.sqrt(frac)) * (crit ? 1.4 : 1);
}

/** A hit's white flash on the body (s); a big hit's (bigHit) is longer. */
export const HIT_FLASH_S = 0.1;
export const BIG_HIT_FLASH_S = 0.16;
/** A hit taking this share of the enemy's full health (or any weak-point hit) is a big one: it staggers back. */
export const BIG_HIT_FRAC = 0.25;
export function bigHit(damage: number, maxHp: number, crit: boolean): boolean {
  return crit || Math.max(0, damage) >= BIG_HIT_FRAC * Math.max(1, maxHp);
}

// ---------------------------------------------------------------- deaths

export type DeathStyle = 'collapse' | 'crash' | 'blast' | 'dissolve' | 'headpop' | 'boss';

/** Seconds each death plays before the rig is gone (bursting or dissolved). */
export const DEATH_STYLE_S: Record<DeathStyle, number> = { collapse: 0.55, crash: 0.5, blast: 0.04, dissolve: 0.6, headpop: 0.35, boss: 2.4 };

/** What killed it, as the renderer saw it. */
export interface KillCause {
  crit: boolean;
  /** An explosion went off within its radius of the body this frame. */
  blast: boolean;
  /** Energy damage (shock, burn, freeze, a beam) made the kill. */
  energy: boolean;
}

/**
 * The death a kill gets: the boss its own; a crit pops the head; a blast tears it
 * apart along the blast; energy dissolves it; otherwise legged bodies fold and
 * collapse and hovering ones crash. `roll` (0..1, a random number) varies plain
 * kills: a few of them burst outright.
 */
export function deathStyle(boss: boolean, legged: boolean, cause: KillCause, roll: number): DeathStyle {
  if (boss) return 'boss';
  if (cause.blast) return 'blast';
  if (cause.crit) return 'headpop';
  if (cause.energy) return 'dissolve';
  if (roll < 0.2) return 'blast';
  return legged ? 'collapse' : 'crash';
}

// ---------------------------------------------------------------- state poses

/** Offsets a state adds to a rig's pose this frame. All 0 = no change. */
export interface StatePose {
  /** Lean (rad): + forward, + left; yaw spin (rad). */
  pitch: number; roll: number; yaw: number;
  /** Body offset, m (y up), and a sideways shimmy. */
  y: number; x: number;
  /** Vertical squash (−0.3..0.3). */
  squash: number;
  /** Limbs: extra hip swing (rad, a flail or a dance step), and how far the head drops (rad). */
  limbs: number; head: number;
  /** Fast jitter amplitude (m), and how much the gait is frozen (1 = no animation). */
  shake: number; stop: number;
}

export function zeroPose(out: StatePose): StatePose {
  out.pitch = 0; out.roll = 0; out.yaw = 0; out.y = 0; out.x = 0; out.squash = 0; out.limbs = 0; out.head = 0; out.shake = 0; out.stop = 0;
  return out;
}

/**
 * A state: which status key turns it on (Target.status[key] > 0), its body tint
 * (hex, or null), and its pose at time `t` (s) with weight `w` (0..1, eased in and
 * out by the renderer, so entering and leaving never pops).
 */
export interface EnemyStateDef {
  status: string;
  tint: number | null;
  /** Higher wins the tint when several states are on. */
  priority: number;
  pose: (t: number, w: number, out: StatePose) => void;
}

const S = Math.sin;

/**
 * The built-in states, keyed by name. The sim sets the status; the renderer
 * eases each state's weight and sums the poses. Another system adds its own with
 * registerEnemyState(name, def): one line.
 */
export const ENEMY_STATES = new Map<string, EnemyStateDef>([
  ['frozen', { status: 'freeze', tint: 0x9fdcff, priority: 9, pose: (_t, w, o) => { o.stop += w; o.squash -= 0.03 * w; } }],
  ['shocked', { status: 'shock', tint: 0xc9a7ff, priority: 7, pose: (t, w, o) => { o.shake += 0.035 * w; o.roll += 0.12 * w * S(t * 47); o.pitch += 0.08 * w * S(t * 39); o.head += 0.2 * w * S(t * 31); } }],
  ['stunned', { status: 'stun', tint: null, priority: 2, pose: (t, w, o) => { o.roll += 0.22 * w * S(t * 5); o.pitch += 0.1 * w * S(t * 3.3); o.head += 0.3 * w; } }],
  ['charmed', { status: 'charm', tint: 0xff70d0, priority: 6, pose: (t, w, o) => { o.roll += 0.1 * w * S(t * 2.2); o.y += 0.04 * w * Math.abs(S(t * 4.4)); o.head -= 0.15 * w; } }],
  ['burning', { status: 'burn', tint: 0xff6a20, priority: 5, pose: (t, w, o) => { o.shake += 0.01 * w; o.pitch += 0.05 * w * S(t * 13); } }],
  ['floating', { status: 'float', tint: 0xc0a8ff, priority: 3, pose: (t, w, o) => { o.limbs += 0.5 * w * S(t * 6); o.pitch += 0.25 * w * S(t * 1.7); o.roll += 0.3 * w * S(t * 1.3); } }],
  ['shrunk', { status: 'shrink', tint: 0x70ff9a, priority: 1, pose: (t, w, o) => { o.shake += 0.006 * w * S(t * 30); } }],
  ['grown', { status: 'big', tint: null, priority: 1, pose: (_t, w, o) => { o.squash += 0.04 * w; o.pitch -= 0.05 * w; } }],
  ['marked', { status: 'mark', tint: null, priority: 0, pose: () => {} }],
  ['slowed', { status: 'slow', tint: 0x8ab8ff, priority: 0, pose: () => {} }],
  // The new states (another engineer's statuses: dance, critter, fear, float lifted high by launchEnemy).
  ['dance', { status: 'dance', tint: null, priority: 4, pose: (t, w, o) => {
    const beat = t * 2 * Math.PI * 2.1; // ~126 bpm
    o.y += 0.12 * w * Math.abs(S(beat));
    o.roll += 0.3 * w * S(beat * 0.5);
    o.x += 0.08 * w * S(beat * 0.5);
    o.limbs += 0.7 * w * S(beat);
    o.head += 0.25 * w * S(beat + 1);
    o.squash += 0.08 * w * S(beat * 2);
  } }],
  ['polymorph', { status: 'critter', tint: null, priority: 8, pose: (t, w, o) => { o.y += 0.06 * w * Math.abs(S(t * 9)); } }],
  ['fear', { status: 'fear', tint: 0x9a8ab8, priority: 3, pose: (t, w, o) => {
    o.pitch -= 0.28 * w; // recoiling back from the player while it flees
    o.y -= 0.08 * w; // hunched
    o.head += 0.45 * w; // head down
    o.shake += 0.012 * w * (0.6 + 0.4 * S(t * 3));
    o.squash -= 0.06 * w;
  } }],
  ['launched', { status: 'launch', tint: null, priority: 4, pose: (t, w, o) => {
    o.limbs += 1.0 * w * S(t * 14); // flailing
    o.pitch += w * (0.6 * S(t * 2.3)); o.roll += w * 0.5 * S(t * 3.1);
    o.head += 0.4 * w * S(t * 9);
  } }],
]);

/** Adds or replaces a state (pose and tint) keyed by name, turned on by Target.status[def.status] > 0. */
export function registerEnemyState(name: string, def: EnemyStateDef): void {
  ENEMY_STATES.set(name, def);
}

/** How fast state weights ease in and out (per second, exponential). */
export const STATE_EASE = 10;

/** One state's weight after `dt` toward on (1) or off (0). */
export function easeWeight(w: number, on: boolean, dt: number): number {
  const k = 1 - Math.exp(-STATE_EASE * Math.max(0, dt));
  return w + ((on ? 1 : 0) - w) * k;
}

/** A target counts as launched (not just floating) when lifted this high, m. */
export const LAUNCH_LIFT_M = 1.2;
