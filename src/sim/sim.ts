// The deterministic, headless gun simulation. It owns the gun state, the live
// shots and the targets, and advances them in fixed steps of DT. It draws
// nothing and reads no clock or global randomness: the same seed, recipe and
// input sequence always produce the same state and events. The renderer only
// reads `player`, `targets`, `shots` and the events each `step` returns.
//
// Step order (see `step`):
//   1. gun: reload timer, manual reload, burst continuation, trigger / charge, firing
//   2. hooks: stepStatuses (Task 8, effects.ts), stepEnemies (Task 13, enemies.ts)
//   3. shots: gravity, flight steering (flight.ts), motion and contacts (solids, bounds, targets), lifetime
//   4. cleanup: compact the shot list, append shots spawned during step 3, advance time
//
// Hook points for later tasks are the methods marked HOOK below. The flight
// hooks (Task 7) delegate to flight.ts, the rule hooks (Task 8) to effects.ts.
//
// Live shots never exceed LIMITS.maxLive: every caller that adds shots calls
// `makeRoom(n)` first, which removes the oldest shots (no onExpire) and emits
// `cull`. A shot removed mid-step is flagged `dead` and dropped by the shot loop.

import { AKIMBO_RATE, CHARGE_AUTO_S, LIMITS, STARTER, normalize, type Recipe, type Trigger } from '../recipe/schema';
import { GROW_DAMAGE, active, maxPips, power } from './buffs';
import { stepCompanions } from './companions';
import { sweepSphereAABBInto, sweepSphereExit, sweepSphereSphere } from './collide';
import { MAX_PIPS, bossCap, dealDamage } from './effect-handlers';
import { afterStep, fireTrigger, stepStatuses, targetDamageTaken } from './effects';
import { ARMORED_TAKEN, PLAYER_INVULN_S, blockShot, critMultiplier, headHit, headZone, hitPlayer, shieldBlocks, shotNoise, staggerEnemy, staggerHit, stepEnemies, sweepPlayerShot } from './enemies';
import {
  BOOMERANG_HOME_LIFE, FLIGHT_AIRDROP, FLIGHT_BOOMERANG, FLIGHT_ORBITING, FLIGHT_PIERCING, FLIGHT_SLIDING, ORBIT_MAX, canHitTarget, flightHitTarget, flightHitWall, ignoresSolids, ignoresWalls, initFlight, joinRing, stepFlight,
} from './flight';
import { lungePlan, type Critter, type Patch } from './matter';
import { BAYONET_HALF_DEG, BAYONET_REACH_M, LUNGE_STEPS, MELEE_LUNGE_M, bayonetRecipe, bayonetTarget, cutArc, meleeArcDeg, meleeReach, stepLunge, type Lunge } from './melee';
import { GUARD_HITS, stepGuard } from './guard';
import { bossShapes, shapeAt } from './bosses';
import { makeRng, type Rng } from './rng';
import { layTrap, TRAP_LIFE_S } from './traps';
import { tuneOf } from './world';
import type { AABB, FireInput, Orb, PlayerState, Shot, ShotFate, SimEvent, Target, TriggerCtx, Vec3, Zone } from './types';

export const DT = 1 / 60;

export interface SimConfig { seed: number; bounds: AABB; solids: AABB[] }

/** Shots start this far above the player's feet... */
export const EYE_HEIGHT = 1.6;
/** ...and this far along the aim. */
export const MUZZLE_OFFSET = 0.5;
/** Seconds between the shots of one burst. */
export const BURST_GAP_S = 0.05;
/** Beam shots live at most this long. */
export const BEAM_LIFE_S = 0.15;
/** Upward speed added to `thrown` shots, m/s. */
export const THROW_UP_SPEED = 4;
/** `thrown` shots use at least this projectile gravity. */
export const THROWN_MIN_GRAVITY = 1;
/** Projectile gravity 1 accelerates a shot down at this many m/s². */
export const GRAVITY = 9.8;
/** extraLife brings the player back with this many pips, safe for REVIVE_INVULN_S. */
export const REVIVE_PIPS = 3;
export const REVIVE_INVULN_S = 2;
/** Akimbo (emitter.hands 2): each hand sits this far beside the eye line. */
export const AKIMBO_SIDE_M = 0.3;
/** aimAssist 1 bends shots toward heads within this many degrees of the aim, up to this range. */
export const AIM_ASSIST_DEG = 15;
export const AIM_ASSIST_RANGE_M = 60;
/** critBonus 1 adds this fraction to the crit multiplier's effect (× (1 + critBonus × share)). */
export const CRIT_BONUS_SHARE = 0.5;
/** Upper limit on contacts resolved per shot per step (bouncing/piercing keep a shot alive after a contact). */
const MAX_CONTACTS_PER_STEP = 4;
/** Rules of a shot ending on a wall run this far off its surface, so released shots start clear of it. */
const WALL_NUDGE = 1e-6;

/** The widest shot recipe `r`'s onExpire rules release (spawn children; a split's pieces are the same size), or 0. */
function expireChildRadius(r: Recipe): number {
  let most = 0;
  for (const rule of r.rules) {
    if (rule.trigger !== 'onExpire') continue;
    const e = rule.effect;
    // A spawn with no child fires a half-size copy: never wider.
    if (e.kind === 'spawn' && e.child) most = Math.max(most, e.child.projectile.size / 2);
  }
  return most;
}
/** What a phasing shot collides with among the solids. */
const NO_SOLIDS: readonly AABB[] = [];
/** Slack for comparisons of accumulated times. */
const EPS = 1e-9;

// Contact kinds found by findContact.
const CONTACT_NONE = 0;
const CONTACT_WALL = 1;
const CONTACT_TARGET = 2;
const CONTACT_PLAYER = 3;
type Contact = typeof CONTACT_NONE | typeof CONTACT_WALL | typeof CONTACT_TARGET | typeof CONTACT_PLAYER;

/** Seconds a shot of this recipe lives. */
export function shotLife(r: Recipe): number {
  // A laid trap waits for an enemy (traps.ts).
  if (r.emitter.trap) return Math.max(r.projectile.lifeS, TRAP_LIFE_S);
  if (r.emitter.kind === 'melee') return Math.min(r.projectile.lifeS, MELEE_REACH_M / Math.max(1, r.projectile.speed));
  return r.emitter.kind === 'beam' ? Math.min(r.projectile.lifeS, BEAM_LIFE_S) : r.projectile.lifeS;
}

/** How far a melee swing reaches (its cuts live this far), and the cone in front where it knocks enemy shots away. */
export const MELEE_REACH_M = 3.2;
export const MELEE_PARRY_DEG = 70;
/**
 * A swing also guards: for this long after each cut, an enemy hit from inside MELEE_PARRY_DEG of the aim (a strike,
 * an orb) is turned aside, and a lunge carries the player through hits untouched (a blade closes in to fight).
 */
export const SWING_GUARD_S = 0.5;

/** A bow (Recipe.cls 'bow') let go before full draw looses an arrow this strong at no draw (full at full draw). */
export const BOW_TAP_MUL = 0.25;
/** A single-shot gun firing this slowly or slower (pulls a second) carries a kill's overkill on (Shot.carry). */
export const SLOW_CARRY_RATE = 1.5;
/** The least draw, seconds, that looses a tap arrow. */
export const BOW_TAP_MIN_S = 0.3;

