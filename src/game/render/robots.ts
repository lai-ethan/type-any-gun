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
  CHARGE_TELL_S, CONTACT_WINDUP_S, ENEMY_BODY, ENEMY_STATS, HEAD_ZONES, KNOCKBACK_S, LUNGE_TELL_S, MAX_ENEMIES, SNIPER_TELL_S, headZone, kindOf,
  type EnemyKind, type SpawnKind,
} from '../../sim/enemies';
import type { Vec3 } from '../../sim/types';
import { closeFade, enemyFar01, outlineMetres } from './feel';
import { sharedFx, type SharedFx } from './particles';
import { Spring } from './spring';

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
const ELITE_TRIM = 0xffd23f;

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
/** Seconds of the spawn-in pop. */
export const SPAWN_S = 0.45;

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
  if (kind === 'shooter') return ai.fireS > 0 ? clamp01(1 - ai.fireS / 0.8) : 0;
  if (kind === 'boss') return ai.fireS > 0 ? clamp01(1 - ai.fireS / 1.2) : 0;
  const w = CONTACT_WINDUP_S[real] ?? 0;
  return w > 0 ? clamp01(ai.contactS / w) : 0;
}

/** Overshooting ease for the spawn pop: 0 → 1 with a bump above 1 near the end. */
export function easeOutBack(u: number): number {
  const x = clamp01(u) - 1;
  const c = 2.2;
  return 1 + (c + 1) * x * x * x + c * x * x;
}

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CONE = new THREE.ConeGeometry(1, 1, 6).rotateX(Math.PI).translate(0, -0.5, 0); // points down, base at 0
const ICE_MAT = new THREE.MeshLambertMaterial({ color: 0xbfefff, emissive: 0x3a7fa8, transparent: true, opacity: 0.55, depthWrite: false });
const FLAME_MAT = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
const WING_MAT = new THREE.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide });
const MARK_MAT = new THREE.MeshBasicMaterial({ color: 0xff2a5a, depthTest: false });
/** The far-away outline: the body's big boxes again, a little larger, back faces only. */
const OUTLINE_MAT = new THREE.MeshBasicMaterial({ color: 0x0c0a10, side: THREE.BackSide, fog: false });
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
  id: number;
  kind: EnemyKind;
  /** The real kind (variant or base). */
  real: SpawnKind;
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
  seen: number;
  phase: number;
  walk: number;
  time: number;
  flash: number;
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

/** A two-segment leg hanging from a hip pivot; returns [hip, knee]. */
function leg(parent: THREE.Object3D, mat: THREE.Material, foot: THREE.Material, x: number, y: number, z: number,
  w: number, upper: number, lower: number): [THREE.Group, THREE.Group] {
  const hip = pivot(parent, x, y, z);
  add(hip, mat, w, upper, w * 1.05, 0, -upper / 2, 0);
  const knee = pivot(hip, 0, -upper, 0);
  add(knee, mat, w * 0.85, lower, w * 0.9, 0, -lower / 2, 0);
  add(knee, foot, w * 1.4, 0.07, w * 1.8, 0, -lower - 0.02, w * 0.25);
  return [hip, knee];
}

function buildChaser(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.72, 0.46, 0.95, 0, 0.02, -0.02);
  add(P, r.dark, 0.6, 0.12, 0.7, 0, 0.29, -0.1); // back plate
  add(P, r.dark, 0.12, 0.22, 0.12, 0, 0.42, -0.25).rotation.x = -0.6; // fin
  add(P, r.dark, 0.1, 0.18, 0.1, 0, 0.4, 0.02).rotation.x = -0.6;
  add(P, r.dark, 0.2, 0.3, 0.2, 0, 0.26, 0.4); // neck
  // The head (the weak point, HEAD_ZONES.chaser) is held up on the neck: its box centres on the zone.
  const head = pivot(P, 0, 0.37, 0.42);
  r.p.head = head;
  r.p.weak = head;
  add(head, r.body, 0.5, 0.36, 0.42, 0, 0.05, 0.18);
  add(head, r.eye, 0.44, 0.09, 0.05, 0, 0.1, 0.4); // visor
  const jaw = pivot(head, 0, -0.12, 0.0);
  r.p.jaw = jaw;
  add(jaw, r.dark, 0.42, 0.1, 0.4, 0, -0.03, 0.2);
  add(jaw, r.glow, 0.34, 0.03, 0.05, 0, 0.02, 0.38); // teeth glow
  const tail = pivot(P, 0, 0.1, -0.5);
  r.p.tail = tail;
  add(tail, r.dark, 0.05, 0.05, 0.45, 0, 0.12, -0.2).rotation.x = 0.5;
  add(tail, r.glow, 0.09, 0.09, 0.09, 0, 0.24, -0.4);
  const legMat = r.dark;
  for (const [x, z] of [[-0.3, 0.32], [0.3, 0.32], [-0.3, -0.34], [0.3, -0.34]] as const) {
    const [hip, knee] = leg(P, legMat, r.body, x, -0.18, z, 0.13, 0.5, 0.52);
    r.legs.push(hip); r.knees.push(knee);
  }
}

