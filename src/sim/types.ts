// Shared simulation types. Units: metres and seconds; y is up, the floor is y = 0.

import type { EffectKind, Recipe } from '../recipe/schema';

export type Vec3 = [number, number, number];
export interface AABB { min: Vec3; max: Vec3 }

export interface Target {
  id: number; kind: 'dummy' | 'chaser' | 'shooter' | 'shield' | 'swarm' | 'boss'; pos: Vec3; vel: Vec3;
  radius: number; hp: number; maxHp: number; alive: boolean; status: Record<string, number>; facing: Vec3;
  /**
   * Strength of a timed status, keyed like `status` (Task 8, effects.ts): `burn` = damage per
   * second, `mark` = extra damage fraction, `float` = metres lifted. Only meaningful while
   * the same key in `status` is above 0.
   */
  statusPower: Record<string, number>;
  /** Enemy brain (Task 13, enemies.ts); set by spawnEnemy, absent on dummies. */
  ai?: EnemyAI;
  /**
   * The enemy's real kind when it is not one of the base kinds above (enemies.ts):
   * `kind` is then the base body it borrows (so code keyed on `kind` keeps working)
   * and `variant` names it. Render by `variant ?? kind`. `barrel` is an exploding
   * prop: a `dummy` target with this variant.
   */
  variant?: EnemyVariant;
  /** Elite (bigger, faster, tinted) or mini-boss; absent for a normal enemy. */
  rank?: EnemyRank;
  /** An elite's affix (enemies.ts AFFIX_*): its extra behaviour. */
  affix?: Affix;
  /** Sim time of the last damage taken (regenerating waits for a quiet spell). */
  hurtAt?: number;
  /** Seconds (enemy time) left of a hit stagger (enemies.ts HIT_STAGGER_S): it moves at HIT_STAGGER_SLOW. */
  staggerS?: number;
  /** A warding ally's one-hit ward: the next player hit is absorbed (blocked). */
  ward?: boolean;
  /**
   * A shield enemy's plate: what it can still take (shots it blocks wear it down, enemies.ts PLATE_SHARE of its hp),
   * and what it started with. At 0 the plate is broken: it blocks nothing more.
   */
  plate?: number;
  plateMax?: number;
  /** A boss's weak point now (enemies.ts BOSS_WEAK_ZONES index: its phase); absent = the first. */
  weak?: number;
  /** A challenge room's carrier (it flees; the renderer marks it with a beacon). */
  carrier?: boolean;
  /** A boss's damage buckets (effect-handlers.ts bossCap): full-strength and overflow damage left, and the sim time they were last filled. */
  capLeft?: number;
  capOverLeft?: number;
  capAt?: number;
  /** This boss's shortest fight for a stacked gun (bossCap), when not BOSS_MIN_FIGHT_S (the later acts' bosses last longer). */
  capFightS?: number;
}

/** Elite affixes (the progression layer's acts.ts AFFIXES describe them). */
export type Affix = 'hasted' | 'armored' | 'volatile' | 'regenerating' | 'warding' | 'splitting' | 'shielded';

/**
 * True for what a gun's seeking effects may pick as a target: real enemies and
 * plain range dummies (no variant). False for props such as barrels,
 * which only go off when hit directly or caught in a blast. Used by homing,
 * ricochet, shock chains, swap's nearest target and sticky-mine proximity.
 */
export function isEnemyTarget(t: Target): boolean {
  return t.kind !== 'dummy' || t.variant === undefined;
}

export type EnemyVariant = 'bomber' | 'sniper' | 'splitter' | 'splitling' | 'charger' | 'healer' | 'barrel';
export type EnemyRank = 'elite' | 'miniboss';