/** Downward acceleration of a shot of this recipe, m/s². */
export function shotGravity(r: Recipe): number {
  const g = r.projectile.gravity;
  const k = r.emitter.kind;
  return GRAVITY * (k === 'thrown' ? Math.max(THROWN_MIN_GRAVITY, g) : k === 'stream' ? Math.max(STREAM_MIN_GRAVITY, g) : g);
}
/** `stream` droplets fall at least this hard: they arc. */
export const STREAM_MIN_GRAVITY = 0.5;
/** A `wave` shot's radius grows to this by the end of its life (an arc 4 m wide). */
export const WAVE_RADIUS = 2;
/** A floor-sliding shot hits targets whose underside is at most this far above it. */
export const SLIDE_REACH_UP = 1.6;
/** A single-shot boomerang gun firing slower than this waits for its boomerang to come back (Sim.boomerangOut). */
export const BOOMERANG_HOLD_RATE = 5;

export class Sim {
  readonly cfg: SimConfig;
  /** The sim's only random source. Later tasks draw from it too, always in step order. */
  readonly rng: Rng;
  /** Seconds simulated so far. */
  time = 0;
  player: PlayerState = { pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: 5, airborne: false, shieldS: 0, invulnS: 0 };
  targets: Target[] = [];
  shots: Shot[] = [];
  /** Hostile orbs fired by enemies (Task 13, enemies.ts); not shots, not in the shot cap. */
  orbs: Orb[] = [];
  /** Id of the next orb; enemies.ts owns it. */
  nextOrbId = 1;
  /** The equipped gun, always normalized. */
  recipe: Recipe;
  /** Rounds left in the magazine; one round per trigger pull. */
  ammo = 0;
  /** Seconds of reload left; 0 when not reloading. */
  reloadLeft = 0;
  /** Charge emitter: seconds of holding still needed (chargeS when idle); 0 for other emitters. */
  chargeLeft = 0;
  /** Enemy speed factor: 0.3 while `slowTime` runs (slowTimeS > 0), else 1. Enemy movement (Task 13) reads it. */
  timeScale = 1;

  // Effect state (Task 8, effects.ts). Durations count down in real sim seconds.
  /** True when the fire button is down this step (held or pressed); whileHeld reads it. */
  triggerDown = false;
  /** `damageBoost`: player shots deal × damageBoostMult while damageBoostS > 0. */
  damageBoostS = 0;
  damageBoostMult = 1;
  /** `rateBoost`: the gun fires at rate × rateBoostMult while rateBoostS > 0. */
  rateBoostS = 0;
  rateBoostMult = 1;
  /** `heal`: seconds until heal may add a pip again. */
  healCooldownS = 0;
  /** Seconds until leech may heal again (effect-handlers.ts LEECH_COOLDOWN_S). */
  leechCooldownS = 0;
  /** `shield` (a rule's, not a pickup's): seconds until a broken block may be raised again. */
  shieldRearmS = 0;
  /** A held shield (Emitter.guard, guard.ts): raised this step, blocks left before it breaks, seconds toward the next point back. */
  guardUp = false;
  guardHits = GUARD_HITS;
  guardRegen = 0;
  /** Sim time of the last block that cost the shield a point (guard.ts GUARD_MERGE_S). */
  guardLastAt = -Infinity;
  /** `leech`: fraction of a pip earned so far (damage × power / 500). */
  leechCredit = 0;
  /** `slowTime`: seconds left at timeScale 0.3. */
  slowTimeS = 0;
  /** `zone` areas, oldest first (at most MAX_ZONES). */
  zones: Zone[] = [];
  /** Puddles, gas clouds and repel patches (matter.ts), oldest first, capped per kind. */
  patches: Patch[] = [];
  /** Creatures shots became (matter.ts critter), oldest first, at most MAX_CRITTERS. */
  critters: Critter[] = [];
  /** Time-based rule timers for the equipped recipe; effects.ts owns and resets them. */
  ruleTimers: { recipe: Recipe | null; onTimer: number[]; whileHeld: number; lowHealth: number; airborne: number; state: Partial<Record<Trigger, number>> } =
    { recipe: null, onTimer: [], whileHeld: 0, lowHealth: 0, airborne: 0, state: {} };
  /** Aiming down sights this step (FireInput.ads): a scoped gun (emitter.zoom) tightens its spread. */
  ads = false;
  /** Extra copies the next trigger pull fires (a run perk's echo; spent by that pull). */
  echoShots = 0;
  /** Akimbo (emitter.hands 2): which hand fires next (0 right, 1 left). */
  private hand = 0;

  /** Seconds until the gun may fire again; may go slightly negative to keep fractional rates exact. */
  private cooldown = 0;
  /** Shots of the current burst still to fire, and seconds until the next one. */
  private burstLeft = 0;
  private burstTimer = 0;
  /** True while the charge emitter is being held with the gun ready. */
  private charging = false;
  /** Self-damage owed; a pip is removed each time it reaches 1. */
  private selfDamageOwed = 0;
  private nextShotId = 1;
  private nextTargetId = 1;
  /** True during the shot phase; shots spawned then wait in `pending` until cleanup. */
  private movingShots = false;
  private pending: Shot[] = [];
  /** Shots not yet removed, in `shots` and `pending`. */
  private live = 0;
  /** Shot loop position (shot phase only): shots[0, moveW) are kept, shots[moveI, n) not yet stepped. */
  private moveI = 0;
  private moveW = 0;
  /** A shot already kept this step was removed; compact again at cleanup. */
  private removedWhileMoving = false;

  // Scratch vectors for the hot loop.
  private readonly muzzle: Vec3 = [0, 0, 0];
  private readonly dir: Vec3 = [0, 0, 0];
  private readonly normal: Vec3 = [0, 0, 0];
  private readonly scratchNormal: Vec3 = [0, 0, 0];
  private readonly scratchLeg: Vec3 = [0, 0, 0];
  private legPoint(tg: Target, y: number): Vec3 {
    const l = this.scratchLeg;
    l[0] = tg.pos[0]; l[1] = y; l[2] = tg.pos[2];
    return l;
  }
  /** A target's weak-point centre (findContact). */
  private readonly head: Vec3 = [0, 0, 0];
  private readonly part: Vec3 = [0, 0, 0];
  /** Results of the last findContact. */
  private contactT = 0;
  private contactTarget: Target | null = null;

  constructor(cfg: SimConfig) {
    this.cfg = cfg;
    this.rng = makeRng(cfg.seed);
    this.recipe = normalize(STARTER);
    this.resetGun();
  }

  /** Rounds in a full magazine: the emitter's magazine × the run's magazineMul (RunTune), rounded, at least 1. */
  get magazine(): number {
    const m = tuneOf(this).magazineMul;
    const base = this.recipe.emitter.magazine;
    return m === 1 ? base : Math.max(1, Math.round(base * m));
  }

  /** Equips a gun: normalizes it and resets ammo, reload, burst and charge. Live shots keep flying. */
  setRecipe(r: Recipe): void {
    this.recipe = normalize(r);
    this.resetGun();
  }

  addTarget(init: Partial<Target> & { kind: Target['kind']; pos: Vec3 }): number {
    const hp = init.hp ?? 100;
    const id = this.nextTargetId++;
    this.targets.push({
      id,
      kind: init.kind,
      pos: [init.pos[0], init.pos[1], init.pos[2]],
      vel: init.vel ? [init.vel[0], init.vel[1], init.vel[2]] : [0, 0, 0],
      radius: init.radius ?? 0.5,
      hp,
      maxHp: init.maxHp ?? hp,
      alive: init.alive ?? true,
      status: { ...init.status },
      statusPower: { ...init.statusPower },
      facing: init.facing ? [init.facing[0], init.facing[1], init.facing[2]] : [0, 0, 1],
    });
    return id;
  }

