// First-person player movement: momentum-first arena movement (fast ground
// acceleration and friction, crouch-slide, slide-hop and bunny-hop, air control
// and air strafing, a low quick jump with coyote time, buffering and a variable
// height, a dash with a moment of invulnerability) and collision with the
// arena's solids and bounds. Holding jump climbs: low steps (stairs, crates) are
// run up without losing speed and a ledge just missed in the air is climbed, with
// the eye easing up after either. Pure: no three.js, no DOM, no clock. The game calls
// stepPlayer once per fixed sim step, before sim.step.
//
// `pos` is the player's feet; the player's body is a box `radius` wide on each side
// and `height` tall. Yaw 0 looks along -z (three.js camera default); positive yaw
// turns left. Pitch is positive looking up.
//
// The shared PlayerState (sim/types.ts) has no room for movement timers, so they
// live in a PlayerMotion beside it (`motionOf(p)`). PlayerMotion also carries the
// values the renderer and the sound read (speed01, fovKick, dashT, landImpulse,
// strafeTilt, bob, eyeOffset, crouch) and the step's movement events (footsteps,
// jumps, landings, dashes, slides), cleared at the start of every step.
//
// Arena size is never assumed: every limit comes from the `bounds` passed in.

import { neutralMods, type AABB, type PlayerMods, type PlayerState } from '../sim/types';

export interface MoveInput {
  fwd: number; right: number;
  /** Jump key held. A press is its rising edge; holding it does not hop again. */
  jump: boolean;
  /** Dash edge (one step). */
  dash: boolean;
  yaw: number; pitch: number;
  /** Crouch key held: crouch-walk when slow, slide when fast. */
  crouch?: boolean;
}

export const PLAYER = {
  /** Top run speed on the ground from input alone, m/s. */
  speed: 8.5,
  /** Crouch-walk speed, m/s. */
  crouchSpeed: 4,
  /** Ground acceleration toward the wanted velocity, m/s² (0 → 8.5 m/s in about 0.07 s). */
  groundAccel: 120,
  /** Ground braking with no input, m/s² (8.5 m/s → 0 in about 0.09 s). */
  groundFriction: 95,
  /** Speed above `speed` on the ground (after a slide or a dash) bleeds off at this, m/s². */
  overspeedDecay: 30,
  /** Hard cap on horizontal speed from momentum (slides, hops, dash), m/s. */
  maxSpeed: 16,

  /** Upward speed of a jump, m/s (apex 7.4² / (2 × 26) ≈ 1.05 m, about 0.57 s in the air). */
  jumpSpeed: 7.4,
  /** m/s². */
  gravity: 26,
  /** Releasing jump while rising multiplies the upward speed by this (once): short hops. */
  jumpCut: 0.45,
  /** Seconds after walking off an edge that a jump still works. */
  coyoteS: 0.1,
  /** Seconds a jump pressed before landing is remembered. */
  jumpBufferS: 0.12,

  /** In the air, acceleration toward the wanted velocity, m/s² (generous air control). */
  airAccel: 45,
  /** Turning the velocity toward the input in the air keeps its speed; strafing gains this much, m/s². */
  airStrafeGain: 3,
  /** Air drag with no input, per second (exponential; momentum mostly carries). */
  airDrag: 0.15,

  /** A slide starts from at least this ground speed, m/s. */
  slideMinSpeed: 5.5,
  /** Speed added when a slide starts (not within slideBoostCooldownS of the last boost), m/s. */
  slideBoost: 2.5,
  /** A slide's boost never takes the speed past this, m/s. */
  slideBoostCap: 14,
  slideBoostCooldownS: 0.6,
  /** Slide friction, m/s²: momentum carries. */
  slideFriction: 3,
  /** After this long a slide gets ground friction back (it is just a crouch run then). */
  slideMaxS: 1.1,
  /** Turning while sliding, rad/s at most. */
  slideSteer: 2.5,

  dashSpeed: 20,
  dashS: 0.14,
  /** Seconds from the start of one dash until the next may start. */
  dashCooldownS: 1,
  /** Invulnerable this long from the start of a dash (main.ts writes it into the sim). */
  dashGraceS: 0.12,
  /** Horizontal speed kept when a dash ends: at least this multiple of `speed`. */
  dashCarry: 1.2,

  /**
   * With jump held, running into a solid whose top is at most this far above the feet
   * steps up onto it (stairs, crates, a dais: STEP_H 0.7 in rooms.ts) without stopping, m.
   */
  stepUpM: 0.75,
  /** In the air with jump held, a ledge at most this far above the feet is climbed onto (a jump that just misses), m. */
  ledgeAssistM: 0.45,
  /** The eye catches up with a step up at this rate, per second (exponential). */
  stepSmoothRate: 16,

  radius: 0.4,
  eyeHeight: 1.6,
  /** Body height for collisions (eye plus a little head). */
  height: 1.8,
  pips: 5,

  /** Metres of ground travel per footstep. */
  strideM: 2.1,
  /** Head bob depth at full speed, m. */
  bobM: 0.05,
  /** Eye drop while crouching or sliding, m. */
  crouchDropM: 0.55,
  /** Camera roll at full strafe, radians (positive = roll right). */
  strafeTiltRad: 0.035,
  /** Extra field of view at maxSpeed, degrees. */
  fovKickDeg: 10,
  /** How deep a landing dips the eye at most, m. */
  landDipM: 0.16,

  /** Gliding (PlayerMods.glide, jump held while falling): fall speed at most, m/s. */
  glideFallSpeed: 2.5,
  /** Jetpack (PlayerMods.jetpack): seconds of thrust in a full tank; it refills on the ground at this many per second. */
  jetFuelS: 1.5,
  jetRefillPerS: 1,
  /** Jetpack climb speed at most, m/s. */
  jetMaxRise: 6,
} as const;