/** Per-enemy timers and choices (Task 13). Times are enemy seconds (scaled by sim.timeScale). */
export interface EnemyAI {
  /** Room the enemy was spawned for (hp scaling; the boss passes it to its swarm). */
  room: number;
  /** Last stand (the run sets it when a lone shield has held a room too long): no guard, and it charges (LAST_STAND_SPEED). */
  enraged?: boolean;
  /** Seconds until the next shot (shooter) or radial burst (boss). */
  fireS: number;
  /** Boss: seconds until it next spawns swarm. */
  spawnS: number;
  /** Shooter: +1 or -1, the way it circles while in range. */
  strafe: number;
  /**
   * A flanker (a chaser from act II on, enemies.ts FLANK_*): +1 or −1, the side of the player's view it comes in from
   * before it closes (0 or absent: straight in).
   */
  flank?: number;
  /** Boss: bursts fired so far (each burst turns by half an orb spacing). */
  bursts: number;
  /** Seconds left of not chasing after a contact knockback. */
  recoilS: number;
  /** Last x, z where the enemy stood clear of every solid (NaN until it has). */
  safeX: number;
  safeZ: number;
  /**
   * A leap up onto a higher surface (enemies.ts): seconds of wind-up left (> 0 while telling),
   * then seconds into the jump (leapAir ≥ 0 while airborne; absent or < 0 when not leaping),
   * from leapFrom to the centre point leapTo.
   */
  leapS?: number;
  leapAir?: number;
  leapFrom?: Vec3;
  leapTo?: Vec3;
  /** Seconds the player has stood above this enemy, close, out of its reach (anti-camp leap). */
  campS?: number;
  /** Has noticed the player (the 'alert' event fired). */
  alerted?: boolean;
  /** Seconds this enemy has been in contact with the player without a break (contact wind-up). */
  contactS: number;
  /** Seconds before this enemy may start another contact wind-up (after it hit, or was staggered by a melee hit). */
  cooldownS?: number;
  /** The room's last one or two (the run sets it): it commits, closing to short range and moving faster (RUSH_*). */
  rush?: boolean;
  /**
   * Attack tokens (enemies.ts assignTokens): a melee rusher holding one may make its attack run (lunge,
   * dash, bite); one without holds off at range, circling, until a token comes free. undefined: no cap.
   */
  token?: boolean;
  /** Seconds after a landed bite before it may take a token again (the others get their turn). */
  tokenRestS?: number;
  /** Seconds since it arrived (the act's slow first approach: RunTune.approachS). */
  aliveS?: number;
  /** warding affix: seconds until it wards its allies again. */
  wardS?: number;
  /**
   * Action state (enemies.ts ACT_*): 0 idle; 1 telling (wind-up before a lunge, dash
   * or sniper shot, visible to the renderer); 2 acting (lunging / dashing); 3 dazed.
   * `actS` counts down the current state; `actX/actY/actZ` is the locked direction
   * (lunge, dash) or aim point (sniper).
   */
  act?: number;
  actS?: number;
  actX?: number;
  actY?: number;
  actZ?: number;
  /** Boss phase 1–3 (by hp); boss pattern step counter. */
  phase?: number;
  /** Hover height of the centre above the floor it stands on (scaled for rank). */
  hover?: number;
  /** Rank / modifier speed and fire-rate multipliers. */
  speedMul?: number;
  fireMul?: number;
}

/**
 * A hostile orb fired by an enemy (Task 13). Kept apart from `Sim.shots`, so the
 * player's shot cap never culls enemy fire; capped by MAX_ORBS in enemies.ts.
 */
export interface Orb {
  id: number; pos: Vec3; vel: Vec3; radius: number; age: number;
  /** Who fired it, as a hit's caps cause ('SHOOTER', 'RIVETS'); set by enemies.ts spawnOrb from orbSource. */
  src?: string;
  /** Bomber shells (enemies.ts): fall at this many m/s² and burst `blast` metres wide where they land. */
  gravity?: number; blast?: number;
}

export interface Shot {
  id: number; pos: Vec3; vel: Vec3; radius: number; age: number; damage: number; depth: number;
  recipe: Recipe; bounces: number; hitIds: number[]; hostile: boolean;
  // Flight state (Task 7, src/sim/flight.ts); set by Sim.spawnShot.
  /** FLIGHT_* bit flags from the recipe's flight list, fixed at spawn. */
  flightFlags: number;
  /** Sim time of each hit in `hitIds`, same order (orbiting shots re-hit after a delay). */
  hitAt: number[];
  /** Targets damaged so far by a piercing shot; not reset when a boomerang turns. */
  pierced: number;
  /**
   * A fully drawn charge shot (a bow, a crossbow, a railgun): a kill does not stop it; it flies on with the damage the
   * kill did not need (flight.ts CARRY_MIN_SHARE), so one heavy bolt can clear a line of light enemies.
   */
  carry?: boolean;
  /** Boomerang: true once it has turned back toward the player. */
  returning: boolean;
  /** Orbiting: angle around the player in the xz plane, radians (x = cos, z = sin). */
  orbitAngle: number;
  /** Sticky: true once it has landed on a solid or the bounds; it then sits still until it goes off. */
  stuck: boolean;
  /** A laid trap (Emitter.trap, sim/traps.ts): arms at sim age `armAt`, then springs on an enemy nearby. */
  trap?: { armAt: number; armed: boolean };
  // Effect state (Task 8, src/sim/effects.ts); set by Sim.spawnShot.
  /** Removed without onExpire (culled, or replaced by a split); the shot loop drops it. */
  dead: boolean;
  /** Per-shot effect state, created by the first effect that needs it (grow, ricochet). */
  fx: ShotFx | null;
  /**
   * The pull it left with, shared by every shot of one multi-shot pull (a spread's pellets): how many area effects its
   * hits and expiries have set off (effects.ts VOLLEY_AREA_MAX).
   */
  volley?: { area: number };
}

