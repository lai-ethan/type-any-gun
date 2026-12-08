// The enemies as blocky, animated robots, one rig per living enemy:
//   chaser  "Hound"   four-legged runner, visor eye, snapping jaw; trots, lunges when close;
//   shooter "Spotter" hovering cube with one big lens and twin thrusters; the lens
//                     swells and a charge ball grows before each shot, then it recoils;
//   shield  "Bulwark" stomping two-legged tank behind a glowing plate; pulls the plate
//                     back before a contact slam; the plate flashes when it blocks;
//   swarm   "Mite"    buzzing bug drone with flapping wings; vibrates and glows red
//                     while winding up a sting;
//   boss    "Warden"  huge crowned block with a ring of 12 emitters (one per orb of
//                     its burst) that glow up before a burst; side armour opens, the
//                     top hatch glows before it spawns swarm. Phase 2: armour blown
//                     open, orange glow, smoking, bigger thrusters. Phase 3: white-hot
//                     eye, red-hot pulsing hull, crown blazing, sparks pouring off.
// Variants have their own bodies (built at their own radius) on their base kind's
// animation (they provide the same named parts):
//   bomber  "Mortar"   squat wide hover-hull with a big mortar tube and racked shells;
//   sniper  "Longshot" tall thin column with one red lens and a 1.5 m barrel;
//   healer  "Mender"   floating diamond core inside a spinning ring, a green cross on top;
//   splitter           two-lobed hound with a glowing seam down the middle, twin visors;
//   charger "Ram"      low heavy wedge behind a glowing ram plate and forward horns;
//   splitling "Shard"  a tumbling pink crystal with stubby wings.
// Elites wear a gold band and a gold chevron overhead; mini-bosses a crown too.
// Darkness: every robot's eye gets a glowing halo.
// All: spawn-in beam and pop, hit flash and squash, stagger lean on knockback,
// a blob shadow, status looks (ice shell, flames, charm pink, float lilac, a red
// mark reticle), the close-to-camera fade, and a death that snaps: a white flash
// for a few frames, then a burst of chunks and sparks. Far away a robot glows a
// little and wears an outline in the room's outline colour (theme.enemyOutline),
// a constant few pixels thick, so it reads against bright rooms. Hit sizes come from the sim (radius, hover
// height): the rigs are built in metres for the kind's standard radius and
// scaled by the live radius (shrink).

import * as THREE from 'three';
import type { SimEvent, Target } from '../../sim/types';
import {
  BOSS_GAP_EXTRA, CONTACT_SLACK, MIN_GAP, PLAYER_RADIUS, CHARGE_TELL_S, CONTACT_WINDUP_S, ENEMY_BODY, ENEMY_STATS, HEAD_ZONES, KNOCKBACK_S, LUNGE_TELL_S, MAX_ENEMIES, SNIPER_TELL_S, headZone, kindOf,
  type EnemyKind, type SpawnKind,
} from '../../sim/enemies';
import type { Vec3 } from '../../sim/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { closeFade, enemyFar01, outlineMetres } from './feel';
import { sharedFx, type SharedFx } from './particles';
import { impactFx } from './impacts';
import { overLava } from './impactpool';
import { LAVA_DROP } from './hazards';
import { Spring } from './spring';
import {
  DEATH_STYLE_S, ENEMY_STATES, LAUNCH_LIFT_M, deathStyle, easeWeight, gaitAdvance, gaitAmplitude, gaitBob, hipAngle, hitShove, kneeAngle,
  leanFor, shoveStrength, bigHit, BIG_HIT_FLASH_S, HIT_FLASH_S, zeroPose, type DeathStyle, type Gait, type StatePose,
} from './rigmotion';
import { animateCritter, buildCritter } from './critters';
import {
  BOSS_BLOW_S, BOSS_DEATH_S, BOSS_INTRO_CUES, BOSS_INTRO_S, BOSS_PALETTES, BOSS_PHASE_LOOK, BOSS_PHASE_S, RIG_BOX, actSeconds, bossAnchor, buildBossRig, deathPlateAt,
  mindArm, newBossAnim, poseBoss, poseBossDeath, type BossAnim, type BossLook, type BossPlate, type BossRig, type PoseOut,
} from './bossrigs';
import { BossFx } from './bossfx';
import { animateTrims, dressTrims, type Trims } from './enemytrims';

export const ROBOT_COLORS: Record<EnemyKind, { body: number; dark: number; eye: number; glow: number }> = {
  chaser: { body: 0xff5a3c, dark: 0x2a2d38, eye: 0xfff04a, glow: 0xffb020 },
  shooter: { body: 0x8a5cff, dark: 0x262238, eye: 0x4affe8, glow: 0xff8a30 },
  shield: { body: 0x5f7590, dark: 0x22262e, eye: 0xff9a2a, glow: 0x4ad8ff },
  swarm: { body: 0xb8e830, dark: 0x1e2a10, eye: 0xff3a3a, glow: 0xffe040 },
  boss: { body: 0xb02040, dark: 0x1e1418, eye: 0xffe04a, glow: 0xff4a9a },
};

/** Variants borrow a base body (Target.kind) and get their own colours and a part or two. */
export const VARIANT_COLORS: Partial<Record<SpawnKind, { body: number; dark: number; eye: number; glow: number }>> = {
  bomber: { body: 0xff9a2a, dark: 0x3a2618, eye: 0xffffff, glow: 0xff4a1a },
  sniper: { body: 0x2ac8b8, dark: 0x16302c, eye: 0xff2a2a, glow: 0xff2a2a },
  splitter: { body: 0xe040c0, dark: 0x2a1228, eye: 0xfff04a, glow: 0xff9af0 },
  splitling: { body: 0xff8ae0, dark: 0x2a1228, eye: 0xfff04a, glow: 0xff9af0 },
  charger: { body: 0x9a2a20, dark: 0x1a1414, eye: 0xffd02a, glow: 0xff6a1a },
  healer: { body: 0x4ae08a, dark: 0x163022, eye: 0xffffff, glow: 0x7affb0 },
};

/** A soft round glow, shared by every eye halo (darkness). */
let haloTex: THREE.Texture | null = null;
function haloTexture(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  return haloTex;
}

/** The look of each boss phase: glow and eye colours, armour opening, thruster size, spin. */
export const BOSS_PHASES: Record<1 | 2 | 3, { glow: number; eye: number; open: number; flame: number; spin: number }> = {
  1: { glow: 0xff4a9a, eye: 0xffe04a, open: 0, flame: 1, spin: 0.4 },
  2: { glow: 0xff8a1a, eye: 0xffb030, open: 0.35, flame: 1.6, spin: 1.2 },
  3: { glow: 0xff2a2a, eye: 0xffffff, open: 0.6, flame: 2.3, spin: 2.6 },
};

/** Seconds of the death swell before a robot bursts. */
export const DEATH_S: Record<EnemyKind, number> = { chaser: 0.06, shooter: 0.06, shield: 0.08, swarm: 0.04, boss: 0.7 };
/** Height of the spawn-in light at an arriving robot's feet (metres). */
export const SPAWN_BEAM_M = 2.4;
/** Seconds of the spawn-in pop. */
export const SPAWN_S = 0.3;

/**
 * Each legged kind's gait (rigmotion.ts), in metres at its built size: leg length
 * hip to sole, swing at a walk and a run, knee lift, bob; and each leg's offset in
 * the cycle (a trot for four legs: diagonal pairs together; a biped alternates).
 */
export const GAITS: Partial<Record<SpawnKind, { g: Gait; offsets: readonly number[] }>> = {
  chaser: { g: { legM: 1.02, ampWalk: 0.22, ampRun: 0.42, runSpeed: 5.5, knee: 0.9, bob: 0.045 }, offsets: [0, Math.PI, Math.PI, 0] },
  splitter: { g: { legM: 0.94, ampWalk: 0.2, ampRun: 0.38, runSpeed: 4.5, knee: 0.8, bob: 0.05 }, offsets: [0, Math.PI, Math.PI, 0] },
  charger: { g: { legM: 0.82, ampWalk: 0.2, ampRun: 0.4, runSpeed: 3.5, knee: 0.75, bob: 0.06 }, offsets: [0, Math.PI, Math.PI, 0] },
  // The Bulwark plods: short heavy steps, a big bob and sway.
  shield: { g: { legM: 0.76, ampWalk: 0.26, ampRun: 0.4, runSpeed: 3.2, knee: 0.75, bob: 0.07 }, offsets: [0, Math.PI] },
};

/** Per-enemy draw cost at rest, measured on the built rigs (meshes after merging): see RobotLayer.drawCalls. */
const MERGE = true;

/**
 * Health bars (RobotLayer.bar): size at up to BAR_GROW_M (grown beyond it, so a far bar stays about 4 px
 * tall and 40 px wide at 576 px), and the range they show in. A plain enemy's bar shows for BAR_SHOW_S
 * after it was last hit; an elite's or a mini-boss's always.
 */
export const BAR_W = 0.9;
export const BAR_H = 0.09;
export const BAR_GROW_M = 8;
export const BAR_NEAR_M = 2.5;
export const BAR_FAR_M = 45;
export const BAR_SHOW_S = 4;
/** Whether a robot's health bar shows: an elite or mini-boss always, any other while hurt and hit in the last BAR_SHOW_S. */
export function barShows(tg: Pick<Target, 'kind' | 'hp' | 'maxHp' | 'rank'>, sinceHitS: number): boolean {
  if (tg.kind === 'boss' || tg.hp <= 0) return false;
  if (tg.rank) return true;
  return tg.hp < tg.maxHp && sinceHitS < BAR_SHOW_S;
}
/** The colour a contact wind-up flickers the body. */
export const WINDUP_FLASH = 0xffa020;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

/** 0..1: how far into its attack wind-up an enemy is (shooter shot, boss burst, contact sting). */
export function windup(tg: Target): number {
  const ai = tg.ai;
  if (!ai) return 0;
  const real = kindOf(tg);
  // A telling action (lunge, dash, sniper shot) is the strongest tell.
  if (ai.act === 1) {
    const tell = real === 'charger' ? CHARGE_TELL_S : real === 'sniper' ? SNIPER_TELL_S : LUNGE_TELL_S;
    return clamp01(1 - (ai.actS ?? 0) / tell);
  }
  const kind = tg.kind as EnemyKind;
  const cw = CONTACT_WINDUP_S[real] ?? 0;
  const contact = cw > 0 ? clamp01(ai.contactS / cw) : 0;
  if (kind === 'shooter') return Math.max(contact, ai.fireS > 0 ? clamp01(1 - ai.fireS / 0.8) : 0);
  if (kind === 'boss') return Math.max(contact, ai.fireS > 0 ? clamp01(1 - ai.fireS / 1.2) : 0);
  return contact;
}

/** How far from a boss's centre its touch lands (sim enemies.ts touchesPlayer on open ground), m. */
export function bossContactReach(radius: number): number {
  return PLAYER_RADIUS + radius + MIN_GAP + BOSS_GAP_EXTRA + CONTACT_SLACK;
}
/** The boss contact ring's floor colours: winding up, and about to land. */
export const CONTACT_RING_WARN = 0xffa020;
export const CONTACT_RING_HOT = 0xff2a2a;
/** The ring shows once the player is within this far of its edge (m). */
export const CONTACT_RING_NEAR_M = 4;
/**
 * The boss contact ring's look for a player `d` m from the boss's centre, its touch reaching `reach`, `wind` 0..1 into
 * its contact wind-up, on `cooldown` (cannot strike again yet): hidden when the player is far; faint at the edge; brighter
 * inside it, and pulsing hotter as the wind-up nears its hit.
 */
export function contactRingLook(d: number, reach: number, wind: number, cooldown: boolean, time: number): { opacity: number; color: number } {
  if (d > reach + CONTACT_RING_NEAR_M) return { opacity: 0, color: CONTACT_RING_WARN };
  const near = 1 - clamp01((d - reach) / CONTACT_RING_NEAR_M);
  if (cooldown) return { opacity: 0.15 * near, color: CONTACT_RING_WARN };
  const u = clamp01(wind);
  const inside = d <= reach;
  const pulse = u > 0 ? 0.75 + 0.25 * Math.sin(time * (14 + 20 * u)) : 1;
  const opacity = inside ? (0.45 + 0.5 * u) * pulse : 0.2 + 0.2 * near;
  return { opacity: Math.min(0.95, opacity), color: u >= 0.6 ? CONTACT_RING_HOT : CONTACT_RING_WARN };
}

/** Overshooting ease for the spawn pop: 0 → 1 with a bump above 1 near the end. */
export function easeOutBack(u: number): number {
  const x = clamp01(u) - 1;
  const c = 2.2;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function clampAbs(x: number, a: number): number { return x > a ? a : x < -a ? -a : x; }

/** Every rig part is this unit box (shared with bossrigs.ts: merging, outlines and death chunks key on it). */
const BOX = RIG_BOX;
const CONE = new THREE.ConeGeometry(1, 1, 6).rotateX(Math.PI).translate(0, -0.5, 0); // points down, base at 0
const ICE_MAT = new THREE.MeshLambertMaterial({ color: 0xbfefff, emissive: 0x3a7fa8, transparent: true, opacity: 0.55, depthWrite: false });
const FLAME_MAT = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const WING_MAT = new THREE.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
const MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xff2a5a, depthTest: false });
/** The far-away outline: the body's big boxes again, a little larger, back faces only. */
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x0c0a10, side: THREE.BackSide, fog: false });
/**
 * A boss's rim: a warm light outline round its largest masses, always on (darkness too), so the boss and its tells
 * stay legible in a dark, busy arena (act III's Foundry floor, a stacked gun's blasts).
 */
export const BOSS_RIM_COLOR = 0xffe2b0;
const BOSS_RIM_MAT = new THREE.MeshBasicMaterial({ color: BOSS_RIM_COLOR, side: THREE.BackSide, fog: false });
/** The boss's rim is never thinner than this (m). */
export const BOSS_RIM_M = 0.045;
/** Body boxes at least this big (m³) get an outline. */
const OUTLINE_MIN_VOLUME = 0.012;
const BEAM_MAT_COLOR = 0x9ff0ff;

const TINT = {
  frozen: new THREE.Color(0x9fdcff),
  burning: new THREE.Color(0xff6a20),
  charmed: new THREE.Color(0xff70d0),
  floating: new THREE.Color(0xc0a8ff),
  shrunk: new THREE.Color(0x70ff9a),
  hurt: new THREE.Color(0x401818),
  white: new THREE.Color(0xffffff),
  red: new THREE.Color(0xff2a2a),
};

interface Rig {
  /** animate threw once for this rig (reported, then skipped quietly). */
  broken?: boolean;
  id: number;
  kind: EnemyKind;
  /** The real kind (variant or base). */
  real: SpawnKind;
  /** The target's rank (elite, miniboss) or '' (far-marker colour). */
  rank: string;
  root: THREE.Group;
  yaw: THREE.Group;
  pose: THREE.Group;
  body: THREE.MeshLambertMaterial;
  dark: THREE.MeshLambertMaterial;
  eye: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  plate: THREE.MeshLambertMaterial | null;
  baseBody: THREE.Color;
  baseEye: THREE.Color;
  baseGlow: THREE.Color;
  /** Named moving parts per kind. */
  p: Record<string, THREE.Object3D>;
  legs: THREE.Object3D[];
  knees: THREE.Object3D[];
  flames: THREE.Object3D[];
  ice: THREE.Mesh;
  mark: THREE.Group;
  mats: THREE.Material[];
  baseOpacity: number[];
  baseTransparent: boolean[];
  fade: number;
  /** The rig's height (m) at scale 1, measured once built (the far-size floor, ENEMY_MIN_PX). */
  hm: number;
  /** The far-size growth applied this frame (1 = none). */
  grow: number;
  /** How far (m) the root is raised this frame so a grown walker's feet stay on the floor (0 for fliers). */
  lift: number;
  seen: number;
  phase: number;
  walk: number;
  time: number;
  flash: number;
  /** Seconds since it was last hit (its health bar shows for BAR_SHOW_S after). */
  sinceHit: number;
  plateFlash: number;
  squash: Spring;
  tilt: Spring;
  recoil: Spring;
  facing: number;
  spawnT: number;
  /** Seconds into the death; -1 while alive. */
  dying: number;
  burnAcc: number;
  lastX: number;
  lastZ: number;
  /** Height of the hit centre above the floor under it. */
  hover: number;
  /** Where the eye sits in pose space (the darkness halo goes there). */
  eyeAt: [number, number, number];
  halo: THREE.Sprite;
  /** Boss phase the rig is dressed for. */
  bossPhase: number;
  /** 0..1 how far away it is (feel.enemyFar01), for the glow lift. */
  far: number;
  /** Outline shells and the size of the part each wraps. */
  outlines: { mesh: THREE.Mesh; w: number; h: number; d: number }[];
  /** Outline shown (far enough away, not in darkness). */
  outlined: boolean;
  /** Killed by a weak-point hit: the head popped off (head-pop death). */
  headPop: boolean;
  /** Gait phase (π per step) and the smoothed ground velocity, m/s (world). */
  gphase: number;
  vx: number;
  vz: number;
  lastFacing: number;
  /** Lean into acceleration and turns; the shove of the last hits (pitch, roll, twist); the head's snap. */
  leanP: Spring;
  leanR: Spring;
  hitP: Spring;
  hitR: Spring;
  hitY: Spring;
  headKick: Spring;
  /** Head aim (yaw, pitch) toward the player, eased. */
  aimYaw: number;
  aimPitch: number;
  /** Last frame's action state (follow-through after a lunge or dash ends). */
  lastAct: number;
  /** State weights by name (rigmotion ENEMY_STATES), eased in and out. */
  sw: Record<string, number>;
  /** The polymorph critter (built on first use). */
  critter: THREE.Group | null;
  /** Death: how it dies, which way it was blasted (world, unit), and its seed. */
  death: DeathStyle;
  deathDx: number;
  deathDz: number;
  deathSeed: number;
  /** Boss phase-change set piece: seconds into it (−1 when none). */
  phaseT: number;
  /** How far a walker has sunk into lava (m, eases to LAVA_DROP over a pool). */
  sink: number;
  /** Idle fidget clock and the next fidget. */
  fidgetT: number;
  fidgetAt: number;
  /** Physical chunks for a blast death: the body's boxes in pose space, with their paint slot. */
  pieces: { m: THREE.Matrix4; sx: number; sy: number; sz: number; slot: 0 | 1 | 2 | 3 }[];
  /** A boss: its own rig (bossrigs.ts), what drives it, its locked aim (world yaw), and how many death plates are off. */
  boss: BossRig | null;
  ba: BossAnim | null;
  bossAim: number;
  deathPops: number;
  /** Rank trims and affix marker (enemytrims.ts), or null for a plain enemy. */
  trims: Trims | null;
}

