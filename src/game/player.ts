// First-person player movement: walking, jumping, dashing, and collision with the
// arena's solids and bounds. Pure: no three.js, no DOM, no clock. The game calls
// stepPlayer once per fixed sim step, before sim.step.
//
// `pos` is the player's feet; the player's body is a box `radius` wide on each side
// and `height` tall. Yaw 0 looks along -z (three.js camera default); positive yaw
// turns left. Pitch is positive looking up.

import type { AABB, PlayerState } from '../sim/types';

export interface MoveInput { fwd: number; right: number; jump: boolean; dash: boolean; yaw: number; pitch: number }

export const PLAYER = {
  /** Walk speed, m/s. */
  speed: 7,
  /** Upward speed of a jump, m/s (apex 5.5² / (2 × 18) ≈ 0.84 m). */
  jumpSpeed: 5.5,
  /** m/s². */
  gravity: 18,
  dashSpeed: 14,
  dashS: 0.18,
  /** Seconds from the start of one dash until the next may start. */
  dashCooldownS: 1.2,
  radius: 0.4,
  eyeHeight: 1.6,
  /** Body height for collisions (eye plus a little head). */
  height: 1.8,
  pips: 5,
  /** Seconds of invulnerability after an enemy hit. */
  invulnS: 1,
  /**
   * In the air, horizontal velocity moves toward the input velocity at this rate per
   * second (exponential), so a recoil jump or a dash keeps its momentum for a moment.
   * On the ground it follows the input at once.
   */
  airControl: 6,
} as const;

/** Dash timers kept beside the shared PlayerState, which has no dash fields. */
interface DashState { left: number; cooldown: number; dx: number; dz: number }
const dashes = new WeakMap<PlayerState, DashState>();

function dashOf(p: PlayerState): DashState {
  let d = dashes.get(p);
  if (!d) {
    d = { left: 0, cooldown: 0, dx: 0, dz: 0 };
    dashes.set(p, d);
  }
  return d;
}

/** Seconds until a dash is possible again (0 when ready). For the HUD. */
export function dashCooldown(p: PlayerState): number {
  return dashes.get(p)?.cooldown ?? 0;
}

const EPS = 1e-9;

/** Does the player's box at its current position overlap solid `s` (touching does not count)? */
function overlaps(p: PlayerState, s: AABB): boolean {
  const [x, y, z] = p.pos;
  const r = PLAYER.radius;
  return x - r < s.max[0] - EPS && x + r > s.min[0] + EPS
    && y < s.max[1] - EPS && y + PLAYER.height > s.min[1] + EPS
    && z - r < s.max[2] - EPS && z + r > s.min[2] + EPS;
}

/** Moves along horizontal axis `a` (0 = x, 2 = z) by `d` and pushes the player out of solids and bounds. */
function moveHorizontal(p: PlayerState, a: 0 | 2, d: number, solids: AABB[], bounds: AABB): void {
  const r = PLAYER.radius;
  p.pos[a] += d;
  for (const s of solids) {
    if (!overlaps(p, s)) continue;
    const toMin = s.min[a] - r;
    const toMax = s.max[a] + r;
    // Back out against the motion; when not moving along this axis, take the nearer side.
    const useMin = d > 0 || (d === 0 && p.pos[a] - toMin < toMax - p.pos[a]);
    p.pos[a] = useMin ? toMin : toMax;
    p.vel[a] = 0;
  }
  const lo = bounds.min[a] + r;
  const hi = bounds.max[a] - r;
  if (p.pos[a] < lo) { p.pos[a] = lo; p.vel[a] = 0; }
  else if (p.pos[a] > hi) { p.pos[a] = hi; p.vel[a] = 0; }
}

/** Moves vertically by `d`; returns true when the player ends standing on something. */
function moveVertical(p: PlayerState, d: number, solids: AABB[], bounds: AABB): boolean {
  let grounded = false;
  p.pos[1] += d;
  for (const s of solids) {
    if (!overlaps(p, s)) continue;
    if (d <= 0) {
      p.pos[1] = s.max[1];
      grounded = true;
    } else {
      p.pos[1] = s.min[1] - PLAYER.height;
    }
    p.vel[1] = 0;
  }
  if (p.pos[1] <= bounds.min[1]) {
    p.pos[1] = bounds.min[1];
    if (p.vel[1] < 0) p.vel[1] = 0;
    grounded = true;
  } else if (p.pos[1] + PLAYER.height > bounds.max[1]) {
    p.pos[1] = bounds.max[1] - PLAYER.height;
    if (p.vel[1] > 0) p.vel[1] = 0;
  }
  return grounded;
}

/** Advances the player by `dt` seconds: aim, walk, jump, dash, gravity, collisions. Mutates `p`. */
export function stepPlayer(p: PlayerState, m: MoveInput, solids: AABB[], bounds: AABB, dt: number): void {
  const dash = dashOf(p);
  dash.cooldown = Math.max(0, dash.cooldown - dt);

  const sy = Math.sin(m.yaw);
  const cy = Math.cos(m.yaw);
  const cp = Math.cos(m.pitch);
  p.aim[0] = -sy * cp;
  p.aim[1] = Math.sin(m.pitch);
  p.aim[2] = -cy * cp;

  // Wanted horizontal direction: forward (-sin yaw, -cos yaw), right (cos yaw, -sin yaw).
  let wx = m.fwd * -sy + m.right * cy;
  let wz = m.fwd * -cy + m.right * -sy;
  const len = Math.hypot(wx, wz);
  if (len > 1) { wx /= len; wz /= len; }

  if (m.dash && dash.cooldown <= 0) {
    if (len > EPS) { dash.dx = wx / len; dash.dz = wz / len; }
    else { dash.dx = -sy; dash.dz = -cy; }
    dash.left = PLAYER.dashS;
    dash.cooldown = PLAYER.dashCooldownS;
  }

  const tx = wx * PLAYER.speed;
  const tz = wz * PLAYER.speed;
  // Upward speed while marked grounded comes from an effect (recoil jump): treat it as air.
  if (!p.airborne && p.vel[1] <= 0) {
    p.vel[0] = tx;
    p.vel[2] = tz;
  } else {
    const k = Math.min(1, PLAYER.airControl * dt);
    p.vel[0] += (tx - p.vel[0]) * k;
    p.vel[2] += (tz - p.vel[2]) * k;
  }
  if (dash.left > EPS) {
    // The last step of a dash is partly dash, so the dash covers exactly dashSpeed × dashS.
    const f = Math.min(1, dash.left / dt);
    p.vel[0] = dash.dx * PLAYER.dashSpeed * f + p.vel[0] * (1 - f);
    p.vel[2] = dash.dz * PLAYER.dashSpeed * f + p.vel[2] * (1 - f);
    dash.left = Math.max(0, dash.left - dt);
  }

  if (m.jump && !p.airborne) p.vel[1] = PLAYER.jumpSpeed;

  moveHorizontal(p, 0, p.vel[0] * dt, solids, bounds);
  moveHorizontal(p, 2, p.vel[2] * dt, solids, bounds);
  // Exact for constant gravity, so the jump apex does not depend on dt.
  const dy = p.vel[1] * dt - 0.5 * PLAYER.gravity * dt * dt;
  p.vel[1] -= PLAYER.gravity * dt;
  p.airborne = !moveVertical(p, dy, solids, bounds);
}