function buildShooter(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.72, 0.66, 0.66, 0, 0, 0);
  add(P, r.dark, 0.76, 0.1, 0.7, 0, 0.36, 0); // lid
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

function buildShield(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 1.0, 0.78, 0.62, 0, 0.08, -0.18);
  add(P, r.dark, 0.34, 0.3, 0.5, -0.62, 0.3, -0.18);
  add(P, r.dark, 0.34, 0.3, 0.5, 0.62, 0.3, -0.18);
  // The head stands on a neck above the plate (the weak point, HEAD_ZONES.shield): open from the front.
  add(P, r.dark, 0.22, 0.4, 0.22, 0, 0.64, -0.1);
  const H = weakPoint(r);
  add(H, r.body, 0.42, 0.36, 0.4, 0, 0, 0);
  add(H, r.dark, 0.46, 0.08, 0.44, 0, 0.17, 0);
  add(H, r.eye, 0.3, 0.06, 0.04, 0, 0.02, 0.21);
  add(P, r.dark, 0.14, 0.14, 0.62, -0.5, 0.05, 0.18); // arms reaching to the plate
  add(P, r.dark, 0.14, 0.14, 0.62, 0.5, 0.05, 0.18);
  const plate = pivot(P, 0, 0.02, 0.56);
  r.p.plate = plate;
  add(plate, r.plate!, 1.5, 1.42, 0.08, 0, 0, 0);
  add(plate, r.dark, 1.6, 0.1, 0.14, 0, 0.73, 0);
  add(plate, r.dark, 1.6, 0.1, 0.14, 0, -0.73, 0);
  add(plate, r.dark, 0.1, 1.5, 0.14, -0.78, 0, 0);
  add(plate, r.dark, 0.1, 1.5, 0.14, 0.78, 0, 0);
  add(plate, r.glow, 0.9, 0.06, 0.1, 0, 0.25, 0.02);
  add(plate, r.glow, 0.9, 0.06, 0.1, 0, -0.25, 0.02);
  for (const x of [-0.3, 0.3]) {
    const [hip, knee] = leg(P, r.dark, r.body, x, -0.32, -0.18, 0.27, 0.4, 0.36);
    r.legs.push(hip); r.knees.push(knee);
  }
}

function buildSwarm(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 0.34, 0.26, 0.42, 0, 0, 0);
  const H = weakPoint(r);
  add(H, r.body, 0.26, 0.22, 0.2, 0, 0, 0);
  add(H, r.eye, 0.07, 0.07, 0.04, -0.07, 0.02, 0.1);
  add(H, r.eye, 0.07, 0.07, 0.04, 0.07, 0.02, 0.1);
  add(P, r.dark, 0.32, 0.06, 0.3, 0, 0.15, -0.02);
  r.p.stinger = add(P, r.glow, 0.08, 0.08, 0.22, 0, -0.04, -0.3);
  for (const s of [-1, 1]) {
    const w = pivot(P, s * 0.15, 0.15, 0);
    add(w, WING_MAT, 0.42, 0.015, 0.24, s * 0.21, 0, 0);
    r.legs.push(w); // flapping wings use the legs list
  }
}