function add(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number,
  geo: THREE.BufferGeometry = BOX): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

/**
 * The rig's weak point: a group at the kind's HEAD_ZONES centre (pose space is
 * metres at the kind's standard radius, like the zone), stored as `r.p.weak`.
 * Head parts are added to it, so the drawn head is where the sim's zone is.
 */
function weakPoint(r: Rig): THREE.Group {
  const z = HEAD_ZONES[r.real];
  const g = pivot(r.pose, 0, z.up, z.fwd);
  r.p.weak = g;
  return g;
}

/**
 * An armoured leg: a dark mechanical core, a thigh plate and a shin guard in the
 * body colour, a lit knee joint, a heavy foot with a toe plate. Returns [hip, knee].
 */
function armLeg(r: Rig, parent: THREE.Object3D, x: number, y: number, z: number, w: number, upper: number, lower: number): [THREE.Group, THREE.Group] {
  const hip = pivot(parent, x, y, z);
  add(hip, r.dark, w * 1.1, w * 1.1, w * 1.1, 0, 0, 0); // hip joint
  add(hip, r.dark, w * 0.75, upper, w * 0.75, 0, -upper / 2, 0); // thigh core
  add(hip, r.body, w * 1.15, upper * 0.72, w * 0.5, 0, -upper * 0.45, w * 0.32); // thigh plate (front)
  add(hip, r.body, w * 0.4, upper * 0.6, w * 1.0, Math.sign(x || 1) * w * 0.48, -upper * 0.45, 0); // outer plate
  const knee = pivot(hip, 0, -upper, 0);
  add(knee, r.dark, w * 0.95, w * 0.8, w * 0.95, 0, 0, 0); // knee joint
  add(knee, r.glow, w * 0.3, w * 0.3, 0.02, 0, 0, w * 0.48); // knee light
  add(knee, r.dark, w * 0.65, lower, w * 0.65, 0, -lower / 2, 0); // shin core
  add(knee, r.body, w * 0.95, lower * 0.62, w * 0.45, 0, -lower * 0.42, w * 0.25); // shin guard
  add(knee, r.dark, w * 1.25, 0.08, w * 1.6, 0, -lower - 0.0, w * 0.2); // foot
  add(knee, r.body, w * 1.1, 0.05, w * 0.5, 0, -lower + 0.04, w * 0.85); // toe plate
  return [hip, knee];
}

/** A row of `n` thin emissive slats (a vent): on `parent` centred at x, y, z, `w` wide, stepping `dy`. */
function vents(r: Rig, parent: THREE.Object3D, n: number, x: number, y: number, z: number, w: number, d: number, dy = 0.05): void {
  for (let i = 0; i < n; i++) add(parent, r.glow, w, 0.018, d, x, y - i * dy, z);
}

/** Hound: a hunched predator, deep armoured chest, narrow waist, spine plates, head held low and forward. */
function buildChaser(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.74, 0.56, 0.5, 0, 0.04, 0.18); // chest
  add(P, r.dark, 0.6, 0.12, 0.46, 0, -0.27, 0.16); // belly armour
  add(P, r.dark, 0.48, 0.38, 0.4, 0, 0.0, -0.22); // waist
  add(P, r.body, 0.62, 0.42, 0.32, 0, 0.04, -0.44); // haunch
  for (let i = 0; i < 3; i++) add(P, r.dark, 0.42 - i * 0.06, 0.08, 0.2, 0, 0.36 - i * 0.03, 0.22 - i * 0.28).rotation.x = -0.15; // spine plates
  add(P, r.dark, 0.1, 0.2, 0.1, 0, 0.44, 0.1).rotation.x = -0.6; // dorsal fin
  vents(r, P, 3, -0.375, 0.12, 0.2, 0.02, 0.26, 0.07);
  vents(r, P, 3, 0.375, 0.12, 0.2, 0.02, 0.26, 0.07);
  add(P, r.dark, 0.78, 0.22, 0.3, 0, 0.22, 0.34); // shoulder yoke
  add(P, r.dark, 0.22, 0.28, 0.2, 0, 0.27, 0.42); // neck
  // The head (the weak point, HEAD_ZONES.chaser) is held up on the neck: its box centres on the zone.
  const head = pivot(P, 0, 0.37, 0.42);
  r.p.head = head;
  r.p.weak = head;
  add(head, r.body, 0.46, 0.3, 0.42, 0, 0.07, 0.18); // skull
  add(head, r.dark, 0.5, 0.08, 0.36, 0, 0.24, 0.12); // brow plate
  add(head, r.dark, 0.06, 0.16, 0.2, -0.2, 0.26, -0.02).rotation.x = -0.5; // ear fins
  add(head, r.dark, 0.06, 0.16, 0.2, 0.2, 0.26, -0.02).rotation.x = -0.5;
  add(head, r.eye, 0.4, 0.06, 0.04, 0, 0.12, 0.395); // visor
  const jaw = pivot(head, 0, -0.08, 0.02);
  r.p.jaw = jaw;
  add(jaw, r.dark, 0.4, 0.09, 0.4, 0, -0.03, 0.2);
  add(jaw, r.glow, 0.32, 0.03, 0.04, 0, 0.02, 0.38); // teeth glow
  const tail = pivot(P, 0, 0.14, -0.58);
  r.p.tail = tail;
  add(tail, r.dark, 0.06, 0.06, 0.4, 0, 0.1, -0.18).rotation.x = 0.45;
  add(tail, r.glow, 0.08, 0.08, 0.08, 0, 0.19, -0.36);
  for (const [x, z] of [[-0.3, 0.3], [0.3, 0.3], [-0.28, -0.44], [0.28, -0.44]] as const) {
    const [hip, knee] = armLeg(r, P, x, -0.16, z, 0.16, 0.5, 0.52);
    r.legs.push(hip); r.knees.push(knee);
  }
}

function buildShooter(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.72, 0.66, 0.66, 0, 0, 0);
  add(P, r.dark, 0.76, 0.1, 0.7, 0, 0.36, 0); // lid
  add(P, r.dark, 0.6, 0.14, 0.6, 0, -0.38, 0); // keel
  add(P, r.body, 0.5, 0.1, 0.5, 0, -0.48, 0);
  add(P, r.dark, 0.5, 0.4, 0.12, 0, 0.0, -0.36); // back armour
  vents(r, P, 3, 0, 0.12, -0.43, 0.36, 0.02, 0.09);
  add(P, r.dark, 0.5, 0.5, 0.08, 0, 0.02, 0.34); // lens frame
  const eye = add(P, r.eye, 0.32, 0.32, 0.06, 0, 0.02, 0.38);
  r.p.eye = eye;
  add(P, r.dark, 0.1, 0.1, 0.04, 0, 0.02, 0.42); // pupil
  add(P, r.dark, 0.12, 0.12, 0.3, 0, -0.26, 0.3); // barrel
  const charge = add(P, r.glow, 1, 1, 1, 0, 0.02, 0.62);
  charge.visible = false;
  r.p.charge = charge;
  for (const x of [-0.46, 0.46]) {
    add(P, r.dark, 0.2, 0.34, 0.36, x, -0.05, 0);
    add(P, r.glow, 0.14, 0.04, 0.3, x, 0.14, 0);
    const flame = add(P, FLAME_MAT, 0.09, 0.3, 0.09, x, -0.22, 0, CONE);
    r.flames.push(flame);
  }
  // A sensor head on top (the weak point, HEAD_ZONES.shooter) with the antenna.
  const H = weakPoint(r);
  add(H, r.dark, 0.34, 0.3, 0.32, 0, 0, 0);
  add(H, r.eye, 0.26, 0.05, 0.02, 0, 0.03, 0.165);
  add(H, r.dark, 0.04, 0.22, 0.04, 0.1, 0.24, -0.08);
  r.p.tip = add(H, r.glow, 0.08, 0.08, 0.08, 0.1, 0.37, -0.08);
}

/** Bulwark: a hunched heavy with huge pauldrons, arms braced behind a glowing tower plate, thick armoured legs. */
function buildShield(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.9, 0.7, 0.56, 0, 0.12, -0.2); // torso
  add(P, r.dark, 0.7, 0.4, 0.2, 0, 0.18, -0.52); // back pack
  vents(r, P, 3, 0, 0.3, -0.63, 0.5, 0.02, 0.08);
  add(P, r.dark, 0.6, 0.18, 0.5, 0, -0.27, -0.2); // pelvis
  for (const s2 of [-1, 1]) {
    add(P, r.body, 0.42, 0.24, 0.62, s2 * 0.58, 0.42, -0.18).rotation.z = s2 * -0.25; // pauldron
    add(P, r.dark, 0.44, 0.06, 0.64, s2 * 0.6, 0.32, -0.18).rotation.z = s2 * -0.25; // pauldron rim
    add(P, r.glow, 0.04, 0.12, 0.3, s2 * 0.8, 0.36, -0.18); // pauldron light
    add(P, r.dark, 0.2, 0.42, 0.22, s2 * 0.6, 0.08, -0.08); // upper arm
    add(P, r.dark, 0.18, 0.18, 0.56, s2 * 0.52, -0.06, 0.2); // forearm to the plate
  }
  // The head stands on a neck above the plate (the weak point, HEAD_ZONES.shield): open from the front.
  add(P, r.dark, 0.24, 0.3, 0.24, 0, 0.66, -0.1);
  const H = weakPoint(r);
  r.p.head = H;
  add(H, r.body, 0.4, 0.34, 0.4, 0, 0, 0);
  add(H, r.dark, 0.46, 0.1, 0.46, 0, 0.17, 0); // helm
  add(H, r.dark, 0.08, 0.3, 0.42, -0.22, -0.02, 0); // cheek guards
  add(H, r.dark, 0.08, 0.3, 0.42, 0.22, -0.02, 0);
  add(H, r.eye, 0.28, 0.05, 0.04, 0, 0.02, 0.21);
  // The tower plate: a tall energy face in a heavy iron frame with a pointed crown, rivets and a lit chevron.
  const plate = pivot(P, 0, 0.02, 0.56);
  r.p.plate = plate;
  add(plate, r.plate!, 1.46, 1.42, 0.08, 0, 0, 0);
  add(plate, r.plate!, 1.0, 0.22, 0.08, 0, 0.82, 0); // the crown's face
  add(plate, r.dark, 1.6, 0.14, 0.18, 0, -0.76, 0); // foot
  add(plate, r.dark, 0.16, 1.62, 0.18, -0.78, 0.04, 0); // sides
  add(plate, r.dark, 0.16, 1.62, 0.18, 0.78, 0.04, 0);
  for (const s2 of [-1, 1]) {
    add(plate, r.dark, 0.62, 0.14, 0.18, s2 * 0.5, 0.86, 0).rotation.z = s2 * -0.42; // the pointed crown
    add(plate, r.body, 0.26, 0.26, 0.2, s2 * 0.78, -0.72, 0.01); // corner caps
    add(plate, r.body, 0.22, 0.22, 0.2, s2 * 0.76, 0.76, 0.01);
    for (const y of [-0.45, 0, 0.45]) add(plate, r.body, 0.06, 0.06, 0.04, s2 * 0.78, y, 0.1); // rivets
    add(plate, r.glow, 0.42, 0.05, 0.1, s2 * 0.2, -0.25, 0.03).rotation.z = s2 * 0.6; // chevron
  }
  add(plate, r.dark, 0.12, 1.42, 0.1, 0, 0, -0.03); // spine
  add(plate, r.body, 0.14, 0.14, 0.24, 0, 1.06, 0); // crown finial
  add(plate, r.dark, 0.3, 0.3, 0.12, 0, 0.22, 0.03); // boss of the shield
  add(plate, r.glow, 0.12, 0.12, 0.13, 0, 0.22, 0.04);
  // Cracks: dark seams across the face that show as the plate wears down (sim Target.plate), never merged.
  const cracks: [number, number, number, number][] = [[-0.22, 0.18, 0.55, 0.8], [0.26, -0.2, -0.7, 0.7], [0.05, 0.45, 1.2, 0.5], [-0.3, -0.42, -0.3, 0.55]];
  cracks.forEach(([x, y, rot, len], i) => { const c = add(plate, r.dark, 0.05, len, 0.1, x, y, 0.05); c.rotation.z = rot; c.visible = false; r.p[`crack${i}`] = c; });
  for (const x of [-0.32, 0.32]) {
    const [hip, knee] = armLeg(r, P, x, -0.32, -0.18, 0.27, 0.4, 0.36);
    r.legs.push(hip); r.knees.push(knee);
  }
}

/** Swarm "Hornet": a drone-wasp, armoured thorax, banded abdomen with a lit stinger, red compound eyes, mandibles, two pairs of wings. */
function buildSwarm(r: Rig): void {
  const P = r.pose;
  add(P, r.dark, 0.28, 0.24, 0.3, 0, 0.02, 0.02); // thorax
  add(P, r.body, 0.32, 0.1, 0.3, 0, 0.15, 0.02); // thorax plate
  add(P, r.body, 0.06, 0.08, 0.26, 0, 0.22, 0.0); // dorsal ridge
  // The abdomen hangs back and down in bands, the stinger at its tip.
  const abd = pivot(P, 0, 0.02, -0.14);
  abd.rotation.x = 0.4;
  add(abd, r.body, 0.3, 0.24, 0.14, 0, 0, -0.08);
  add(abd, r.dark, 0.27, 0.21, 0.08, 0, 0, -0.18);
  add(abd, r.body, 0.23, 0.18, 0.12, 0, 0, -0.27);
  add(abd, r.dark, 0.15, 0.12, 0.1, 0, 0, -0.37);
  r.p.stinger = add(abd, r.glow, 0.05, 0.05, 0.2, 0, -0.01, -0.5);
  // The head (the weak point, HEAD_ZONES.swarm): big red eyes, mandibles.
  const H = weakPoint(r);
  add(H, r.dark, 0.24, 0.18, 0.2, 0, 0, 0);
  for (const s of [-1, 1]) {
    add(H, r.eye, 0.09, 0.12, 0.06, s * 0.09, 0.02, 0.09);
    add(H, r.eye, 0.04, 0.04, 0.03, s * 0.04, 0.09, 0.08);
    add(H, r.dark, 0.04, 0.04, 0.14, s * 0.06, -0.08, 0.14).rotation.y = -s * 0.5;
  }
  // Three pairs of thin legs folded under.
  for (const s of [-1, 1]) for (const z of [0.1, 0.0, -0.1]) add(P, r.dark, 0.025, 0.22, 0.025, s * 0.15, -0.16, z).rotation.z = s * 0.45;
  for (const s of [-1, 1]) {
    const w = pivot(P, s * 0.13, 0.17, 0.02);
    add(w, WING_MAT, 0.46, 0.015, 0.2, s * 0.23, 0, 0.04);
    add(w, WING_MAT, 0.32, 0.015, 0.14, s * 0.17, -0.01, -0.13);
    r.legs.push(w); // flapping wings use the legs list
  }
}