  /**
   * Brings dead target `id` back at `pos` with full hp, no velocity and no
   * statuses (the range's dummies). Returns false, changing nothing, if the
   * target is alive or no longer in `targets` (dead enemies leave it).
   */
  reviveTarget(id: number, pos: Vec3): boolean {
    const tg = this.targets.find((t) => t.id === id);
    if (!tg || tg.alive) return false;
    tg.alive = true;
    tg.hp = tg.maxHp;
    tg.pos[0] = pos[0]; tg.pos[1] = pos[1]; tg.pos[2] = pos[2];
    tg.vel[0] = 0; tg.vel[1] = 0; tg.vel[2] = 0;
    tg.status = {};
    tg.statusPower = {};
    return true;
  }

  /**
   * Kills every living enemy (and range dummies too with `dummies`, as debug.killAll does) through
   * the damage path, so each gets `hit` and `kill` events; no rules fire. For the game's debug surface.
   * Returns the number killed.
   */
  killEnemies(events: SimEvent[], dummies = false): number {
    let n = 0;
    for (const tg of this.targets) {
      if (!tg.alive || (tg.kind === 'dummy' && !dummies)) continue;
      // Enough that the mark / shrink multiplier cannot leave it standing.
      dealDamage(this, tg, (Math.max(0, tg.hp) + 1) / targetDamageTaken(tg), events, true);
      if (!tg.alive) n++;
    }
    return n;
  }

  /** Advances exactly DT and returns the events of this step, in the order they happened. */
  step(input: FireInput): SimEvent[] {
    const events: SimEvent[] = [];
    this.triggerDown = input.held || input.pressed;
    this.ads = !!input.ads;
    stepGuard(this, this.ads);
    this.stepLunge(events);
    this.stepGun(input, events);
    this.stepStatuses(events);
    stepCompanions(this, events);
    this.stepEnemies(events);
    this.stepShots(events);
    afterStep(this, events);
    this.time += DT;
    return events;
  }

  /**
   * Creates a shot of recipe `r` at `pos` heading along unit vector `dir` at the
   * projectile speed (`thrown` adds upward speed). Emits `spawn`. Safe to call
   * from any phase: shots made while shots are moving join the list at cleanup
   * and first move next step. Does not dispatch `onFire` and does not cull;
   * callers own those (Task 8 adds the LIMITS.maxLive cull).
   * `volleyIndex` / `volleyCount`: this shot's place among the shots created
   * together (a spread, or a rule's child shots); orbiting shots use them to
   * space their start angles evenly. Defaults: 0 of 1.
   */
  spawnShot(r: Recipe, pos: Vec3, dir: Vec3, depth: number, hostile: boolean, events?: SimEvent[], volleyIndex = 0, volleyCount = 1): Shot {
    const speed = r.projectile.speed;
    const shot: Shot = {
      id: this.nextShotId++,
      pos: [pos[0], pos[1], pos[2]],
      vel: [dir[0] * speed, dir[1] * speed, dir[2] * speed],
      radius: r.projectile.size / 2,
      age: 0,
      damage: r.projectile.damage,
      depth,
      recipe: r,
      bounces: 0,
      hitIds: [],
      hostile,
      flightFlags: 0,
      hitAt: [],
      pierced: 0,
      returning: false,
      orbitAngle: 0,
      stuck: false,
      dead: false,
      fx: null,
    };
    if (r.emitter.kind === 'thrown') shot.vel[1] += THROW_UP_SPEED;
    // A sound wave widens as it travels (effects.ts stepGrowth).
    if (r.projectile.shape === 'wave') shot.fx = { grow: Math.max(0, WAVE_RADIUS / Math.max(0.05, shot.radius) - 1), baseRadius: shot.radius, hops: 0, keepOnce: false };
    initFlight(this, shot, volleyIndex, volleyCount);
    // An orbiter joins its ring: a gun's own ring keeps its count, satellites at most ORBIT_MAX.
    if (shot.flightFlags & FLIGHT_ORBITING) joinRing(this, shot, r === this.recipe && depth <= 1 ? Math.max(1, r.emitter.count) : ORBIT_MAX);
    (this.movingShots ? this.pending : this.shots).push(shot);
    this.live++;
    events?.push({ t: 'spawn', shot: shot.id });
    return shot;
  }

  /**
   * Removes `amount` pips (not below 0), emits `playerHurt` with the pips left and
   * starts PLAYER_INVULN_S of invulnerability (effects.ts counts it down).
   * Self-damage ignores `invulnS` and `shieldS`; enemy hits go through
   * enemies.ts `hitPlayer`, which applies them before calling this.
   */
  hurtPlayer(amount: number, events: SimEvent[]): void {
    const p = this.player;
    if (p.pips <= 0 || amount <= 0) return;
    p.pips = Math.max(0, p.pips - amount);
    p.invulnS = Math.max(PLAYER_INVULN_S, this.burstGrace(amount));
    events.push({ t: 'playerHurt', pips: p.pips });
    // extraLife: a spare life brings the player back on the spot with REVIVE_PIPS and a moment of safety.
    if (p.pips === 0 && (p.perks?.lives ?? 0) > 0) {
      p.perks!.lives--;
      p.pips = Math.min(maxPips(this), REVIVE_PIPS);
      p.invulnS = REVIVE_INVULN_S;
      events.push({ t: 'revive', pips: p.pips });
    }
    this.trigger(this.recipe, 'onDamaged', this.muzzlePos(), p.aim, 1, events);
  }

  /** Sim times of recent pips lost (RunTune.burstPips), oldest first. */
  private recentHurts: number[] = [];

  /**
   * Records `amount` pips lost now; returns the invulnerability the burst grace asks for: once
   * RunTune.burstPips pips have gone within burstWindowS, until the oldest of them ages out (0 if off).
   */
  private burstGrace(amount: number): number {
    const { burstPips, burstWindowS } = tuneOf(this);
    if (!(burstPips > 0) || !(burstWindowS > 0)) return 0;
    const h = this.recentHurts;
    let drop = 0;
    while (drop < h.length && h[drop]! <= this.time - burstWindowS + 1e-9) drop++;
    if (drop > 0) h.splice(0, drop);
    for (let i = 0; i < amount; i++) h.push(this.time);
    if (h.length < burstPips) return 0;
    return h[h.length - burstPips]! + burstWindowS - this.time;
  }

  /** Shots alive now, including ones spawned this step that join `shots` at cleanup. */
  /** Every shot not yet removed (moving and pending), into `out` (cleared first). */
  allShots(out: Shot[]): Shot[] {
    out.length = 0;
    for (const x of this.shots) if (!x.dead) out.push(x);
    for (const x of this.pending) if (!x.dead) out.push(x);
    return out;
  }

  get liveShots(): number {
    return this.live;
  }

  /**
   * Call before adding `n` shots: if live + n > LIMITS.maxLive, removes the
   * oldest live shots (lowest id) without onExpire and emits one `cull` with
   * the number removed. Safe in any phase.
   */
  makeRoom(n: number, events: SimEvent[]): void {
    const excess = this.live + Math.min(n, LIMITS.maxLive) - LIMITS.maxLive;
    if (excess <= 0) return;
    let left = excess;
    const shots = this.shots;
    // Oldest first: ids rise along `shots`, then `pending`. In the shot phase,
    // shots[moveW, moveI) are stale slots of the compaction and are skipped.
    for (let j = 0; j < shots.length && left > 0; j++) {
      if (this.movingShots && j === this.moveW && this.moveW < this.moveI) j = this.moveI;
      const s = shots[j]!;
      if (!s.dead) { this.markRemoved(s); left--; }
    }
    const pending = this.pending;
    for (let j = 0; j < pending.length && left > 0; j++) {
      const s = pending[j]!;
      if (!s.dead) { this.markRemoved(s); left--; }
    }
    if (!this.movingShots) {
      let k = 0;
      for (let i = 0; i < shots.length; i++) if (!shots[i]!.dead) shots[k++] = shots[i]!;
      shots.length = k;
    }
    events.push({ t: 'cull', count: excess - left });
  }

