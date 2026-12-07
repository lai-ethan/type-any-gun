// Recipe data types, hard limits, and normalize(): the one gate every recipe
// passes through, whether it came from the matcher, the model, or an edit.
// Pure data code: no three.js, no DOM, no randomness, no clock.

/** melee: a close swing (sim MELEE_REACH_M) that cuts through what it reaches and knocks enemy shots out of the air. */
/** stream: held and continuous like a beam, but a chain of droplets that arc under gravity and take time to arrive. */
export type EmitterKind = 'single' | 'burst' | 'spread' | 'beam' | 'charge' | 'thrown' | 'melee' | 'stream';
export type Flight = 'straight' | 'homing' | 'bouncing' | 'orbiting' | 'boomerang' | 'piercing' | 'sticky'
  | 'phasing' | 'accelerating' | 'airdrop'
  /** Drops to the floor, skids along it with a little friction, rebounds off walls, bowls over what it passes. */
  | 'sliding';
export type Trigger = 'onFire' | 'onHit' | 'onBounce' | 'onKill' | 'onExpire' | 'onTimer' | 'whileHeld'
  | 'onReload' | 'onEmpty' | 'whenLowHealth' | 'whenAirborne' | 'onDamaged'
  // The player's own movement (sim/types.ts PlayerState.motion, set by game/player.ts syncToSim).
  | 'onDash' | 'onJump' | 'onDoubleJump' | 'onLand' | 'onSlide' | 'whileMoving' | 'whileStill' | 'whileSliding'
  // Combat and run events.
  | 'onHeadshot' | 'onMultiKill' | 'onRoomStart' | 'onPickup' | 'onEnemyDeathNear' | 'whenFullHealth' | 'onShieldBreak'
  | 'everyNthShot' | 'onLastShot' | 'onFirstShot' | 'onMiss'
  // Crouching (game/player.ts crouch without a slide) and a run of kills without being hit (rule.n, default 3).
  // The sim fires these (sim/effects.ts): on the crouch press, twice a second while crouched, on every nth kill unhit.
  | 'onCrouch' | 'whileCrouching' | 'onKillStreak'
  // Aiming down sights (FireInput.ads, right mouse): twice a second while the sights are up.
  | 'whileAiming'
  // Always on while the gun is equipped (refreshed twice a second): passives such as "makes me faster".
  | 'always';
export type EffectKind = 'spawn' | 'explode' | 'freeze' | 'burn' | 'shock' | 'pull' | 'push' | 'swap' | 'shrink'
  | 'grow' | 'slowTime' | 'split' | 'teleport' | 'heal' | 'shield' | 'zone' | 'charm' | 'damageBoost' | 'rateBoost'
  | 'recoilJump' | 'ricochet' | 'leech' | 'mark' | 'gravityFlip' | 'confetti'
  // On the player (sim.player.mods and friends; see sim/effect-handlers.ts).
  | 'speedBoost' | 'jumpBoost' | 'lowGravitySelf' | 'glide' | 'jetpack' | 'dashReset' | 'dashBoost' | 'ammoRefill'
  | 'reloadBoost' | 'maxPipUp' | 'extraLife' | 'invisibility' | 'growSelf' | 'shrinkSelf' | 'invulnerable' | 'magnet'
  | 'scoreMult' | 'thorns' | 'armor' | 'rampDamage' | 'rocketJump' | 'grapple' | 'blink'
  // On enemies and the world.
  | 'dropPickup' | 'luck' | 'slowEnemies' | 'stunDance' | 'polymorph' | 'fear' | 'corpseExplode' | 'chainOnDeath'
  | 'gravityWorld' | 'freezeTime' | 'reveal' | 'enlarge' | 'launchEnemy' | 'yank' | 'bounty'
  // Companions (sim/companions.ts).
  | 'summonDrone' | 'summonPet' | 'summonTurret' | 'summonOrbs' | 'summonDecoy'
  // Matter and creatures (sim/matter.ts): what a THING does when it lands or touches.
  | 'knockDown' | 'glue' | 'repelAura' | 'shatter' | 'puddle' | 'gasCloud' | 'poison' | 'blind' | 'critter' | 'eat' | 'slam';