const NEUTRAL: PlayerMods = neutralMods();

export type MoveEvent =
  | { t: 'step'; speed01: number }
  | { t: 'jump'; speed: number; /** An air jump (double jump). */ air?: true }
  | { t: 'land'; impact: number }
  | { t: 'dash' }
  | { t: 'slide'; speed: number }
  | { t: 'slideEnd' }
  /** The crouch key went down (the gun's onCrouch). */
  | { t: 'crouch' };

/** Movement state kept beside a PlayerState, plus what the renderer and sound read. */
export interface PlayerMotion {
  // ---- timers and flags (movement)
  coyote: number;
  jumpBuffer: number;
  jumpHeld: boolean;
  /** Rising from a player jump that has not been cut yet. */
  jumpRising: boolean;
  dashLeft: number;
  dashCooldown: number;
  dashDx: number;
  dashDz: number;
  /** Horizontal speed when the dash started (kept at its end if above the carry). */
  dashEntry: number;
  /** Seconds of dash invulnerability left. */
  dashGraceS: number;
  sliding: boolean;
  slideS: number;
  /** The crouch key is held (its press is a 'crouch' event). */
  crouchHeld: boolean;
  slideBoostCooldown: number;
  bobPhase: number;
  /** Air jumps used since the ground (PlayerMods.airJumps). */
  airJumpsUsed: number;
  /** Jetpack fuel, seconds (PlayerMods.jetpack). */
  jetFuel: number;
  /** The PlayerMods.dashResets count last seen: a change ends the dash cooldown. */
  dashResetsSeen: number;
  /** Dashes stored now (BodyMods.dashCharges at most); dashCooldown recharges the next one. */
  dashCharges: number;
  /** True while the jetpack thrusts or the player glides (renderer and sound). */
  flying: boolean;