  /**
   * Removes a shot silently (no event, no onExpire): culling, or a `split`
   * replacing its projectile. In the shot phase the shot is only flagged
   * `dead`; the shot loop drops it.
   */
  removeShot(s: Shot): void {
    if (s.dead) return;
    this.markRemoved(s);
    if (this.movingShots) return;
    const i = this.shots.indexOf(s);
    if (i >= 0) this.shots.splice(i, 1);
  }

  private markRemoved(s: Shot): void {
    s.dead = true;
    this.live--;
    if (this.movingShots) this.removedWhileMoving = true;
  }

  // ---------------------------------------------------------------- hooks

  /**
   * HOOK (Task 8): rule dispatch to effects.ts. Called for the gun recipe (or a
   * shot's recipe) at: onFire (each shot the gun or a `spawn` creates), onHit,
   * onKill, onExpire (lifetime, solid or bounds), onReload (reload start),
   * onEmpty, onDamaged (playerHurt), onBounce (flight.ts). Only called when the
   * recipe has rules. Time-based triggers (onTimer, whileHeld, whenLowHealth,
   * whenAirborne) fire from `stepStatuses`.
   */
  onTrigger(recipe: Recipe, trigger: Trigger, ctx: TriggerCtx, events: SimEvent[]): void {
    fireTrigger(this, recipe, trigger, ctx, events);
  }

  /** HOOK (Task 8): statuses, boosts, zones, growth and time-based triggers. Runs after the gun, before enemies and shots. */
  stepStatuses(events: SimEvent[]): void {
    stepStatuses(this, events);
  }

  /** HOOK (Task 13): enemy movement, contact, fire and hostile orbs (enemies.ts). Runs after statuses, before shots move. */
  stepEnemies(events: SimEvent[]): void {
    stepEnemies(this, events);
  }

  /**
   * HOOK (Task 7): flight steering, called once per shot per step after `age`
   * advances and gravity applies, before motion. `stepFlight` changes `s.vel`
   * (homing, orbiting, boomerang) or returns 'remove' (boomerang caught, after
   * emitting `expire`). Straight flight does nothing.
   */
  steerShot(s: Shot, events: SimEvent[]): ShotFate {
    return stepFlight(this, s, events);
  }

  /**
   * HOOK (Task 7): a shot touched a solid or the arena bounds. `s.pos` is at the
   * contact point; `normal` is the surface normal facing the shot (copy it to
   * keep it). Bouncing shots reflect, emit `bounce`, dispatch onBounce and keep
   * flying (MAX_BOUNCES times); otherwise emit `expire`, dispatch onExpire, remove.
   */
  onShotHitWall(s: Shot, normal: Vec3, events: SimEvent[]): ShotFate {
    return flightHitWall(this, s, normal, events);
  }

  /**
   * HOOK (Task 7 piercing/orbiting, Task 13 shield): a player shot touched a
   * living target `tg` it may hit (see `canHitTarget`); `s.pos` is at the
   * contact point. A shield enemy facing the shot blocks it (`blocked`, then the
   * shot bounces or expires as off a wall). Otherwise damages through
   * `damageTarget`; piercing and orbiting shots keep flying, others are removed.
   */
  onShotHitTarget(s: Shot, tg: Target, events: SimEvent[]): ShotFate {
    // A shield enemy's plate stops shots arriving within 60° of its facing (enemies.ts);
    // its head stands above the plate, so a shot on the head is never blocked.
    if (tg.kind === 'shield' && shieldBlocks(tg, s.vel) && !headHit(tg, s.pos, s.radius)) return blockShot(this, s, tg, events);
    const fate = flightHitTarget(this, s, tg, events);
    // A ricochet raised by this hit (onHit / onKill) keeps the shot flying once.
    const fx = s.fx;
    if (fx !== null && fx.keepOnce) {
      fx.keepOnce = false;
      return 'keep';
    }
    return fate;
  }

  /**
   * Applies shot `s`'s damage to `tg`: records the hit in `s.hitIds` / `s.hitAt`
   * (a repeat hit by an orbiting shot updates the time), emits `hit` and, if the
   * target dies, `kill`, dispatching onHit / onKill. Damage is `s.damage` ×
   * damageBoostMult (player shots) × the target's mark / shrink multiplier, × the
   * target's critMultiplier when the shot touches its weak point (enemies.ts
   * headZone; `hit` and `kill` then carry crit: true). Orbiting and airdrop shots never crit.
   */
  damageTarget(s: Shot, tg: Target, events: SimEvent[]): void {
    // Shots not aimed at a point (circling the player, falling from the sky) never crit.
    // (The flags are read here, not at module level: flight.ts and this module import each other.)
    const crit = !s.hostile && (s.flightFlags & (FLIGHT_ORBITING | FLIGHT_AIRDROP)) === 0 && headHit(tg, s.pos, s.radius);
    // A ward (warding affix) takes the whole of the next player hit.
    if (tg.ward && !s.hostile) {
      tg.ward = false;
      events.push({ t: 'blocked', target: tg.id, pos: [s.pos[0], s.pos[1], s.pos[2]] });
      return;
    }
    const tune = tuneOf(this);
    const critMul = crit ? critMultiplier(tg) * tune.critMul * (1 + (s.recipe.emitter.critBonus ?? 0) * CRIT_BONUS_SHARE) : 1;
    const damage = s.damage * (s.hostile ? 1 : this.damageBoostMult * this.playerDamageMult() * tune.damageMul) * targetDamageTaken(tg) * critMul;
    const dealt = bossCap(tg, tg.affix === 'armored' && !crit ? damage * ARMORED_TAKEN : damage, this.time);
    this.lastDealt = dealt;
    tg.hp -= dealt;
    tg.hurtAt = this.time;
    if (!s.hostile) staggerHit(tg, dealt, s.vel);
    const i = s.hitIds.indexOf(tg.id);
    if (i < 0) {
      s.hitIds.push(tg.id);
      s.hitAt.push(this.time);
    } else {
      s.hitAt[i] = this.time;
    }
    const pos: Vec3 = [s.pos[0], s.pos[1], s.pos[2]];
    const hit: SimEvent = { t: 'hit', target: tg.id, pos, damage, color: s.recipe.look.primary };
    if (crit) hit.crit = true;
    events.push(hit);
    this.trigger(s.recipe, 'onHit', pos, s.vel, s.depth, events, tg, s, damage);
    if (crit) this.trigger(s.recipe, 'onHeadshot', pos, s.vel, s.depth, events, tg, s, damage);
    // A connecting melee swing staggers what it cuts (enemies.ts staggerEnemy).
    if (!s.hostile && s.recipe.emitter.kind === 'melee' && tg.hp > 0) staggerEnemy(this, tg);
    if (tg.hp <= 0 && tg.alive) {
      tg.hp = 0;
      tg.alive = false;
      const kill: SimEvent = { t: 'kill', target: tg.id, pos: [tg.pos[0], tg.pos[1], tg.pos[2]] };
      if (crit) kill.crit = true;
      events.push(kill);
      this.trigger(s.recipe, 'onKill', tg.pos, s.vel, s.depth, events, tg, s, damage);
    }
  }