export interface Emitter {
  kind: EmitterKind; rate: number; count: number; spreadDeg: number;
  magazine: number; reloadS: number; chargeS: number; kick: number; selfDamage: number;
  /**
   * 0-1: the lower the player's health, the faster the gun fires and the harder its
   * shots hit, up to (1 + desperation)× at one pip. Optional for older callers that
   * build emitters by hand; normalize always sets it (0 when absent).
   */
  desperation?: number;
  /** 0-1: shots leave the muzzle bent toward the nearest enemy's head within a cone of 15° × aimAssist. Absent = 0. */
  aimAssist?: number;
  /** 1-4: aiming down sights (FireInput.ads) zooms the view this much and tightens the spread. Absent = 1 (no scope). */
  zoom?: number;
  /** 1 or 2: two guns, one per hand, firing alternately (each pull is from the other hand, at 1.8× the rate). Absent = 1. */
  hands?: number;
  /** 0-2: weak-point hits deal (1 + critBonus) × the usual crit multiplier. Absent = 0. */
  critBonus?: number;
  /** 0 or 1: each shot also has a twin fired straight backwards (no onFire rules on it). Absent = 0. */
  rear?: number;
  /** 0 or 1: a ring: each pull's `count` shots leave evenly all the way around the player (level with the aim). Absent = 0. */
  ring?: number;
  /** 0-6 m: a melee swing first dashes the player this far toward the enemy nearest the crosshair (bites, tackles). Absent = 0. */
  lunge?: number;
  /**
   * 1: a laid trap (landmine, bear trap, tripwire): each pull sets one down at the player's feet (or throws it a
   * short way), it arms after TRAP_ARM_S, waits, and springs when an enemy comes near, doing its on-hit rules to
   * everything in reach. At most TRAP_MAX_LIVE wait at once (the oldest goes). Absent = an ordinary gun.
   */
  trap?: 1;
  /**
   * 1-2: a held shield (sim GUARD_*): while the player holds aim (right mouse) or crouches it is raised and
   * stops enemy shots and contact hits from the front; GUARD_HITS blocks break it until it re-arms. 2: it
   * also sends the shots it stops back at the enemies. Works on any gun (it keeps firing). Absent = none.
   */
  guard?: number;
  /** 1.2-8 m: how far a melee swing reaches (a spear's thrust, a whip's lash). Melee only. Absent = MELEE_REACH_M. */
  reach?: number;
  /**
   * 1: a blade under the barrel (a bayonet): a pull with an enemy within BAYONET_REACH_M in front stabs it
   * instead of shooting (no round spent). Not on a melee weapon. Absent = none.
   */
  bayonet?: number;
}
/**
 * wave: an expanding arc of sound that sweeps through every enemy once and pushes it.
 * `model` (optional): the payload's look as a compact descriptor (recipe/model.ts), drawn instead of the glyph.
 */
export interface Projectile {
  shape: 'sphere' | 'cube' | 'shard' | 'disc' | 'glyph' | 'wave'; glyph: string;
  speed: number; size: number; gravity: number; lifeS: number; damage: number; flight: Flight[];
  model?: string;
  /**
   * What the shot IS, as a plain noun ("anvil", "hot dog", "wasp", "yo-yo"): a key the renderer may draw a
   * hand-made model for (shotmodels.ts findShotModel by noun) before falling back to `model` or the glyph.
   */
  thing?: string;
  /** 1-10: how many times a bouncing shot bounces before the next surface ends it ("bounces 3 times"). Absent = MAX_BOUNCES. */
  bounces?: number;
}
/**
 * `fuel` (optional, 1): the puddle, cloud or zone this effect leaves is flammable: fire touching it
 * sets it off (an explosion of its radius and a burn). Absent: not flammable.
 */
export interface Effect {
  kind: EffectKind; power: number; radius: number; durationS: number;
  count: number; child?: Recipe; fuel?: 1;
  /**
   * What the area this effect leaves is (optional, a lowercase noun: 'black hole', 'lava', 'tar'), for the
   * renderer to draw it as that thing; one that does not know it draws the effect's usual look.
   */
  thing?: string;
}
/**
 * `n` (2-20, optional): the rule fires only on every n-th time its trigger happens ("every 3 kills",
 * "every third shot"); everyNthShot uses n (default 3) for its shots.
 */
/** Akimbo (emitter.hands 2) fires this much faster: the hands take turns. */
export const AKIMBO_RATE = 1.25;