  // ---- read by the renderer (all smooth, updated each step)
  /** Horizontal speed / PLAYER.speed, clamped to 0..1. */
  speed01: number;
  /** Horizontal speed, m/s. */
  hSpeed: number;
  /** Extra FOV in degrees from speed above a run and from dashing (0..fovKickDeg). */
  fovKick: number;
  /** Dash progress 0..1 while dashing, 0 otherwise. */
  dashT: number;
  /** Dash readiness 0..1 (1 = ready). */
  dashReady01: number;
  /** 0..1, set by a landing (harder = bigger) and decaying. */
  landImpulse: number;
  /** Camera roll, radians, toward the strafe direction. */
  strafeTilt: number;
  /** Vertical head bob, m (≤ 0). */
  bob: number;
  /** Sideways head bob, m. */
  bobSide: number;
  /** 0..1 crouch amount (eased). */
  crouch: number;
  /** Eye lag behind a step up, m (≤ 0, easing back to 0). */
  stepSmooth: number;
  /** Total eye height offset (bob, landing dip, crouch, step lag), m; add to eyeHeight. */
  eyeOffset: number;

  /** What happened this step (sounds). Cleared at the start of each step. */
  events: MoveEvent[];
}

const motions = new WeakMap<PlayerState, PlayerMotion>();

/**
 * The run's share of the body (progress/mods.ts RunMods: chips and perks), kept for the
 * whole run beside the player (a new room's resetMotion keeps it). Neutral = today's body.
 */
export interface BodyMods {
  speedMul: number; jumpMul: number;
  /** Extra air jumps on top of the gun's (PlayerMods.airJumps). */
  airJumps: number;
  /** Dashes stored; each recharges on the (scaled) cooldown, one at a time. */
  dashCharges: number;
  dashCooldownMul: number;
  /** Scales the dash's invulnerable window (PLAYER.dashGraceS). */
  dashGraceMul: number;
}
export const NEUTRAL_BODY: Readonly<BodyMods> = Object.freeze({ speedMul: 1, jumpMul: 1, airJumps: 0, dashCharges: 1, dashCooldownMul: 1, dashGraceMul: 1 });
const bodies = new WeakMap<PlayerState, BodyMods>();

/** Sets the run's body mods on `p` (a fresh run, a perk, a chip); stored dashes are topped up to a new higher count. */
export function setBody(p: PlayerState, b: BodyMods): void {
  const before = bodies.get(p) ?? NEUTRAL_BODY;
  bodies.set(p, { ...b });
  const mo = motionOf(p);
  const max = Math.max(1, Math.round(b.dashCharges));
  if (max > Math.max(1, Math.round(before.dashCharges))) mo.dashCharges = Math.min(max, mo.dashCharges + max - Math.max(1, Math.round(before.dashCharges)));
  mo.dashCharges = Math.min(mo.dashCharges, max);
}

/** The body mods on `p` (neutral until setBody). */
export function bodyOfPlayer(p: PlayerState): Readonly<BodyMods> {
  return bodies.get(p) ?? NEUTRAL_BODY;
}

/** Gives back `n` stored dashes (a perk hook), up to the body's count. */
export function refillDash(p: PlayerState, n: number): void {
  const mo = motionOf(p);
  const max = Math.max(1, Math.round(bodyOfPlayer(p).dashCharges));
  mo.dashCharges = Math.min(max, mo.dashCharges + Math.max(1, Math.round(n)));
  if (mo.dashCharges >= max) mo.dashCooldown = 0;
}

function newMotion(): PlayerMotion {
  return {
    coyote: 0, jumpBuffer: 0, jumpHeld: false, jumpRising: false,
    dashLeft: 0, dashCooldown: 0, dashDx: 0, dashDz: 0, dashEntry: 0, dashGraceS: 0,
    sliding: false, slideS: 0, crouchHeld: false, slideBoostCooldown: 0, bobPhase: 0,
    airJumpsUsed: 0, jetFuel: PLAYER.jetFuelS, dashResetsSeen: 0, dashCharges: 1, flying: false,
    speed01: 0, hSpeed: 0, fovKick: 0, dashT: 0, dashReady01: 1, landImpulse: 0, strafeTilt: 0,
    bob: 0, bobSide: 0, crouch: 0, stepSmooth: 0, eyeOffset: 0, events: [],
  };
}