export interface ShotFx {
  /** `grow` power: radius goes from baseRadius to baseRadius × (1 + grow) over the shot's life. */
  grow: number;
  baseRadius: number;
  /** Enemy-to-enemy ricochets this shot has made (the ricochet effect's count is how many it may). */
  hops: number;
  /** Set by a ricochet during this target contact: the shot survives the hit that triggered it. */
  keepOnce: boolean;
}

/** A damaging area left by the `zone` effect (Task 8). */
/** `thing` (optional): what the area is (Effect.thing: 'black hole', 'lava'), for the renderer. */
/** `pull` (optional): m/s every living target inside is dragged toward its middle (a black hole's lasting pull). */
export interface Zone { pos: Vec3; radius: number; dps: number; secondsLeft: number; thing?: string; pull?: number }

export interface PlayerState {
  pos: Vec3; vel: Vec3; aim: Vec3; pips: number; airborne: boolean; shieldS: number; invulnS: number;
  /**
   * Movement modifiers the sim's effects set (sim/buffs.ts) and game/player.ts stepPlayer reads.
   * The sim's player always has one; game/player.ts syncToSim shares it with the game's player.
   */
  mods?: PlayerMods;
  /** What the player's movement did this step (game/player.ts syncToSim writes it; the movement triggers read it). */
  motion?: MotionFlags;
  /** What carries from room to room for the whole run (game/run.ts copies it into each new sim). */
  perks?: Perks;
}

/** Multipliers on game/player.ts PLAYER values; 1 (or 0 / false) is unchanged. */
export interface PlayerMods {
  speedMul: number; jumpMul: number; gravityMul: number; dashMul: number;
  /** Extra jumps in the air. */
  airJumps: number;
  /** Holding jump while falling glides (fall speed capped). */
  glide: boolean;
  /** Upward thrust while jump is held in the air, m/s² (0 = none); fuel is the player's own (player.ts). */
  jetpack: number;
  /** Bumped by dashReset: the dash cooldown ends when it changes. */
  dashResets: number;
  /** Player body scale (growSelf / shrinkSelf): enemy hits use it; the renderer scales the view. */
  size: number;
}

export function neutralMods(): PlayerMods {
  return { speedMul: 1, jumpMul: 1, gravityMul: 1, dashMul: 1, airJumps: 0, glide: false, jetpack: 0, dashResets: 0, size: 1 };
}

export interface MotionFlags {
  dashed: boolean; jumped: boolean; landed: boolean; slid: boolean; sliding: boolean;
  /** This step's jump was an air jump (a double jump the gun or a perk granted): emits 'doubleJump'. */
  doubleJumped?: boolean;
  /** Horizontal speed, m/s. */
  speed: number;
  /** The crouch key went down this step (onCrouch). */
  crouched?: boolean;
  /** Crouched on the ground now, sliding or not (whileCrouching). */
  crouching?: boolean;
}

/** Run-long gains: bonus max pips (maxPipUp), spare lives (extraLife), stacked damage (rampDamage), banked pickups. */
export interface Perks {
  bonusPips: number; lives: number; ramp: number;
  /** Timed pickups collected as a fight ended (world.ts endFight): applied when the next fight starts. */
  banked: string[];
}

export function freshPerks(): Perks {
  return { bonusPips: 0, lives: 0, ramp: 1, banked: [] };
}

/**
 * One step's input. `ads` (optional): aiming down sights (right mouse); a scoped gun (Emitter.zoom)
 * fires a tighter spread while it is held.
 */
export interface FireInput { held: boolean; pressed: boolean; reload: boolean; ads?: boolean }