/**
 * `of` (optional): where the rule came from. 'thing': what the gun shoots or is (a rocket's blast, a bee's
 * sting, a weapon noun's own rule), replaced when an edit makes it a different thing; absent: a mechanic
 * the player typed ("explodes on kill"), kept through such edits. 'arch': a weapon noun's own rule (a rocket
 * launcher's blast), replaced when an edit names another weapon or another thing.
 */
export interface Rule { trigger: Trigger; effect: Effect; everyS: number; n?: number; of?: 'thing' | 'arch' }
export interface Look {
  name: string; primary: string; secondary: string;
  sound: 'thump' | 'zap' | 'pew' | 'boom' | 'whir' | 'chime'; recoil: 'snap' | 'heavy' | 'float' | 'none';
  /** blade, hammer, fist and saw are melee bodies (a sword, a hammer, a glove, a chainsaw). */
  body: 'pistol' | 'long' | 'wide' | 'orb' | 'blocky' | 'blade' | 'hammer' | 'fist' | 'saw';
  /** Optional hints from the concept reading: what the player holds (HOLD_KINDS), the shot's trail and impact flavour. */
  hold?: Hold; trail?: TrailKind; impact?: ImpactKind;
  /** 1: the gun and its shots glow (emissive) in the dark. */
  glow?: 1;
  /** 1: an "invisible" gun: drawn nearly see-through (a faint outline), its shots too. Look only. */
  faint?: 1;
  /** 1: silenced: a muffled shot sound, and enemies are alerted by the shots only close by (sim SILENT_ALERT_M). */
  silent?: 1;
  /** 0.4-3: how big the gun and its shot models are drawn, relative to normal ("make it huge"). Absent = 1. */
  scale?: number;
  /**
   * The creature or machine a companion gun summons, as a plain noun ("dog", "golden retriever", "shark", "drone",
   * "turret"): what the renderer draws its companions as. Absent: no companion of its own.
   */
  companion?: string;
  /**
   * The weapon class the player named, as the silhouette the hand holds (FRAME_KINDS: a revolver's cylinder,
   * a bolt rifle's handle, a bow's limbs). Set by the interpreter from the typed weapon noun; absent: the
   * renderer picks a family from what the gun does.
   */
  frame?: Frame;
  /** 1-8: how many barrels the gun shows ("double barrel", "3 more barrels"). Absent: the frame's own. */
  barrels?: number;
  /** Attachments typed (ATTACH_KINDS): drawn on the gun, each one visible. */
  attach?: Attach[];
  /** The typed thing the gun IS ("rubber duck cannon", "vacuum gun", "mirror gun"): drawn as the gun's body. */
  object?: string;
  /** 1: the colours were typed (the hand shows them as they are); 2: rainbow (every part its own hue). */
  paint?: 1 | 2;
}
export type Frame = 'pistol' | 'revolver' | 'smg' | 'rifle' | 'bolt' | 'sniper' | 'shotgun' | 'double' | 'pump' | 'minigun'
  | 'launcher' | 'bow' | 'crossbow' | 'flamer' | 'staff' | 'wand';
export const FRAME_KINDS: readonly Frame[] = ['pistol', 'revolver', 'smg', 'rifle', 'bolt', 'sniper', 'shotgun', 'double', 'pump', 'minigun',
  'launcher', 'bow', 'crossbow', 'flamer', 'staff', 'wand'];
export type Attach = 'scope' | 'drum' | 'bayonet' | 'silencer' | 'laser';
export const ATTACH_KINDS: readonly Attach[] = ['scope', 'drum', 'bayonet', 'silencer', 'laser'];
export type Hold = 'launcher' | 'gun' | 'cannon' | 'sprayer' | 'hose' | 'hands' | 'teeth' | 'glove' | 'boot' | 'held' | 'wand' | 'bow'
  | 'blade' | 'hammer' | 'whip' | 'megaphone' | 'box' | 'none'
  /** A companion's caller: a dog whistle, a drone or turret remote. A held shield (a block). */
  | 'whistle' | 'remote' | 'shield';
export type TrailKind = 'none' | 'drips' | 'stink' | 'sparkle' | 'fire' | 'frost' | 'spark' | 'smoke' | 'bubbles' | 'confetti'
  | 'leaves' | 'feathers' | 'dust' | 'hearts' | 'notes';
export type ImpactKind = 'splat' | 'shatter' | 'puff' | 'bonk' | 'slice' | 'scorch' | 'zap' | 'blast' | 'crunch' | 'splash'
  | 'poof' | 'squish' | 'ring' | 'pop';