/** Each act's boss colours (bossrigs.ts BOSS_PALETTES builds each its own body). */
export const BOSS_LOOKS: Record<string, { body: number; dark: number; eye: number; glow: number }> = BOSS_PALETTES;

/** Bomber "Mortar": a squat hover-hull, a fat mortar tube angled up, racked shells, four thrusters. */
function buildBomber(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 1.15, 0.42, 0.9, 0, -0.05, 0); // hull
  add(P, r.dark, 1.2, 0.08, 0.95, 0, 0.2, 0); // deck
  for (const s2 of [-1, 1]) add(P, r.dark, 0.08, 0.36, 0.96, s2 * 0.6, -0.08, 0); // armour skirts
  add(P, r.dark, 1.0, 0.1, 0.12, 0, -0.26, 0.45); // chin
  for (const x of [-0.45, -0.15, 0.15, 0.45]) add(P, r.glow, 0.14, 0.12, 0.03, x, -0.05, 0.46); // hazard stripes
  r.p.eye = add(P, r.eye, 0.5, 0.08, 0.04, 0, 0.08, 0.47); // visor slit
  r.eyeAt = [0, 0.08, 0.5];
  // The gunner's cab on the deck (the weak point, HEAD_ZONES.bomber).
  const H = weakPoint(r);
  add(H, r.dark, 0.4, 0.34, 0.36, 0, 0, 0);
  add(H, r.eye, 0.3, 0.06, 0.03, 0, 0.03, 0.19);
  const tube = pivot(P, 0, 0.25, -0.05);
  tube.rotation.x = -0.45;
  add(tube, r.dark, 0.38, 0.75, 0.38, 0, 0.36, 0);
  add(tube, r.body, 0.44, 0.1, 0.44, 0, 0.7, 0);
  r.p.charge = add(tube, r.glow, 1, 1, 1, 0, 0.76, 0);
  r.p.charge.visible = false;
  r.p.tip = add(tube, r.glow, 0.1, 0.1, 0.1, 0.24, 0.5, 0);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) add(P, r.glow, 0.1, 0.22, 0.1, s * 0.62, 0.0, -0.25 + i * 0.22); // racked shells
  for (const [x, z] of [[-0.42, -0.3], [0.42, -0.3], [-0.42, 0.3], [0.42, 0.3]] as const) {
    add(P, r.dark, 0.22, 0.14, 0.22, x, -0.3, z);
    r.flames.push(add(P, FLAME_MAT, 0.1, 0.3, 0.1, x, -0.37, z, CONE));
  }
}

/** Sniper "Longshot": a tall narrow column, one red lens, a very long barrel with a scope. */
function buildSniper(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.32, 1.0, 0.32, 0, -0.1, 0); // column
  add(P, r.dark, 0.44, 0.36, 0.38, 0, 0.12, -0.02); // chest housing
  add(P, r.body, 0.5, 0.1, 0.42, 0, 0.3, -0.02); // collar
  add(P, r.dark, 0.36, 0.14, 0.34, 0, -0.45, 0); // thruster ring
  vents(r, P, 3, 0, 0.18, -0.215, 0.26, 0.02, 0.07);
  const H = weakPoint(r); // the head (HEAD_ZONES.sniper)
  add(H, r.dark, 0.42, 0.36, 0.42, 0, 0, -0.02);
  add(H, r.dark, 0.26, 0.26, 0.08, 0, 0, 0.2);
  r.p.eye = add(H, r.eye, 0.18, 0.18, 0.06, 0, 0, 0.24);
  r.eyeAt = [0, 0.42, 0.3];
  const barrel = add(P, r.dark, 0.07, 0.07, 1.5, 0.12, 0.3, 0.85);
  r.p.barrel = barrel;
  add(P, r.dark, 0.11, 0.11, 0.42, 0.12, 0.42, 0.35); // scope
  add(P, r.glow, 0.07, 0.07, 0.03, 0.12, 0.42, 0.57);
  r.p.charge = add(P, r.glow, 1, 1, 1, 0.12, 0.3, 1.62);
  r.p.charge.visible = false;
  for (const s of [-1, 1]) add(P, r.dark, 0.05, 0.6, 0.3, s * 0.22, -0.3, -0.05).rotation.z = s * 0.35; // fins
  add(P, r.dark, 0.03, 0.4, 0.03, -0.12, 0.75, -0.1);
  r.p.tip = add(P, r.glow, 0.06, 0.06, 0.06, -0.12, 0.96, -0.1);
  r.flames.push(add(P, FLAME_MAT, 0.08, 0.3, 0.08, 0, -0.62, 0, CONE));
}

/** Healer "Mender": a diamond core inside a spinning ring of blocks, a green cross on top. */
function buildHealer(r: Rig): void {
  const P = r.pose;
  const core = add(P, r.body, 0.5, 0.5, 0.5, 0, 0, 0);
  core.rotation.set(Math.PI / 4, 0, Math.PI / 4);
  r.p.eye = add(P, r.eye, 0.16, 0.16, 0.05, 0, 0.02, 0.38);
  r.eyeAt = [0, 0.02, 0.42];
  for (const s2 of [-1, 1]) add(P, r.dark, 0.08, 0.6, 0.08, s2 * 0.34, 0, 0).rotation.z = s2 * 0.35; // cage struts
  add(P, r.dark, 0.3, 0.08, 0.3, 0, -0.34, 0); // emitter base
  const ring = pivot(P, 0, 0, 0);
  r.p.halo = ring;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const b = add(ring, i % 2 ? r.glow : r.dark, 0.16, 0.08, 0.16, Math.sin(a) * 0.62, 0, Math.cos(a) * 0.62);
    b.rotation.y = a;
  }
  const H = weakPoint(r); // the cross beacon (HEAD_ZONES.healer)
  add(H, r.glow, 0.4, 0.12, 0.12, 0, 0, 0);
  add(H, r.glow, 0.12, 0.4, 0.12, 0, 0, 0);
  add(P, r.dark, 0.05, 0.22, 0.05, 0, 0.38, 0);
  r.p.charge = add(P, r.glow, 1, 1, 1, 0, 0, 0.5);
  r.p.charge.visible = false;
  r.p.tip = add(P, r.glow, 0.07, 0.07, 0.07, 0, 0.86, 0);
  for (const x of [-0.18, 0.18]) r.flames.push(add(P, FLAME_MAT, 0.07, 0.25, 0.07, x, -0.36, 0, CONE));
}

/** A crystal shard (the splitter family's mark): a tilted box in the body paint with a lit core. */
function shard(r: Rig, parent: THREE.Object3D, x: number, y: number, z: number, s: number): THREE.Mesh {
  const c = add(parent, r.body, s, s * 1.5, s, x, y, z);
  c.rotation.set(0.5, 0.6, 0.3);
  add(parent, r.glow, s * 0.45, s * 0.9, s * 0.45, x, y, z).rotation.set(0.5, 0.6, 0.3);
  return c;
}

/** Splitter: a two-lobed crystal hound, each half its own block with shards on its hump, a glowing seam between, twin heads. */
function buildSplitter(r: Rig): void {
  const P = r.pose;
  for (const s of [-1, 1]) {
    add(P, r.body, 0.44, 0.6, 1.05, s * 0.27, 0.05, 0);
    add(P, r.dark, 0.36, 0.2, 0.6, s * 0.27, 0.42, -0.05); // hump
    shard(r, P, s * 0.3, 0.62, -0.1, 0.16);
    shard(r, P, s * 0.22, 0.56, 0.2, 0.11);
    for (const z of [-0.3, 0, 0.3]) add(P, r.dark, 0.05, 0.08, 0.12, s * 0.5, 0.15, z); // outer rib studs
  }
  // The seam: a lit split down the middle, held by dark clasps that look ready to give.
  add(P, r.glow, 0.08, 0.66, 1.1, 0, 0.05, 0);
  for (const z of [-0.35, 0.05, 0.4]) add(P, r.dark, 0.22, 0.1, 0.1, 0, 0.36, z);
  add(P, r.dark, 0.3, 0.3, 0.24, 0, 0.3, 0.46); // neck
  // Twin heads held up on the neck (the weak point, HEAD_ZONES.splitter).
  const head = pivot(P, 0, 0.42, 0.5);
  r.p.head = head;
  r.p.weak = head;
  for (const s of [-1, 1]) {
    add(head, r.body, 0.3, 0.34, 0.36, s * 0.18, 0.05, 0.16);
    add(head, r.eye, 0.22, 0.08, 0.05, s * 0.18, 0.1, 0.35);
  }
  r.eyeAt = [0, 0.52, 0.86];
  const jaw = pivot(head, 0, -0.13, 0);
  r.p.jaw = jaw;
  add(jaw, r.dark, 0.6, 0.09, 0.36, 0, -0.03, 0.18);
  const tail = pivot(P, 0, 0.1, -0.55);
  r.p.tail = tail;
  add(tail, r.glow, 0.12, 0.12, 0.3, 0, 0.1, -0.15);
  for (const [x, z] of [[-0.36, 0.34], [0.36, 0.34], [-0.36, -0.36], [0.36, -0.36]] as const) {
    const [hip, knee] = armLeg(r, P, x, -0.2, z, 0.15, 0.46, 0.48);
    r.legs.push(hip); r.knees.push(knee);
  }
}

/** Charger "Ram": a low heavy wedge behind a glowing ram plate with forward horns, thick legs. */
function buildCharger(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 1.15, 0.6, 1.25, 0, 0.05, -0.05); // body
  add(P, r.dark, 0.9, 0.3, 0.9, 0, 0.45, -0.15).rotation.x = 0.25; // sloped back
  for (const s2 of [-1, 1]) {
    add(P, r.body, 0.3, 0.3, 0.6, s2 * 0.62, 0.22, 0.25).rotation.z = s2 * -0.3; // shoulder armour
    vents(r, P, 2, s2 * 0.585, 0.08, -0.25, 0.02, 0.4, 0.08);
  }
  for (let i = 0; i < 3; i++) add(P, r.body, 0.5 - i * 0.08, 0.1, 0.2, 0, 0.63 - i * 0.05, 0.05 - i * 0.25).rotation.x = 0.25; // back ridge
  const head = pivot(P, 0, 0.0, 0.6);
  r.p.head = head;
  add(head, r.dark, 1.35, 0.75, 0.16, 0, 0.05, 0.08); // ram plate
  add(head, r.body, 1.1, 0.5, 0.06, 0, 0.05, 0.18); // ram face
  for (const s2 of [-1, 1]) add(head, r.glow, 0.3, 0.05, 0.05, s2 * 0.22, -0.12, 0.215).rotation.z = s2 * 0.5; // chevron lights
  add(head, r.glow, 1.4, 0.07, 0.18, 0, 0.42, 0.08);
  add(head, r.glow, 1.4, 0.07, 0.18, 0, -0.32, 0.08);
  add(head, r.eye, 0.6, 0.08, 0.04, 0, 0.12, 0.17);
  for (const s of [-1, 1]) {
    const horn = add(head, r.body, 0.14, 0.14, 0.7, s * 0.5, 0.3, 0.4);
    horn.rotation.set(-0.35, s * 0.2, 0);
    add(head, r.glow, 0.1, 0.1, 0.1, s * 0.56, 0.42, 0.72);
  }
  r.eyeAt = [0, 0.12, 0.8];
  // The driver's head over the ram plate (the weak point, HEAD_ZONES.charger).
  const H = weakPoint(r);
  add(H, r.body, 0.36, 0.3, 0.34, 0, 0, 0);
  add(H, r.dark, 0.4, 0.07, 0.38, 0, 0.15, 0);
  add(H, r.eye, 0.26, 0.05, 0.03, 0, 0.02, 0.18);
  const jaw = pivot(head, 0, -0.35, 0.05);
  r.p.jaw = jaw;
  add(jaw, r.dark, 0.9, 0.1, 0.2, 0, 0, 0.05);
  const tail = pivot(P, 0, 0.2, -0.68);
  r.p.tail = tail;
  add(tail, r.dark, 0.2, 0.2, 0.2, 0, 0, -0.08);
  for (const [x, z] of [[-0.45, 0.38], [0.45, 0.38], [-0.45, -0.42], [0.45, -0.42]] as const) {
    const [hip, knee] = armLeg(r, P, x, -0.2, z, 0.24, 0.4, 0.42);
    r.legs.push(hip); r.knees.push(knee);
  }
}

/** Splitling "Shard": one lobe of a splitter, flying: the body half with its lit broken seam, a shard on its hump, one head. */
function buildSplitling(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.22, 0.28, 0.44, 0.02, 0, 0); // the lobe
  add(P, r.dark, 0.18, 0.1, 0.26, 0.02, 0.18, -0.03); // hump
  add(P, r.glow, 0.03, 0.3, 0.46, -0.1, 0, 0); // the broken seam face (where it split)
  r.p.crystal = shard(r, P, 0.04, 0.3, -0.05, 0.1);
  const H = weakPoint(r); // the face (HEAD_ZONES.splitling)
  add(H, r.body, 0.18, 0.16, 0.14, 0, 0, 0);
  r.p.eye = add(H, r.eye, 0.13, 0.05, 0.04, 0, 0.02, 0.07); // one visor (half the splitter's pair)
  r.eyeAt = [0, 0.07, 0.28];
  r.p.stinger = add(P, r.glow, 0.06, 0.06, 0.14, 0.02, -0.02, -0.28);
  for (const s of [-1, 1]) {
    const w = pivot(P, s * 0.12, 0.1, 0);
    add(w, WING_MAT, 0.24, 0.015, 0.16, s * 0.12, 0, 0);
    r.legs.push(w);
  }
}

/** Every kind's body (variants included). */
const BUILD: Record<SpawnKind, (r: Rig) => void> = {
  chaser: buildChaser, shooter: buildShooter, shield: buildShield, swarm: buildSwarm, boss: () => {}, // bosses: bossrigs.ts
  bomber: buildBomber, sniper: buildSniper, healer: buildHealer, splitter: buildSplitter, charger: buildCharger, splitling: buildSplitling,
};
/** Where the base bodies' eyes are (for the darkness halo). */
const EYE_AT: Record<EnemyKind, [number, number, number]> = {
  chaser: [0, 0.47, 0.84], shooter: [0, 0.02, 0.42], shield: [0, 1.04, 0.15], swarm: [0, 0.06, 0.4], boss: [0, 0.18, 0.98],
};

/** Pooled light beams for spawn-ins. */
const BEAMS = 16;

/** Past this distance (m) a robot gets a far marker: a small diamond over its head, never a speck. */
export const FAR_MARK_M = 24;
/** No robot is drawn under this many CSS px tall, however far (measured: debug.measure enemies[].px). */
export const ENEMY_MIN_PX = 18;
/** A boss is never drawn under this share of the view's height. */
export const BOSS_MIN_FRAC = 0.075;
/** How much a far robot may be drawn bigger than it is (a boss less: it is big already). */
export const FAR_GROW_MAX = 5;
export const BOSS_GROW_MAX = 3;

/**
 * The scale a robot `hm` m tall at `dist` m is drawn at so it stays at least ENEMY_MIN_PX
 * (a boss BOSS_MIN_FRAC of the view) tall on a view `heightPx` tall with tan(half FOV) `tan`: 1 when it already is.
 */
export function farGrow(hm: number, dist: number, boss: boolean, tan: number, heightPx: number): number {
  if (!(hm > 0) || !(dist > 0)) return 1;
  const px = (hm / (2 * dist * tan)) * heightPx;
  const want = boss ? BOSS_MIN_FRAC * heightPx : ENEMY_MIN_PX;
  return Math.max(1, Math.min(boss ? BOSS_GROW_MAX : FAR_GROW_MAX, want / Math.max(1e-3, px)));
}

/**
 * Robots closer than NEAR_FADE_M (surface to eye) fade to NEAR_FADE_MIN at NEAR_GONE_M: never a wall over the view.
 * Starts at 3 m (was 1.5): measured in a crowded katana melee, an enemy at the 1 m stand-off covered 80-99% of the
 * centre of the screen; faded from 3 m it is see-through (under half opacity) at that range.
 */
export const NEAR_FADE_M = 3;
export const NEAR_GONE_M = 0.25;
export const NEAR_FADE_MIN = 0.12;
export function nearCameraFade(surface: number): number {
  if (surface >= NEAR_FADE_M) return 1;
  const u = Math.max(0, Math.min(1, (surface - NEAR_GONE_M) / (NEAR_FADE_M - NEAR_GONE_M)));
  // Eased in (u²): a robot's overlapping translucent parts stack, so it has to be well under half to see through.
  return NEAR_FADE_MIN + (1 - NEAR_FADE_MIN) * u * u;
}
/** The boss is marked from this near (m). */
export const FAR_MARK_BOSS_M = 16;
/** A far marker's size as an angle (rad, size / distance): about 0.9° wide; the boss's 2.6 times that. */
export const FAR_MARK_ANGLE = 0.016;
const FAR_MARK_COLOR = new THREE.Color();