function buildBoss(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 2.0, 1.6, 1.7, 0, 0, 0);
  add(P, r.dark, 1.6, 0.95, 0.1, 0, 0.1, 0.86);
  r.p.eye = add(P, r.eye, 1.15, 0.28, 0.08, 0, 0.18, 0.92);
  add(P, r.dark, 0.7, 0.14, 0.14, -0.4, 0.48, 0.92).rotation.z = -0.25;
  add(P, r.dark, 0.7, 0.14, 0.14, 0.4, 0.48, 0.92).rotation.z = 0.25;
  add(P, r.dark, 1.2, 0.12, 0.08, 0, -0.22, 0.92);
  for (let i = 0; i < 5; i++) {
    const a = -0.6 + i * 0.3;
    const spike = add(P, i === 2 ? r.glow : r.dark, 0.2, 0.6 + (i === 2 ? 0.3 : 0), 0.2, -0.7 + i * 0.35, 0.95, -0.4);
    spike.rotation.z = -a;
  }
  // The crowned head on a thick neck (the weak point, HEAD_ZONES.boss), in front of the crown.
  add(P, r.dark, 0.5, 0.4, 0.5, 0, 0.95, 0.28);
  const H = weakPoint(r);
  add(H, r.body, 0.8, 0.62, 0.72, 0, 0, 0);
  add(H, r.glow, 0.6, 0.14, 0.06, 0, 0.04, 0.37);
  add(H, r.dark, 0.86, 0.1, 0.78, 0, 0.3, 0);
  const hatch = add(P, r.dark, 0.6, 0.12, 0.45, 0, 0.84, -0.62);
  r.p.hatch = hatch;
  const left = pivot(P, -1.12, 0, 0);
  add(left, r.dark, 0.3, 1.3, 1.3, 0, 0, 0);
  add(left, r.glow, 0.32, 0.1, 1.0, 0, 0.3, 0);
  const right = pivot(P, 1.12, 0, 0);
  add(right, r.dark, 0.3, 1.3, 1.3, 0, 0, 0);
  add(right, r.glow, 0.32, 0.1, 1.0, 0, 0.3, 0);
  r.p.left = left; r.p.right = right;
  const ring = pivot(P, 0, -0.15, 0);
  r.p.ring = ring;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const n = add(ring, r.glow, 0.24, 0.24, 0.24, Math.sin(a) * 1.5, 0, Math.cos(a) * 1.5);
    n.rotation.y = a;
  }
  for (const [x, z] of [[-0.55, -0.5], [0.55, -0.5], [-0.55, 0.5], [0.55, 0.5]] as const) {
    add(P, r.dark, 0.4, 0.3, 0.4, x, -0.92, z);
    r.flames.push(add(P, FLAME_MAT, 0.18, 0.5, 0.18, x, -1.07, z, CONE));
  }
}

/** Bomber "Mortar": a squat hover-hull, a fat mortar tube angled up, racked shells, four thrusters. */
function buildBomber(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 1.15, 0.42, 0.9, 0, -0.05, 0); // hull
  add(P, r.dark, 1.2, 0.08, 0.95, 0, 0.2, 0); // deck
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

/** Splitter: a two-lobed hound, each half its own block, a glowing seam between, twin visors. */
function buildSplitter(r: Rig): void {
  const P = r.pose;
  for (const s of [-1, 1]) {
    add(P, r.body, 0.44, 0.6, 1.05, s * 0.27, 0.05, 0);
    add(P, r.dark, 0.36, 0.2, 0.6, s * 0.27, 0.42, -0.05); // hump
  }
  add(P, r.glow, 0.08, 0.66, 1.1, 0, 0.05, 0); // the seam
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
    const [hip, knee] = leg(P, r.dark, r.body, x, -0.2, z, 0.14, 0.46, 0.48);
    r.legs.push(hip); r.knees.push(knee);
  }
}

/** Charger "Ram": a low heavy wedge behind a glowing ram plate with forward horns, thick legs. */
function buildCharger(r: Rig): void {
  const P = r.pose;
  add(P, r.body, 1.15, 0.6, 1.25, 0, 0.05, -0.05); // body
  add(P, r.dark, 0.9, 0.3, 0.9, 0, 0.45, -0.15).rotation.x = 0.25; // sloped back
  const head = pivot(P, 0, 0.0, 0.6);
  r.p.head = head;
  add(head, r.dark, 1.35, 0.75, 0.16, 0, 0.05, 0.08); // ram plate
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
    const [hip, knee] = leg(P, r.dark, r.body, x, -0.2, z, 0.24, 0.4, 0.42);
    r.legs.push(hip); r.knees.push(knee);
  }
}

/** Splitling "Shard": a tumbling pink crystal with stubby wings. */
function buildSplitling(r: Rig): void {
  const P = r.pose;
  const c = add(P, r.body, 0.36, 0.36, 0.36, 0, 0, 0);
  c.rotation.set(0.6, 0.4, 0.6);
  r.p.crystal = c;
  add(P, r.glow, 0.2, 0.2, 0.2, 0, 0, 0).rotation.set(0.2, 0.8, 0.1);
  const H = weakPoint(r); // the face (HEAD_ZONES.splitling)
  add(H, r.body, 0.2, 0.16, 0.12, 0, 0, 0);
  add(H, r.eye, 0.06, 0.06, 0.04, -0.06, -0.01, 0.06);
  add(H, r.eye, 0.06, 0.06, 0.04, 0.06, -0.01, 0.06);
  r.eyeAt = [0, 0.04, 0.26];
  r.p.stinger = add(P, r.glow, 0.06, 0.06, 0.16, 0, -0.04, -0.24);
  for (const s of [-1, 1]) {
    const w = pivot(P, s * 0.16, 0.1, 0);
    add(w, WING_MAT, 0.26, 0.015, 0.16, s * 0.13, 0, 0);
    r.legs.push(w);
  }
}