export interface Recipe {
  v: 1; emitter: Emitter; projectile: Projectile; rules: Rule[];
  look: Look; description: string;
  /**
   * The weapon class a weapon noun gave the gun ('sniper', 'shotgun' ...; see balance CLASS_BOUNDS): fitting
   * and calibration keep its magazine, reload, rate and spread inside that class's sane ranges. Absent: no class.
   */
  cls?: string;
  /** The gun before the last change ("undo" goes back to it). At most UNDO_DEPTH levels are kept. */
  undo?: Recipe;
  /** The words the reading guessed from (a made-up word, a theme), as the description says them: '"tuesday"'. */
  guess?: string;
}

/** Changes "undo" can walk back. */
export const UNDO_DEPTH = 5;
/** What a class name may be. */
const CLS_RE = /^[a-z]{2,16}$/;

/**
 * A charge emitter always takes at least this long to charge, so it is a wind-up the
 * player feels, not a single shot with a flicker of a bar. It is LIMITS.chargeS's floor;
 * other emitters ignore chargeS and keep it anywhere from 0.
 */
export const CHARGE_MIN_S = 0.6;
/**
 * A charge emitter's shot may hit this hard (LIMITS.damage caps every other gun's): a
 * charged shot that must keep its wind-up buys its damage per second with harder shots
 * (see balance/range.ts, calibrate).
 */
/** A charge gun winds up at most this long unless the player typed a time; up to it, it fires by itself at full charge. */
export const CHARGE_AUTO_S = 1.2;
export const CHARGE_DAMAGE_MAX = 225;

export const LIMITS = {
  rate: [0.2, 20], count: [1, 24], spreadDeg: [0, 60], magazine: [1, 200],
  reloadS: [0.2, 8], chargeS: [CHARGE_MIN_S, 6], kick: [0, 1], selfDamage: [0, 2], desperation: [0, 1], speed: [2, 120], size: [0.05, 3],
  gravity: [-0.5, 2], lifeS: [0.1, 10], damage: [0, 100], power: [0, 1], radius: [0, 12], durationS: [0, 10],
  effectCount: [1, 12], everyS: [0.2, 10], ruleN: [2, 20], aimAssist: [0, 1], zoom: [1, 4], hands: [1, 2], critBonus: [0, 2], rear: [0, 1], ring: [0, 1], lunge: [0, 6], maxRules: 8, maxDepth: 3, maxLive: 400,
  scale: [0.4, 3], guard: [0, 2], reach: [1.2, 8], bayonet: [0, 1], bounces: [1, 10], barrels: [1, 8],
} as const;

export const STARTER: Recipe = {
  v: 1,
  emitter: { kind: 'single', rate: 4, count: 1, spreadDeg: 0, magazine: 12, reloadS: 1.2, chargeS: 0, kick: 0.3, selfDamage: 0, desperation: 0 },
  projectile: { shape: 'sphere', glyph: '', speed: 60, size: 0.15, gravity: 0, lifeS: 2, damage: 12, flight: ['straight'] },
  rules: [],
  look: { name: 'Starter Pistol', primary: '#e8e8e8', secondary: '#ff5a36', sound: 'pew', recoil: 'snap', body: 'pistol' },
  description: 'A plain pistol.',
};

// Values used for effect and rule fields the input leaves out.
const EFFECT_DEFAULTS = { power: 0.5, radius: 3, durationS: 2, count: 1 } as const;
const EVERY_S_DEFAULT = 1;
const NAME_MAX = 40;
const GLYPH_MAX = 2;

// Runtime allow-lists, one entry per member of each union.
export const EMITTER_KINDS: readonly EmitterKind[] = ['single', 'burst', 'spread', 'beam', 'charge', 'thrown', 'melee', 'stream'];
export const FLIGHT_KINDS: readonly Flight[] = ['straight', 'homing', 'bouncing', 'orbiting', 'boomerang', 'piercing', 'sticky',
  'phasing', 'accelerating', 'airdrop', 'sliding'];