export type SimEvent =
  | { t: 'fire'; kick: number } | { t: 'spawn'; shot: number } | { t: 'hit'; target: number; pos: Vec3; damage: number; color?: string; crit?: true }
  | { t: 'kill'; target: number; pos: Vec3; crit?: true } | { t: 'bounce'; pos: Vec3; /** The shot's bounce count so far (1 on its first). */ n?: number }
  | { t: 'alert'; target: number; pos: Vec3 } | { t: 'expire'; pos: Vec3 }
  // The player jumped in the air (MotionFlags.doubleJumped); recipe rules on 'onDoubleJump' fire with it.
  | { t: 'doubleJump'; pos: Vec3 }
  | { t: 'effect'; kind: EffectKind; pos: Vec3; radius: number } | { t: 'reload'; s: number } | { t: 'empty' }
  | { t: 'playerHurt'; pips: number; absorbed?: true; /** What hit (caps: 'LASER', 'LAVA', 'CHARGER'; HUD 'HIT · LASER'). */ cause?: string; /** Where it came from (xz used), when known. */ from?: Vec3 } | { t: 'playerMove'; pos: Vec3; vel: Vec3 } | { t: 'cull'; count: number }
  // A raised held shield (Emitter.guard, guard.ts) stopped something at `pos`: `left` blocks remain before it breaks
  // (broke: this one broke it), reflected: the orb went back as the player's shot.
  | { t: 'guard'; pos: Vec3; left: number; broke?: true; reflected?: true }
  // A melee swing (Sim.swing): from the eye along `dir`, `reach` m out across `arcDeg` (full width), `hits` targets cut.
  | { t: 'swing'; pos: Vec3; dir: Vec3; reach: number; arcDeg: number; hits: number }
  // hit.color (Task 16): the hitting shot's recipe look.primary (a plain hex string); absent for
  // effect damage with no shot (explode, shock).
  // hit.crit / kill.crit: a player shot hit the target's weak point (enemies.ts HEAD_ZONES) and
  // dealt × critMultiplier; kill.crit when that hit was the killing blow. Effect damage
  // (explode, shock, burn, zone) and orbiting or airdrop shots never crit.
  // Task 13. playerHurt with absorbed: true = the shield took an enemy hit (no pip lost).
  // blocked: a shield enemy's plate stopped a shot. enemyFire: an enemy fired `count` orbs from `pos`.
  | { t: 'blocked'; target: number; pos: Vec3 } | { t: 'plateBreak'; target: number; pos: Vec3 } | { t: 'enemyFire'; target: number; pos: Vec3; count: number }
  // enemies.ts: enemySpawn = a telegraphed enemy (or a splitling) arrived; `kind` is its real kind
  // (variant ?? kind). enemyWindup = an enemy started a tell (chaser lunge, charger dash, sniper
  // shot) lasting `s` seconds. bossSummon = the boss called `count` swarm. bossPhase = the boss
  // entered phase 2 or 3. Enemy kind on hit/kill: look the target id up in sim.targets (a
  // killed enemy stays there until the next step).
  | { t: 'enemySpawn'; target: number; kind: string; pos: Vec3; rank?: EnemyRank }
  | { t: 'enemyWindup'; target: number; kind: string; s: number }
  | { t: 'bossSummon'; target: number; count: number } | { t: 'bossPhase'; target: number; phase: number }
  // bosses.ts: bossTell = a data-driven boss started winding up `pattern` (its `shape`), firing in
  // `leftS`; pos is where it stands, aim the locked yaw toward the player, points landing x,z pairs.
  // bossAttack = the wind-up ended and the attack fired.
  | { t: 'bossTell'; target: number; pattern: string; shape: string; leftS: number; pos: Vec3; aim: number; points: number[] }
  | { t: 'bossAttack'; target: number; pattern: string }
  // pickup: the player collected pickup `kind` (world.ts DropKind) at `pos`. revive: an extra life was spent
  // (the player is back at `pips`). companion: a companion (`kind`, companions.ts) arrived or left.
  | { t: 'pickup'; kind: string; pos: Vec3 } | { t: 'revive'; pips: number }
  | { t: 'companion'; kind: string; pos: Vec3; gone?: true }
  // matter (sim/matter.ts): puddle / cloud / repel (a patch formed; `<kind>Gone` when it ends), ignite (a fuel
  // patch went up), knockDown / standUp, glue / root, blind, shatter, critter / critterGone / bite, chomp /
  // eatHeal, slam, lunge. `target` names the enemy when there is one.
  | { t: 'matter'; kind: string; pos: Vec3; radius: number; target?: number }
  // trap (sim/traps.ts): a laid trap (shot id `shot`, drawn as that shot) was set down, armed, sprang on
  // enemies within `radius`, or was removed as the oldest past TRAP_MAX (gone).
  | { t: 'trap'; shot: number; state: 'laid' | 'armed' | 'sprung' | 'gone'; pos: Vec3; radius: number };

/** What a contact or flight handler decides for a shot. */
export type ShotFate = 'keep' | 'remove';

/**
 * Where and why a rule trigger fired; passed to `Sim.onTrigger` (Task 8 hook).
 * `depth` is the nesting depth of the recipe whose rules are dispatched (1 = the gun).
 */
export interface TriggerCtx {
  pos: Vec3; dir: Vec3; target?: Target; shot?: Shot; depth: number;
  /** Damage just dealt to `target` (onHit, onKill); read by `shock` and `leech`. */
  damage?: number;
}