/** Every kind's body (variants included). */
const BUILD: Record<SpawnKind, (r: Rig) => void> = {
  chaser: buildChaser, shooter: buildShooter, shield: buildShield, swarm: buildSwarm, boss: buildBoss,
  bomber: buildBomber, sniper: buildSniper, healer: buildHealer, splitter: buildSplitter, charger: buildCharger, splitling: buildSplitling,
};
/** Where the base bodies' eyes are (for the darkness halo). */
const EYE_AT: Record<EnemyKind, [number, number, number]> = {
  chaser: [0, 0.47, 0.84], shooter: [0, 0.02, 0.42], shield: [0, 1.04, 0.15], swarm: [0, 0.06, 0.4], boss: [0, 0.18, 0.98],
};

/** Pooled light beams for spawn-ins. */
const BEAMS = 16;

export class RobotLayer {
  private readonly rigs = new Map<number, Rig>();
  private readonly fx: SharedFx;
  private frame = 0;
  private time = 0;
  floorY = 0;
  private readonly shadows: THREE.InstancedMesh;
  private readonly beams: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number }[] = [];
  private nextBeam = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    this.fx = sharedFx(scene);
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
    scene.add(this.shadows);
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
          r.flash = 0.07;
          r.squash.kick(-2.2 - Math.min(3, e.damage / 15));
        }
        break;
      }
      case 'blocked': {
        const r = this.rigs.get(e.target);
        if (r) { r.plateFlash = 0.14; r.recoil.kick(-1.2); }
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
          if (e.crit) this.popHead(r);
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
    const col = VARIANT_COLORS[real] ?? ROBOT_COLORS[kind];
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
      id: tg.id, kind, real, root, yaw, pose, body, dark, eye, glow, plate,
      baseBody: new THREE.Color(col.body), baseEye: new THREE.Color(col.eye), baseGlow: new THREE.Color(col.glow),
      p: {}, legs: [], knees: [], flames: [], ice, mark,
      mats: [], baseOpacity: [], baseTransparent: [], fade: 1,
      seen: 0, phase: (tg.id * 1.73) % (Math.PI * 2), walk: 0, time: 0, flash: 0, plateFlash: 0,
      squash: new Spring(260, 12), tilt: new Spring(90, 10), recoil: new Spring(200, 16),
      facing: Math.atan2(tg.facing[0], tg.facing[2]), spawnT: 0, dying: -1, burnAcc: 0,
      lastX: tg.pos[0], lastZ: tg.pos[2], hover: tg.ai?.hover ?? ENEMY_STATS[real].height,
      eyeAt: EYE_AT[kind], halo: new THREE.Sprite(), bossPhase: 1, outlines: [], outlined: true, far: 0, headPop: false,
    };
    BUILD[real](r);
    this.dress(r, tg);
    this.outline(r);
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
    for (const m of found) {
      const shell = new THREE.Mesh(BOX, OUTLINE_MAT);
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

  /** Rank trims on top of the body. */
  private dress(r: Rig, tg: Target): void {
    const P = r.pose;
    const R = ENEMY_STATS[r.real].radius;
    if (tg.rank) {
      // Elite: a gold band and a gold chevron overhead; mini-boss also wears a crown.
      const gold = new THREE.MeshBasicMaterial({ color: ELITE_TRIM });
      r.mats.push(gold);
      add(P, gold, R * 2.1, 0.07, R * 2.1, 0, -R * 0.2, 0);
      // Above the body and the head, whichever is higher.
      const hz = HEAD_ZONES[r.real];
      const top = Math.max(R, hz.up + hz.r) + (tg.rank === 'miniboss' ? 0.75 : 0.45);
      add(P, gold, 0.32, 0.08, 0.08, -0.12, top, 0).rotation.z = -0.6;
      add(P, gold, 0.32, 0.08, 0.08, 0.12, top, 0).rotation.z = 0.6;
      if (tg.rank === 'miniboss') {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          add(P, gold, 0.12, 0.3, 0.12, Math.sin(a) * R * 0.6, top - 0.5, Math.cos(a) * R * 0.6);
        }
      }
    }
  }

  private spawnBeam(tg: Target): void {
    const b = this.beams[this.nextBeam]!;
    this.nextBeam = (this.nextBeam + 1) % BEAMS;
    const st = ENEMY_STATS[tg.kind as EnemyKind];
    b.t = 0;
    b.mesh.visible = true;
    b.mesh.position.set(tg.pos[0], this.floorY, tg.pos[2]);
    b.mesh.scale.set(st.radius * 1.3, 14, st.radius * 1.3);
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
    for (const r of this.rigs.values()) r.dying = -1;
    this.drop(true);
    for (const b of this.beams) { b.mesh.visible = false; b.t = 1; }
  }

  sync(targets: Target[], dt: number, cam: THREE.Vector3): void {
    this.frame++;
    this.time += dt;
    for (const tg of targets) {
      if (tg.kind === 'dummy' || !tg.alive) continue;
      let rig = this.rigs.get(tg.id);
      if (rig && rig.dying >= 0) continue; // the id has been reused while the old one dies: let it finish
      if (!rig) { rig = this.make(tg); this.rigs.set(tg.id, rig); }
      rig.seen = this.frame;
      this.animate(rig, tg, dt, cam);
    }
    let shadows = 0;
    for (const rig of this.rigs.values()) {
      if (rig.dying >= 0) this.animateDeath(rig, dt);
      if (shadows < MAX_ENEMIES * 2 && rig.root.parent) {
        const st = ENEMY_STATS[rig.real];
        const ground = rig.root.position.y - rig.hover;
        const s = st.radius * 2.2 * rig.root.scale.x;
        this.v.set(rig.root.position.x, Math.max(this.floorY, ground) + 0.015, rig.root.position.z);
        this.s.set(s, 1, s);
        this.m.compose(this.v, this.q.identity(), this.s);
        this.shadows.setMatrixAt(shadows++, this.m);
      }
    }
    this.shadows.count = shadows;
    if (shadows > 0) this.shadows.instanceMatrix.needsUpdate = true;
    this.syncZones(targets);
    for (const b of this.beams) {
      if (!b.mesh.visible) continue;
      b.t += dt;
      const u = b.t / 0.5;
      if (u >= 1) { b.mesh.visible = false; continue; }
      b.mat.opacity = 0.8 * (1 - u);
      b.mesh.scale.x = b.mesh.scale.z = Math.max(0.05, b.mesh.scale.x * (1 - dt * 3));
    }
    this.drop(false);
  }

  private animate(r: Rig, tg: Target, dt: number, cam: THREE.Vector3): void {
    const st = tg.status;
    const frozen = (st.freeze ?? 0) > 0;
    const da = frozen ? 0 : dt; // frozen robots stop moving
    r.time += da;
    const t = r.time + r.phase;
    const kind = r.kind;
    // Every rig is built in metres for its own kind's standard radius.
    const stats = ENEMY_STATS[r.real];
    const realStats = stats;
    const ai = tg.ai;

    // Speed from movement since last frame (the sim's vel is steering; this is what shows).
    const dx = tg.pos[0] - r.lastX, dz = tg.pos[2] - r.lastZ;
    r.lastX = tg.pos[0]; r.lastZ = tg.pos[2];
    const speed = dt > 0 ? Math.min(12, Math.hypot(dx, dz) / dt) : 0;

    // Spawn pop.
    r.spawnT = Math.min(SPAWN_S, r.spawnT + dt);
    const pop = easeOutBack(r.spawnT / SPAWN_S);
    const scale = (tg.radius / stats.radius) * Math.max(0.01, pop);
    r.root.position.set(tg.pos[0], tg.pos[1], tg.pos[2]);
    r.root.scale.setScalar(scale);
    r.hover = (ai?.hover ?? realStats.height) + ((tg.status.float ?? 0) > 0 ? (tg.statusPower.float ?? 0) : 0);

    // Turn smoothly toward the facing.
    const want = Math.atan2(tg.facing[0], tg.facing[2]);
    let d = want - r.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    r.facing += d * Math.min(1, da * 12);
    r.yaw.rotation.y = r.facing;

    const surface = Math.hypot(tg.pos[0] - cam.x, tg.pos[1] - cam.y, tg.pos[2] - cam.z) - tg.radius;
    this.applyFade(r, closeFade(surface));
    const camDist = surface + tg.radius;
    // Far away: an outline a few pixels thick (shells grown by a fixed screen width) and a glow lift.
    const far = enemyFar01(camDist);
    this.showOutline(r, far > 0 && !this.dark);
    if (r.outlined) {
      const t = (outlineMetres(camDist) * Math.min(1, far * 3)) / Math.max(0.05, scale);
      for (const o of r.outlines) o.mesh.scale.set(1 + (2 * t) / o.w, 1 + (2 * t) / o.h, 1 + (2 * t) / o.d);
    }
    r.far = far;

    // Springs: squash on hits, lean back while knocked back, recoil when firing or blocking.
    const stagger = ai ? ai.recoilS / KNOCKBACK_S : 0;
    const acting = ai?.act === 2;
    const dazed = ai?.act === 3;
    r.tilt.target = -0.45 * Math.max(0, stagger);
    r.squash.step(dt);
    r.tilt.step(dt);
    r.recoil.step(dt);
    const sq = Math.max(-0.35, Math.min(0.35, r.squash.x));
    const w = frozen ? 0 : windup(tg);

    const P = r.pose;
    P.position.set(0, 0, Math.max(-0.4, r.recoil.x * 0.1));
    P.rotation.set(r.tilt.x, 0, 0);
    P.scale.set(1 - sq * 0.5, 1 + sq, 1 - sq * 0.5);

    const amp = Math.min(1, speed / (realStats.speed * 0.8));
    // Lunging or dashing: a hard forward lean. Dazed: a woozy wobble with stars.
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
    switch (kind) {
      case 'chaser': {
        r.walk += da * (3 + speed * 2.4);
        for (let i = 0; i < 4; i++) {
          const ph = r.walk + (i === 0 || i === 3 ? 0 : Math.PI);
          r.legs[i]!.rotation.x = Math.sin(ph) * 0.6 * amp;
          r.knees[i]!.rotation.x = -Math.max(0, Math.cos(ph)) * 0.8 * amp;
        }
        P.position.y += Math.abs(Math.sin(r.walk)) * 0.05 * amp + Math.sin(t * 2) * 0.015;
        P.rotation.x += 0.08 * amp;
        // Lunge when close: head down, jaw open, visor hot.
        const lunge = frozen ? 0 : clamp01(1 - (camDist - 1.5) / 2.5);
        r.p.head!.rotation.x = 0.35 * lunge + Math.sin(t * 3) * 0.04;
        r.p.jaw!.rotation.x = 0.55 * lunge * (0.7 + 0.3 * Math.sin(t * 30));
        r.p.tail!.rotation.y = Math.sin(t * 6) * 0.4;
        this.hot(r, lunge);
        break;
      }
      case 'shooter': {
        P.position.y += Math.sin(t * 2.4) * 0.08;
        P.rotation.z = Math.sin(t * 1.3) * 0.08;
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
        r.walk += da * (1.6 + speed * 1.7);
        for (let i = 0; i < 2; i++) {
          const ph = r.walk + i * Math.PI;
          r.legs[i]!.rotation.x = Math.sin(ph) * 0.5 * amp;
          r.knees[i]!.rotation.x = -Math.max(0, Math.cos(ph)) * 0.7 * amp;
        }
        P.rotation.z = Math.sin(r.walk) * 0.06 * amp;
        P.position.y += Math.abs(Math.cos(r.walk)) * 0.05 * amp;
        const plate = r.p.plate!;
        plate.position.z = 0.56 - 0.3 * w;
        plate.position.y = 0.02 + 0.15 * w;
        plate.rotation.x = -0.35 * w;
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
        P.rotation.z = Math.sin(t * 9) * 0.25;
        P.rotation.x += Math.min(0.5, speed * 0.08);
        const flap = frozen ? 0.3 : Math.sin(t * 55) * 0.8;
        r.legs[0]!.rotation.z = flap;
        r.legs[1]!.rotation.z = -flap;
        this.hot(r, w);
        break;
      }
      case 'boss': {
        const ph = Math.max(1, Math.min(3, ai?.phase ?? 1)) as 1 | 2 | 3;
        const look = BOSS_PHASES[ph];
        if (ph !== r.bossPhase) {
          r.bossPhase = ph;
          r.baseGlow.setHex(look.glow);
          r.baseEye.setHex(look.eye);
          r.squash.kick(-6); // a shudder as it changes
        }
        P.position.y += Math.sin(t * 1.2) * 0.12;
        P.rotation.z = Math.sin(t * 0.7) * 0.04 * ph;
        if (ph === 3) { P.position.x += Math.sin(t * 37) * 0.03; P.position.z += Math.sin(t * 29) * 0.03; }
        const ring = r.p.ring!;
        ring.rotation.y += da * (look.spin + w * w * 6);
        // Phase 2 on: smoke off the opened armour; phase 3: sparks pour off too.
        if (ph >= 2 && dt > 0 && Math.random() < dt * (ph === 3 ? 14 : 6)) {
          const x = tg.pos[0] + (Math.random() - 0.5) * 2.4, y = tg.pos[1] + 0.6, z = tg.pos[2] + (Math.random() - 0.5) * 2.4;
          this.c.setRGB(0.15, 0.13, 0.14);
          this.fx.smoke.spawn(x, y, z, 0, 1.5, 0, this.c, 1.1, 0.5, -0.4, 0.6, 2);
          if (ph === 3) {
            this.c.setRGB(1, 0.5, 0.15);
            for (let i = 0; i < 4; i++) this.fx.sparks.spawn(x, y, z, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, this.c, 0.4, 0.1, 10, 1.5);
          }
        }
        const open = look.open + w * 0.45;
        r.p.left!.position.x = -1.12 - open;
        r.p.right!.position.x = 1.12 + open;
        r.p.eye!.scale.y = 0.28 * (1 + w * 0.8);
        const spawnW = ai && ai.spawnS > 0 ? clamp01(1 - ai.spawnS / 1.5) : 0;
        r.p.hatch!.position.y = 0.84 + spawnW * 0.25;
        (r.p.hatch as THREE.Mesh).material = spawnW > 0.05 && Math.sin(t * 20) > -0.3 ? r.glow : r.dark;
        for (const f of r.flames) f.scale.set(0.18 * look.flame, (0.4 + Math.random() * 0.25) * look.flame * (frozen ? 0 : 1), 0.18 * look.flame);
        this.hot(r, w);
        break;
      }
    }
    // Variant motion on top of the body's.
    if (r.real === 'healer') r.p.halo!.rotation.y += da * 2.5;
    else if (r.real === 'splitling') r.p.crystal!.rotation.y += da * 6;
    else if (r.real === 'sniper' && ai?.act === 1) r.p.barrel!.scale.x = r.p.barrel!.scale.y = 0.07 * (1 + 0.3 * Math.sin(t * 40));

    // Status looks. Body tint strongest first; a hit flashes white.
    let tint: THREE.Color | null = null;
    const burning = (st.burn ?? 0) > 0;
    if (frozen) tint = TINT.frozen;
    else if ((st.charm ?? 0) > 0) tint = TINT.charmed;
    else if (burning) tint = TINT.burning;
    else if ((st.float ?? 0) > 0) tint = TINT.floating;
    else if ((st.shrink ?? 0) > 0) tint = TINT.shrunk;
    const body = r.body;
    if (r.flash > 0) {
      r.flash -= dt;
      body.color.copy(TINT.white);
      body.emissive.setRGB(0.9, 0.9, 0.9);
    } else if (tint) {
      const pulse = burning ? 0.6 + 0.4 * Math.sin(this.time * 22 + r.phase) : 1;
      body.color.copy(r.baseBody).lerp(tint, 0.6);
      body.emissive.copy(tint).multiplyScalar(0.3 * pulse);
    } else {
      body.color.copy(TINT.hurt).lerp(r.baseBody, 0.45 + 0.55 * Math.max(0, tg.hp / tg.maxHp));
      // The boss's hull runs hot in phase 3.
      if (r.bossPhase === 3) body.emissive.setRGB(0.45 + 0.3 * Math.sin(this.time * 8), 0.06, 0.02);
      else body.emissive.copy(r.baseBody).multiplyScalar(0.38 * r.far);
    }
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
    if (burning && dt > 0) {
      r.burnAcc += dt;
      const rr = tg.radius;
      while (r.burnAcc > 0.035) {
        r.burnAcc -= 0.035;
        this.c.setRGB(1, 0.35 + Math.random() * 0.4, 0.05);
        this.fx.sparks.spawn(tg.pos[0] + (Math.random() - 0.5) * rr * 1.4, tg.pos[1] + (Math.random() - 0.3) * rr,
          tg.pos[2] + (Math.random() - 0.5) * rr * 1.4, 0, 1.5 + Math.random() * 2, 0, this.c, 0.35 + Math.random() * 0.2, 0.12 + rr * 0.1, -2, 1.5, 0.2);
        if (Math.random() < 0.2) {
          this.c.setRGB(0.18, 0.16, 0.16);
          this.fx.smoke.spawn(tg.pos[0], tg.pos[1] + rr, tg.pos[2], 0, 1.2, 0, this.c, 0.8, 0.25 + rr * 0.2, -0.5, 0.5, 2.2);
        }
      }
    }
  }

  /** Eyes and glow parts heat toward red-white with `h` (wind-up), blinking near the end. */
  private hot(r: Rig, h: number): void {
    if (h <= 0.01) {
      r.eye.color.copy(r.flash > 0 ? TINT.white : r.baseEye);
      r.glow.color.copy(r.baseGlow);
      return;
    }
    const blink = h > 0.7 && Math.sin(r.time * 40) > 0 ? 1 : 0;
    r.eye.color.copy(r.baseEye).lerp(blink ? TINT.white : TINT.red, Math.min(1, h * 1.1));
    r.glow.color.copy(r.baseGlow).lerp(TINT.white, h * 0.8);
  }

  private animateDeath(r: Rig, dt: number): void {
    r.dying += dt;
    const dur = DEATH_S[r.kind];
    const u = Math.min(1, r.dying / dur);
    // Normal robots: a hard white flash and a quick swell, then the burst (a few frames).
    // The boss shudders and flickers through its long death.
    const boss = r.kind === 'boss';
    r.pose.scale.setScalar(1 + u * (boss ? 0.35 : 0.22) + (boss ? Math.sin(r.dying * 90) * 0.04 * u : 0));
    r.pose.rotation.set(Math.sin(r.dying * 60) * 0.1 * u, Math.sin(r.dying * 47) * 0.15 * u, 0);
    const white = !boss || Math.sin(r.dying * 70) > 0;
    r.body.color.copy(TINT.white);
    r.body.emissive.setRGB(white ? 1 : 0.5, white ? 1 : 0.3, white ? 1 : 0.1);
    r.dark.emissive.setRGB(white ? 0.8 : 0.3, white ? 0.8 : 0.2, white ? 0.8 : 0.1);
    this.showOutline(r, false);
    r.eye.color.copy(TINT.white);
    r.ice.visible = false;
    r.mark.visible = false;
    if (r.headPop && r.p.weak && dt > 0) {
      // Sparks keep spitting from the neck until the body bursts.
      r.p.weak.getWorldPosition(this.v);
      this.c.copy(r.baseEye);
      for (let i = 0; i < 3; i++) {
        this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 3, 5 + Math.random() * 4, (Math.random() - 0.5) * 3, this.c, 0.3, 0.07, 14, 1);
      }
    }
    if (r.kind === 'boss' && Math.random() < dt * 14) {
      // Small bursts across the boss's body while it dies.
      const p = r.root.position;
      this.c.setRGB(1, 0.7, 0.2);
      const x = p.x + (Math.random() - 0.5) * 2.6, y = p.y + (Math.random() - 0.5) * 2, z = p.z + (Math.random() - 0.5) * 2.6;
      for (let i = 0; i < 14; i++) {
        this.fx.sparks.spawn(x, y, z, (Math.random() - 0.5) * 10, (Math.random() - 0.2) * 10, (Math.random() - 0.5) * 10, this.c, 0.35, 0.16, 10, 2);
      }
    }
    if (u >= 1) this.burst(r);
  }

  /** The robot bursts: chunks in its colours, sparks, smoke; then the rig is removed (drop). */
  private burst(r: Rig): void {
    const p = r.root.position;
    const st = ENEMY_STATS[r.real];
    const size = st.radius * r.root.scale.x;
    const n = r.kind === 'swarm' ? 5 : r.kind === 'boss' ? 46 : r.kind === 'shield' ? 18 : 13;
    const darkC = this.c.copy(r.dark.color);
    for (let i = 0; i < n; i++) {
      const c = i % 5 === 4 ? r.baseEye : i % 3 === 0 ? darkC : r.baseBody;
      const sp = 4 + Math.random() * 7 * (r.kind === 'boss' ? 1.5 : 1);
      const a = Math.random() * Math.PI * 2;
      const up = 0.3 + Math.random();
      const s = size * (0.25 + Math.random() * 0.35);
      this.fx.chunks.spawn(p.x + (Math.random() - 0.5) * size, p.y + (Math.random() - 0.5) * size, p.z + (Math.random() - 0.5) * size,
        Math.cos(a) * sp, up * sp, Math.sin(a) * sp, s, s * (0.5 + Math.random()), s, c, 1.6 + Math.random() * 1.2);
    }
    const spark = this.c2;
    for (let i = 0; i < n * 3; i++) {
      spark.copy(i % 2 ? r.baseEye : TINT.white);
      const a = Math.random() * Math.PI * 2, e = (Math.random() - 0.3) * Math.PI;
      const sp = 6 + Math.random() * 12;
      this.fx.sparks.spawn(p.x, p.y, p.z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp,
        spark, 0.3 + Math.random() * 0.4, 0.07 + size * 0.06, 14, 1.5);
    }
    spark.setRGB(0.22, 0.2, 0.22);
    for (let i = 0; i < Math.ceil(n / 2); i++) {
      this.fx.smoke.spawn(p.x + (Math.random() - 0.5) * size, p.y + (Math.random() - 0.5) * size, p.z + (Math.random() - 0.5) * size,
        (Math.random() - 0.5) * 2, 1 + Math.random() * 1.5, (Math.random() - 0.5) * 2, spark, 0.9 + Math.random() * 0.6, size * 1.2, -0.5, 1.2, 2.5);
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
    }
  }
}