export const TRIGGER_KINDS: readonly Trigger[] = ['onFire', 'onHit', 'onBounce', 'onKill', 'onExpire', 'onTimer', 'whileHeld',
  'onReload', 'onEmpty', 'whenLowHealth', 'whenAirborne', 'onDamaged',
  'onDash', 'onJump', 'onDoubleJump', 'onLand', 'onSlide', 'whileMoving', 'whileStill', 'whileSliding',
  'onHeadshot', 'onMultiKill', 'onRoomStart', 'onPickup', 'onEnemyDeathNear', 'whenFullHealth', 'onShieldBreak',
  'everyNthShot', 'onLastShot', 'onFirstShot', 'onMiss', 'onCrouch', 'whileCrouching', 'onKillStreak', 'whileAiming', 'always'];
export const EFFECT_KINDS: readonly EffectKind[] = ['spawn', 'explode', 'freeze', 'burn', 'shock', 'pull', 'push', 'swap',
  'shrink', 'grow', 'slowTime', 'split', 'teleport', 'heal', 'shield', 'zone', 'charm', 'damageBoost', 'rateBoost',
  'recoilJump', 'ricochet', 'leech', 'mark', 'gravityFlip', 'confetti',
  'speedBoost', 'jumpBoost', 'lowGravitySelf', 'glide', 'jetpack', 'dashReset', 'dashBoost', 'ammoRefill',
  'reloadBoost', 'maxPipUp', 'extraLife', 'invisibility', 'growSelf', 'shrinkSelf', 'invulnerable', 'magnet',
  'scoreMult', 'thorns', 'armor', 'rampDamage', 'rocketJump', 'grapple', 'blink',
  'dropPickup', 'luck', 'slowEnemies', 'stunDance', 'polymorph', 'fear', 'corpseExplode', 'chainOnDeath',
  'gravityWorld', 'freezeTime', 'reveal', 'enlarge', 'launchEnemy', 'yank', 'bounty',
  'summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy',
  'knockDown', 'glue', 'repelAura', 'shatter', 'puddle', 'gasCloud', 'poison', 'blind', 'critter', 'eat', 'slam'];
/** The matter and creature effects (sim/matter.ts); the tagger's model is not offered them (its prompt stays short). */
export const MATTER_KINDS: readonly EffectKind[] = ['knockDown', 'glue', 'repelAura', 'shatter', 'puddle', 'gasCloud', 'poison', 'blind', 'critter', 'eat', 'slam'];
/** Effects that leave an area on the ground or in the air, which can say what it is (Effect.thing). */
export const AREA_KINDS: readonly EffectKind[] = ['zone', 'puddle', 'gasCloud', 'pull'];
/** Effects that leave something that can carry `fuel`. */
export const FUEL_KINDS: readonly EffectKind[] = ['puddle', 'gasCloud', 'zone'];
/** The effects that summon a companion (sim/companions.ts). */
export const SUMMON_KINDS: readonly EffectKind[] = ['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy'];
export const SHAPE_KINDS: readonly Projectile['shape'][] = ['sphere', 'cube', 'shard', 'disc', 'glyph', 'wave'];
export const HOLD_KINDS: readonly Hold[] = ['launcher', 'gun', 'cannon', 'sprayer', 'hose', 'hands', 'teeth', 'glove', 'boot', 'held', 'wand', 'bow',
  'blade', 'hammer', 'whip', 'megaphone', 'box', 'none', 'whistle', 'remote', 'shield'];
export const TRAIL_KINDS: readonly TrailKind[] = ['none', 'drips', 'stink', 'sparkle', 'fire', 'frost', 'spark', 'smoke', 'bubbles', 'confetti',
  'leaves', 'feathers', 'dust', 'hearts', 'notes'];
export const IMPACT_KINDS: readonly ImpactKind[] = ['splat', 'shatter', 'puff', 'bonk', 'slice', 'scorch', 'zap', 'blast', 'crunch', 'splash',
  'poof', 'squish', 'ring', 'pop'];