  /**
   * HOOK (Task 13): earliest time within `maxT` at which hostile shot `s`
   * touches the player's capsule, or -1. Never called for player shots. Enemy
   * fire is `orbs`; hostile shots only come from rules of a hostile shot.
   */
  sweepPlayer(s: Shot, maxT: number): number {
    return sweepPlayerShot(this, s, maxT);
  }

  /** HOOK (Task 13): hostile shot `s` touched the player: an enemy hit (enemies.ts hitPlayer); the shot is removed. */
  onShotHitPlayer(s: Shot, events: SimEvent[]): ShotFate {
    hitPlayer(this, events, s.pos, s.vel, 'SHOT');
    return 'remove';
  }

  // ---------------------------------------------------------------- gun

  private resetGun(): void {
    const e = this.recipe.emitter;
    this.ammo = this.magazine;
    this.reloadLeft = 0;
    this.cooldown = 0;
    this.burstLeft = 0;
    this.burstTimer = 0;
    this.charging = false;
    this.chargeLeft = e.kind === 'charge' ? e.chargeS : 0;
    this.selfDamageOwed = 0;
  }

  private stepGun(input: FireInput, events: SimEvent[]): void {
    const e = this.recipe.emitter;

    if (this.reloadLeft > 0) {
      this.reloadLeft -= DT;
      if (this.reloadLeft <= EPS) {
        this.reloadLeft = 0;
        this.ammo = this.magazine;
      }
    } else if (input.reload && this.ammo < this.magazine) {
      this.startReload(events);
    }

    // A burst already paid for keeps firing even if the trigger is released.
    if (this.burstLeft > 0) {
      this.burstTimer -= DT;
      if (this.burstTimer <= EPS) {
        this.launch(1, events);
        this.burstLeft--;
        this.burstTimer += BURST_GAP_S;
      }
    }

    const down = input.held || input.pressed;
    const ready = this.reloadLeft === 0 && this.ammo > 0 && this.burstLeft === 0 && this.cooldown <= EPS && !this.boomerangOut();

    let fired = false;
    if (e.kind === 'charge') {
      const bow = this.recipe.cls === 'bow';
      if (down && (this.charging || ready)) {
        this.charging = true;
        this.chargeLeft = Math.max(0, this.chargeLeft - DT * tuneOf(this).chargeDrawMul);
        // A short charge fires by itself once full (hold to charge); a long typed one waits for the release.
        if (this.chargeLeft <= EPS && ready && e.chargeS <= CHARGE_AUTO_S + EPS) {
          this.charging = false;
          this.chargeLeft = e.chargeS;
          this.pull(events);
          fired = true;
        }
      } else if (!down && this.charging) {
        const full = this.chargeLeft <= EPS;
        const drawn = e.chargeS - this.chargeLeft;
        this.charging = false;
        this.chargeLeft = e.chargeS;
        if (full && ready) { this.pull(events); fired = true; }
        else if (bow && ready && drawn >= BOW_TAP_MIN_S - EPS) {
          // A bow let go early looses a lighter arrow (a quick tap for small things): its strength grows with the draw.
          this.drawMul = BOW_TAP_MUL + (1 - BOW_TAP_MUL) * Math.min(1, drawn / Math.max(EPS, e.chargeS));
          this.tapPull(events);
          fired = true;
        }
      }
    } else if (down && ready) {
      this.pull(events);
      fired = true;
    }

    // The cooldown runs down after the fire check, so a shot at step k with
    // interval 1/rate allows the next at step k + rate⁻¹/DT. Overshoot below zero is
    // kept while firing (exact average for fractional rates), but an idle gun
    // does not bank time towards later shots.
    if (fired || this.cooldown > 0) this.cooldown -= DT;
    else this.cooldown = 0;
  }

  /**
   * A thrown boomerang is the gun's one boomerang: a single-shot, not automatic (rate under
   * BOOMERANG_HOLD_RATE) gun whose shots come back cannot throw again until the last one is home
   * (caught, or lost after BOOMERANG_HOME_LIFE × its life).
   */
  private boomerangOut(): boolean {
    const r = this.recipe;
    const e = r.emitter;
    if (e.count !== 1 || e.rate >= BOOMERANG_HOLD_RATE || e.kind === 'melee' || e.kind === 'beam' || e.kind === 'stream' || e.trap) return false;
    if (!r.projectile.flight.includes('boomerang') || r.projectile.flight.includes('orbiting')) return false;
    for (const x of this.shots) if (!x.dead && x.recipe === r && x.depth === 1 && (x.flightFlags & FLIGHT_BOOMERANG) !== 0) return true;
    for (const x of this.pending) if (!x.dead && x.recipe === r && x.depth === 1 && (x.flightFlags & FLIGHT_BOOMERANG) !== 0) return true;
    return false;
  }

  /** The damage the last damageTarget call took off its target (before the target's hp floored at 0). */
  lastDealt = 0;

  /** A bow's tap as its arrows leave: the share of full damage they carry (1 otherwise). */
  private drawMul = 1;

  /** A bow's early release: one pull whose arrows carry drawMul. */
  private tapPull(events: SimEvent[]): void {
    try { this.pull(events); } finally { this.drawMul = 1; }
  }

  /** One trigger pull: spends a round, fires (or starts a burst), owes self-damage, reloads when empty. */
  private pull(events: SimEvent[]): void {
    const e = this.recipe.emitter;
    // The infinite-ammo pickup: rounds are not spent while it runs. A melee swing never spends any (C12).
    if (!active(this, 'infiniteAmmo') && e.kind !== 'melee') this.ammo--;
    this.cooldown += 1 / (e.rate * tuneOf(this).fireRateMul * this.rateBoostMult * this.desperationFactor() * ((e.hands ?? 1) > 1 ? AKIMBO_RATE : 1));
    this.pullStarts = true;
    if (e.kind === 'burst') {
      this.launch(1, events);
      this.burstLeft = e.count - 1;
      this.burstTimer = BURST_GAP_S;
    } else {
      const echo = this.echoShots;
      this.echoShots = 0;
      this.launch(e.count + echo, events);
    }
    if (e.selfDamage > 0) {
      this.selfDamageOwed += e.selfDamage;
      let pips = 0;
      while (this.selfDamageOwed >= 1 - EPS) {
        this.selfDamageOwed -= 1;
        pips++;
      }
      if (pips > 0) this.hurtPlayer(pips, events);
    }
    if (this.ammo === 0) {
      events.push({ t: 'empty' });
      this.trigger(this.recipe, 'onEmpty', this.muzzlePos(), this.player.aim, 1, events);
      this.startReload(events);
    }
  }

  private startReload(events: SimEvent[]): void {
    // reloadBoost: up to half the reload time while it runs.
    const s = (this.recipe.emitter.reloadS / tuneOf(this).reloadSpeedMul) * (1 - 0.5 * power(this, 'reload'));
    this.reloadLeft = s;
    this.charging = false;
    if (this.recipe.emitter.kind === 'charge') this.chargeLeft = this.recipe.emitter.chargeS;
    events.push({ t: 'reload', s });
    this.trigger(this.recipe, 'onReload', this.muzzlePos(), this.player.aim, 1, events);
  }

  /**
   * The emitter's `desperation` at the player's health: 1 + desperation × missing,
   * where missing is 0 at MAX_PIPS and 1 at one pip (or none). Multiplies the gun's
   * fire rate and its own shots' damage.
   */
  desperationFactor(): number {
    const d = this.recipe.emitter.desperation ?? 0;
    if (d <= 0) return 1;
    const missing = Math.min(1, Math.max(0, (MAX_PIPS - this.player.pips) / (MAX_PIPS - 1)));
    return 1 + d * missing;
  }