/** The movement state of `p` (created on first use). */
export function motionOf(p: PlayerState): PlayerMotion {
  let m = motions.get(p);
  if (!m) {
    m = newMotion();
    motions.set(p, m);
  }
  return m;
}

/** Forgets timers and momentum (a new room); every stored dash is ready. */
export function resetMotion(p: PlayerState): void {
  const m = newMotion();
  m.dashCharges = Math.max(1, Math.round(bodyOfPlayer(p).dashCharges));
  motions.set(p, m);
}

/**
 * Copies the player into the sim's player before a sim step: position, velocity,
 * aim, airborne, and the dash's invulnerability (as a floor under `invulnS`). The
 * step's movement edges (dash, jump, landing, slide) and speed go to `sp.motion`
 * for the gun's movement triggers, and the sim's PlayerMods (speed boosts, jumps,
 * gravity, jetpack: src/sim/buffs.ts) come back to `me.mods` for the next stepPlayer.
 * The game and the headless bot both call this, so both get the same mods.
 */
export function syncToSim(me: PlayerState, sp: PlayerState): void {
  sp.pos[0] = me.pos[0]; sp.pos[1] = me.pos[1]; sp.pos[2] = me.pos[2];
  sp.vel[0] = me.vel[0]; sp.vel[1] = me.vel[1]; sp.vel[2] = me.vel[2];
  sp.aim[0] = me.aim[0]; sp.aim[1] = me.aim[1]; sp.aim[2] = me.aim[2];
  sp.airborne = me.airborne;
  const mo = motionOf(me);
  const grace = mo.dashGraceS;
  if (grace > sp.invulnS) sp.invulnS = grace;
  const f = sp.motion ?? (sp.motion = { dashed: false, jumped: false, landed: false, slid: false, sliding: false, speed: 0 });
  f.dashed = false; f.jumped = false; f.landed = false; f.slid = false; f.doubleJumped = false; f.crouched = false;
  for (const e of mo.events) {
    if (e.t === 'dash') f.dashed = true;
    else if (e.t === 'jump') { f.jumped = true; if (e.air) f.doubleJumped = true; }
    else if (e.t === 'land') f.landed = true;
    else if (e.t === 'slide') f.slid = true;
    else if (e.t === 'crouch') f.crouched = true;
  }
  f.sliding = mo.sliding;
  f.crouching = mo.crouchHeld && !me.airborne;
  f.speed = mo.hSpeed;
  if (sp.mods) me.mods = sp.mods;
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

/** Does the player's box overlap any solid, or poke out of the top of `bounds`? */
function blocked(p: PlayerState, solids: readonly AABB[], bounds: AABB): boolean {
  if (p.pos[1] + PLAYER.height > bounds.max[1]) return true;
  for (const s of solids) if (overlaps(p, s)) return true;
  return false;
}

/**
 * Moves along horizontal axis `a` (0 = x, 2 = z) by `d` and pushes the player out of
 * solids and bounds. Running into a solid (within 60° of head-on) whose top is at most
 * `stepUp` above the feet lifts the player onto it instead, if there is room there;
 * returns how far it lifted.
 */
function moveHorizontal(p: PlayerState, a: 0 | 2, d: number, solids: readonly AABB[], bounds: AABB, stepUp = 0): number {
  const r = PLAYER.radius;
  p.pos[a] += d;
  let lifted = 0;
  for (const s of solids) {
    if (!overlaps(p, s)) continue;
    const rise = s.max[1] - p.pos[1];
    // Only when heading into it (within 60° of straight on): grazing a crate's corner never pops you up.
    if (d !== 0 && rise > EPS && rise <= stepUp && Math.abs(p.vel[a]) >= 0.5 * Math.hypot(p.vel[0], p.vel[2])) {
      const y = p.pos[1];
      p.pos[1] = s.max[1];
      if (!blocked(p, solids, bounds)) {
        lifted += rise;
        if (p.vel[1] < 0) p.vel[1] = 0;
        continue;
      }
      p.pos[1] = y;
    }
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
  return lifted;
}

/** Moves vertically by `d`; returns true when the player ends standing on something. */
function moveVertical(p: PlayerState, d: number, solids: readonly AABB[], bounds: AABB): boolean {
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

/** Moves horizontal velocity (vx, vz) toward (tx, tz) by at most `maxDelta`; writes into p.vel. */
function approach(p: PlayerState, tx: number, tz: number, maxDelta: number): void {
  const dx = tx - p.vel[0];
  const dz = tz - p.vel[2];
  const d = Math.hypot(dx, dz);
  if (d <= maxDelta || d < EPS) { p.vel[0] = tx; p.vel[2] = tz; return; }
  p.vel[0] += (dx / d) * maxDelta;
  p.vel[2] += (dz / d) * maxDelta;
}

/** Scales horizontal velocity to speed `s` (keeps its direction). */
function setHSpeed(p: PlayerState, s: number): void {
  const h = Math.hypot(p.vel[0], p.vel[2]);
  if (h < EPS) return;
  p.vel[0] *= s / h;
  p.vel[2] *= s / h;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Exponential ease of `cur` toward `target` at `rate` per second. */
const ease = (cur: number, target: number, rate: number, dt: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

/**
 * Advances the player by `dt` seconds: aim, ground and air movement, jump, slide,
 * dash, gravity, collisions, and the presentation values in motionOf(p). Mutates `p`.
 */
export function stepPlayer(p: PlayerState, m: MoveInput, solids: readonly AABB[], bounds: AABB, dt: number): void {
  const mo = motionOf(p);
  const ev = mo.events;
  ev.length = 0;
  const P = PLAYER;
  // The gun's and the pickups' movement mods (src/sim/buffs.ts), read from the sim through syncToSim.
  const M = p.mods ?? NEUTRAL;
  // The run's body (chips and perks), on top of the gun's and the pickups' mods.
  const B = bodyOfPlayer(p);
  const speedMul = M.speedMul * B.speedMul;
  const runSpeed = P.speed * speedMul;
  const maxSpeed = P.maxSpeed * speedMul;
  const jumpSpeed = P.jumpSpeed * M.jumpMul * B.jumpMul;
  const maxCharges = Math.max(1, Math.round(B.dashCharges));
  const dashCooldownS = P.dashCooldownS * B.dashCooldownMul;
  const gravity = P.gravity * M.gravityMul;
  if (M.dashResets !== mo.dashResetsSeen) { mo.dashResetsSeen = M.dashResets; mo.dashCooldown = 0; mo.dashCharges = maxCharges; }
  // Stored dashes recharge one at a time on the cooldown.
  if (mo.dashCharges < maxCharges) {
    mo.dashCooldown = Math.max(0, mo.dashCooldown - dt);
    if (mo.dashCooldown <= 0) {
      mo.dashCharges++;
      if (mo.dashCharges < maxCharges) mo.dashCooldown = dashCooldownS;
    }
  } else {
    mo.dashCooldown = 0;
  }
  mo.dashGraceS = Math.max(0, mo.dashGraceS - dt);
  mo.slideBoostCooldown = Math.max(0, mo.slideBoostCooldown - dt);
  mo.jumpBuffer = Math.max(0, mo.jumpBuffer - dt);
  mo.coyote = Math.max(0, mo.coyote - dt);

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
  const crouch = !!m.crouch;
  if (crouch && !mo.crouchHeld) ev.push({ t: 'crouch' });
  mo.crouchHeld = crouch;

  // Upward speed while marked grounded comes from an effect (recoil jump): treat it as air.
  const wasAirborne = p.airborne;
  let grounded = !p.airborne && p.vel[1] <= 0;
  if (grounded) {
    mo.coyote = P.coyoteS;
    mo.airJumpsUsed = 0;
    mo.jetFuel = Math.min(P.jetFuelS, mo.jetFuel + P.jetRefillPerS * dt);
  }

  // ---- jump: press edge buffered; coyote time after leaving an edge
  const pressed = m.jump && !mo.jumpHeld;
  mo.jumpHeld = m.jump;
  if (pressed) mo.jumpBuffer = P.jumpBufferS;
  let jumped = false;
  // An air jump (double jump): a fresh press in the air, past coyote time, with jumps left.
  const airJump = pressed && !grounded && mo.coyote <= 0 && mo.airJumpsUsed < M.airJumps + B.airJumps;
  if ((mo.jumpBuffer > 0 && (grounded || mo.coyote > 0) && p.vel[1] <= jumpSpeed) || airJump) {
    if (airJump) mo.airJumpsUsed++;
    p.vel[1] = jumpSpeed;
    mo.jumpBuffer = 0;
    mo.coyote = 0;
    mo.jumpRising = true;
    jumped = true;
    grounded = false;
    // Hop momentum: horizontal speed is kept (no ground friction this step), up to the cap.
    const h = Math.hypot(p.vel[0], p.vel[2]);
    if (h > maxSpeed) setHSpeed(p, maxSpeed);
    if (mo.sliding) { mo.sliding = false; ev.push({ t: 'slideEnd' }); }
    ev.push({ t: 'jump', speed: Math.min(h, maxSpeed), ...(airJump ? { air: true as const } : {}) });
  }
  // Variable height: letting go while rising cuts the jump once.
  if (mo.jumpRising && !m.jump && p.vel[1] > 0) {
    p.vel[1] *= P.jumpCut;
    mo.jumpRising = false;
  }
  if (p.vel[1] <= 0) mo.jumpRising = false;

  // ---- dash
  if (m.dash && mo.dashCharges > 0) {
    if (len > EPS) { mo.dashDx = wx / len; mo.dashDz = wz / len; }
    else { mo.dashDx = -sy; mo.dashDz = -cy; }
    mo.dashLeft = P.dashS;
    mo.dashEntry = Math.hypot(p.vel[0], p.vel[2]);
    if (mo.dashCharges >= maxCharges) mo.dashCooldown = dashCooldownS;
    mo.dashCharges--;
    mo.dashGraceS = P.dashGraceS * B.dashGraceMul;
    if (!grounded && p.vel[1] < 0) p.vel[1] = 0; // a moment of hang in the air
    ev.push({ t: 'dash' });
  }

  // ---- slide: crouching while fast on the ground (also on landing with crouch held)
  let hs = Math.hypot(p.vel[0], p.vel[2]);
  if (grounded && crouch && !mo.sliding && hs >= P.slideMinSpeed) {
    mo.sliding = true;
    mo.slideS = 0;
    if (mo.slideBoostCooldown <= 0) {
      const boosted = Math.max(hs, Math.min(hs + P.slideBoost, P.slideBoostCap));
      setHSpeed(p, boosted);
      hs = boosted;
      mo.slideBoostCooldown = P.slideBoostCooldownS;
    }
    ev.push({ t: 'slide', speed: hs });
  }
  if (mo.sliding && (!crouch || (!grounded && !jumped) || hs < P.crouchSpeed)) {
    mo.sliding = false;
    ev.push({ t: 'slideEnd' });
  }

  // ---- horizontal velocity
  const topSpeed = (crouch && !mo.sliding ? P.crouchSpeed : P.speed) * speedMul;
  const tx = wx * topSpeed;
  const tz = wz * topSpeed;
  if (grounded) {
    if (mo.sliding) {
      mo.slideS += dt;
      // Momentum carries: low friction, and the input steers the slide a little.
      const fr = mo.slideS < P.slideMaxS ? P.slideFriction : P.groundFriction * 0.5;
      const ns = Math.max(0, hs - fr * dt);
      if (len > EPS && hs > EPS) {
        const cur = Math.atan2(p.vel[2], p.vel[0]);
        const want = Math.atan2(wz, wx);
        let d = want - cur;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        // Only steer toward inputs within 100° of the slide (no reversing a slide by steering).
        if (Math.abs(d) < 1.75) {
          const turn = Math.max(-P.slideSteer * dt, Math.min(P.slideSteer * dt, d));
          const a = cur + turn;
          p.vel[0] = Math.cos(a) * hs;
          p.vel[2] = Math.sin(a) * hs;
        }
      }
      setHSpeed(p, ns);
    } else if (hs > topSpeed + EPS && len > EPS && (p.vel[0] * wx + p.vel[2] * wz) > 0) {
      // Above a run (after a slide or a dash) with input along: steer fast, bleed the excess gently.
      const keep = Math.max(topSpeed, hs - P.overspeedDecay * dt);
      approach(p, (wx / len) * keep, (wz / len) * keep, P.groundAccel * dt);
      setHSpeed(p, Math.min(keep, Math.hypot(p.vel[0], p.vel[2]) || keep));
    } else {
      approach(p, tx, tz, (len > EPS ? P.groundAccel : P.groundFriction) * dt);
    }
  } else if (len > EPS) {
    // Air: generous control toward the input; turning keeps speed; strafing gains a little.
    const before = hs;
    // How sideways the input is to the motion (1 = pure strafe), before steering.
    const side = before > EPS ? Math.abs(wx * p.vel[2] - wz * p.vel[0]) / (len * before) : 0;
    const along = before > EPS ? (p.vel[0] * wx + p.vel[2] * wz) / (len * before) : 1;
    approach(p, tx, tz, P.airAccel * dt);
    if (before > topSpeed && along > -0.2) {
      // Faster than a run and not braking: turning keeps the speed, strafing adds a little.
      const after = Math.hypot(p.vel[0], p.vel[2]);
      setHSpeed(p, Math.min(maxSpeed, Math.max(before, after) + P.airStrafeGain * side * dt));
    }
  } else {
    const k = Math.exp(-P.airDrag * dt);
    p.vel[0] *= k;
    p.vel[2] *= k;
  }

  // ---- dash overrides horizontal velocity while it runs
  let dashEnded = false;
  if (mo.dashLeft > EPS) {
    // The last step of a dash is partly dash, so the dash covers exactly dashSpeed × dashS.
    const f = Math.min(1, mo.dashLeft / dt);
    p.vel[0] = mo.dashDx * P.dashSpeed * M.dashMul * f + p.vel[0] * (1 - f);
    p.vel[2] = mo.dashDz * P.dashSpeed * M.dashMul * f + p.vel[2] * (1 - f);
    mo.dashLeft = Math.max(0, mo.dashLeft - dt);
    dashEnded = mo.dashLeft <= EPS;
  } else {
    hs = Math.hypot(p.vel[0], p.vel[2]);
    if (hs > maxSpeed) setHSpeed(p, maxSpeed);
  }

  // ---- jetpack and glide (jump held in the air, not on a jump's own rise)
  mo.flying = false;
  let gliding = false;
  if (!grounded && m.jump && !jumped) {
    if (M.jetpack > 0 && mo.jetFuel > 0 && !mo.jumpRising) {
      mo.jetFuel = Math.max(0, mo.jetFuel - dt);
      p.vel[1] = Math.min(P.jetMaxRise, p.vel[1] + (M.jetpack + gravity) * dt);
      mo.flying = true;
    } else if (M.glide && p.vel[1] <= 0) {
      gliding = true;
      mo.flying = true;
    }
  }

  // ---- move and collide: on the ground a low step is walked up; in the air a ledge just
  // missed is climbed (a rising jump keeps rising).
  const vyBefore = p.vel[1];
  // Climbing is asked for with the jump key: held while running at stairs, each step is
  // run up without a stop; held in the air, a ledge just missed is climbed. Without it a
  // crate or a step is bumped into, as before.
  const stepUp = !m.jump ? 0 : !wasAirborne ? P.stepUpM : P.ledgeAssistM;
  const lifted = moveHorizontal(p, 0, p.vel[0] * dt, solids, bounds, stepUp)
    + moveHorizontal(p, 2, p.vel[2] * dt, solids, bounds, stepUp);
  // The eye follows a step up smoothly instead of popping.
  if (lifted > 0) mo.stepSmooth = Math.max(-P.stepUpM, mo.stepSmooth - lifted);
  // Exact for constant gravity, so the jump apex does not depend on dt.
  const dy = gliding ? Math.max(-P.glideFallSpeed * dt, p.vel[1] * dt - 0.5 * gravity * dt * dt) : p.vel[1] * dt - 0.5 * gravity * dt * dt;
  p.vel[1] -= gravity * dt;
  if (gliding && p.vel[1] < -P.glideFallSpeed) p.vel[1] = -P.glideFallSpeed;
  p.airborne = !moveVertical(p, dy, solids, bounds);
  if (dashEnded) {
    // The dash ends in a run at dashCarry × speed (more if the input was faster): momentum.
    const exit = Math.max(runSpeed * P.dashCarry, Math.min(maxSpeed, mo.dashEntry));
    if (p.vel[0] !== 0 || mo.dashDx === 0) p.vel[0] = mo.dashDx * exit;
    if (p.vel[2] !== 0 || mo.dashDz === 0) p.vel[2] = mo.dashDz * exit;
  }

  if (wasAirborne && !p.airborne) {
    const impact = Math.max(0, -(vyBefore - gravity * dt));
    mo.landImpulse = Math.max(mo.landImpulse, clamp01(impact / 14));
    ev.push({ t: 'land', impact });
  }

  // ---- presentation
  hs = Math.hypot(p.vel[0], p.vel[2]);
  mo.hSpeed = hs;
  mo.speed01 = clamp01(hs / P.speed);
  const over = clamp01((hs - P.speed) / (P.maxSpeed - P.speed));
  mo.dashT = mo.dashLeft > EPS ? 1 - mo.dashLeft / P.dashS : 0;
  mo.dashReady01 = mo.dashCharges >= maxCharges ? 1 : (mo.dashCharges + 1 - mo.dashCooldown / dashCooldownS) / maxCharges;
  mo.fovKick = ease(mo.fovKick, P.fovKickDeg * Math.max(over, mo.dashT > 0 ? 0.7 : 0, mo.speed01 * 0.25), 8, dt);
  mo.landImpulse *= Math.exp(-7 * dt);
  mo.strafeTilt = ease(mo.strafeTilt, P.strafeTiltRad * Math.max(-1, Math.min(1, m.right)) * (0.4 + 0.6 * mo.speed01), 10, dt);
  mo.crouch = ease(mo.crouch, crouch ? 1 : 0, 14, dt);
  const onFeet = !p.airborne && !mo.sliding;
  if (onFeet && hs > 0.5) {
    const before = Math.floor(mo.bobPhase / Math.PI);
    mo.bobPhase += (hs * dt / P.strideM) * Math.PI;
    if (Math.floor(mo.bobPhase / Math.PI) !== before) ev.push({ t: 'step', speed01: mo.speed01 });
  }
  const bobAmp = onFeet ? P.bobM * mo.speed01 : 0;
  mo.bob = ease(mo.bob, -bobAmp * Math.abs(Math.sin(mo.bobPhase)), 20, dt);
  mo.bobSide = ease(mo.bobSide, bobAmp * 0.6 * Math.cos(mo.bobPhase), 20, dt);
  mo.stepSmooth *= Math.exp(-P.stepSmoothRate * dt);
  if (mo.stepSmooth > -1e-4) mo.stepSmooth = 0;
  mo.eyeOffset = mo.bob - mo.landImpulse * P.landDipM - mo.crouch * P.crouchDropM + mo.stepSmooth;
}