export class RobotLayer {
  /** Which act boss a 'boss' target is drawn as (BOSS_LOOKS); the scene sets it per room. */
  bossLook = 'warden';
  private readonly rigs = new Map<number, Rig>();
  private readonly fx: SharedFx;
  private frame = 0;
  private time = 0;
  floorY = 0;
  private readonly shadows: THREE.InstancedMesh;
  /** Thin health bars over damaged robots (not the boss: the HUD has its bar): back and fill, one instanced draw each. */
  private readonly barBack: THREE.InstancedMesh;
  private readonly barFill: THREE.InstancedMesh;
  private bars = 0;
  /** Far markers (FAR_MARK_M): a small diamond over each distant enemy, one instanced draw. */
  readonly farMarks: THREE.InstancedMesh;
  /** The boss's moved weak point (phase 2 on: sim BOSS_WEAK_ZONES), a pulsing glow where it now is. */
  private readonly weakGlow = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe040).multiplyScalar(1.6), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
  private readonly weakAt: [number, number, number] = [0, 0, 0];
  /**
   * The boss's touch, drawn on the floor (sim enemies.ts touchesPlayer: its contact reaches bossContactReach from its
   * centre): a ring at its feet while the player is near, amber and brighter as its contact winds up (CONTACT_WINDUP_S),
   * red with the hit about to land; dim while it cannot strike again (its cooldown). Presentation only.
   */
  private readonly contactRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffa020, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
  private readonly beams: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number }[] = [];
  private nextBeam = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly deathOut: PoseOut = { y: 0, pitch: 0, roll: 0, yaw: 0, heat: 0, shake: 0 };
  private readonly c2 = new THREE.Color();
  /** The camera's position last sync (impact chips fly toward it). */
  private readonly eye = new THREE.Vector3();
  private readonly shove = { pitch: 0, roll: 0, twist: 0 };
  private readonly lean = { pitch: 0, roll: 0 };
  private readonly sp: StatePose = zeroPose({} as StatePose);
  /** Max hp per living target id (hit shoves scale with the fraction of health a hit takes). */
  private readonly maxHp = new Map<number, number>();
  /** Recent area effects (explode, shock, burn, freeze), to tell how a kill happened. */
  private readonly recent = Array.from({ length: 16 }, () => ({ t: -9, kind: '', x: 0, y: 0, z: 0, r: 0 }));
  private nextRecent = 0;
  /** The bosses' attacks in the world (bossfx.ts). */
  private readonly bossFx: BossFx;
  /** The boss rig on screen (alive or dying), for its attacks' anchors. */
  private bossRig: Rig | null = null;
  private readonly anchorFn = (name: string, out: THREE.Vector3): boolean => {
    const r = this.bossRig;
    if (!r?.boss) return false;
    if (name === 'muzzle') return bossAnchor(r.boss, `muzzle${mindArm(r.ba?.aimRel ?? 0)}`, out);
    return bossAnchor(r.boss, name, out);
  };

  constructor(private readonly scene: THREE.Scene) {
    this.fx = sharedFx(scene);
    this.bossFx = new BossFx(scene);
    // Blob shadows: one instanced draw, a soft dark disc under every robot.
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(0,0,0,0.45)');
    grad.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    this.shadows = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, color: 0xffffff }),
      MAX_ENEMIES * 2,
    );
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.shadows.userData.measure = 'world';
    scene.add(this.shadows);
    const barGeo = new THREE.PlaneGeometry(1, 1);
    const barMat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, fog: false });
    this.barBack = new THREE.InstancedMesh(barGeo, barMat(0x101010, 0.55), MAX_ENEMIES);
    this.barFill = new THREE.InstancedMesh(barGeo, barMat(0xff4a30, 0.95), MAX_ENEMIES);
    for (const b of [this.barBack, this.barFill]) {
      b.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      b.count = 0;
      b.frustumCulled = false;
      b.userData.noGlare = true;
      b.userData.measure = 'fx';
      scene.add(b);
    }
    this.barBack.renderOrder = 5;
    this.barFill.renderOrder = 6;
    this.farMarks = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5, 0).scale(1, 1.4, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_ENEMIES + 1);
    this.farMarks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.farMarks.setColorAt(0, new THREE.Color(1, 1, 1));
    this.farMarks.count = 0;
    this.farMarks.frustumCulled = false;
    this.farMarks.userData.noGlare = true;
    scene.add(this.farMarks);
    this.weakGlow.visible = false;
    this.weakGlow.userData.noGlare = true;
    scene.add(this.weakGlow);
    this.contactRing.visible = false;
    this.contactRing.userData.noGlare = true;
    this.contactRing.renderOrder = 2;
    scene.add(this.contactRing);
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true).translate(0, 0.5, 0);
    for (let i = 0; i < BEAMS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: BEAM_MAT_COLOR, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(beamGeo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.beams.push({ mesh, mat, t: 1 });
    }
  }

  get count(): number { return this.rigs.size; }

  /** tan(half the vertical FOV) and the view's height in CSS px, for the far-size floor (the scene sets them each frame). */
  private viewTan = Math.tan((80 * Math.PI) / 360);
  private viewPx = 720;
  setView(fovDeg: number, heightPx: number): void {
    this.viewTan = Math.tan((fovDeg * Math.PI) / 360);
    this.viewPx = Math.max(200, heightPx);
  }

  /** Every drawn robot's root, for debug.measure (render/measure.ts). */
  measureRoots(out: { id: number; kind: string; root: THREE.Object3D }[]): void {
    for (const r of this.rigs.values()) if (r.id >= 0 && r.dying < 0) out.push({ id: r.id, kind: r.real, root: r.root });
  }

  private dark = false;
  /** Darkness: eye halos on every robot. */
  setDarkness(on: boolean): void {
    if (on === this.dark) return;
    this.dark = on;
    for (const r of this.rigs.values()) r.halo.visible = on;
  }

  onEvent(e: SimEvent): void {
    switch (e.t) {
      case 'hit': {
        const r = this.rigs.get(e.target);
        if (r && r.dying < 0) {
          // A big hit (rigmotion.bigHit) flashes longer and rocks the body back on its heels: a stagger pose,
          // drawn only (the sim's movement is its own).
          const big = r.kind !== 'boss' && bigHit(e.damage, this.maxHp.get(e.target) ?? 50, e.crit === true);
          r.flash = big ? BIG_HIT_FLASH_S : HIT_FLASH_S;
          r.sinceHit = 0;
          r.squash.kick(-2.2 - Math.min(3, e.damage / 14) - (big ? 1.5 : 0));
          if (big) r.tilt.kick(-3.2);
          // Shoved by where it was hit: leans away from the impact, twists off a glancing hit.
          const p = r.root.position;
          const k = shoveStrength(e.damage, this.maxHp.get(e.target) ?? 50, e.crit === true) * (r.kind === 'boss' ? 0.25 : 1);
          hitShove(e.pos[0], e.pos[2], p.x, p.z, r.facing, k, this.shove);
          r.hitP.kick(this.shove.pitch);
          r.hitR.kick(this.shove.roll);
          r.hitY.kick(this.shove.twist);
          // A weak-point hit snaps the head back (a boss: a jolt scaled to its weight).
          if (e.crit) r.headKick.kick(-9 - Math.min(6, e.damage / 10));
          if (r.ba) r.ba.jolt = Math.min(1, r.ba.jolt + (e.crit ? 0.5 : 0.12) + e.damage / 400);
          // Sparks and armour chips in its own paint; a crit adds the gold burst (impacts.ts).
          const imp = impactFx(this.scene);
          imp.armour(e.pos, r.baseBody, r.dark.color, e.damage, this.eye);
          if (e.crit) imp.crit(e.pos);
        }
        break;
      }
      case 'effect': {
        // Remembered briefly: a kill inside a blast tears apart along it; inside shock, fire or ice it dissolves.
        if (e.kind === 'explode' || e.kind === 'shock' || e.kind === 'burn' || e.kind === 'freeze') {
          const f = this.recent[this.nextRecent]!;
          this.nextRecent = (this.nextRecent + 1) % this.recent.length;
          f.t = this.time; f.kind = e.kind; f.x = e.pos[0]; f.y = e.pos[1]; f.z = e.pos[2]; f.r = Math.max(0.5, e.radius);
        }
        break;
      }
      case 'bossPhase': {
        const r = this.rigs.get(e.target);
        if (r) r.phaseT = 0;
        if (r?.ba) { r.ba.phaseT = 0; r.ba.phase = Math.max(r.ba.phase, Math.min(3, e.phase)); }
        this.bossFx.onEvent(e);
        break;
      }
      case 'bossTell': {
        const r = this.rigs.get(e.target);
        if (r?.ba) {
          r.ba.tellId = e.pattern; r.ba.tellT = 0; r.ba.tellS = Math.max(0.05, e.leftS);
          r.bossAim = e.aim;
        }
        this.bossFx.onEvent(e);
        break;
      }
      case 'bossAttack': {
        const r = this.rigs.get(e.target);
        if (r?.ba) {
          r.ba.tellId = ''; r.ba.actId = e.pattern; r.ba.actT = 0; r.ba.actS = actSeconds(e.pattern);
          r.squash.kick(-2.5);
        }
        this.bossFx.onEvent(e);
        break;
      }
      case 'plateBreak': {
        // The plate shatters: a burst where it stood (animate hides it from now on).
        const r = this.rigs.get(e.target);
        if (r) { r.plateFlash = 0.3; r.recoil.kick(-3); impactFx(this.scene).ripple(e.pos, Math.sin(r.facing), Math.cos(r.facing), r.baseGlow, 1.6); }
        break;
      }
      case 'blocked': {
        const r = this.rigs.get(e.target);
        if (r) {
          r.plateFlash = 0.14;
          r.recoil.kick(-1.2);
          // A hex ripple across the plate, facing out along the rig's facing.
          impactFx(this.scene).ripple(e.pos, Math.sin(r.facing), Math.cos(r.facing), r.baseGlow, 0.9);
        }
        break;
      }
      case 'enemyFire': {
        const r = this.rigs.get(e.target);
        if (r) { r.recoil.kick(-2.5); r.flash = Math.max(r.flash, 0.03); }
        break;
      }
      case 'kill': {
        const r = this.rigs.get(e.target);
        if (r && r.dying < 0) {
          r.dying = 0;
          r.root.position.set(e.pos[0], e.pos[1], e.pos[2]);
          if (r.boss) this.bossFx.stop();
          const cause = this.causeAt(r, e.pos, e.crit === true);
          r.death = deathStyle(r.kind === 'boss', r.legs.length >= 2 && r.knees.length >= 2, cause, r.deathSeed);
          if (r.death === 'headpop' && r.p.weak) this.popHead(r);
          else if (r.death === 'headpop') r.death = 'collapse';
          if (r.critter && r.critter.visible) r.death = 'blast';
          // The splitter comes apart down its seam: two halves fly off sideways (the sim's splitlings appear there).
          if (r.real === 'splitter' && !(r.critter && r.critter.visible)) { this.splitApart(r); r.death = 'blast'; }
          if (r.death === 'blast') this.burst(r, r.real === 'splitter' ? 0.35 : 1);
        }
        break;
      }
      default:
        break;
    }
  }

  private make(tg: Target): Rig {
    const kind = tg.kind as EnemyKind;
    const real = kindOf(tg);
    const col = kind === 'boss' ? (BOSS_LOOKS[this.bossLook] ?? ROBOT_COLORS.boss) : (VARIANT_COLORS[real] ?? ROBOT_COLORS[kind]);
    const root = new THREE.Group();
    const yaw = new THREE.Group();
    const pose = new THREE.Group();
    root.add(yaw);
    yaw.add(pose);
    const body = new THREE.MeshLambertMaterial({ color: col.body, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: col.dark, flatShading: true });
    const eye = new THREE.MeshBasicMaterial({ color: col.eye });
    const glow = new THREE.MeshBasicMaterial({ color: col.glow });
    const plate = kind === 'shield'
      ? new THREE.MeshLambertMaterial({ color: 0x7ae8ff, emissive: 0x1a6a90, transparent: true, opacity: 0.7, depthWrite: false })
      : null;
    const ice = new THREE.Mesh(BOX, ICE_MAT);
    ice.visible = false;
    root.add(ice);
    const mark = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const b = new THREE.Mesh(BOX, MARK_MAT);
      b.scale.set(0.3, 0.08, 0.08);
      b.position.set(Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35);
      b.rotation.y = a + Math.PI / 2;
      b.renderOrder = 30;
      mark.add(b);
    }
    mark.visible = false;
    root.add(mark);
    const r: Rig = {
      id: tg.id, kind, real, rank: tg.rank ?? '', root, yaw, pose, body, dark, eye, glow, plate,
      baseBody: new THREE.Color(col.body), baseEye: new THREE.Color(col.eye), baseGlow: new THREE.Color(col.glow),
      p: {}, legs: [], knees: [], flames: [], ice, mark,
      mats: [], baseOpacity: [], baseTransparent: [], fade: 1, hm: 0, grow: 1, lift: 0,
      seen: 0, phase: (tg.id * 1.73) % (Math.PI * 2), walk: 0, time: 0, flash: 0, sinceHit: 99, plateFlash: 0,
      squash: new Spring(260, 12), tilt: new Spring(90, 10), recoil: new Spring(200, 16),
      facing: Math.atan2(tg.facing[0], tg.facing[2]), spawnT: 0, dying: -1, burnAcc: 0,
      lastX: tg.pos[0], lastZ: tg.pos[2], hover: tg.ai?.hover ?? ENEMY_STATS[real].height,
      eyeAt: EYE_AT[kind], halo: new THREE.Sprite(), bossPhase: 1, outlines: [], outlined: true, far: 0, headPop: false,
      gphase: 0, vx: 0, vz: 0, lastFacing: Math.atan2(tg.facing[0], tg.facing[2]),
      leanP: new Spring(60, 12), leanR: new Spring(60, 12), hitP: new Spring(150, 11), hitR: new Spring(150, 11), hitY: new Spring(120, 12),
      headKick: new Spring(220, 13), aimYaw: 0, aimPitch: 0, lastAct: 0, sw: {}, critter: null,
      death: 'collapse', deathDx: 0, deathDz: 0, deathSeed: Math.random(), phaseT: -1, sink: 0, fidgetT: 0, fidgetAt: 3 + Math.random() * 5, pieces: [],
      boss: null, ba: null, bossAim: 0, deathPops: 0, trims: null,
    };
    if (kind === 'boss') {
      // The act's boss: its own rig (bossrigs.ts) with three more paints (trim, the hottest core, embers).
      const look = (BOSS_PALETTES[this.bossLook as BossLook] ? this.bossLook : 'warden') as BossLook;
      const pal = BOSS_PALETTES[look];
      const accent = new THREE.MeshLambertMaterial({ color: pal.accent, flatShading: true });
      const hot = new THREE.MeshBasicMaterial({ color: pal.hot });
      const ember = new THREE.MeshBasicMaterial({ color: pal.ember });
      accent.userData.slot = 'accent'; hot.userData.slot = 'hot'; ember.userData.slot = 'ember';
      r.boss = buildBossRig(look, pose, { body, dark, accent, eye, glow, hot, ember, flame: FLAME_MAT, cone: CONE });
      r.ba = newBossAnim();
      r.p = r.boss.p;
      r.eyeAt = r.boss.eyeAt;
      r.mats.push(accent, hot, ember);
      if (tg.id < 0) r.ba.introT = BOSS_INTRO_S;
      this.bossFx.look = look;
    } else BUILD[real](r);
    this.dress(r, tg);
    this.outline(r);
    this.collectPieces(r);
    if (MERGE) this.mergeStatic(r, `${tg.rank ?? ''}|${tg.affix ?? ''}|${r.boss?.look ?? ''}`);
    // Darkness: a glowing halo on the eye.
    const haloMat = new THREE.SpriteMaterial({ map: haloTexture(), color: col.eye, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    r.halo.material = haloMat;
    const hs = kind === 'boss' ? 2.4 : real === 'splitling' || kind === 'swarm' ? 0.5 : 0.9;
    r.halo.scale.set(hs, hs, hs);
    r.halo.position.set(...r.eyeAt);
    r.halo.visible = this.dark;
    pose.add(r.halo);
    r.mats.push(haloMat);
    // Each rig owns these (shared ice, flame, wing and mark materials are left alone by the fade).
    r.mats = [body, dark, eye, glow, ...(plate ? [plate] : []), ...r.mats];
    r.baseOpacity = r.mats.map((m) => m.opacity);
    r.baseTransparent = r.mats.map((m) => m.transparent);
    r.hm = Math.max(0.3, new THREE.Box3().setFromObject(pose).getSize(this.v).y / Math.max(1e-3, root.scale.y));
    this.scene.add(root);
    if (tg.id >= 0) this.spawnBeam(tg);
    return r;
  }

  /**
   * Builds one robot of every base kind (and the shared materials' programs) far
   * below the floor, so the first wave does not stall on shader compiles; the
   * caller compiles the scene, then calls `clear`.
   */
  prewarm(): void {
    const kinds: SpawnKind[] = ['chaser', 'shooter', 'shield', 'swarm', 'boss', 'bomber', 'sniper', 'healer', 'splitter', 'charger', 'splitling'];
    kinds.forEach((real, i) => {
      const kind = ENEMY_BODY[real];
      const tg = {
        id: -1 - i, kind, pos: [0, -500, 0], vel: [0, 0, 0], radius: ENEMY_STATS[real].radius, hp: 1, maxHp: 1, alive: true,
        status: { freeze: 1, burn: 1, mark: 1 }, statusPower: {}, facing: [0, 0, 1],
        ...(real !== kind ? { variant: real } : {}), ...(i === 1 ? { rank: 'elite' } : {}),
      } as unknown as Target;
      const rig = this.make(tg);
      rig.ice.visible = true;
      rig.mark.visible = true;
      for (const c of rig.pose.children) c.visible = true;
      this.rigs.set(tg.id, rig);
    });
  }

  /** Outline shells round the rig's big body boxes (hidden until it is far away). */
  private outline(r: Rig): void {
    const found: THREE.Mesh[] = [];
    r.pose.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material === r.body && m.geometry === BOX && m.scale.x * m.scale.y * m.scale.z >= OUTLINE_MIN_VOLUME) found.push(m);
    });
    // A boss is big and many-plated: outline only its largest masses (each shell is a draw).
    if (r.boss) {
      found.sort((a, b) => b.scale.x * b.scale.y * b.scale.z - a.scale.x * a.scale.y * a.scale.z);
      found.length = Math.min(found.length, 8);
    }
    for (const m of found) {
      const shell = new THREE.Mesh(BOX, r.boss ? BOSS_RIM_MAT : OUTLINE_MAT);
      shell.renderOrder = -1;
      m.add(shell);
      r.outlines.push({ mesh: shell, w: m.scale.x, h: m.scale.y, d: m.scale.z });
    }
    this.showOutline(r, false);
  }

  private showOutline(r: Rig, on: boolean): void {
    if (on === r.outlined) return;
    r.outlined = on;
    for (const o of r.outlines) o.mesh.visible = on;
  }

  /** How busy the screen is (feel.ts clutter01): from 0.15 every enemy is outlined. */
  busy01 = 0;

  /** The outline colour for the room (theme.enemyOutline). */
  setOutlineColor(hex: number): void {
    OUTLINE_MAT.color.setHex(hex);
  }

  /**
   * After prewarm: the stand-in robots are hidden and kept (never disposed), so
   * the shader programs their materials hold stay compiled for the first wave.
   */
  park(): void {
    for (const [id, rig] of this.rigs) {
      if (id >= 0) continue;
      rig.root.visible = false;
      this.rigs.delete(id);
    }
  }

  /** Rank trims and the affix marker (enemytrims.ts); every non-boss gets the ward bubble. */
  private dress(r: Rig, tg: Target): void {
    if (r.kind === 'boss') return;
    const R = ENEMY_STATS[r.real].radius;
    // The top of the head (or the body, whichever is higher), pose space.
    const hz = HEAD_ZONES[r.real];
    const top = Math.max(R, hz.up + hz.r);
    r.trims = dressTrims(r.pose, r.root, r.p.weak, R, top, tg.rank, tg.affix);
  }

  private spawnBeam(tg: Target): void {
    const b = this.beams[this.nextBeam]!;
    this.nextBeam = (this.nextBeam + 1) % BEAMS;
    const st = ENEMY_STATS[tg.kind as EnemyKind];
    b.t = 0;
    b.mesh.visible = true;
    b.mesh.position.set(tg.pos[0], this.floorY, tg.pos[2]);
    // A short flash of light at the feet (SPAWN_BEAM_M tall), not a column that fills the view.
    b.mesh.scale.set(st.radius * 1.1, SPAWN_BEAM_M, st.radius * 1.1);
    const sp = this.fx.sparks;
    this.c.setHex(BEAM_MAT_COLOR);
    const n = tg.kind === 'swarm' ? 3 : tg.kind === 'boss' ? 40 : 12;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const rr = st.radius * 1.2;
      sp.spawn(tg.pos[0] + Math.cos(a) * rr, this.floorY + 0.1, tg.pos[2] + Math.sin(a) * rr,
        Math.cos(a) * 0.5, 3 + Math.random() * 4, Math.sin(a) * 0.5, this.c, 0.5 + Math.random() * 0.3, 0.09, 0, 1);
    }
  }

  /** Fades a robot toward CLOSE_FADE_MIN when it is right against the camera (feel.ts). */
  private applyFade(rig: Rig, f: number): void {
    if (f === rig.fade) return;
    const was = rig.fade < 1;
    const now = f < 1;
    rig.fade = f;
    for (let i = 0; i < rig.mats.length; i++) {
      const m = rig.mats[i]!;
      m.opacity = rig.baseOpacity[i]! * f;
      if (was !== now) {
        m.transparent = now || rig.baseTransparent[i]!;
        m.needsUpdate = true;
      }
    }
  }

  /**
   * Head-pop death (a kill on the weak point): the head flies off spinning, the
   * neck spits sparks in the eye colour, then the body bursts as usual.
   */
  private popHead(r: Rig): void {
    const head = r.p.weak;
    if (!head) return;
    r.headPop = true;
    r.root.updateMatrixWorld(true);
    head.getWorldPosition(this.v);
    head.visible = false;
    const z = HEAD_ZONES[r.real];
    const size = z.r * 1.5 * r.root.scale.x;
    const a = Math.random() * Math.PI * 2;
    this.fx.chunks.spawn(this.v.x, this.v.y, this.v.z, Math.cos(a) * 2.5, 7 + Math.random() * 3, Math.sin(a) * 2.5,
      size, size * 0.85, size, r.baseBody, 2.2);
    const spark = this.c2;
    for (let i = 0; i < 26; i++) {
      spark.copy(i % 3 ? r.baseEye : TINT.white);
      const b = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 6;
      this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, Math.cos(b) * sp * 0.5, 4 + Math.random() * 8, Math.sin(b) * sp * 0.5,
        spark, 0.35 + Math.random() * 0.3, 0.08 + size * 0.1, 14, 1.2);
    }
  }

  // ------------------------------------------------------------ debug: weak-point overlay

  private zoneMeshes: THREE.Mesh[] | null = null;
  private zonesOn = false;
  private readonly zoneAt: Vec3 = [0, 0, 0];
  /** Draws every living enemy's sim weak point (enemies.ts headZone) as a wire sphere, to check against the rigs' heads. */
  setHeadZones(on: boolean): void {
    this.zonesOn = on;
    if (on && !this.zoneMeshes) {
      const geo = new THREE.IcosahedronGeometry(1, 2);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe040, wireframe: true, depthTest: false, transparent: true, opacity: 0.9 });
      this.zoneMeshes = [];
      for (let i = 0; i < MAX_ENEMIES * 2; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.visible = false;
        m.renderOrder = 40;
        this.scene.add(m);
        this.zoneMeshes.push(m);
      }
    }
    if (!on && this.zoneMeshes) for (const m of this.zoneMeshes) m.visible = false;
  }

  private syncZones(targets: Target[]): void {
    const ms = this.zoneMeshes;
    if (!this.zonesOn || !ms) return;
    let n = 0;
    for (const tg of targets) {
      if (!tg.alive || n >= ms.length) continue;
      const r = headZone(tg, this.zoneAt);
      if (r <= 0) continue;
      const m = ms[n++]!;
      m.visible = true;
      m.position.set(this.zoneAt[0], this.zoneAt[1], this.zoneAt[2]);
      m.scale.setScalar(r);
    }
    for (let i = n; i < ms.length; i++) ms[i]!.visible = false;
  }

  clear(): void {
    this.frame++;
    // The weak-point overlay is a debug view: a new room never inherits it.
    this.setHeadZones(false);
    this.maxHp.clear();
    for (const r of this.rigs.values()) r.dying = -1;
    this.drop(true);
    for (const b of this.beams) { b.mesh.visible = false; b.t = 1; }
    this.bossFx.clear();
    this.bossRig = null;
  }

  /** True while a Lamplighter in its last phase is alive: its lantern is the light (scene.ts darkness). */
  get bossDark(): boolean {
    const r = this.bossRig;
    return !!r && r.dying < 0 && r.boss?.look === 'lamplighter' && (r.ba?.phase ?? 1) >= 3 && (r.ba?.phaseT ?? -1) < 0;
  }

  /** A marker over every living robot past FAR_MARK_M (the boss past FAR_MARK_BOSS_M), a fixed angular size, bobbing. */
  private syncFarMarks(): void {
    let n = 0;
    const cap = this.farMarks.instanceMatrix.count;
    for (const rig of this.rigs.values()) {
      if (rig.dying >= 0 || !rig.root.parent || n >= cap) continue;
      const boss = rig.real === 'boss';
      const p = rig.root.position;
      const d = Math.hypot(p.x - this.eye.x, p.y - this.eye.y, p.z - this.eye.z);
      if (d < (boss ? FAR_MARK_BOSS_M : FAR_MARK_M)) continue;
      const size = d * (boss ? FAR_MARK_ANGLE * 2.6 : FAR_MARK_ANGLE);
      const top = ENEMY_STATS[rig.real].height * rig.root.scale.y;
      this.v.set(p.x, p.y - rig.hover + top + size * 1.2 + 0.08 * Math.sin(this.time * 3 + n), p.z);
      this.s.setScalar(size);
      this.m.compose(this.v, this.q.identity(), this.s);
      this.farMarks.setMatrixAt(n, this.m);
      this.farMarks.setColorAt(n, FAR_MARK_COLOR.set(boss ? 0xff4ad0 : rig.rank === 'elite' || rig.rank === 'miniboss' ? 0xffc040 : 0xff5a4a));
      n++;
    }
    this.farMarks.count = n;
    if (n > 0) { this.farMarks.instanceMatrix.needsUpdate = true; this.farMarks.instanceColor!.needsUpdate = true; }
  }

  sync(targets: Target[], dt: number, cam: THREE.Vector3): void {
    this.frame++;
    this.time += dt;
    this.eye.copy(cam);
    this.bars = 0;
    for (const tg of targets) {
      if (tg.kind === 'dummy' || !tg.alive) continue;
      let rig = this.rigs.get(tg.id);
      if (rig && rig.dying >= 0) continue; // the id has been reused while the old one dies: let it finish
      if (!rig) { rig = this.make(tg); this.rigs.set(tg.id, rig); }
      rig.seen = this.frame;
      this.maxHp.set(tg.id, tg.maxHp);
      // One bad rig must never stop the frame: it is reported once and left as it was.
      try { this.animate(rig, tg, dt, cam); } catch (err) { if (!rig.broken) { rig.broken = true; console.warn('robot animate failed', tg.kind, tg.rank, tg.affix, err); } }
      this.bar(rig, tg, cam);
    }
    this.barBack.count = this.barFill.count = this.bars;
    if (this.bars > 0) { this.barBack.instanceMatrix.needsUpdate = true; this.barFill.instanceMatrix.needsUpdate = true; }
    // A boss whose weak point has moved (phase 2 on): the new spot glows and pulses.
    this.weakGlow.visible = false;
    for (const tg of targets) {
      if (tg.kind !== 'boss' || !tg.alive || !tg.weak) continue;
      const r = headZone(tg, this.weakAt);
      if (r <= 0) continue;
      this.weakGlow.position.set(this.weakAt[0], this.weakAt[1], this.weakAt[2]);
      this.weakGlow.scale.setScalar(r * (0.85 + 0.15 * Math.sin(this.time * 7)));
      this.weakGlow.visible = true;
      break;
    }
    this.showContactRing(targets, cam);
    let shadows = 0;
    for (const rig of this.rigs.values()) {
      if (rig.dying >= 0) this.animateDeath(rig, dt);
      if (shadows < MAX_ENEMIES * 2 && rig.root.parent) {
        const st = ENEMY_STATS[rig.real];
        const ground = rig.root.position.y - rig.lift - rig.hover;
        const s = st.radius * 2.2 * rig.root.scale.x;
        this.v.set(rig.root.position.x, Math.max(this.floorY, ground) + 0.015, rig.root.position.z);
        this.s.set(s, 1, s);
        this.m.compose(this.v, this.q.identity(), this.s);
        this.shadows.setMatrixAt(shadows++, this.m);
      }
    }
    this.shadows.count = shadows;
    if (shadows > 0) this.shadows.instanceMatrix.needsUpdate = true;
    this.syncFarMarks();
    this.syncZones(targets);
    // The boss's attacks, anchored on its rig.
    let br: Rig | null = null;
    for (const rig of this.rigs.values()) if (rig.boss && rig.root.parent && (!br || rig.dying < 0)) br = rig;
    this.bossRig = br;
    this.bossFx.floorY = this.floorY;
    this.bossFx.eye.copy(cam);
    if (br) br.root.updateMatrixWorld(true);
    // The Lamplighter's lantern glows while it hangs on the boom.
    this.bossFx.lit = !!br && br.dying < 0 && br.boss!.look === 'lamplighter' && br.boss!.p.lamp?.visible === true;
    this.bossFx.update(dt, this.anchorFn, br && br.dying < 0 ? br.root.position : null);
    for (const b of this.beams) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      const u = b.t / 0.3;
      if (u >= 1) { b.mesh.visible = false; continue; }
      b.mat.opacity = 0.55 * (1 - u);
      b.mesh.scale.x = b.mesh.scale.z = Math.max(0.05, b.mesh.scale.x * (1 - dt * 3));
    }
    this.drop(false);
  }

  /**
   * A damaged robot's health bar: a thin strip over its head, turned to the camera, sized to read at range.
   * Not drawn for the boss (the HUD bar), nor within BAR_NEAR_M (the near fade: no strip across the view), nor far off.
   */
  private bar(r: Rig, tg: Target, cam: THREE.Vector3): void {
    if (!barShows(tg, r.sinceHit) || this.bars >= MAX_ENEMIES || !r.root.parent || r.spawnT < SPAWN_S) return;
    const p = r.root.position;
    const dx = cam.x - p.x, dz = cam.z - p.z;
    const d = Math.hypot(dx, dz);
    if (d < BAR_NEAR_M || d > BAR_FAR_M) return;
    const yaw = Math.atan2(dx, dz);
    const w = BAR_W * Math.max(1, d / BAR_GROW_M);
    const h = BAR_H * Math.max(1, d / BAR_GROW_M);
    // The root stands at the hit centre (hover over the ground): the bar goes just over the rig's own top.
    const y = p.y - r.hover + r.hm * r.root.scale.x + 0.22 + h;
    const frac = Math.max(0, Math.min(1, tg.hp / tg.maxHp));
    this.q.setFromAxisAngle(Y_AXIS, yaw);
    this.v.set(p.x, y, p.z);
    this.s.set(w + h * 0.6, h * 1.8, 1);
    this.m.compose(this.v, this.q, this.s);
    this.barBack.setMatrixAt(this.bars, this.m);
    // Left-anchored fill: shifted along the bar's right (cos yaw, 0, -sin yaw) and a hair toward the camera.
    const off = ((frac - 1) * w) / 2;
    this.v.set(p.x + Math.cos(yaw) * off + (dx / d) * 0.01, y, p.z - Math.sin(yaw) * off + (dz / d) * 0.01);
    this.s.set(Math.max(1e-3, w * frac), h, 1);
    this.m.compose(this.v, this.q, this.s);
    this.barFill.setMatrixAt(this.bars, this.m);
    this.bars++;
  }

  private animate(r: Rig, tg: Target, dt: number, cam: THREE.Vector3): void {
    const st = tg.status;
    const frozen = (st.freeze ?? 0) > 0;
    const da = frozen ? 0 : dt; // frozen robots stop moving
    r.time += da;
    r.sinceHit += dt;
    const t = r.time + r.phase;
    const kind = r.kind;
    // Every rig is built in metres for its own kind's standard radius.
    const stats = ENEMY_STATS[r.real];
    const ai = tg.ai;
    const boss = kind === 'boss';

    // Ground velocity from movement since last frame (the sim's vel is steering; this is what shows), smoothed.
    const dx = tg.pos[0] - r.lastX, dz = tg.pos[2] - r.lastZ;
    r.lastX = tg.pos[0]; r.lastZ = tg.pos[2];
    const jump = Math.hypot(dx, dz) > 3; // a teleport or a yank: no gait for it
    const ivx = dt > 0 && !jump ? dx / dt : 0, ivz = dt > 0 && !jump ? dz / dt : 0;
    const kv = 1 - Math.exp(-14 * dt);
    const pvx = r.vx, pvz = r.vz;
    r.vx += (ivx - r.vx) * kv; r.vz += (ivz - r.vz) * kv;
    const speed = Math.min(14, Math.hypot(r.vx, r.vz));

    // Spawn pop.
    r.spawnT = Math.min(SPAWN_S, r.spawnT + dt);
    const pop = easeOutBack(r.spawnT / SPAWN_S);
    const sizeScale = tg.radius / stats.radius;
    // Far away the robot is drawn bigger, never under ENEMY_MIN_PX tall (a boss: BOSS_MIN_FRAC of the view). A walker
    // keeps its feet down; a flier grows about its centre, so it stays over its hit sphere (measured: lifting a far
    // swarm by its growth put centre-mass shots 1.2 m over a 0.25 m sphere at 40 m).
    const centreDist = Math.hypot(tg.pos[0] - cam.x, tg.pos[1] - cam.y, tg.pos[2] - cam.z);
    r.grow = farGrow(r.hm * sizeScale, centreDist, boss, this.viewTan, this.viewPx);
    const scale = sizeScale * r.grow * Math.max(0.01, pop);
    r.lift = GAITS[r.real] ? (r.grow - 1) * (ai?.hover ?? stats.height) * sizeScale : 0;
    r.root.position.set(tg.pos[0], tg.pos[1] + r.lift, tg.pos[2]);
    // A walker on a lava pool stands in it: its feet sink to the lava surface (hazards.LAVA_DROP).
    const wade = GAITS[r.real] && tg.pos[1] - (ai?.hover ?? stats.height) < this.floorY + 0.05 && overLava(tg.pos[0], tg.pos[2]) ? LAVA_DROP : 0;
    r.sink += (wade - r.sink) * Math.min(1, dt * 10);
    r.root.position.y -= r.sink;
    r.root.scale.setScalar(scale);
    const lifted = (st.float ?? 0) > 0 ? (tg.statusPower.float ?? 0) : 0;
    r.hover = (ai?.hover ?? stats.height) + lifted;

    // Turn toward the facing: quick for small kinds, deliberate for heavy ones.
    const want = Math.atan2(tg.facing[0], tg.facing[2]);
    let d = want - r.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const turnRate = boss ? 3 : kind === 'shield' || r.real === 'charger' ? 7 : 12;
    r.facing += d * Math.min(1, da * turnRate);
    r.yaw.rotation.y = r.facing;
    let yawRate = dt > 0 ? (r.facing - r.lastFacing) / dt : 0;
    yawRate = Math.atan2(Math.sin(yawRate * dt), Math.cos(yawRate * dt)) / Math.max(1e-4, dt);
    r.lastFacing = r.facing;

    const surface = Math.hypot(tg.pos[0] - cam.x, tg.pos[1] - cam.y, tg.pos[2] - cam.z) - tg.radius;
    this.applyFade(r, Math.min(closeFade(surface), nearCameraFade(surface)));
    const camDist = surface + tg.radius;
    // Far away: an outline a few pixels thick (shells grown by a fixed screen width) and a glow lift.
    const far = enemyFar01(camDist);
    // A busy screen (the gun's own effects piling up): every enemy wears its outline, near ones too, so it stays readable.
    // A boss always wears its light rim (BOSS_RIM_MAT), in the dark too.
    const ring = r.boss ? 1 : Math.max(far, this.busy01 > 0.15 ? Math.min(1, this.busy01 + 0.2) : 0);
    this.showOutline(r, ring > 0 && (!this.dark || !!r.boss));
    if (r.outlined) {
      const ot = (Math.max(outlineMetres(camDist), this.busy01 > 0.15 ? 0.03 : 0, r.boss ? BOSS_RIM_M : 0) * Math.min(1, ring * 3)) / Math.max(0.05, scale);
      for (const o of r.outlines) o.mesh.scale.set(1 + (2 * ot) / o.w, 1 + (2 * ot) / o.h, 1 + (2 * ot) / o.d);
    }
    r.far = far;

    // States (rigmotion ENEMY_STATES): each eased in and out by its status, their poses summed.
    const sp = zeroPose(this.sp);
    let tint: THREE.Color | null = null;
    let tintPri = -1;
    const launched = lifted >= LAUNCH_LIFT_M || (st.launch ?? 0) > 0;
    for (const [name, def] of ENEMY_STATES) {
      let on = (st[def.status] ?? 0) > 0;
      if (name === 'floating') on = on && !launched;
      else if (name === 'launched') on = launched;
      const w0 = r.sw[name] ?? 0;
      if (!on && w0 < 1e-3) { if (w0) r.sw[name] = 0; continue; }
      const w = easeWeight(w0, on, dt);
      r.sw[name] = w;
      def.pose(t, w, sp);
      if (on && def.tint !== null && def.priority > tintPri) { tintPri = def.priority; tint = this.tintOf(def.tint); }
    }
    this.polymorph(r, (r.sw.polymorph ?? 0) > 0.5);
    if (r.critter?.visible) {
      // The critter stands on the floor at its own size, whatever the shrunk radius scales the root by.
      const inv = 1 / Math.max(0.05, scale);
      r.critter.position.y = -r.hover * inv;
      r.critter.scale.setScalar(inv);
      animateCritter(r.critter, t, Math.hypot(r.vx, r.vz) > 0.3);
    }

    // Springs: squash on hits, lean back while knocked back, recoil when firing or blocking, the hit shoves.
    const stagger = ai ? ai.recoilS / KNOCKBACK_S : 0;
    const act = ai?.act ?? 0;
    const acting = act === 2;
    const dazed = act === 3;
    // Follow-through: a lunge or dash that just ended overshoots back and settles.
    if (r.lastAct === 2 && act !== 2) { r.tilt.kick(-2.2); r.squash.kick(-1.5); }
    r.lastAct = act;
    r.tilt.target = -0.45 * Math.max(0, stagger);
    // Lean into acceleration along the facing and into turns (heavier bodies lean less, and later).
    const ax = dt > 0 ? (r.vx - pvx) / dt : 0, az = dt > 0 ? (r.vz - pvz) / dt : 0;
    const fwdA = ax * Math.sin(r.facing) + az * Math.cos(r.facing);
    leanFor(fwdA, speed, yawRate, this.lean);
    const heavy = boss ? 0.35 : kind === 'shield' || r.real === 'charger' ? 0.7 : 1;
    r.leanP.target = this.lean.pitch * heavy;
    r.leanR.target = this.lean.roll * heavy;
    for (const sp2 of [r.squash, r.tilt, r.recoil, r.leanP, r.leanR, r.hitP, r.hitR, r.hitY, r.headKick]) sp2.step(dt);
    const sq = Math.max(-0.35, Math.min(0.35, r.squash.x + sp.squash));
    const w = frozen ? 0 : windup(tg);

    const P = r.pose;
    P.position.set(sp.x, sp.y, Math.max(-0.4, r.recoil.x * 0.1));
    P.rotation.set(
      r.tilt.x + r.leanP.x + clampAbs(r.hitP.x * 0.06, 0.5) + sp.pitch,
      clampAbs(r.hitY.x * 0.06, 0.4) + sp.yaw,
      r.leanR.x + clampAbs(r.hitR.x * 0.06, 0.5) + sp.roll,
    );
    P.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);
    if (sp.shake > 0) {
      P.position.x += (Math.random() - 0.5) * sp.shake * 2;
      P.position.z += (Math.random() - 0.5) * sp.shake * 2;
    }

    // Anticipation reads in the body: it sinks and draws back as an attack winds up, then the action throws it forward.
    // A melee rusher (chaser, splitter, charger) crouches back hard: low, drawn away from the player, nose down.
    const rusher = r.real === 'chaser' || r.real === 'splitter' || r.real === 'charger';
    if (w > 0.02 && !boss) {
      P.position.y -= (rusher ? 0.16 : 0.06) * w;
      if (rusher) P.position.z -= 0.24 * w;
      P.rotation.x -= (rusher ? 0.22 : 0.12) * w * w;
    }
    if (acting) P.rotation.x += 0.35;
    if (dazed) {
      P.rotation.z += Math.sin(t * 9) * 0.25;
      P.rotation.x += Math.sin(t * 7) * 0.1;
      if (Math.random() < dt * 10) {
        this.c.setRGB(1, 0.95, 0.4);
        const a = t * 6;
        this.fx.sparks.spawn(tg.pos[0] + Math.cos(a) * tg.radius, tg.pos[1] + tg.radius + 0.3, tg.pos[2] + Math.sin(a) * tg.radius,
          0, 0.5, 0, this.c, 0.4, 0.1, 0, 1, 1);
      }
    }

    // Idle: a slow weight shift, and now and then a fidget (a look round, a shake of the head).
    const idle = speed < 0.3 && w < 0.05 && !acting ? 1 : 0;
    r.fidgetT += da;
    let fidget = 0;
    if (r.fidgetT > r.fidgetAt) {
      const u = (r.fidgetT - r.fidgetAt) / 0.9;
      if (u >= 1) { r.fidgetT = 0; r.fidgetAt = 3 + Math.random() * 5; } else fidget = Math.sin(u * Math.PI) * idle;
    }
    P.rotation.z += idle * Math.sin(t * 1.3) * 0.025;

    // Aim: the head (and a little of the body) tracks the player.
    const head = r.boss ? undefined : r.p.head ?? r.p.weak;
    if (head) {
      const lx = cam.x - tg.pos[0], lz = cam.z - tg.pos[2];
      let rel = Math.atan2(lx, lz) - r.facing;
      rel = Math.atan2(Math.sin(rel), Math.cos(rel));
      const pitch = -Math.atan2(cam.y - (tg.pos[1] + 0.4), Math.max(0.5, Math.hypot(lx, lz)));
      const ka = 1 - Math.exp(-(boss ? 3 : 8) * da);
      r.aimYaw += (clampAbs(rel, 0.7) + fidget * 0.6 * Math.sin(r.deathSeed * 9) - r.aimYaw) * ka;
      r.aimPitch += (clampAbs(pitch, 0.4) - r.aimPitch) * ka;
      head.rotation.set(r.aimPitch + clampAbs(r.headKick.x * 0.05, 0.8) + sp.head + fidget * 0.15, r.aimYaw, fidget * 0.2 * Math.sin(t * 7));
    }

    // Gait: legs swing so planted feet hold the ground (rigmotion.ts), at the speed actually covered.
    const gait = GAITS[r.real];
    if (gait && r.legs.length > 0) {
      const amp = sp.stop > 0.5 ? 0 : gaitAmplitude(gait.g, speed / Math.max(0.05, sizeScale));
      r.gphase = gaitAdvance(gait.g, r.gphase, (speed * da) / Math.max(0.05, sizeScale), amp, da);
      for (let i = 0; i < r.legs.length; i++) {
        const off = gait.offsets[i] ?? 0;
        const flail = sp.limbs * (i % 2 ? -1 : 1);
        r.legs[i]!.rotation.x = hipAngle(r.gphase, amp, off) + flail;
        r.knees[i]!.rotation.x = kneeAngle(gait.g, r.gphase, amp, off) - Math.abs(flail) * 0.6;
      }
      P.position.y += gaitBob(gait.g, r.gphase, amp) - gait.g.bob * 0.5 * Math.min(1, amp / gait.g.ampWalk);
      // A biped sways over the planted foot.
      if (r.legs.length === 2) P.rotation.z += Math.sin(r.gphase) * 0.05 * Math.min(1, amp / gait.g.ampWalk);
    }

    switch (kind) {
      case 'chaser': {
        // Lunge tell: head down, jaw opening as the tell runs; on the lunge the jaw snaps.
        const lunge = frozen ? 0 : Math.max(w, clamp01(1 - (camDist - 1.5) / 2.5) * 0.6);
        if (r.p.head) r.p.head.rotation.x += 0.35 * lunge;
        r.p.jaw!.rotation.x = 0.55 * lunge * (acting ? 1 : 0.7 + 0.3 * Math.sin(t * 30));
        r.p.tail!.rotation.y = Math.sin(t * (6 + speed)) * 0.4;
        r.p.tail!.rotation.x = -0.2 * w;
        this.hot(r, Math.max(w, lunge * 0.5), w > 0.02);
        break;
      }
      case 'shooter': {
        P.position.y += Math.sin(t * 2.4) * 0.08 * (1 - w);
        P.rotation.z += Math.sin(t * 1.3) * 0.08;
        P.rotation.x += Math.min(0.3, speed * 0.06);
        const shake = w * w * 0.03;
        P.position.x += Math.sin(t * 70) * shake;
        // The lens swells from its built size (variants build their own).
        const eye = r.p.eye!;
        const es = (eye.userData.base ??= eye.scale.clone()) as THREE.Vector3;
        eye.scale.set(es.x * (1 + w * 0.45), es.y * (1 + w * 0.45), es.z);
        const ch = r.p.charge!;
        ch.visible = w > 0.05;
        if (ch.visible) { const s = 0.05 + w * 0.2 + Math.sin(t * 40) * 0.015; ch.scale.set(s, s, s); ch.rotation.set(t * 5, t * 7, 0); }
        for (const f of r.flames) f.scale.set(0.09, (0.22 + Math.random() * 0.14 + speed * 0.03) * (frozen ? 0 : 1), 0.09);
        r.p.tip!.visible = Math.sin(t * 5) > 0;
        this.hot(r, w);
        break;
      }
      case 'shield': {
        const plate = r.p.plate!;
        // The slam: the plate draws back and up (anticipation), then drives forward with the blow.
        plate.position.z = 0.56 - 0.3 * w + (acting ? 0.25 : 0);
        plate.position.y = 0.02 + 0.15 * w;
        plate.rotation.x = -0.35 * w;
        // Worn: cracks show at two thirds and one third, the face dims; broken: the plate is gone.
        const pf = tg.plateMax ? Math.max(0, (tg.plate ?? 0) / tg.plateMax) : 1;
        plate.visible = pf > 0;
        for (let i = 0; i < 4; i++) { const c = r.p[`crack${i}`]; if (c) c.visible = pf < 1 - (i + 1) * 0.2; }
        if (r.plate) { const k = r.mats.indexOf(r.plate); if (k >= 0) r.baseOpacity[k] = 0.3 + 0.4 * pf; }
        if (r.plate) {
          r.plateFlash = Math.max(0, r.plateFlash - dt);
          if (r.plateFlash > 0) r.plate.emissive.setRGB(0.9, 0.95, 1);
          else r.plate.emissive.setHex(0x1a6a90).multiplyScalar(1 + 0.5 * Math.sin(t * 4) * 0.5 + w);
        }
        this.hot(r, w);
        break;
      }
      case 'swarm': {
        const buzz = 0.03 + w * 0.06;
        P.position.x += Math.sin(t * 23) * buzz;
        P.position.y += Math.sin(t * 17 + 1) * buzz + Math.sin(t * 3) * 0.06;
        P.rotation.z += Math.sin(t * 9) * 0.25;
        P.rotation.x += Math.min(0.5, speed * 0.08);
        const flap = frozen ? 0.3 : Math.sin(t * 55) * 0.8;
        r.legs[0]!.rotation.z = flap;
        r.legs[1]!.rotation.z = -flap;
        this.hot(r, w);
        break;
      }
      case 'boss': {
        this.animateBoss(r, tg, dt, da, t, cam, speed / Math.max(0.05, sizeScale));
        break;
      }
    }
    // Variant motion on top of the body's.
    if (r.real === 'healer') r.p.halo!.rotation.y += da * (2.5 + 6 * w);
    else if (r.real === 'splitling') r.p.crystal!.rotation.y += da * 6;
    else if (r.real === 'sniper' && ai?.act === 1) r.p.barrel!.scale.x = r.p.barrel!.scale.y = 0.07 * (1 + 0.3 * Math.sin(t * 40));
    // Flames and wings flail with the state limbs too (a launched flyer tumbles).
    if (!gait && sp.limbs !== 0) P.rotation.x += sp.limbs * 0.3;

    // Body tint: a hit flashes white; else the strongest state's tint; else hurt darkening.
    const body = r.body;
    const spawnGlow = 1 - r.spawnT / SPAWN_S;
    if (r.flash > 0) {
      r.flash -= dt;
      body.color.copy(TINT.white);
      body.emissive.setRGB(0.9, 0.9, 0.9);
    } else if (tint) {
      const burning = tint === this.tintOf(0xff6a20);
      const pulse = burning ? 0.6 + 0.4 * Math.sin(this.time * 22 + r.phase) : 1;
      body.color.copy(r.baseBody).lerp(tint, 0.6);
      body.emissive.copy(tint).multiplyScalar(0.3 * pulse);
    } else {
      // Hurt darkening (a boss only a little: its phases already show the damage).
      body.color.copy(TINT.hurt).lerp(r.baseBody, (r.boss ? 0.8 : 0.45) + (r.boss ? 0.2 : 0.55) * Math.max(0, tg.hp / tg.maxHp));
      // The boss's hull runs hot in phase 3.
      if (r.bossPhase === 3 && r.boss && r.boss.look !== 'lamplighter') body.emissive.setRGB(0.12 + 0.08 * Math.sin(this.time * 8), 0.02, 0.01);
      else body.emissive.copy(r.baseBody).multiplyScalar(0.38 * r.far);
    }
    // Staggered (sim: Target.staggerS, after a solid hit): the body flickers hot and flinches while it lasts.
    const stag = tg.staggerS ?? 0;
    if (stag > 0 && r.flash <= 0) {
      const on = Math.sin(this.time * 48 + r.phase) > 0 ? 1 : 0.35;
      body.emissive.lerp(TINT.white, Math.min(1, stag * 4) * 0.45 * on);
      P.rotation.x -= Math.min(0.18, stag * 0.9);
    }
    // A contact attack winding up (CONTACT_WINDUP_S): the body flickers amber, faster and hotter as the hit nears.
    const cwS = CONTACT_WINDUP_S[r.real] ?? 0;
    const cu = cwS > 0 && tg.ai && !boss ? Math.min(1, (tg.ai.contactS ?? 0) / cwS) : 0;
    if (cu > 0.02 && r.flash <= 0) {
      const on = 0.6 + 0.4 * Math.sin(this.time * (24 + 30 * cu) + r.phase);
      body.emissive.lerp(this.c.setHex(WINDUP_FLASH), Math.min(1, 0.35 + 0.65 * cu) * on);
    }
    // Materialising: the body glows the beam's colour and cools as it lands.
    if (spawnGlow > 0) body.emissive.lerp(this.c.setHex(BEAM_MAT_COLOR), spawnGlow * 0.5);
    if ((st.charm ?? 0) > 0) r.eye.color.copy(TINT.charmed);

    r.ice.visible = frozen;
    if (frozen) {
      const s = stats.radius * 2.3;
      r.ice.scale.set(s, s * 1.05, s);
      r.ice.rotation.y = r.phase;
    }
    const marked = (st.mark ?? 0) > 0;
    r.mark.visible = marked;
    if (marked) {
      r.mark.position.y = stats.radius + 0.5;
      r.mark.rotation.y = this.time * 3;
      const s = 1 / Math.max(0.3, r.root.scale.x);
      r.mark.scale.setScalar(s * (1 + 0.1 * Math.sin(this.time * 10)));
    }
    const burning = (st.burn ?? 0) > 0;
    if (burning && dt > 0) {
      r.burnAcc += dt;
      const rr = tg.radius;
      while (r.burnAcc > 0.05) {
        r.burnAcc -= 0.05;
        this.c.setRGB(1, 0.35 + Math.random() * 0.4, 0.05);
        this.fx.sparks.spawn(tg.pos[0] + (Math.random() - 0.5) * rr * 1.4, tg.pos[1] + (Math.random() - 0.3) * rr,
          tg.pos[2] + (Math.random() - 0.5) * rr * 1.4, 0, 1.5 + Math.random() * 2, 0, this.c, 0.35 + Math.random() * 0.2, 0.12 + rr * 0.1, -2, 1.5, 0.2);
        if (Math.random() < 0.2) {
          this.c.setRGB(0.18, 0.16, 0.16);
          this.fx.smoke.spawn(tg.pos[0], tg.pos[1] + rr, tg.pos[2], 0, 1.2, 0, this.c, 0.8, 0.25 + rr * 0.2, -0.5, 0.5, 2.2);
        }
      }
    }
    if (r.trims) animateTrims(r.trims, this.time, r.phase, Math.max(0, tg.hp / tg.maxHp), !!tg.ward, (this.floorY - r.root.position.y) / Math.max(0.05, r.root.scale.y));
    // Shocked: arcs crawl over it.
    if ((r.sw.shocked ?? 0) > 0.3 && Math.random() < dt * 18) {
      this.c.setHex(0xd8c0ff);
      const rr = tg.radius;
      this.fx.sparks.spawn(tg.pos[0] + (Math.random() - 0.5) * rr * 2, tg.pos[1] + (Math.random() - 0.5) * rr * 2, tg.pos[2] + (Math.random() - 0.5) * rr * 2,
        (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, this.c, 0.12, 0.06, 0, 1, 0);
    }
  }

  /** One boss frame: its state from the sim's events, the pose (bossrigs.ts), the phase set piece, the intro's effects. */
  private animateBoss(r: Rig, tg: Target, dt: number, da: number, t: number, cam: THREE.Vector3, speed: number): void {
    const b = r.boss!, ba = r.ba!;
    const P = r.pose;
    const ph = Math.max(1, Math.min(3, Math.max(tg.ai?.phase ?? 1, ba.phase))) as 1 | 2 | 3;
    if (ph !== r.bossPhase) {
      r.bossPhase = ph;
      ba.phase = ph;
      const look = BOSS_PHASE_LOOK[b.look][ph];
      r.baseGlow.setHex(look.glow);
      r.baseEye.setHex(look.eye);
      if (ba.phaseT < 0) ba.phaseT = 0;
    }
    ba.introT += dt;
    if (ba.tellId) { ba.tellT += da; if (ba.tellT > ba.tellS + 0.5) ba.tellId = ''; }
    if (ba.actId) { ba.actT += da; if (ba.actT > ba.actS + 1.5) ba.actId = ''; }
    ba.aimRel = Math.atan2(Math.sin(r.bossAim - r.facing), Math.cos(r.bossAim - r.facing));
    const lx = cam.x - tg.pos[0], lz = cam.z - tg.pos[2];
    let rel = Math.atan2(lx, lz) - r.facing;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    const pitch = -Math.atan2(cam.y - (tg.pos[1] + 1.35), Math.max(0.5, Math.hypot(lx, lz)));
    const ka = 1 - Math.exp(-3 * da);
    ba.trackYaw += (rel - ba.trackYaw) * ka;
    ba.trackPitch += (pitch - ba.trackPitch) * ka;
    ba.speed = speed;
    ba.jolt = Math.max(0, ba.jolt - dt * 3);
    if (ba.phaseT >= 0) {
      const was = ba.phaseT;
      ba.phaseT += dt;
      if (was < BOSS_BLOW_S && ba.phaseT >= BOSS_BLOW_S) this.blowPlates(r, tg, ph);
      if (ba.phaseT >= BOSS_PHASE_S) ba.phaseT = -1;
    }
    for (const c of BOSS_INTRO_CUES[b.look]) if (ba.introT - dt < c.at && ba.introT >= c.at) this.introCue(r, tg, c.kind);
    const o = poseBoss(b, ba, t, da);
    P.position.y += o.y;
    P.rotation.x += o.pitch;
    P.rotation.z += o.roll;
    P.rotation.y += o.yaw;
    if (o.shake > 0) {
      P.position.x += (Math.random() - 0.5) * o.shake * 2;
      P.position.z += (Math.random() - 0.5) * o.shake * 2;
    }
    const heat = Math.min(1, Math.max(0, o.heat));
    r.eye.color.copy(r.flash > 0 ? TINT.white : r.baseEye).lerp(TINT.white, heat * 0.4);
    r.glow.color.copy(r.baseGlow).lerp(TINT.white, heat * 0.45);
    if (ba.phaseT >= BOSS_BLOW_S && ba.phaseT < 1) r.eye.color.copy(TINT.white);
    // From phase 2: smoke off the opened armour; phase 3: sparks pour off too (sparse: it must stay readable).
    if (ph >= 2 && dt > 0 && Math.random() < dt * (ph === 3 ? 8 : 4)) {
      const x = tg.pos[0] + (Math.random() - 0.5) * 2.4, y = tg.pos[1] + 0.6 + (b.look === 'foundry-mind' ? 0.8 : 0), z = tg.pos[2] + (Math.random() - 0.5) * 2.4;
      this.c.setRGB(0.15, 0.13, 0.14);
      this.fx.smoke.spawn(x, y, z, 0, 1.5, 0, this.c, 1.1, 0.5, -0.4, 0.6, 2);
      if (ph === 3) {
        this.c.copy(r.baseGlow);
        for (let i = 0; i < 2; i++) this.fx.sparks.spawn(x, y, z, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, this.c, 0.4, 0.08, 10, 1.5);
      }
    }
    // The Lamplighter's stovepipe smokes; its lantern sheds embers.
    if (b.look === 'lamplighter' && dt > 0 && Math.random() < dt * 5) {
      if (bossAnchor(b, 'pipe', this.v)) { this.c.setRGB(0.1, 0.09, 0.09); this.fx.smoke.spawn(this.v.x, this.v.y, this.v.z, 0, 1.2, 0, this.c, 1.4, 0.35, -0.3, 0.6, 3); }
      if (bossAnchor(b, 'lantern', this.v)) { this.c.copy(b.m.hot.color); this.fx.sparks.spawn(this.v.x, this.v.y - 0.2, this.v.z, (Math.random() - 0.5) * 0.6, -0.5, (Math.random() - 0.5) * 0.6, this.c, 0.6, 0.07, 2, 1, 0.3); }
    }
    // The Mind's vents breathe steam.
    if (b.look === 'foundry-mind' && dt > 0 && Math.random() < dt * 3) {
      const s2 = Math.random() < 0.5 ? -1 : 1;
      this.c.setRGB(0.55, 0.55, 0.58);
      this.fx.smoke.spawn(tg.pos[0] + s2 * 2.6, tg.pos[1] - 1.45, tg.pos[2] + (Math.random() - 0.5) * 3, s2 * 1.5, 0.8, 0, this.c, 1.2, 0.4, -0.3, 0.8, 2.5);
    }
  }

  /** Plates come off the boss at its phase change: thrown as chunks in their own paint, with sparks. */
  private blowPlates(r: Rig, tg: Target, ph: number): void {
    for (const pl of r.boss!.plates) if (!pl.popped && pl.phase <= ph) this.popPlate(r, pl, 1);
    this.bossBlow(r, tg);
  }

  private popPlate(r: Rig, pl: BossPlate, force: number): void {
    const b = r.boss!;
    pl.popped = true;
    r.root.updateMatrixWorld(true);
    const centre = r.root.position;
    const sc = r.root.scale.x;
    const paint = [r.baseBody, r.dark.color, b.base.accent, r.baseGlow];
    for (const pc of pl.pieces) {
      pl.obj.localToWorld(this.v.set(pc.x, pc.y, pc.z));
      const ox = this.v.x - centre.x, oz = this.v.z - centre.z;
      const l = Math.hypot(ox, oz) || 1;
      const sp = (4 + Math.random() * 3) * force;
      this.fx.chunks.spawn(this.v.x, this.v.y, this.v.z, (ox / l) * sp, 4 + Math.random() * 4, (oz / l) * sp,
        Math.min(1.2, pc.sx * sc), Math.min(1.2, pc.sy * sc), Math.min(1.2, pc.sz * sc), paint[pc.slot]!, 2.4);
    }
    pl.obj.getWorldPosition(this.v);
    this.c.copy(r.baseGlow);
    for (let i = 0; i < 14; i++) {
      this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 8, 2 + Math.random() * 5, (Math.random() - 0.5) * 8, this.c, 0.45, 0.1, 10, 1.4);
    }
    this.c.setRGB(0.16, 0.14, 0.14);
    this.fx.smoke.spawn(this.v.x, this.v.y, this.v.z, 0, 1.2, 0, this.c, 1.1, 0.5, -0.3, 0.8, 2);
    pl.obj.visible = false;
  }

  /** The boss's contact zone on the floor (contactRing), from the sim's own reach, wind-up and cooldown. */
  private showContactRing(targets: readonly Target[], cam: THREE.Vector3): void {
    const ring = this.contactRing;
    ring.visible = false;
    for (const tg of targets) {
      if (tg.kind !== 'boss' || !tg.alive) continue;
      const reach = bossContactReach(tg.radius);
      const d = Math.hypot(cam.x - tg.pos[0], cam.z - tg.pos[2]);
      const v = contactRingLook(d, reach, tg.ai ? tg.ai.contactS / (CONTACT_WINDUP_S.boss || 1) : 0, (tg.ai?.cooldownS ?? 0) > 0, this.time);
      if (v.opacity <= 0) return;
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = v.opacity;
      mat.color.setHex(v.color);
      ring.position.set(tg.pos[0], this.floorY + 0.03, tg.pos[2]);
      ring.scale.setScalar(reach);
      ring.visible = true;
      return;
    }
  }

  /** The intro's moments: dust as the Warden rises, the Lamplighter's landing, every boss powering up. */
  private introCue(r: Rig, tg: Target, kind: 'rise' | 'land' | 'power'): void {
    const p = tg.pos;
    const fy = this.floorY;
    if (kind === 'rise' || kind === 'land') {
      this.c.setRGB(0.42, 0.38, 0.36);
      const n = kind === 'land' ? 16 : 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.fx.smoke.spawn(p[0] + Math.sin(a) * 1.8, fy + 0.3, p[2] + Math.cos(a) * 1.8, Math.sin(a) * 4, 0.6, Math.cos(a) * 4, this.c, 1.2, 0.9, -0.2, 1.4, 2.4);
      }
      this.c.copy(r.dark.color);
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        this.fx.chunks.spawn(p[0] + Math.sin(a) * 1.5, fy + 0.2, p[2] + Math.cos(a) * 1.5, Math.sin(a) * 4, 4 + Math.random() * 5, Math.cos(a) * 4, 0.3, 0.2, 0.3, this.c, 1.6);
      }
      this.bossFx.ring(p[0], fy + 0.08, p[2], 1.5, kind === 'land' ? 9 : 6, 0.6, 0xffffff);
      r.squash.kick(kind === 'land' ? -6 : -3);
    } else {
      this.bossFx.ring(p[0], fy + 0.1, p[2], 2, 26, 1.2, r.baseEye.getHex());
      this.bossFx.flash(p[0], p[1] + 1.35, p[2], 0.6, 2.4, 0.3, r.baseEye.getHex());
    }
  }

  private readonly tints = new Map<number, THREE.Color>();
  private tintOf(hex: number): THREE.Color {
    let c = this.tints.get(hex);
    if (!c) { c = new THREE.Color(hex); this.tints.set(hex, c); }
    return c;
  }

  /** Polymorphed: the robot is swapped for a small critter (critters.ts), with a puff each way. */
  private polymorph(r: Rig, on: boolean): void {
    const was = r.critter?.visible === true;
    if (on === was) return;
    if (on && !r.critter) {
      r.critter = buildCritter(r.baseBody, r.baseEye);
      r.yaw.add(r.critter);
    }
    r.critter!.visible = on;
    r.pose.visible = !on;
    r.root.updateMatrixWorld(true);
    r.root.getWorldPosition(this.v);
    this.c.setHex(0xffe75c);
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, Math.cos(a) * 3, Math.random() * 3, Math.sin(a) * 3, this.c, 0.4, 0.1, 4, 1.5);
    }
    this.c.setRGB(0.9, 0.9, 0.95);
    for (let i = 0; i < 4; i++) this.fx.smoke.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 2, 0.8, (Math.random() - 0.5) * 2, this.c, 0.5, 0.35, -0.3, 0.6, 1.5);
  }

  /** The boss's armour blowing open at a phase change: a ring of sparks, smoke and chunks of plating. */
  private bossBlow(r: Rig, tg: Target): void {
    const p = tg.pos;
    this.c.copy(r.baseGlow);
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      this.fx.sparks.spawn(p[0] + Math.cos(a) * 1.4, p[1], p[2] + Math.sin(a) * 1.4, Math.cos(a) * 9, 2 + Math.random() * 3, Math.sin(a) * 9, this.c, 0.5, 0.12, 8, 1.5);
    }
    this.c.copy(r.dark.color);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.fx.chunks.spawn(p[0] + Math.cos(a) * 1.2, p[1] + 0.3, p[2] + Math.sin(a) * 1.2, Math.cos(a) * 5, 5 + Math.random() * 4, Math.sin(a) * 5, 0.35, 0.12, 0.3, this.c, 2);
    }
    this.c.setRGB(0.15, 0.13, 0.14);
    for (let i = 0; i < 6; i++) this.fx.smoke.spawn(p[0], p[1] + 0.5, p[2], (Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3, this.c, 1.4, 0.9, -0.4, 1, 2.5);
    r.squash.kick(-5);
  }

  /** Eyes and glow parts heat toward red-white with `h` (wind-up), blinking near the end. */
  private hot(r: Rig, h: number, tell = false): void {
    if (h <= 0.01) {
      r.eye.color.copy(r.flash > 0 ? TINT.white : r.baseEye);
      r.glow.color.copy(r.baseGlow);
      return;
    }
    // A real attack tell (not just a close enemy) flashes the eye white from its start, so it reads early.
    const blink = (tell || h > 0.7) && Math.sin(r.time * 40) > 0 ? 1 : 0;
    r.eye.color.copy(r.baseEye).lerp(blink ? TINT.white : TINT.red, Math.min(1, h * 1.1));
    r.glow.color.copy(r.baseGlow).lerp(TINT.white, h * 0.8);
  }

  /** How a kill at `pos` happened: a crit, inside a fresh blast, or inside fresh shock / fire / ice. */
  private causeAt(r: Rig, pos: Vec3, crit: boolean): { crit: boolean; blast: boolean; energy: boolean } {
    let blast = false, energy = false;
    for (const f of this.recent) {
      if (this.time - f.t > 0.2) continue;
      const d = Math.hypot(pos[0] - f.x, pos[1] - f.y, pos[2] - f.z);
      if (d > f.r + 0.6) continue;
      if (f.kind === 'explode') {
        blast = true;
        const l = Math.hypot(pos[0] - f.x, pos[2] - f.z) || 1;
        r.deathDx = (pos[0] - f.x) / l; r.deathDz = (pos[2] - f.z) / l;
      } else energy = true;
    }
    if (!blast) {
      // Torn apart away from the camera's side of it otherwise (along its back).
      r.deathDx = -Math.sin(r.facing); r.deathDz = -Math.cos(r.facing);
    }
    return { crit, blast, energy };
  }

  /** The body's boxes, kept for a blast death (pose space): the biggest few, with their paint. */
  private collectPieces(r: Rig): void {
    r.pose.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(r.pose.matrixWorld).invert();
    const found: { m: THREE.Matrix4; sx: number; sy: number; sz: number; slot: 0 | 1 | 2 | 3; v: number }[] = [];
    const ws = new THREE.Vector3(), wp = new THREE.Vector3(), wq = new THREE.Quaternion();
    r.pose.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.geometry !== BOX) return;
      const slot = m.material === r.body ? 0 : m.material === r.dark ? 1 : m.material === r.glow ? 2 : m.material === r.eye ? 3 : -1;
      if (slot < 0) return;
      const local = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
      local.decompose(wp, wq, ws);
      const v = ws.x * ws.y * ws.z;
      if (v < 0.002) return;
      found.push({ m: new THREE.Matrix4().compose(wp, wq, new THREE.Vector3(1, 1, 1)), sx: ws.x, sy: ws.y, sz: ws.z, slot: slot as 0 | 1 | 2 | 3, v });
    });
    found.sort((a, b) => b.v - a.v);
    r.pieces = found.slice(0, r.kind === 'boss' ? 22 : 12);
  }

  /**
   * Fewer draws: the plain boxes that ride one group with one paint are merged into
   * one mesh (geometry shared by every rig of the kind, cached). Named moving parts,
   * outlined boxes, flames and wings stay their own meshes.
   */
  private static readonly merged = new Map<string, THREE.BufferGeometry>();
  private mergeStatic(r: Rig, rank: string): void {
    const keep = new Set<THREE.Object3D>(Object.values(r.p));
    for (const f of r.flames) keep.add(f);
    const groups: THREE.Object3D[] = [];
    r.pose.traverse((o) => { if (!(o as THREE.Mesh).isMesh && !o.userData.noMerge) groups.push(o); });
    const slots: THREE.Material[] = [r.body, r.dark, r.eye, r.glow];
    groups.forEach((g, gi) => {
      const bySlot = new Map<THREE.Material, THREE.Mesh[]>();
      for (const c of g.children) {
        const m = c as THREE.Mesh;
        if (!m.isMesh || keep.has(m) || m.children.length > 0 || m.geometry !== BOX) continue;
        const mat = m.material as THREE.Material;
        if (!slots.includes(mat) && !mat.userData?.trim && !mat.userData?.slot) continue;
        let list = bySlot.get(mat);
        if (!list) bySlot.set(mat, (list = []));
        list.push(m);
      }
      for (const [mat, list] of bySlot) {
        if (list.length < 2) continue;
        const si = slots.indexOf(mat);
        const key = `${r.real}|${rank}|${gi}|${si >= 0 ? si : String(mat.userData.slot ?? 'trim')}`;
        let geo = RobotLayer.merged.get(key);
        if (!geo) {
          geo = mergeGeometries(list.map((m) => { m.updateMatrix(); return BOX.clone().applyMatrix4(m.matrix); }), false)!;
          RobotLayer.merged.set(key, geo);
        }
        for (const m of list) g.remove(m);
        g.add(new THREE.Mesh(geo, mat));
      }
    });
  }

  private animateDeath(r: Rig, dt: number): void {
    r.dying += dt;
    const dur = DEATH_STYLE_S[r.death];
    const u = Math.min(1, r.dying / dur);
    const P = r.pose;
    this.showOutline(r, false);
    r.ice.visible = false;
    r.mark.visible = false;
    const flick = Math.sin(r.dying * 70) > 0;
    switch (r.death) {
      case 'collapse':
      case 'headpop': {
        // Legs give, the body drops onto them and keels over to one side; the eyes go out.
        const e = u * u;
        for (let i = 0; i < r.legs.length; i++) {
          r.legs[i]!.rotation.x += ((i % 2 ? -0.9 : 0.9) - r.legs[i]!.rotation.x) * Math.min(1, dt * 10);
          // Not every rig has a knee per leg (walkers with stiff legs).
          const knee = r.knees[i];
          if (knee) knee.rotation.x += (-1.6 - knee.rotation.x) * Math.min(1, dt * 10);
        }
        P.position.y = -r.hover * 0.55 * e;
        P.rotation.x += (0.45 - P.rotation.x) * Math.min(1, dt * 6);
        P.rotation.z += ((r.deathSeed < 0.5 ? -1 : 1) * 1.1 * e - P.rotation.z) * Math.min(1, dt * 8);
        r.eye.color.copy(u < 0.5 && flick ? r.baseEye : TINT.hurt);
        r.glow.color.copy(TINT.hurt);
        r.body.emissive.setRGB(0, 0, 0);
        if (r.headPop && r.p.weak && dt > 0) this.neckSparks(r);
        if (u >= 1) this.burst(r, 0.45);
        break;
      }
      case 'crash': {
        // Thrusters cut: it drops, spinning, and breaks on the floor.
        const fall = 0.5 * 14 * r.dying * r.dying;
        P.position.y = -Math.min(r.hover * 0.8, fall);
        P.rotation.x += dt * 6 * (r.deathSeed - 0.3);
        P.rotation.z += dt * 9 * (r.deathSeed < 0.5 ? -1 : 1);
        for (const f of r.flames) f.visible = false;
        r.eye.color.copy(flick ? TINT.white : TINT.hurt);
        if (fall >= r.hover * 0.8 || u >= 1) this.burst(r, 0.7);
        break;
      }
      case 'dissolve': {
        // Energy kill: it lights up from inside and comes apart upward in sparks.
        r.body.color.copy(r.baseGlow).lerp(TINT.white, 0.4);
        r.body.emissive.copy(r.baseGlow).multiplyScalar(1.2 * (1 - u * 0.5));
        r.dark.emissive.copy(r.baseGlow).multiplyScalar(0.6 * (1 - u));
        P.scale.set(1 + 0.15 * u, Math.max(0.02, 1 - u), 1 + 0.15 * u);
        P.position.y = r.hover * 0.3 * u;
        if (dt > 0) {
          r.root.getWorldPosition(this.v);
          const rr = ENEMY_STATS[r.real].radius * r.root.scale.x;
          this.c.copy(r.baseGlow);
          for (let i = 0; i < 4; i++) {
            this.fx.sparks.spawn(this.v.x + (Math.random() - 0.5) * rr * 2, this.v.y + (Math.random() - 0.5) * rr * 2 * (1 - u), this.v.z + (Math.random() - 0.5) * rr * 2,
              0, 2 + Math.random() * 3, 0, this.c, 0.5, 0.08, -3, 1, 0.3);
          }
        }
        if (u >= 1) { r.dying = -2; r.root.removeFromParent(); }
        break;
      }
      case 'boss': {
        this.bossDeath(r, u, dt);
        break;
      }
      default: // 'blast' bursts on the kill event itself
        if (r.dying >= 0) this.burst(r);
        break;
    }
  }

  /**
   * The boss's staged death (BOSS_DEATH_S): the pose sags (bossrigs.ts), plates come
   * off one by one with small blasts along the hull, the Lamplighter's lantern drops
   * and smashes into a fire burst, and at the end a capped flash, a ring and the burst.
   */
  private bossDeath(r: Rig, u: number, dt: number): void {
    const b = r.boss!, ba = r.ba!;
    const P = r.pose;
    const o = this.deathOut;
    poseBossDeath(b, ba, u, this.time, o);
    P.position.set((Math.random() - 0.5) * o.shake * 2, o.y, (Math.random() - 0.5) * o.shake * 2);
    P.rotation.set(o.pitch, o.yaw, o.roll);
    const flick = Math.sin(r.dying * 70) > 0;
    r.body.color.copy(r.baseBody).multiplyScalar(1 - 0.45 * u);
    r.body.emissive.setRGB(0.25 * u * (flick ? 1 : 0.5), 0.08 * u, 0.02 * u);
    r.eye.color.copy(u < 0.6 ? (flick ? TINT.white : r.baseEye) : TINT.hurt);
    r.glow.color.copy(r.baseGlow).lerp(TINT.white, 0.5 * u);
    if (dt <= 0) return;
    const prev = Math.max(0, (r.dying - dt) / BOSS_DEATH_S);
    // Plates, in order.
    const plates = b.plates;
    while (r.deathPops < plates.length && u >= deathPlateAt(r.deathPops, plates.length)) {
      const pl = plates[r.deathPops++]!;
      if (!pl.popped) this.popPlate(r, pl, 0.8);
    }
    // Small blasts across the hull.
    if (u < 0.92 && Math.random() < dt * (6 + 10 * u)) {
      const p = r.root.position;
      const x = p.x + (Math.random() - 0.5) * 2.8, y = p.y + (Math.random() - 0.3) * 2.2, z = p.z + (Math.random() - 0.5) * 2.8;
      this.c.setRGB(1, 0.7, 0.25);
      for (let i = 0; i < 8; i++) this.fx.sparks.spawn(x, y, z, (Math.random() - 0.5) * 9, (Math.random() - 0.2) * 9, (Math.random() - 0.5) * 9, this.c, 0.3, 0.12, 10, 2);
      this.c.setRGB(0.14, 0.12, 0.12);
      this.fx.smoke.spawn(x, y, z, 0, 1.5, 0, this.c, 1.2, 0.6, -0.3, 0.8, 2);
      this.bossFx.flash(x, y, z, 0.2, 0.9, 0.18, 0xffb050);
    }
    // The Lamplighter lets go of the lantern: it smashes on the floor in a burst of fire.
    if (b.look === 'lamplighter' && prev < 0.5 && u >= 0.5 && bossAnchor(b, 'lantern', this.v)) {
      const fy = this.floorY;
      this.bossFx.patch(this.v.x, this.v.z, 2.4, 1.6, b.base.hot.getHex());
      this.bossFx.ring(this.v.x, fy + 0.08, this.v.z, 0.4, 4, 0.5, 0xffa040);
      for (let i = 0; i < 30; i++) {
        this.c.setRGB(1, 0.4 + Math.random() * 0.4, 0.08);
        const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 5;
        this.fx.sparks.spawn(this.v.x, fy + 0.3, this.v.z, Math.cos(a) * sp, 3 + Math.random() * 5, Math.sin(a) * sp, this.c, 0.6, 0.14, 8, 1.2, 0.3);
      }
      this.c.copy(b.base.accent);
      for (let i = 0; i < 6; i++) this.fx.chunks.spawn(this.v.x, fy + 0.3, this.v.z, (Math.random() - 0.5) * 6, 3 + Math.random() * 3, (Math.random() - 0.5) * 6, 0.18, 0.18, 0.18, this.c, 1.6);
    }
    // The Mind's core swells, then the last flash.
    if (u >= 1) {
      const p = r.root.position;
      const col = b.look === 'foundry-mind' ? 0xbff8ff : b.look === 'lamplighter' ? 0xffc070 : 0xffd0c0;
      this.bossFx.flash(p.x, p.y + 1, p.z, 1, 5.5, 0.45, col);
      this.bossFx.ring(p.x, this.floorY + 0.08, p.z, 1.5, 14, 0.9, col);
      this.burst(r, 1);
    }
  }

  /** The splitter's two lobes fly apart sideways from a flash along the seam. */
  private splitApart(r: Rig): void {
    const p = r.root.position;
    const sc = r.root.scale.x;
    const rx = Math.cos(r.facing), rz = -Math.sin(r.facing);
    for (const s of [-1, 1]) {
      const x = p.x + rx * s * 0.27 * sc, z = p.z + rz * s * 0.27 * sc;
      this.fx.chunks.spawn(x, p.y + 0.05 * sc, z, rx * s * 5, 3.5, rz * s * 5, 0.44 * sc, 0.6 * sc, Math.min(0.9, 1.05 * sc), r.baseBody, 1.4);
    }
    this.c.copy(r.baseGlow);
    for (let i = 0; i < 24; i++) {
      const u = (i / 23 - 0.5) * 1.1 * sc;
      const fx = Math.sin(r.facing), fz = Math.cos(r.facing);
      this.fx.sparks.spawn(p.x + fx * u, p.y + (Math.random() - 0.3) * 0.6 * sc, p.z + fz * u, rx * (Math.random() - 0.5) * 6, 2 + Math.random() * 3, rz * (Math.random() - 0.5) * 6, this.c, 0.35, 0.09, 6, 1.5);
    }
    this.bossFx.flash(p.x, p.y + 0.1, p.z, 0.3 * sc, 1.1 * sc, 0.2, r.baseGlow.getHex());
  }

  private neckSparks(r: Rig): void {
    r.p.weak!.getWorldPosition(this.v);
    this.c.copy(r.baseEye);
    for (let i = 0; i < 3; i++) {
      this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 3, 5 + Math.random() * 4, (Math.random() - 0.5) * 3, this.c, 0.3, 0.07, 14, 1);
    }
  }

  /**
   * The robot comes apart: its own boxes (collectPieces) fly as physical chunks
   * along the death's direction (away from a blast), with sparks and smoke; then
   * the rig is removed (drop). `force` 0..1 (a collapse has already fallen: a smaller pop).
   */
  private burst(r: Rig, force = 1): void {
    r.root.updateMatrixWorld(true);
    const p = r.root.position;
    const st = ENEMY_STATS[r.real];
    const size = st.radius * r.root.scale.x;
    const boss = r.kind === 'boss';
    const dirX = r.deathDx, dirZ = r.deathDz;
    const along = r.death === 'blast' ? 6 : 2;
    const wm = new THREE.Matrix4();
    const wp = this.v, wq = this.q, ws = this.s;
    const slots = [r.baseBody, this.c2.copy(r.dark.color), r.baseGlow, r.baseEye];
    for (const pc of r.pieces) {
      wm.multiplyMatrices(r.pose.matrixWorld, pc.m);
      wm.decompose(wp, wq, ws);
      const sc = r.root.scale.x * Math.max(0.3, r.pose.scale.x);
      // Outward from the body's centre, plus along the blast, plus up.
      const ox = wp.x - p.x, oy = wp.y - p.y, oz = wp.z - p.z;
      const sp = (3 + Math.random() * 4) * force * (boss ? 1.4 : 1);
      this.fx.chunks.spawn(wp.x, wp.y, wp.z,
        ox * sp + dirX * along * force + (Math.random() - 0.5) * 2, 2.5 + oy * sp + Math.random() * 4 * force, oz * sp + dirZ * along * force + (Math.random() - 0.5) * 2,
        Math.min(0.9, pc.sx * sc), Math.min(0.9, pc.sy * sc), Math.min(0.9, pc.sz * sc), slots[pc.slot]!, 1.6 + Math.random() * 1.2);
    }
    const spark = this.c;
    const n = Math.round((boss ? 60 : r.kind === 'swarm' ? 8 : 22) * (0.5 + 0.5 * force));
    for (let i = 0; i < n; i++) {
      spark.copy(i % 2 ? r.baseEye : TINT.white);
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI;
      const sp = 6 + Math.random() * 10;
      this.fx.sparks.spawn(p.x, p.y, p.z, Math.cos(a) * Math.cos(e) * sp + dirX * along, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp + dirZ * along,
        spark, 0.25 + Math.random() * 0.35, 0.06 + size * 0.05, 14, 1.5);
    }
    spark.setRGB(0.2, 0.19, 0.2);
    const m = boss ? 10 : 3;
    for (let i = 0; i < m; i++) {
      this.fx.smoke.spawn(p.x + (Math.random() - 0.5) * size, p.y + (Math.random() - 0.5) * size, p.z + (Math.random() - 0.5) * size,
        (Math.random() - 0.5) * 2 + dirX, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 2 + dirZ, spark, 0.9 + Math.random() * 0.6, size * 0.9, -0.5, 1.2, 2.5);
    }
    r.dying = -2; // done: drop removes it
    r.root.removeFromParent();
  }

  /** Robots not seen this frame and not dying are removed (and all of them when `all`). */
  private drop(all: boolean): void {
    for (const [id, rig] of this.rigs) {
      if (!all && (rig.seen === this.frame || rig.dying >= 0)) continue;
      rig.root.removeFromParent();
      for (const m of rig.mats) m.dispose();
      this.rigs.delete(id);
      this.maxHp.delete(id);
    }
  }
}