  /** Fires `n` shots at once from the muzzle, spread within the emitter's spreadDeg. Emits one `fire`. */
  private launch(n: number, events: SimEvent[]): void {
    const r = this.recipe;
    const e = r.emitter;
    if (e.kind === 'melee') { this.meleePull(events); return; }
    // A bayonet: an enemy within its reach in front is stabbed instead of shot (no round spent).
    if ((e.bayonet ?? 0) > 0 && this.pullStarts && this.bayonetStab(events)) return;
    events.push({ t: 'fire', kick: e.kick });
    shotNoise(this, events);
    this.makeRoom(n, events);
    const hurt = this.desperationFactor();
    const aim = this.assistedAim();
    // A scope held up (FireInput.ads) tightens the spread by its zoom.
    const tune = tuneOf(this);
    const spread = (this.ads && (e.zoom ?? 1) > 1 ? e.spreadDeg / e.zoom! : e.spreadDeg) * tune.spreadMul;
    const fast = tune.shotSpeedMul;
    const muzzle = this.muzzlePos();
    if ((e.hands ?? 1) > 1) {
      // Akimbo: the hands take turns, AKIMBO_SIDE_M either side of the eye line.
      const side = this.hand === 0 ? AKIMBO_SIDE_M : -AKIMBO_SIDE_M;
      const a = this.player.aim;
      const l = Math.hypot(a[0], a[2]) || 1;
      muzzle[0] += (-a[2] / l) * side;
      muzzle[2] += (a[0] / l) * side;
      this.hand = 1 - this.hand;
    }
    const first = this.pullStarts;
    this.pullStarts = false;
    let lead: Shot | undefined;
    // One pull's pellets share a count of the area effects they set off (effects.ts VOLLEY_AREA_MAX).
    const volley = n > 1 ? { area: 0 } : undefined;
    for (let i = 0; i < n; i++) {
      if ((e.ring ?? 0) > 0 && n > 1) {
        // A ring: the shots leave evenly all the way around, level with the aim.
        const yaw = Math.atan2(aim[0], aim[2]) + (2 * Math.PI * i) / n;
        this.dir[0] = Math.sin(yaw); this.dir[1] = 0; this.dir[2] = Math.cos(yaw);
      } else this.spreadDir(aim, spread, this.dir);
      const shot = this.spawnShot(r, muzzle, this.dir, 1, false, events, i, n);
      if (volley) shot.volley = volley;
      shot.damage *= hurt * this.drawMul;
      // A full draw carries its overkill on to the next enemy (flight.ts flightHitTarget).
      // So does a slow heavy single shot (a cannon, a musket) that sets off no blast.
      if ((e.kind === 'charge' && this.drawMul >= 1) || (n === 1 && (e.kind === 'single' || e.kind === 'thrown') && e.rate <= SLOW_CARRY_RATE
        && !r.rules.some((x) => x.effect.kind === 'explode'))) shot.carry = true;
      // A sniper's round goes through: one heavy shot clears a line.
      if (r.cls === 'sniper') shot.flightFlags |= FLIGHT_PIERCING;
      if (e.trap) layTrap(this, shot, i, n, events);
      if (fast !== 1) { shot.vel[0] *= fast; shot.vel[1] *= fast; shot.vel[2] *= fast; }
      lead ??= shot;
      this.trigger(r, 'onFire', shot.pos, this.dir, 1, events, undefined, shot);
      if ((e.rear ?? 0) > 0) {
        // Its twin flies straight back the other way (no onFire: the rules stay on the front shot).
        this.makeRoom(1, events);
        this.rearDir[0] = -this.dir[0]; this.rearDir[1] = this.dir[1]; this.rearDir[2] = -this.dir[2];
        this.spawnShot(r, muzzle, this.rearDir, 1, false, events, i, n).damage *= hurt;
      }
    }
    // The pull's own triggers, on its first shot: every Nth pull, the magazine's first and last round.
    if (first && lead && r.rules.length > 0) {
      const at = lead.pos;
      this.trigger(r, 'everyNthShot', at, aim, 1, events, undefined, lead);
      if (this.ammo === this.magazine - 1) this.trigger(r, 'onFirstShot', at, aim, 1, events, undefined, lead);
      if (this.ammo === 0) this.trigger(r, 'onLastShot', at, aim, 1, events, undefined, lead);
    }
  }

  /** A lunge under way (melee.ts): the player is being carried at an enemy; the swing lands when it ends. */
  private lungeNow: Lunge | null = null;
  private readonly lungeTo: Vec3 = [0, 0, 0];

  /**
   * A melee pull: the swing starts now (fire, noise, the parry of enemy shots in front). An enemy under the
   * crosshair out of reach is lunged at first (melee.ts), and the cut lands where the lunge ends.
   */
  private meleePull(events: SimEvent[]): void {
    const e = this.recipe.emitter;
    events.push({ t: 'fire', kick: e.kick });
    shotNoise(this, events);
    const m = Math.max(e.lunge ?? 0, MELEE_LUNGE_M);
    if (this.lungeNow === null && lungePlan(this, m, this.lungeTo, events, meleeReach(this.recipe))) {
      const p = this.player.pos;
      this.lungeNow = { from: [p[0], p[1], p[2]], to: [this.lungeTo[0], this.lungeTo[1], this.lungeTo[2]], left: LUNGE_STEPS };
      return;
    }
    this.meleeCut(events);
  }

  /** Carries a lunge on one step; its last step lands the swing. Runs before the gun each step. */
  private stepLunge(events: SimEvent[]): void {
    const l = this.lungeNow;
    if (l === null) return;
    if (stepLunge(this, l, events)) {
      this.lungeNow = null;
      this.meleeCut(events);
    }
  }

  /** True while a lunge carries the player (hits do not land: enemies.ts hitPlayer). */
  get lunging(): boolean { return this.lungeNow !== null; }

  /** Seconds left of the swing's guard (SWING_GUARD_S): hits from the front are turned aside. */
  swingGuardS = 0;

  /** The cut itself: parries enemy shots in front, then cuts everything in the arc (melee.ts cutArc). */
  private meleeCut(events: SimEvent[]): void {
    this.swingGuardS = SWING_GUARD_S;
    const r = this.recipe;
    const e = r.emitter;
    const aim = this.assistedAim();
    const reach = meleeReach(r);
    const eye = this.muzzle;
    const p = this.player.pos;
    eye[0] = p[0]; eye[1] = p[1] + EYE_HEIGHT; eye[2] = p[2];
    this.parry(eye, aim, reach, events);
    this.makeRoom(1, events);
    const shot = this.spawnShot(r, eye, aim, 1, false, events);
    // One cut stands for the swing's `count` blades (what its cost prices): each enemy in the arc takes them all.
    shot.damage *= this.desperationFactor() * Math.max(1, e.count);
    const first = this.pullStarts;
    this.pullStarts = false;
    this.trigger(r, 'onFire', shot.pos, aim, 1, events, undefined, shot);
    if (first && r.rules.length > 0) {
      this.trigger(r, 'everyNthShot', shot.pos, aim, 1, events, undefined, shot);
    }
    cutArc(this, shot, aim, reach, meleeArcDeg(e.spreadDeg * tuneOf(this).spreadMul, reach), events);
    // The cut is done: it leaves nothing flying.
    this.removeShot(shot);
  }