/** A model descriptor (recipe/model.ts): at most this long, of these characters. */
export const MODEL_MAX = 40;
const MODEL_RE = /^[a-z0-9:.#-]+$/;
/** A thing or companion noun: a few lower-case words (hyphens allowed: "yo-yo"). */
const NOUN_RE = /^[a-z][a-z -]{0,22}[a-z]$/;
const noun = (x: unknown): string | undefined => (typeof x === 'string' && NOUN_RE.test(x) && !/ {2}/.test(x) ? x : undefined);
export const SOUND_KINDS: readonly Look['sound'][] = ['thump', 'zap', 'pew', 'boom', 'whir', 'chime'];
export const RECOIL_KINDS: readonly Look['recoil'][] = ['snap', 'heavy', 'float', 'none'];
export const BODY_KINDS: readonly Look['body'][] = ['pistol', 'long', 'wide', 'orb', 'blocky', 'blade', 'hammer', 'fist', 'saw'];


const HEX_COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

type Obj = Record<string, unknown>;

function isObj(x: unknown): x is Obj {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

function asObj(x: unknown): Obj {
  return isObj(x) ? x : {};
}

function num(x: unknown, fallback: number, [lo, hi]: readonly [number, number], integer = false): number {
  const n = typeof x === 'number' && Number.isFinite(x) ? x : fallback;
  const clamped = Math.min(hi, Math.max(lo, n));
  return integer ? Math.round(clamped) : clamped;
}

function oneOf<T extends string>(x: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(x as T) ? (x as T) : fallback;
}

/** First `max` characters by code point, so emoji are never split. */
function cut(s: string, max: number): string {
  return Array.from(s).slice(0, max).join('');
}

function colour(x: unknown, fallback: string): string {
  return typeof x === 'string' && HEX_COLOUR.test(x) ? x : fallback;
}

function normalizeEmitter(input: unknown): Emitter {
  const e = asObj(input);
  const d = STARTER.emitter;
  const kind = oneOf(e.kind, EMITTER_KINDS, d.kind);
  return {
    kind,
    rate: num(e.rate, d.rate, LIMITS.rate),
    count: num(e.count, d.count, LIMITS.count, true),
    spreadDeg: num(e.spreadDeg, d.spreadDeg, LIMITS.spreadDeg),
    magazine: num(e.magazine, d.magazine, LIMITS.magazine, true),
    reloadS: num(e.reloadS, d.reloadS, LIMITS.reloadS),
    // A charge emitter with no charge time would fire like a single shot with no charge bar.
    chargeS: num(e.chargeS, d.chargeS, kind === 'charge' ? LIMITS.chargeS : [0, LIMITS.chargeS[1]]),
    kick: num(e.kick, d.kick, LIMITS.kick),
    selfDamage: num(e.selfDamage, d.selfDamage, LIMITS.selfDamage),
    desperation: num(e.desperation, 0, LIMITS.desperation),
    // Handling passives are written only when they do something, so older recipes keep their shape.
    ...passive('aimAssist', e.aimAssist, 0, LIMITS.aimAssist),
    ...passive('zoom', e.zoom, 1, LIMITS.zoom),
    ...passive('hands', e.hands, 1, LIMITS.hands, true),
    ...passive('critBonus', e.critBonus, 0, LIMITS.critBonus),
    ...passive('rear', e.rear, 0, LIMITS.rear, true),
    ...passive('ring', kind === 'melee' || kind === 'beam' || kind === 'stream' ? undefined : e.ring, 0, LIMITS.ring, true),
    ...passive('lunge', kind === 'melee' ? e.lunge : undefined, 0, LIMITS.lunge),
    ...(e.trap === 1 && kind !== 'melee' && kind !== 'beam' && kind !== 'stream' ? { trap: 1 as const } : {}),
    ...passive('guard', e.guard, 0, LIMITS.guard, true),
    ...(kind === 'melee' && typeof e.reach === 'number' && Number.isFinite(e.reach) ? { reach: num(e.reach, 3.2, LIMITS.reach) } : {}),
    ...passive('bayonet', kind === 'melee' ? undefined : e.bayonet, 0, LIMITS.bayonet, true),
  };
}

/** `{ [key]: value }` clamped to `lim`, or `{}` when the value is missing or the neutral `none`. */
function passive(key: string, x: unknown, none: number, lim: readonly [number, number], integer = false): Record<string, number> {
  if (typeof x !== 'number' || !Number.isFinite(x)) return {};
  const v = num(x, none, lim, integer);
  return v === none ? {} : { [key]: v };
}

/**
 * Heavy single-shot classes (Recipe.cls) whose one shot may hit past LIMITS.damage: a sniper or a
 * rocket keeps hitting like one at late rooms instead of turning into a bullet hose to make its dps.
 */
export const CLASS_DAMAGE_MAX: Readonly<Record<string, number>> = {
  magnum: 160, sniper: 200, launcher: 160, bow: 160, railgun: 200, cannon: 200, harpoon: 160,
};

/**
 * The damage range of a shot fired by an emitter of `kind`: a charge emitter's goes to CHARGE_DAMAGE_MAX,
 * a heavy class's (`cls`) to CLASS_DAMAGE_MAX.
 */
export function damageLimits(kind: EmitterKind, cls?: string): readonly [number, number] {
  const heavy = cls !== undefined && Object.hasOwn(CLASS_DAMAGE_MAX, cls) ? CLASS_DAMAGE_MAX[cls]! : 0;
  const top = Math.max(kind === 'charge' ? CHARGE_DAMAGE_MAX : LIMITS.damage[1], heavy);
  return top === LIMITS.damage[1] ? LIMITS.damage : [LIMITS.damage[0], top];
}

function normalizeProjectile(input: unknown, kind: EmitterKind, cls?: string): Projectile {
  const p = asObj(input);
  const d = STARTER.projectile;
  const flight: Flight[] = [];
  if (Array.isArray(p.flight)) {
    for (const f of p.flight) {
      if (FLIGHT_KINDS.includes(f as Flight) && !flight.includes(f as Flight)) flight.push(f as Flight);
    }
  }
  return {
    shape: oneOf(p.shape, SHAPE_KINDS, d.shape),
    glyph: typeof p.glyph === 'string' ? cut(p.glyph, GLYPH_MAX) : d.glyph,
    speed: num(p.speed, d.speed, LIMITS.speed),
    size: num(p.size, d.size, LIMITS.size),
    gravity: num(p.gravity, d.gravity, LIMITS.gravity),
    lifeS: num(p.lifeS, d.lifeS, LIMITS.lifeS),
    damage: num(p.damage, d.damage, damageLimits(kind, cls)),
    flight: flight.length > 0 ? flight : [...d.flight],
    // A model descriptor is kept only when it is well formed, so old recipes and stray text load unchanged.
    ...(typeof p.model === 'string' && p.model.length > 0 && p.model.length <= MODEL_MAX && MODEL_RE.test(p.model) ? { model: p.model } : {}),
    ...(noun(p.thing) ? { thing: noun(p.thing)! } : {}),
    ...(typeof p.bounces === 'number' && Number.isFinite(p.bounces) ? { bounces: num(p.bounces, 4, LIMITS.bounces, true) } : {}),
  };
}

/** Returns null for a rule that cannot be repaired (unknown trigger or effect kind). */
function normalizeRule(input: unknown, depth: number): Rule | null {
  if (!isObj(input) || !isObj(input.effect)) return null;
  const trigger = input.trigger as Trigger;
  const e = input.effect;
  const kind = e.kind as EffectKind;
  if (!TRIGGER_KINDS.includes(trigger) || !EFFECT_KINDS.includes(kind)) return null;
  const effect: Effect = {
    kind,
    power: num(e.power, EFFECT_DEFAULTS.power, LIMITS.power),
    radius: num(e.radius, EFFECT_DEFAULTS.radius, LIMITS.radius),
    durationS: num(e.durationS, EFFECT_DEFAULTS.durationS, LIMITS.durationS),
    count: num(e.count, EFFECT_DEFAULTS.count, LIMITS.effectCount, true),
  };
  if (e.fuel === 1 && FUEL_KINDS.includes(kind)) effect.fuel = 1;
  if (typeof e.thing === 'string' && AREA_KINDS.includes(kind)) {
    const thing = e.thing.toLowerCase().replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (thing) effect.thing = thing;
  }
  // Children only belong to spawn, and the recipe at maxDepth may not have one.
  if (kind === 'spawn' && isObj(e.child) && depth < LIMITS.maxDepth) {
    effect.child = normalizeRecipe(e.child, depth + 1);
  }
  const rule: Rule = { trigger, effect, everyS: num(input.everyS, EVERY_S_DEFAULT, LIMITS.everyS) };
  if (typeof input.n === 'number' && Number.isFinite(input.n) && input.n >= 2) rule.n = num(input.n, 3, LIMITS.ruleN, true);
  else if (trigger === 'everyNthShot') rule.n = 3;
  if (input.of === 'thing' || input.of === 'arch') rule.of = input.of;
  return rule;
}

function normalizeLook(input: unknown): Look {
  const l = asObj(input);
  const d = STARTER.look;
  // Trim, cut, then trim again so a cut that ends on a space is still stable.
  const name = typeof l.name === 'string' ? cut(l.name.trim(), NAME_MAX).trim() : '';
  return {
    name: name || d.name,
    primary: colour(l.primary, d.primary),
    secondary: colour(l.secondary, d.secondary),
    sound: oneOf(l.sound, SOUND_KINDS, d.sound),
    recoil: oneOf(l.recoil, RECOIL_KINDS, d.recoil),
    body: oneOf(l.body, BODY_KINDS, d.body),
    ...(HOLD_KINDS.includes(l.hold as Hold) ? { hold: l.hold as Hold } : {}),
    ...(TRAIL_KINDS.includes(l.trail as TrailKind) && l.trail !== 'none' ? { trail: l.trail as TrailKind } : {}),
    ...(IMPACT_KINDS.includes(l.impact as ImpactKind) ? { impact: l.impact as ImpactKind } : {}),
    ...(l.glow === 1 ? { glow: 1 as const } : {}),
    ...(l.faint === 1 ? { faint: 1 as const } : {}),
    ...(l.silent === 1 ? { silent: 1 as const } : {}),
    ...passive('scale', l.scale, 1, LIMITS.scale),
    ...(noun(l.companion) ? { companion: noun(l.companion)! } : {}),
    ...(FRAME_KINDS.includes(l.frame as Frame) ? { frame: l.frame as Frame } : {}),
    ...(typeof l.barrels === 'number' && Number.isFinite(l.barrels) ? { barrels: num(l.barrels, 1, LIMITS.barrels, true) } : {}),
    ...(Array.isArray(l.attach) && l.attach.some((a) => ATTACH_KINDS.includes(a as Attach))
      ? { attach: ATTACH_KINDS.filter((a) => (l.attach as unknown[]).includes(a)) } : {}),
    ...(noun(l.object) ? { object: noun(l.object)! } : {}),
    ...(l.paint === 1 || l.paint === 2 ? { paint: l.paint } : {}),
  };
}

/** `depth` is 1 for the top-level recipe, 2 for its spawn children, and so on. */
function normalizeRecipe(input: unknown, depth: number): Recipe {
  const r = asObj(input);
  const rules: Rule[] = [];
  if (Array.isArray(r.rules)) {
    for (const raw of r.rules) {
      if (rules.length >= LIMITS.maxRules) break;
      const rule = normalizeRule(raw, depth);
      // At most one cosmetic rule (confetti): it does nothing, so a second says nothing new (C12).
      if (rule && rule.effect.kind === 'confetti' && rules.some((x) => x.effect.kind === 'confetti')) continue;
      if (rule) rules.push(rule);
    }
  }
  const emitter = normalizeEmitter(r.emitter);
  const out: Recipe = {
    v: 1,
    emitter,
    projectile: normalizeProjectile(r.projectile, emitter.kind, typeof r.cls === 'string' && CLS_RE.test(r.cls) ? r.cls : undefined),
    rules,
    look: normalizeLook(r.look),
    description: typeof r.description === 'string' ? r.description : STARTER.description,
  };
  if (typeof r.cls === 'string' && CLS_RE.test(r.cls)) out.cls = r.cls;
  if (depth === 1 && typeof r.guess === 'string' && r.guess.trim() !== '') out.guess = cut(r.guess.trim(), 60);
  // A companion is named only while something summons it.
  if (out.look.companion !== undefined && !rules.some((x) => SUMMON_KINDS.includes(x.effect.kind))) delete out.look.companion;
  // Only the gun itself keeps a history, and only UNDO_DEPTH changes of it.
  if (depth === 1 && isObj(r.undo) && undoDepth > 0) {
    undoDepth--;
    try { out.undo = normalizeRecipe(r.undo, 1); } finally { undoDepth++; }
  }
  return out;
}
let undoDepth = UNDO_DEPTH;

/**
 * Turns anything into a valid Recipe: missing or invalid fields come from STARTER,
 * numbers are clamped to LIMITS (a charge emitter's chargeS to at least CHARGE_MIN_S and its
 * shot's damage to CHARGE_DAMAGE_MAX), unknown rules are dropped, nesting stops at
 * LIMITS.maxDepth. Never throws; always returns a fresh object.
 */
export function normalize(input: unknown): Recipe {
  try {
    return normalizeRecipe(input, 1);
  } catch {
    return normalizeRecipe(STARTER, 1);
  }
}