  /** A bayonet's stab at the enemy in reach in front, if there is one: true when it stabbed (no shot fired). */
  private bayonetStab(events: SimEvent[]): boolean {
    const aim = this.assistedAim();
    const tg = bayonetTarget(this, aim);
    if (!tg) return false;
    const r = this.recipe;
    // No round spent: the pull took one, give it back.
    if (!active(this, 'infiniteAmmo')) this.ammo++;
    events.push({ t: 'fire', kick: 0.3 });
    const eye = this.muzzle;
    const p = this.player.pos;
    eye[0] = p[0]; eye[1] = p[1] + EYE_HEIGHT; eye[2] = p[2];
    const stab = bayonetRecipe(r);
    this.makeRoom(1, events);
    const shot = this.spawnShot(stab, eye, aim, 1, false, events);
    shot.damage *= this.desperationFactor();
    this.pullStarts = false;
    cutArc(this, shot, aim, BAYONET_REACH_M, BAYONET_HALF_DEG * 2, events);
    this.removeShot(shot);
    return true;
  }

  /** A melee swing knocks enemy shots inside its reach and cone out of the air. */
  private parry(from: Vec3, aim: Vec3, swingReach: number, events: SimEvent[]): void {
    const cos = Math.cos((MELEE_PARRY_DEG * Math.PI) / 180);
    const reach = Math.max(MELEE_REACH_M, swingReach) + 0.5;
    let k = 0;
    for (const o of this.orbs) {
      const dx = o.pos[0] - from[0]; const dy = o.pos[1] - from[1]; const dz = o.pos[2] - from[2];
      const d = Math.hypot(dx, dy, dz);
      const hit = d <= reach + o.radius && (d < 1e-6 || (dx * aim[0] + dy * aim[1] + dz * aim[2]) / d >= cos);
      if (hit) events.push({ t: 'blocked', target: -1, pos: [o.pos[0], o.pos[1], o.pos[2]] });
      else this.orbs[k++] = o;
    }
    this.orbs.length = k;
  }

  /** The player's own damage multiplier from run perks (rampDamage) and growSelf. */
  playerDamageMult(): number {
    const ramp = this.player.perks?.ramp ?? 1;
    return active(this, 'grow') ? ramp * GROW_DAMAGE : ramp;
  }

  /** True between a pull and its first launch (a burst's later shots are not the pull's). */
  private pullStarts = false;
  private readonly rearDir: Vec3 = [0, 0, 1];
  private readonly assisted: Vec3 = [0, 0, -1];

  /**
   * The aim, bent toward the nearest enemy head inside the emitter's aimAssist cone
   * (AIM_ASSIST_DEG × aimAssist) when it has one; else the aim itself.
   */
  private assistedAim(): Vec3 {
    const a = this.player.aim;
    const k = this.recipe.emitter.aimAssist ?? 0;
    if (k <= 0) return a;
    const eye = this.muzzlePos();
    const cosMax = Math.cos((AIM_ASSIST_DEG * k * Math.PI) / 180);
    let best = cosMax;
    let found = false;
    for (const t of this.targets) {
      if (!t.alive) continue;
      headZone(t, this.head);
      const dx = this.head[0] - eye[0];
      const dy = this.head[1] - eye[1];
      const dz = this.head[2] - eye[2];
      const l = Math.hypot(dx, dy, dz);
      if (l < 1e-6 || l > AIM_ASSIST_RANGE_M) continue;
      const c = (dx * a[0] + dy * a[1] + dz * a[2]) / l;
      if (c > best) { best = c; found = true; this.assisted[0] = dx / l; this.assisted[1] = dy / l; this.assisted[2] = dz / l; }
    }
    return found ? this.assisted : a;
  }

  /** Eye position plus MUZZLE_OFFSET along aim, into a scratch vector (copy to keep). */
  muzzlePos(): Vec3 {
    const p = this.player.pos;
    const a = this.player.aim;
    const m = this.muzzle;
    m[0] = p[0] + a[0] * MUZZLE_OFFSET;
    m[1] = p[1] + EYE_HEIGHT + a[1] * MUZZLE_OFFSET;
    m[2] = p[2] + a[2] * MUZZLE_OFFSET;
    return m;
  }

  /**
   * A unit direction uniformly distributed (by solid angle) in the cone of full
   * angle `spreadDeg` around unit vector `aim`, written into `out` (which must not be `aim`).
   * Draws from `rng` only when spreadDeg > 0.
   */
  spreadDir(aim: Vec3, spreadDeg: number, out: Vec3): void {
    if (spreadDeg <= 0) {
      out[0] = aim[0]; out[1] = aim[1]; out[2] = aim[2];
      return;
    }
    const half = (spreadDeg * Math.PI) / 360;
    const cosT = 1 - this.rng.next() * (1 - Math.cos(half));
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    const phi = this.rng.next() * 2 * Math.PI;
    // Orthonormal basis (u, w) perpendicular to aim.
    const [ax, ay, az] = aim;
    let ux: number, uy: number, uz: number;
    if (Math.abs(ay) < 0.9) { ux = az; uy = 0; uz = -ax; } // aim × up
    else { ux = 0; uy = -az; uz = ay; } // aim × x
    const ul = Math.hypot(ux, uy, uz);
    ux /= ul; uy /= ul; uz /= ul;
    const wx = ay * uz - az * uy;
    const wy = az * ux - ax * uz;
    const wz = ax * uy - ay * ux;
    const c = Math.cos(phi) * sinT;
    const s = Math.sin(phi) * sinT;
    out[0] = ax * cosT + ux * c + wx * s;
    out[1] = ay * cosT + uy * c + wy * s;
    out[2] = az * cosT + uz * c + wz * s;
  }

  /**
   * Calls the onTrigger hook only when the recipe has rules, so rule-less guns
   * allocate nothing. Public for the flight module (onBounce); not for the renderer.
   */
  trigger(r: Recipe, trigger: Trigger, pos: Vec3, dir: Vec3, depth: number, events: SimEvent[], target?: Target, shot?: Shot, damage?: number): void {
    if (r.rules.length === 0) return;
    this.onTrigger(r, trigger, { pos: [pos[0], pos[1], pos[2]], dir: [dir[0], dir[1], dir[2]], target, shot, depth, damage }, events);
  }

  // ---------------------------------------------------------------- shots

  private stepShots(events: SimEvent[]): void {
    const shots = this.shots;
    const n = shots.length;
    let w = 0;
    this.movingShots = true;
    this.removedWhileMoving = false;
    for (let i = 0; i < n; i++) {
      const s = shots[i]!;
      if (s.dead) continue;
      this.moveI = i;
      this.moveW = w;
      const fate = this.stepShot(s, events);
      if (s.dead) continue; // removed by an effect during its own step
      if (fate === 'keep') shots[w++] = s;
      else { s.dead = true; this.live--; }
    }
    this.movingShots = false;
    shots.length = w;
    if (this.removedWhileMoving) {
      // A shot kept earlier this step was culled while a later one moved.
      let k = 0;
      for (let i = 0; i < w; i++) if (!shots[i]!.dead) shots[k++] = shots[i]!;
      shots.length = k;
    }
    if (this.pending.length > 0) {
      for (const s of this.pending) if (!s.dead) shots.push(s);
      this.pending.length = 0;
    }
  }

  /**
   * One shot for one step: age, gravity, steer (flight hook), motion with
   * contacts, lifetime. Gravity comes before steering so orbiting and a
   * returning boomerang, which set the whole velocity, are not pulled down.
   */
  private stepShot(s: Shot, events: SimEvent[]): ShotFate {
    s.age += DT;
    const g = shotGravity(s.recipe);
    if (g !== 0) s.vel[1] -= g * DT;
    if (this.steerShot(s, events) === 'remove') return 'remove';
    if (this.moveShot(s, events) === 'remove' || s.dead) return 'remove';
    // A boomerang on its way home has longer to get there (flight.ts BOOMERANG_HOME_LIFE).
    if (s.age >= shotLife(s.recipe) * (s.returning ? BOOMERANG_HOME_LIFE : 1) - EPS) {
      this.expireShot(s, events);
      return 'remove';
    }
    return 'keep';
  }

  /** Moves a shot through DT, stopping at each contact in time order and asking its handler what happens. */
  private moveShot(s: Shot, events: SimEvent[]): ShotFate {
    let remaining = DT;
    for (let c = 0; c < MAX_CONTACTS_PER_STEP; c++) {
      const kind = this.findContact(s, remaining);
      if (kind === CONTACT_NONE) break;
      const t = this.contactT;
      const p = s.pos;
      const v = s.vel;
      p[0] += v[0] * t; p[1] += v[1] * t; p[2] += v[2] * t;
      remaining -= t;
      let fate: ShotFate;
      if (kind === CONTACT_WALL) fate = this.onShotHitWall(s, this.normal, events);
      else if (kind === CONTACT_TARGET) fate = this.onShotHitTarget(s, this.contactTarget!, events);
      else fate = this.onShotHitPlayer(s, events);
      if (fate === 'remove' || s.dead) return 'remove';
      if (remaining <= 0) return 'keep';
    }
    const p = s.pos;
    const v = s.vel;
    p[0] += v[0] * remaining; p[1] += v[1] * remaining; p[2] += v[2] * remaining;
    return 'keep';
  }

  /**
   * Earliest contact for shot `s` within `maxT`: solids and bounds (normal in
   * `this.normal`; skipped by orbiting shots), living targets it may hit (their
   * body sphere or their weak point, enemies.ts headZone, whichever comes first)
   * (`canHitTarget`: not in `s.hitIds`; player shots only), or the
   * player (hostile shots, via the Task 13 hook). Ties go to walls, then targets
   * in array order. Sets `this.contactT` / `this.contactTarget`.
   */
  private findContact(s: Shot, maxT: number): Contact {
    let best = Infinity;
    let kind: Contact = CONTACT_NONE;
    const p = s.pos;
    const v = s.vel;
    const r = s.radius;

    if (!ignoresWalls(s)) {
      const tb = sweepSphereExit(p, v, r, this.cfg.bounds, maxT, this.scratchNormal);
      if (tb >= 0) {
        best = tb;
        kind = CONTACT_WALL;
        this.copyNormal();
      }
      // Phasing shots pass through solids; the bounds still stop them.
      const solids = ignoresSolids(s) ? NO_SOLIDS : this.cfg.solids;
      for (let i = 0; i < solids.length; i++) {
        const t = sweepSphereAABBInto(p, v, r, solids[i]!, maxT, this.scratchNormal);
        if (t >= 0 && t < best) {
          best = t;
          kind = CONTACT_WALL;
          this.copyNormal();
        }
      }
    }

    if (s.hostile) {
      const t = this.sweepPlayer(s, maxT);
      if (t >= 0 && t < best) {
        best = t;
        kind = CONTACT_PLAYER;
      }
    } else {
      const targets = this.targets;
      for (let i = 0; i < targets.length; i++) {
        const tg = targets[i]!;
        if (!tg.alive || (s.hitIds.length > 0 && !canHitTarget(this, s, tg))) continue;
        // A floor-sliding shot hits the legs of anything standing over it: the target as an upright column.
        const low = (s.flightFlags & FLIGHT_SLIDING) !== 0 && p[1] < tg.pos[1] && tg.pos[1] - tg.radius - p[1] < SLIDE_REACH_UP;
        const tp = low ? this.legPoint(tg, p[1]) : tg.pos;
        let t = sweepSphereSphere(p, v, r, tp, tg.radius, maxT);
        const hr = headZone(tg, this.head);
        if (hr > 0) {
          const th = sweepSphereSphere(p, v, r, this.head, hr, maxT);
          if (th >= 0 && (t < 0 || th < t)) t = th;
        }
        // A boss's body as drawn (bosses.ts BOSS_HIT_SHAPES): armour, arms and all.
        if (tg.kind === 'boss') {
          const shapes = bossShapes(this, tg);
          for (let k = 0; k < shapes.length; k++) {
            const sr = shapeAt(tg, shapes[k]!, this.part);
            const ts = sweepSphereSphere(p, v, r, this.part, sr, maxT);
            if (ts >= 0 && (t < 0 || ts < t)) t = ts;
          }
        }
        if (t >= 0 && t < best) {
          best = t;
          kind = CONTACT_TARGET;
          this.contactTarget = tg;
        }
      }
    }
    this.contactT = best;
    return kind;
  }

  private copyNormal(): void {
    this.normal[0] = this.scratchNormal[0];
    this.normal[1] = this.scratchNormal[1];
    this.normal[2] = this.scratchNormal[2];
  }

  /**
   * Emits `expire` at the shot and dispatches onExpire. With `wall` (the normal of
   * the solid the shot ended on, facing the shot) the rules run just off the
   * surface, along the velocity reflected off it, so what the shot releases flies
   * back out instead of into the wall. Public for the flight module.
   */
  expireShot(s: Shot, events: SimEvent[], wall?: Vec3): void {
    const pos: Vec3 = [s.pos[0], s.pos[1], s.pos[2]];
    events.push({ t: 'expire', pos });
    if (s.recipe.rules.length === 0) return;
    // onMiss: one of the gun's own shots ended without touching anything.
    if (!s.hostile && s.depth === 1 && s.hitIds.length === 0) this.trigger(s.recipe, 'onMiss', pos, s.vel, s.depth, events, undefined, s);
    // One explosion a shot: a shot that already blew up on a hit (a piercing bolt) does not blow up again where it ends.
    const r = s.hitIds.length > 0 ? oneBlast(s.recipe) : s.recipe;
    const v = s.vel;
    if (!wall) {
      this.trigger(r, 'onExpire', pos, v, s.depth, events, undefined, s);
      return;
    }
    const vn = v[0] * wall[0] + v[1] * wall[1] + v[2] * wall[2];
    const k = vn < 0 ? 2 * vn : 0;
    // A released shot wider than this one would start inside the wall (and die there at
    // t = 0): move the point out by the difference too.
    const nudge = WALL_NUDGE + Math.max(0, expireChildRadius(s.recipe) - s.radius);
    const at: Vec3 = [pos[0] + wall[0] * nudge, pos[1] + wall[1] * nudge, pos[2] + wall[2] * nudge];
    this.trigger(r, 'onExpire', at, [v[0] - k * wall[0], v[1] - k * wall[1], v[2] - k * wall[2]], s.depth, events, undefined, s);
  }
}

const ONE_BLAST = new WeakMap<Recipe, Recipe>();
/**
 * `r` without its onExpire blasts when it also blows up on a hit (explode on hit and on expire is one explosion a
 * shot: on the hit, or where it lands if it hit nothing). `r` itself when it has no such pair.
 */
export function oneBlast(r: Recipe): Recipe {
  const had = ONE_BLAST.get(r);
  if (had) return had;
  const pair = r.rules.some((x) => x.trigger === 'onHit' && x.effect.kind === 'explode') && r.rules.some((x) => x.trigger === 'onExpire' && x.effect.kind === 'explode');
  const out = pair ? { ...r, rules: r.rules.filter((x) => !(x.trigger === 'onExpire' && x.effect.kind === 'explode')) } : r;
  ONE_BLAST.set(r, out);
  return out;
}
