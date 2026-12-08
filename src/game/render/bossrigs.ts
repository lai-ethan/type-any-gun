// The three act bosses as their own procedural rigs (robots.ts hosts them in a
// Rig's pose group and feeds them the sim's bossTell / bossAttack / bossPhase):
//   warden        "The Warden": a heavy hovering sentinel. Great helm with one
//                 slit eye (the weak point), wide pauldrons, slab gauntlets, a fan
//                 of radiator vanes on its back, a ring of twelve emitters at its
//                 waist and four thruster pods under a skirt.
//   lamplighter   "The Lamplighter": a tall hunched walker in soot-dark plate, a
//                 stovepipe hood, two mortar chimneys on its back and a boom arm
//                 rising from its shoulder that dangles a lantern in front of its
//                 chest (the lantern is the weak point).
//   foundry-mind  "The Foundry Mind": a stationary reactor core held high in a
//                 cradle on a plinth, two gyro frames turning round it, three
//                 lattice prongs on top, cables, vent banks, and two articulated
//                 arm turrets on the plinth's flanks.
// Pose space is the rig's: metres at the boss's standard radius (ENEMY_STATS.boss),
// the origin on the sim's body centre (1.8 m over the floor: the floor is y = -1.8),
// +z forward. Each weak point sits on HEAD_ZONES.boss (0, 1.35, 0.3), so a crit lands
// on what glows. Every pattern id in the act specs has a wind-up pose that IS its tell
// (BOSS_TELL_POSES) and an attack pose with follow-through (BOSS_ACT_POSES); a phase
// change braces, blows armour plates off (robots.ts throws them as chunks) and
// recolours; the intro rises, drops in or powers up; the death is staged.
// Pure three.js: no DOM, no clock; allocation only while building.

import * as THREE from 'three';
import { BOSSES, type AttackPattern } from '../progress/acts';
import { beamAngle, sweepAngle } from '../../sim/bosses';
import { gaitAdvance, gaitAmplitude, gaitBob, hipAngle, kneeAngle, type Gait } from './rigmotion';

export type BossLook = 'warden' | 'lamplighter' | 'foundry-mind';
export const BOSS_LOOK_IDS: readonly BossLook[] = ['warden', 'lamplighter', 'foundry-mind'];

/** The unit box every rig part is (robots.ts merges, outlines and breaks rigs by it). */
export const RIG_BOX = new THREE.BoxGeometry(1, 1, 1);

/** Paint per boss: lit body plates, dark frame, lit trim, eye, emissive glow, the hottest core, ember accents. */
export const BOSS_PALETTES: Record<BossLook, { body: number; dark: number; accent: number; eye: number; glow: number; hot: number; ember: number }> = {
  warden: { body: 0x8e1c30, dark: 0x1c1418, accent: 0xb8aca0, eye: 0xffe04a, glow: 0xff4a9a, hot: 0xfff2c0, ember: 0xff6a9a },
  lamplighter: { body: 0x3e3430, dark: 0x15100e, accent: 0xb07a3a, eye: 0xffb040, glow: 0xff6a1a, hot: 0xfff0c0, ember: 0xff7a20 },
  'foundry-mind': { body: 0x5a6470, dark: 0x15181d, accent: 0xc8902a, eye: 0x6af0ff, glow: 0xff3a2a, hot: 0xe8ffff, ember: 0xff5a2a },
};

/** Eye, glow and hot-core colours per boss phase (phase 2 and 3 heat up; the spec's eye colours for the Warden). */
export const BOSS_PHASE_LOOK: Record<BossLook, Record<1 | 2 | 3, { eye: number; glow: number; hot: number }>> = {
  warden: { 1: { eye: 0xffe04a, glow: 0xff4a9a, hot: 0xfff2c0 }, 2: { eye: 0xffa020, glow: 0xff8a1a, hot: 0xffe0a0 }, 3: { eye: 0xff2a1a, glow: 0xff2a2a, hot: 0xffffff } },
  lamplighter: { 1: { eye: 0xffb040, glow: 0xff6a1a, hot: 0xfff0c0 }, 2: { eye: 0xffd060, glow: 0xff8a20, hot: 0xffffe0 }, 3: { eye: 0xffffff, glow: 0xffa030, hot: 0xffffff } },
  'foundry-mind': { 1: { eye: 0x6af0ff, glow: 0xff3a2a, hot: 0xe8ffff }, 2: { eye: 0xffd040, glow: 0xff6a1a, hot: 0xfff8d0 }, 3: { eye: 0xff4a3a, glow: 0xff2a1a, hot: 0xffffff } },
};

/** Seconds of the boss intro (rise, drop or power-up). */
export const BOSS_INTRO_S = 1.8;
/** Seconds of the boss death before the final burst (rigmotion DEATH_STYLE_S.boss). */
export const BOSS_DEATH_S = 2.4;
/** Seconds of the phase-change set piece; plates blow at BOSS_BLOW_S into it. */
export const BOSS_PHASE_S = 1.8;
export const BOSS_BLOW_S = 0.35;

/** Every boss pattern in the act specs, by id. */
export const BOSS_PATTERNS: ReadonlyMap<string, AttackPattern> = new Map(BOSSES.flatMap((b) => b.patterns.map((p) => [p.id, p] as const)));
/** The phase-change burst the sim plays at every phase change (bosses.ts PHASE_BURST). */
export const PHASE_BURST_ID = 'phase-burst';

/** How long the sim's attack runs once fired, s (bosses.ts fire()), at least a short follow-through. */
export function actSeconds(id: string): number {
  const p = BOSS_PATTERNS.get(id);
  if (!p) return 0.6;
  const q = p.params;
  switch (p.shape) {
    case 'ring': return Math.max(0.6, (Math.max(1, q.rings ?? 1) - 1) * 0.6 + 0.6);
    case 'charge': return q.returnS ?? 1;
    case 'spiral': return q.durationS ?? 4;
    case 'sweep': return q.periodS ?? 3;
    case 'line': return q.durationS ?? 2.5;
    case 'beam': return q.durationS ?? 1.4;
    case 'zone': return q.strideS ?? 2;
    default: return 0.6;
  }
}

export interface BossPaints {
  body: THREE.MeshLambertMaterial;
  dark: THREE.MeshLambertMaterial;
  accent: THREE.MeshLambertMaterial;
  eye: THREE.MeshBasicMaterial;
  glow: THREE.MeshBasicMaterial;
  hot: THREE.MeshBasicMaterial;
  ember: THREE.MeshBasicMaterial;
  flame: THREE.Material;
  cone: THREE.BufferGeometry;
}

/** A plate that blows off at a phase change (or in the death): its boxes, kept for the chunks. */
export interface BossPlate {
  obj: THREE.Object3D;
  /** Phase at which it blows (2 or 3); 9: only in the death. */
  phase: number;
  popped: boolean;
  /** Its boxes in the plate's own space: centre, size and paint (0 body, 1 dark, 2 accent, 3 glow). */
  pieces: { x: number; y: number; z: number; sx: number; sy: number; sz: number; slot: 0 | 1 | 2 | 3 }[];
}

/** What drives the pose each frame (robots.ts keeps one per boss rig). */
export interface BossAnim {
  tellId: string; tellT: number; tellS: number;
  actId: string; actT: number; actS: number;
  /** The locked aim relative to the rig's facing, rad (+ toward the rig's left... atan2 convention: + turns toward +x). */
  aimRel: number;
  /** Where the player is relative to the facing (yaw) and up/down (pitch), eased. */
  trackYaw: number; trackPitch: number;
  introT: number;
  phase: number;
  /** Seconds into the phase-change set piece, −1 when none. */
  phaseT: number;
  /** Ground speed (m/s at built size) and the gait phase (walkers). */
  speed: number; gphase: number;
  /** Lantern pendulum: angle (rad, + forward) and velocity, and its sideways twin. */
  swing: number; swingV: number; sway: number; swayV: number;
  /** Warden spin (rad), accumulated. */
  spin: number; spinV: number;
  /** A hit's jolt, decaying (0..1). */
  jolt: number;
  /** Seconds into the death, −1 alive. */
  deathT: number;
}

export function newBossAnim(): BossAnim {
  return {
    tellId: '', tellT: 0, tellS: 1, actId: '', actT: 0, actS: 1, aimRel: 0, trackYaw: 0, trackPitch: 0, introT: 0, phase: 1, phaseT: -1,
    speed: 0, gphase: 0, swing: 0, swingV: 0, sway: 0, swayV: 0, spin: 0, spinV: 0, jolt: 0, deathT: -1,
  };
}

export interface BossRig {
  look: BossLook;
  /** Named moving parts (rest transforms kept in userData.r0). */
  p: Record<string, THREE.Object3D>;
  /** Parts reset to rest each frame. */
  moving: THREE.Object3D[];
  plates: BossPlate[];
  /** Flame cones (thrusters, chimneys) and their base size. */
  flames: { m: THREE.Object3D; s: number }[];
  m: BossPaints;
  /** Base colours (palette), and the phase's. */
  base: { eye: THREE.Color; glow: THREE.Color; hot: THREE.Color; ember: THREE.Color; body: THREE.Color; dark: THREE.Color; accent: THREE.Color };
  /** Where the darkness halo sits (pose space). */
  eyeAt: [number, number, number];
  /** Walker legs (hip, knee). */
  legs: [THREE.Object3D, THREE.Object3D][];
  /** Arm turret muzzles (foundry) / chimney mouths (lamplighter) / emitters (warden): fx anchors by name. */
  anchors: Record<string, THREE.Object3D>;
}

// ---------------------------------------------------------------- building

function add(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(RIG_BOX, mat);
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

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
/** A box from (ax, ay, az) to (bx, by, bz), `t` thick. */
function rod(parent: THREE.Object3D, mat: THREE.Material, ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number, t2 = t): THREE.Mesh {
  tmpA.set(bx - ax, by - ay, bz - az);
  const len = tmpA.length();
  const m = add(parent, mat, t, len, t2, (ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  m.quaternion.setFromUnitVectors(UP, tmpB.copy(tmpA).divideScalar(Math.max(1e-6, len)));
  return m;
}

function keep(b: BossRig, name: string, o: THREE.Object3D): THREE.Object3D {
  b.p[name] = o;
  o.userData.r0 = { p: o.position.clone(), r: o.rotation.clone(), s: o.scale.clone() };
  b.moving.push(o);
  return o;
}

function plate(b: BossRig, parent: THREE.Object3D, phase: number, x: number, y: number, z: number): THREE.Group {
  const g = pivot(parent, x, y, z);
  b.plates.push({ obj: g, phase, popped: false, pieces: [] });
  return g;
}

/** Records each plate's boxes (before robots.ts merges them) so it can break into chunks. */
function notePlates(b: BossRig): void {
  for (const pl of b.plates) {
    for (const c of pl.obj.children) {
      const m = c as THREE.Mesh;
      if (!m.isMesh) continue;
      const mat = m.material;
      const slot = mat === b.m.body ? 0 : mat === b.m.dark ? 1 : mat === b.m.accent ? 2 : 3;
      pl.pieces.push({ x: m.position.x, y: m.position.y, z: m.position.z, sx: m.scale.x, sy: m.scale.y, sz: m.scale.z, slot });
    }
  }
}

function flame(b: BossRig, parent: THREE.Object3D, x: number, y: number, z: number, s: number, up = false): void {
  const f = new THREE.Mesh(b.m.cone, b.m.flame);
  f.position.set(x, y, z);
  if (up) f.rotation.x = Math.PI;
  f.scale.set(s, s * 2.4, s);
  parent.add(f);
  b.flames.push({ m: f, s });
}

/** Builds boss `look` into `pose` (a robots.ts Rig's pose group) with these paints. */
export function buildBossRig(look: BossLook, pose: THREE.Group, m: BossPaints): BossRig {
  const pal = BOSS_PALETTES[look];
  const b: BossRig = {
    look, p: {}, moving: [], plates: [], flames: [], m, legs: [], anchors: {}, eyeAt: [0, 1.35, 0.6],
    base: {
      eye: new THREE.Color(pal.eye), glow: new THREE.Color(pal.glow), hot: new THREE.Color(pal.hot), ember: new THREE.Color(pal.ember),
      body: new THREE.Color(pal.body), dark: new THREE.Color(pal.dark), accent: new THREE.Color(pal.accent),
    },
  };
  if (look === 'lamplighter') buildLamplighter(b, pose);
  else if (look === 'foundry-mind') buildFoundry(b, pose);
  else buildWarden(b, pose);
  notePlates(b);
  return b;
}

function buildWarden(b: BossRig, P: THREE.Group): void {
  const m = b.m;
  // Hover skirt and thruster pods (the floor is 0.8 m under the pods).
  add(P, m.dark, 1.6, 0.6, 1.3, 0, -0.55, -0.2);
  add(P, m.dark, 2.3, 0.35, 2.0, 0, -0.98, -0.2);
  add(P, m.accent, 2.4, 0.07, 2.1, 0, -0.78, -0.2);
  for (const [x, z] of [[-0.78, -0.95], [0.78, -0.95], [-0.78, 0.5], [0.78, 0.5]] as const) {
    add(P, m.dark, 0.5, 0.42, 0.5, x, -1.3, z);
    add(P, m.glow, 0.54, 0.06, 0.54, x, -1.48, z);
    flame(b, P, x, -1.52, z, 0.2);
  }
  // The emitter ring (one emitter per orb of the burst's 12-spacing).
  const ring = keep(b, 'ring', pivot(P, 0, -0.55, -0.2));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const e = pivot(ring, Math.sin(a) * 1.75, 0, Math.cos(a) * 1.75);
    e.rotation.y = a;
    add(e, m.dark, 0.32, 0.3, 0.3, 0, 0, 0);
    add(e, m.glow, 0.2, 0.18, 0.06, 0, 0, 0.17);
  }
  // The upper body turns on the skirt (spin, sweep).
  const T = keep(b, 'torso', pivot(P, 0, 0, -0.2));
  add(T, m.body, 2.0, 0.8, 1.5, 0, -0.15, 0);
  add(T, m.body, 2.8, 1.0, 1.7, 0, 0.65, 0);
  add(T, m.dark, 2.9, 0.12, 1.75, 0, 0.1, 0);
  add(T, m.dark, 1.3, 1.4, 0.3, 0, 0.3, 0.78);
  add(T, m.glow, 1.0, 0.8, 0.1, 0, 0.35, 0.9); // the reactor behind the chest plates
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) add(T, m.glow, 0.04, 0.05, 1.1, s * 1.41, 0.85 - i * 0.16, 0); // side vents
    // Chest plates: blown off at phase 3 (the reactor shows).
    const cp = plate(b, T, 3, s * 0.4, 0.35, 0.98);
    cp.rotation.y = s * 0.18;
    add(cp, m.body, 0.75, 1.05, 0.2, 0, 0, 0);
    add(cp, m.accent, 0.78, 0.08, 0.24, 0, 0.5, 0);
    add(cp, m.accent, 0.08, 1.0, 0.24, s * 0.36, 0, 0);
  }
  add(T, m.dark, 1.5, 0.35, 1.3, 0, 1.2, 0); // collar
  keep(b, 'hatch', add(T, m.dark, 0.7, 0.12, 0.5, 0, 1.2, -0.62));
  // A fan of radiator vanes on the back: the silhouette's crown.
  const vanes = keep(b, 'vanes', pivot(T, 0, 1.0, -0.75));
  for (let i = 0; i < 5; i++) {
    const a = -0.75 + i * 0.375;
    const v = pivot(vanes, Math.sin(a) * 0.5, 0, 0);
    v.rotation.z = -a;
    add(v, m.dark, 0.16, 1.4 - Math.abs(i - 2) * 0.22, 0.6, 0, 0.7 - Math.abs(i - 2) * 0.11, 0);
    add(v, m.glow, 0.18, 0.14, 0.62, 0, 1.4 - Math.abs(i - 2) * 0.22, 0);
  }
  // Pauldrons, arms and slab gauntlets.
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const sh = keep(b, `sh${k}`, pivot(T, s * 1.55, 0.75, 0));
    const pd = add(sh, m.body, 1.05, 0.75, 1.35, s * 0.25, 0.25, 0);
    pd.rotation.z = s * -0.2;
    add(sh, m.accent, 1.1, 0.1, 1.4, s * 0.25, -0.12, 0);
    for (let i = 0; i < 3; i++) add(sh, m.dark, 0.08, 0.42, 0.3, s * (0.05 + i * 0.22), 0.72 - i * 0.05, -0.2);
    add(sh, m.glow, 0.1, 0.5, 0.8, s * 0.7, 0.25, 0); // the coil under the outer plate
    const op = plate(b, sh, 2, s * 0.82, 0.25, 0);
    add(op, m.body, 0.25, 0.8, 1.25, 0, 0, 0);
    add(op, m.accent, 0.27, 0.1, 1.27, 0, 0.25, 0);
    add(op, m.accent, 0.27, 0.1, 1.27, 0, -0.25, 0);
    add(sh, m.dark, 0.5, 1.0, 0.55, s * 0.15, -0.5, 0);
    const el = keep(b, `el${k}`, pivot(sh, s * 0.15, -0.9, 0));
    add(el, m.body, 0.55, 1.2, 1.0, 0, -0.5, 0.15);
    add(el, m.accent, 0.58, 1.15, 0.1, 0, -0.5, 0.66);
    add(el, m.glow, 0.06, 0.85, 0.06, s * 0.3, -0.5, 0.67);
    add(el, m.dark, 0.45, 0.35, 0.6, 0, -1.2, 0.15);
    b.anchors[`fist${k}`] = pivot(el, 0, -1.3, 0.3);
  }
  // The great helm: one slit eye on the weak point (HEAD_ZONES.boss).
  const H = keep(b, 'head', pivot(T, 0, 1.35, 0.5));
  b.p.weak = H;
  add(H, m.body, 1.05, 0.85, 0.95, 0, 0.05, -0.25);
  add(H, m.dark, 0.9, 0.55, 0.1, 0, -0.02, 0.24);
  keep(b, 'eye', add(H, m.eye, 0.66, 0.16, 0.06, 0, 0.02, 0.3));
  keep(b, 'iris', add(H, m.hot, 0.2, 0.2, 0.07, 0, 0.02, 0.31));
  const brow = add(H, m.accent, 1.15, 0.16, 0.45, 0, 0.36, 0.05);
  brow.rotation.x = 0.25;
  add(H, m.dark, 0.12, 0.55, 1.0, 0, 0.6, -0.3); // crest
  add(H, m.glow, 0.13, 0.06, 0.9, 0, 0.88, -0.3);
  for (const s of [-1, 1]) add(H, m.dark, 0.14, 0.6, 0.8, s * 0.56, -0.05, -0.15);
  add(H, m.dark, 0.7, 0.18, 0.5, 0, -0.38, 0);
  b.eyeAt = [0, 1.35, 0.85];
  b.anchors.eye = pivot(H, 0, 0.02, 0.35);
}

function buildLamplighter(b: BossRig, P: THREE.Group): void {
  const m = b.m;
  // Legs: long, armoured, ember soles (they glow before the Ember Trail).
  const hips = keep(b, 'hips', pivot(P, 0, -0.05, -0.25));
  add(hips, m.dark, 0.9, 0.35, 0.6, 0, 0, 0);
  add(hips, m.accent, 0.95, 0.09, 0.65, 0, 0.16, 0);
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const hip = keep(b, `hip${k}`, pivot(P, s * 0.38, -0.15, -0.25));
    add(hip, m.dark, 0.3, 0.3, 0.3, 0, 0, 0);
    add(hip, m.dark, 0.2, 0.85, 0.2, 0, -0.42, 0);
    add(hip, m.body, 0.3, 0.6, 0.18, 0, -0.38, 0.13);
    const knee = keep(b, `knee${k}`, pivot(hip, 0, -0.85, 0));
    add(knee, m.accent, 0.24, 0.2, 0.24, 0, 0, 0);
    add(knee, m.dark, 0.17, 0.85, 0.17, 0, -0.42, 0);
    add(knee, m.body, 0.26, 0.55, 0.14, 0, -0.4, 0.11);
    add(knee, m.dark, 0.36, 0.12, 0.7, 0, -0.86, 0.12);
    keep(b, `sole${k}`, add(knee, m.ember, 0.32, 0.04, 0.6, 0, -0.93, 0.12));
    for (const x of [-0.1, 0.1]) add(knee, m.dark, 0.06, 0.06, 0.22, x, -0.88, 0.52);
    b.legs.push([hip, knee]);
  }
  // Coat tails that swing with the stride.
  const tf = keep(b, 'tailF', pivot(P, 0, 0.1, 0.05));
  add(tf, m.body, 0.7, 1.0, 0.07, 0, -0.55, 0.05);
  add(tf, m.accent, 0.72, 0.06, 0.08, 0, -1.03, 0.05);
  const tb = keep(b, 'tailB', pivot(P, 0, 0.15, -0.58));
  add(tb, m.body, 0.95, 1.25, 0.07, 0, -0.65, -0.03);
  add(tb, m.accent, 0.97, 0.06, 0.08, 0, -1.25, -0.03);
  // The hunched torso: ribs of ember under soot-dark plates.
  const T = keep(b, 'torso', pivot(P, 0, 0.15, -0.3));
  T.rotation.x = 0.15;
  T.userData.r0.r.x = 0.15;
  add(T, m.dark, 0.75, 1.4, 0.6, 0, 0.7, 0);
  for (let i = 0; i < 4; i++) add(T, m.glow, 0.8, 0.06, 0.5, 0, 0.42 + i * 0.18, 0.06);
  for (const s of [-1, 1]) {
    const up = plate(b, T, 2, s * 0.24, 0.98, 0.33);
    add(up, m.body, 0.45, 0.66, 0.12, 0, 0, 0);
    add(up, m.accent, 0.05, 0.05, 0.13, s * 0.15, 0.24, 0.01);
    add(up, m.accent, 0.05, 0.05, 0.13, s * 0.15, -0.24, 0.01);
    const lo = plate(b, T, 3, s * 0.24, 0.38, 0.33);
    add(lo, m.body, 0.45, 0.5, 0.12, 0, 0, 0);
    add(lo, m.accent, 0.46, 0.05, 0.13, 0, -0.22, 0);
  }
  add(T, m.body, 0.9, 1.3, 0.15, 0, 0.75, -0.36);
  add(T, m.dark, 1.5, 0.25, 0.6, 0, 1.4, 0);
  for (const s of [-1, 1]) add(T, m.body, 0.45, 0.36, 0.62, s * 0.72, 1.47, 0);
  // A drooping mantle over the shoulders: the wide, sloped silhouette of a coat.
  for (const s of [-1, 1]) {
    const mantle = add(T, m.body, 0.75, 0.14, 0.85, s * 0.95, 1.5, 0);
    mantle.rotation.z = -s * 0.45;
    add(T, m.accent, 0.08, 0.1, 0.87, s * 1.28, 1.33, 0).rotation.z = -s * 0.45;
  }
  // Two mortar chimneys on the back.
  const mor = keep(b, 'mortars', pivot(T, 0, 1.2, -0.45));
  mor.rotation.x = -0.5;
  mor.userData.r0.r.x = -0.5;
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    add(mor, m.dark, 0.32, 1.0, 0.32, s * 0.28, 0.4, 0);
    add(mor, m.accent, 0.37, 0.08, 0.37, s * 0.28, 0.1, 0);
    add(mor, m.accent, 0.37, 0.08, 0.37, s * 0.28, 0.75, 0);
    keep(b, `mouth${k}`, add(mor, m.ember, 0.24, 0.04, 0.24, s * 0.28, 0.91, 0));
    b.anchors[`mortar${k}`] = pivot(mor, s * 0.28, 1.0, 0);
    flame(b, mor, s * 0.28, 0.92, 0, 0.05, true);
  }
  // Arms: long and thin, clawed.
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const arm = keep(b, `arm${k}`, pivot(T, s * 0.82, 1.35, 0));
    add(arm, m.dark, 0.2, 0.9, 0.2, 0, -0.45, 0);
    add(arm, m.body, 0.27, 0.55, 0.28, s * 0.02, -0.35, 0);
    const fore = keep(b, `fore${k}`, pivot(arm, 0, -0.9, 0));
    add(fore, m.dark, 0.18, 0.85, 0.18, 0, -0.42, 0);
    add(fore, m.accent, 0.24, 0.3, 0.24, 0, -0.55, 0);
    for (let i = -1; i <= 1; i++) add(fore, m.dark, 0.05, 0.32, 0.05, i * 0.07, -0.98, 0.04).rotation.x = 0.3;
  }
  // The hooded head and its stovepipe, above and behind the lantern.
  const H = keep(b, 'head', pivot(T, 0, 1.75, -0.05));
  add(H, m.dark, 0.25, 0.3, 0.25, 0, -0.15, 0);
  add(H, m.body, 0.62, 0.66, 0.66, 0, 0.18, 0);
  add(H, m.dark, 0.46, 0.4, 0.08, 0, 0.12, 0.31);
  for (const s of [-1, 1]) keep(b, `eye${s < 0 ? 'L' : 'R'}`, add(H, m.eye, 0.13, 0.05, 0.04, s * 0.11, 0.16, 0.35));
  add(H, m.accent, 0.72, 0.06, 0.74, 0, 0.5, 0.02);
  // A wide, slightly tipped brim: the silhouette's hat.
  const brim = add(H, m.dark, 1.35, 0.06, 1.2, 0, 0.55, 0.05);
  brim.rotation.x = 0.08;
  add(H, m.body, 0.34, 0.6, 0.34, 0, 0.82, -0.05);
  add(H, m.accent, 0.38, 0.07, 0.38, 0, 0.62, -0.05);
  keep(b, 'pipe', add(H, m.ember, 0.26, 0.03, 0.26, 0, 1.12, -0.05));
  b.anchors.pipe = pivot(H, 0, 1.15, -0.05);
  // The boom: a crooked pole from the right shoulder; the lantern dangles from its hook onto HEAD_ZONES.boss.
  const boom = keep(b, 'boom', pivot(P, 0.55, 1.5, -0.45));
  add(boom, m.dark, 0.3, 0.3, 0.3, 0, 0, 0);
  rod(boom, m.dark, 0, 0, 0, -0.25, 1.45, 0.15, 0.1);
  rod(boom, m.dark, -0.25, 1.45, 0.15, -0.55, 1.5, 0.75, 0.09);
  add(boom, m.accent, 0.14, 0.1, 0.14, -0.25, 1.45, 0.15);
  add(boom, m.accent, 0.13, 0.1, 0.13, -0.1, 0.6, 0.06);
  add(boom, m.accent, 0.12, 0.16, 0.12, -0.55, 1.47, 0.75);
  const lantern = keep(b, 'lantern', pivot(boom, -0.55, 1.45, 0.75));
  for (let i = 0; i < 5; i++) add(lantern, i % 2 ? m.accent : m.dark, 0.06, 0.2, 0.06, 0, -0.1 - i * 0.22, 0);
  const W = pivot(lantern, 0, -1.6, 0);
  W.scale.setScalar(1.3);
  b.p.weak = W;
  keep(b, 'lamp', W);
  add(W, m.accent, 0.5, 0.08, 0.5, 0, 0.34, 0);
  add(W, m.dark, 0.36, 0.14, 0.36, 0, 0.44, 0).rotation.y = Math.PI / 4;
  add(W, m.accent, 0.5, 0.08, 0.5, 0, -0.33, 0);
  add(W, m.dark, 0.3, 0.1, 0.3, 0, -0.41, 0);
  keep(b, 'glass', add(W, m.hot, 0.36, 0.5, 0.36, 0, 0, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) add(W, m.dark, 0.06, 0.62, 0.06, x * 0.2, 0, z * 0.2);
  add(W, m.accent, 0.42, 0.04, 0.42, 0, 0, 0);
  b.anchors.lantern = W;
  b.eyeAt = [0, 1.35, 0.3];
}

function buildFoundry(b: BossRig, P: THREE.Group): void {
  const m = b.m;
  // The plinth: a heavy deck with vent banks and hazard edging.
  add(P, m.dark, 5.0, 0.5, 4.2, 0, -1.55, -0.3);
  add(P, m.body, 4.4, 0.35, 3.6, 0, -1.15, -0.3);
  for (let i = 0; i < 8; i++) add(P, i % 2 ? m.dark : m.accent, 0.5, 0.07, 0.1, -1.75 + i * 0.5, -0.96, 1.48);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) add(P, m.glow, 1.0, 0.05, 0.06, s * 1.45, -1.42 - i * 0.1, 1.81);
    for (let i = 0; i < 3; i++) add(P, m.glow, 0.06, 0.05, 1.4, s * 2.51, -1.42 - i * 0.1, -0.3);
    for (const z of [1.4, -2.0]) {
      add(P, m.dark, 0.8, 0.95, 0.8, s * 2.3, -1.35, z);
      add(P, m.accent, 0.84, 0.1, 0.84, s * 2.3, -0.86, z);
    }
  }
  // Pylons and the cradle that hold the core up.
  for (const s of [-1, 1]) {
    rod(P, m.dark, s * 1.25, -1.0, -1.1, s * 0.85, 1.75, -0.45, 0.45, 0.5);
    add(P, m.accent, 0.55, 0.14, 0.55, s * 0.85, 1.8, -0.45);
    rod(P, m.dark, s * 0.95, -1.0, 0.7, s * 0.55, 0.85, 0.35, 0.28);
    rod(P, m.body, s * 0.85, -0.4, 0.62, s * 0.6, 0.55, 0.38, 0.36, 0.2);
    // Copper cables, base to core housing.
    rod(P, m.accent, s * 1.6, -0.98, 0.2, s * 1.3, 0.2, 0.1, 0.12);
    rod(P, m.accent, s * 1.3, 0.2, 0.1, s * 0.75, 1.0, 0.05, 0.12);
    rod(P, m.dark, s * 1.8, -0.98, -0.8, s * 1.15, 0.6, -0.6, 0.1);
  }
  add(P, m.dark, 1.2, 0.35, 0.9, 0, 0.75, 0.2); // under-core housing
  add(P, m.dark, 1.2, 0.35, 0.9, 0, 1.95, 0.2); // over-core housing
  // The core (the weak point): a hot crystal in a cage of four shutters; open, it is laid bare.
  const C = keep(b, 'core', pivot(P, 0, 1.35, 0.3));
  b.p.weak = C;
  const cin = keep(b, 'coreIn', add(C, m.hot, 0.5, 0.5, 0.5, 0, 0, 0));
  cin.rotation.set(Math.PI / 4, Math.PI / 4, 0);
  cin.userData.r0.r.copy(cin.rotation);
  const cout = keep(b, 'coreOut', add(C, m.eye, 0.74, 0.74, 0.74, 0, 0, 0));
  cout.rotation.set(0, Math.PI / 4, Math.PI / 4);
  cout.userData.r0.r.copy(cout.rotation);
  const shut = (name: string, x: number, y: number, w: number, h: number) => {
    const g = keep(b, name, pivot(C, x, y, 0));
    add(g, m.body, w, h, 0.9, 0, 0, 0);
    add(g, m.accent, w + 0.02, h + 0.02, 0.1, 0, 0, 0.42);
  };
  shut('shU', 0, 0.55, 0.9, 0.18);
  shut('shD', 0, -0.55, 0.9, 0.18);
  shut('shL', -0.55, 0, 0.18, 0.9);
  shut('shR', 0.55, 0, 0.18, 0.9);
  // Two gyro frames turning round the core.
  for (const [name, w, mat] of [['gyroA', 2.0, m.accent], ['gyroB', 1.65, m.dark]] as const) {
    const g = keep(b, name, pivot(P, 0, 1.35, 0.3));
    add(g, mat, w, 0.1, 0.1, 0, w / 2, 0);
    add(g, mat, w, 0.1, 0.1, 0, -w / 2, 0);
    add(g, mat, 0.1, w, 0.1, w / 2, 0, 0);
    add(g, mat, 0.1, w, 0.1, -w / 2, 0, 0);
    add(g, m.glow, 0.14, 0.14, 0.14, w / 2, w / 2, 0);
    add(g, m.glow, 0.14, 0.14, 0.14, -w / 2, -w / 2, 0);
  }
  // Lattice prongs (one per line of the Lattice), on the over-core housing.
  const pr = keep(b, 'prongs', pivot(P, 0, 2.15, 0.2));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const g = pivot(pr, 0, 0, 0);
    g.rotation.y = a;
    add(g, m.dark, 0.14, 0.14, 0.9, 0, 0, 0.45);
    add(g, m.dark, 0.12, 0.4, 0.12, 0, 0.18, 0.85);
    add(g, m.glow, 0.15, 0.15, 0.15, 0, 0.42, 0.85);
  }
  add(pr, m.accent, 0.3, 0.25, 0.3, 0, 0.05, 0);
  // The arm turrets: yaw root, shoulder, upper arm with piston, elbow, forearm-barrel and muzzle.
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const root = keep(b, `arm${k}`, pivot(P, s * 2.2, -0.8, -0.1));
    add(root, m.dark, 0.9, 0.6, 0.9, 0, 0, 0);
    add(root, m.accent, 0.95, 0.08, 0.95, 0, 0.3, 0);
    const sho = keep(b, `sho${k}`, pivot(root, 0, 0.35, 0));
    // Splayed outward a little: a wide, braced stance.
    sho.rotation.set(0.25, 0, -s * 0.28);
    sho.userData.r0.r.copy(sho.rotation);
    add(sho, m.dark, 0.7, 0.7, 0.7, 0, 0, 0);
    add(sho, m.body, 0.55, 1.7, 0.6, 0, 0.85, 0);
    add(sho, m.dark, 0.18, 1.3, 0.18, 0, 0.8, -0.38);
    const ap = plate(b, sho, 2, s * 0.32, 0.9, 0);
    add(ap, m.body, 0.12, 1.3, 0.62, 0, 0, 0);
    add(ap, m.accent, 0.14, 0.08, 0.64, 0, 0.5, 0);
    add(ap, m.accent, 0.14, 0.08, 0.64, 0, -0.5, 0);
    const elb = keep(b, `elb${k}`, pivot(sho, 0, 1.7, 0));
    elb.rotation.x = 1.35;
    elb.userData.r0.r.x = 1.35;
    add(elb, m.dark, 0.6, 0.6, 0.6, 0, 0, 0);
    add(elb, m.body, 0.5, 1.2, 0.55, 0, 0.7, 0);
    add(elb, m.accent, 0.54, 0.1, 0.59, 0, 1.0, 0);
    // The turret head: a broad gun housing with cooling fins and twin barrels.
    add(elb, m.dark, 0.85, 0.5, 0.75, 0, 1.25, 0);
    for (const x of [-0.46, 0.46]) for (let i = 0; i < 3; i++) add(elb, m.body, 0.08, 0.1, 0.6, x, 1.1 + i * 0.15, 0);
    add(elb, m.glow, 0.5, 0.06, 0.06, 0, 1.25, 0.39);
    for (const x of [-0.18, 0.18]) add(elb, m.dark, 0.16, 0.75, 0.16, x, 1.65, 0.05);
    keep(b, `muz${k}`, add(elb, m.glow, 0.38, 0.08, 0.22, 0, 1.94, 0.05));
    b.anchors[`muzzle${k}`] = pivot(elb, 0, 2.0, 0.05);
    b.anchors[`fist${k}`] = pivot(elb, 0, 1.9, 0);
  }
  b.eyeAt = [0, 1.35, 0.3];
  b.anchors.core = C;
}

// ---------------------------------------------------------------- animating

function reset(b: BossRig): void {
  for (const o of b.moving) {
    const r0 = o.userData.r0 as { p: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 };
    o.position.copy(r0.p);
    o.rotation.copy(r0.r);
    o.scale.copy(r0.s);
    o.visible = true;
  }
  for (const f of b.flames) f.m.visible = true;
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const clampAbs = (x: number, a: number) => (x > a ? a : x < -a ? -a : x);
const smooth = (u: number) => { const x = clamp01(u); return x * x * (3 - 2 * x); };
/** 0 → 1 → 0 over u: a quick kick then a slow return (follow-through). */
const kick = (u: number, at = 0.15) => (u <= 0 ? 0 : u < at ? u / at : Math.max(0, 1 - (u - at) / (1 - at)) ** 2);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** A pose applied with u (0..1 through the tell, or seconds into the act and u = s / actS). */
export type BossPoseFn = (b: BossRig, a: BossAnim, u: number, s: number, out: PoseOut) => void;

/** What a pose asks of the frame beyond the parts: body offsets and how hot the glow runs. */
export interface PoseOut { y: number; pitch: number; roll: number; yaw: number; heat: number; shake: number }

const part = (b: BossRig, n: string): THREE.Object3D => b.p[n]!;
const has = (b: BossRig, n: string): boolean => b.p[n] !== undefined;

// Warden.
const wardenRing: BossPoseFn = (b, _a, u, _s, o) => {
  const e = smooth(u);
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    part(b, `sh${k}`).rotation.z += s * 0.75 * e;
    part(b, `el${k}`).rotation.z += s * 0.5 * e;
  }
  part(b, 'ring').position.y -= 0.25 * e;
  part(b, 'vanes').rotation.x -= 0.35 * e;
  o.y += 0.25 * e - 0.4 * e * e * e; // rises, then sinks into the burst
  o.heat = e;
  o.shake = u > 0.75 ? 0.02 : 0;
};
const wardenRingAct: BossPoseFn = (b, _a, u, _s, o) => {
  const k = kick(u, 0.12);
  for (const s of [-1, 1]) {
    const n = s < 0 ? 'L' : 'R';
    part(b, `sh${n}`).rotation.z -= s * 0.35 * k;
    part(b, `sh${n}`).rotation.x -= 0.5 * k;
    part(b, `el${n}`).rotation.x -= 0.6 * k;
  }
  o.y -= 0.3 * k;
  o.heat = 0.6 * (1 - u);
};
const wardenFan: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  part(b, 'eye').scale.y *= 1 - 0.6 * e;
  part(b, 'eye').scale.x *= 1 - 0.25 * e;
  part(b, 'torso').rotation.y += clampAbs(a.aimRel, 0.6) * e;
  part(b, 'shR').rotation.x -= 1.35 * e;
  part(b, 'elR').rotation.x -= 0.25 * e;
  part(b, 'shL').rotation.x += 0.25 * e;
  o.pitch -= 0.06 * e;
  o.heat = e * 0.7;
};
const wardenFanAct: BossPoseFn = (b, a, u, _s, o) => {
  const k = kick(u, 0.08);
  part(b, 'torso').rotation.y += clampAbs(a.aimRel, 0.6) * (1 - u);
  part(b, 'shR').rotation.x -= 1.35 * (1 - smooth(u)) - 0.4 * k;
  o.pitch -= 0.15 * k;
  o.heat = 0.5 * (1 - u);
};
const wardenSpiral: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  for (const s of [-1, 1]) part(b, `sh${s < 0 ? 'L' : 'R'}`).rotation.z += s * 1.25 * e;
  part(b, 'torso').rotation.y += a.spin;
  o.y += 0.15 * e;
  o.heat = e;
};
const wardenSpiralAct: BossPoseFn = (b, a, u, _s, o) => {
  for (const s of [-1, 1]) part(b, `sh${s < 0 ? 'L' : 'R'}`).rotation.z += s * 1.25 * (1 - smooth((u - 0.85) / 0.15));
  part(b, 'torso').rotation.y += a.spin;
  o.y += 0.15;
  o.heat = 0.8;
};
const wardenSweep: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  const p = BOSS_PATTERNS.get(a.tellId);
  const half = ((p?.params.halfDeg ?? 50) * Math.PI) / 180;
  part(b, 'torso').rotation.y += (clampAbs(a.aimRel, 0.8) - half * 0.8) * e; // winds back to one edge of the arc
  part(b, 'shR').rotation.z += 1.3 * e;
  part(b, 'shR').rotation.x -= 0.3 * e;
  part(b, 'elR').rotation.z += 0.3 * e;
  o.roll -= 0.08 * e;
  o.heat = e * 0.8;
};
const wardenSweepAct: BossPoseFn = (b, a, _u, s, o) => {
  const p = BOSS_PATTERNS.get(a.actId);
  const rel = wrap(sweepAngle(a.aimRel, p?.params ?? {}, s));
  part(b, 'torso').rotation.y += clampAbs(rel, 1.4);
  part(b, 'shR').rotation.z += 1.3;
  part(b, 'shR').rotation.x -= 0.3;
  o.heat = 0.8;
};

// Lamplighter.
const lampMortar: BossPoseFn = (b, _a, u, _s, o) => {
  const e = smooth(u * 3);
  const recoil = kick(u, 0.06) * 0.5;
  part(b, 'mortars').rotation.x -= 0.25 * e - recoil;
  part(b, 'mortars').position.y -= recoil * 0.3;
  part(b, 'torso').rotation.x += 0.2 * e + recoil * 0.3;
  part(b, 'head').rotation.x -= 0.5 * e; // it watches the shells go up
  o.y -= 0.18 * e;
  o.heat = 0.4 + 0.6 * u;
};
const lampMortarAct: BossPoseFn = (b, _a, u, _s, o) => {
  part(b, 'torso').rotation.x += 0.2 * (1 - smooth(u));
  part(b, 'head').rotation.x += 0.2 * kick(u, 0.1);
  o.y -= 0.18 * (1 - smooth(u));
};
const lampTrail: BossPoseFn = (b, _a, u, _s, o) => {
  const e = smooth(u);
  part(b, 'torso').rotation.x += 0.35 * e;
  part(b, 'boom').rotation.x -= 0.3 * e;
  for (const s of ['L', 'R']) {
    part(b, `arm${s}`).rotation.x += 0.6 * e;
    part(b, `fore${s}`).rotation.x -= 0.5 * e;
  }
  o.y -= 0.3 * e;
  o.heat = e;
};
const lampTrailAct: BossPoseFn = (b, _a, u, s, o) => {
  part(b, 'torso').rotation.x += 0.4 * (1 - smooth((u - 0.85) / 0.15));
  part(b, 'boom').rotation.x -= 0.3;
  for (const k of ['L', 'R']) part(b, `arm${k}`).rotation.x += 0.7 * Math.sin(s * 9 + (k === 'L' ? 0 : Math.PI));
  o.heat = 1;
};
const lampSweep: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  const p = BOSS_PATTERNS.get(a.tellId);
  const start = wrap(beamAngle(a.aimRel, p?.params ?? {}, 0));
  part(b, 'torso').rotation.y += clampAbs(start, 1.2) * e * 0.6;
  part(b, 'boom').rotation.y += clampAbs(start, 1.2) * e * 0.5;
  part(b, 'boom').rotation.x += 0.35 * e; // the lantern is raised out in front
  part(b, 'armL').rotation.x -= 0.9 * e;
  part(b, 'armL').rotation.z -= 0.3 * e;
  o.heat = e;
};
const lampSweepAct: BossPoseFn = (b, a, u, s, o) => {
  const p = BOSS_PATTERNS.get(a.actId);
  const rel = wrap(beamAngle(a.aimRel, p?.params ?? {}, s / Math.max(0.01, a.actS)));
  part(b, 'torso').rotation.y += clampAbs(rel, 1.2) * 0.6;
  part(b, 'boom').rotation.y += clampAbs(rel, 1.2) * 0.5;
  part(b, 'boom').rotation.x += 0.35 * (1 - smooth((u - 0.85) / 0.15));
  part(b, 'armL').rotation.x -= 0.9;
  o.heat = 1;
  o.shake = 0.012;
};
const lampToss: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  part(b, 'boom').rotation.x -= 1.5 * e; // wound back over its shoulder
  part(b, 'torso').rotation.y -= 0.45 * e;
  part(b, 'torso').rotation.x -= 0.15 * e;
  part(b, 'armR').rotation.x -= 1.1 * e;
  part(b, 'armL').rotation.x += 0.6 * e;
  part(b, 'head').rotation.y += clampAbs(a.aimRel, 0.5) * e;
  o.heat = 0.5 + e; // the lantern flares white
};
const lampTossAct: BossPoseFn = (b, _a, u, _s, o) => {
  const k = kick(u, 0.12);
  part(b, 'boom').rotation.x += 1.0 * k - 1.5 * Math.max(0, 1 - u * 6);
  part(b, 'torso').rotation.y += 0.4 * k;
  part(b, 'torso').rotation.x += 0.3 * k;
  part(b, 'armR').rotation.x -= 0.8 * k;
  // The lantern is in flight (bossfx draws it on its chain) until it comes back.
  part(b, 'lamp').visible = u > 0.92;
  o.heat = 0.6;
};

// Foundry Mind.
const armOf = (a: BossAnim): 'L' | 'R' => (a.aimRel >= 0 ? 'R' : 'L');
const mindLattice: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  part(b, 'prongs').rotation.y += a.aimRel + Math.PI / 6; // lines start a half-gap off the aim
  part(b, 'prongs').position.y += 0.2 * e;
  part(b, 'gyroA').rotation.x = Math.PI / 2 * e;
  part(b, 'gyroB').rotation.y = Math.PI / 2 * e;
  part(b, 'core').scale.multiplyScalar(1 + 0.15 * e);
  o.heat = e;
};
const mindLatticeAct: BossPoseFn = (b, a, _u, s, o) => {
  const p = BOSS_PATTERNS.get(a.actId);
  const turn = ((p?.params.rotateDegPerS ?? 20) * Math.PI / 180) * s;
  part(b, 'prongs').rotation.y += a.aimRel + Math.PI / 6 + turn;
  part(b, 'prongs').position.y += 0.2;
  part(b, 'gyroA').rotation.x = Math.PI / 2;
  part(b, 'gyroB').rotation.y = Math.PI / 2;
  part(b, 'core').scale.multiplyScalar(1.15);
  o.heat = 1;
  o.shake = 0.01;
};
const mindRivets: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  const k = armOf(a);
  part(b, `arm${k}`).rotation.y += clampAbs(a.aimRel * 0.9, 0.9) * e;
  part(b, `elb${k}`).rotation.x -= 0.25 * e; // muzzle recoils back
  part(b, `sho${k}`).rotation.x -= 0.15 * e;
  part(b, `muz${k}`).scale.multiplyScalar(1 + 1.2 * e);
  o.heat = 0.3 * e;
};
const mindRivetsAct: BossPoseFn = (b, a, u, _s, o) => {
  const k = armOf(a);
  const kk = kick(u, 0.06);
  part(b, `arm${k}`).rotation.y += clampAbs(a.aimRel * 0.9, 0.9) * (1 - smooth(u));
  part(b, `elb${k}`).rotation.x -= 0.25 * (1 - smooth(u)) + 0.4 * kk;
  part(b, `sho${k}`).rotation.x -= 0.3 * kk;
  o.heat = 0.3 * (1 - u);
};
const mindSlam: BossPoseFn = (b, a, u, _s, o) => {
  const e = smooth(u);
  const k = armOf(a);
  part(b, `arm${k}`).rotation.y += clampAbs(a.aimRel, 1.1) * e;
  part(b, `sho${k}`).rotation.x -= 1.15 * e; // the arm rears up over the target
  part(b, `elb${k}`).rotation.x -= 0.9 * e;
  o.roll += (k === 'R' ? -1 : 1) * 0.04 * e;
  o.heat = 0.4 * e;
};
const mindSlamAct: BossPoseFn = (b, a, u, _s, o) => {
  const k = armOf(a);
  const down = u < 0.12 ? smooth(u / 0.12) : 1 - smooth((u - 0.5) / 0.5);
  part(b, `arm${k}`).rotation.y += clampAbs(a.aimRel, 1.1) * (1 - smooth((u - 0.5) / 0.5));
  part(b, `sho${k}`).rotation.x += -1.15 * (1 - down) + 0.75 * down;
  part(b, `elb${k}`).rotation.x += -0.9 * (1 - down) - 0.6 * down;
  o.y -= 0.12 * kick(u, 0.12);
  o.shake = u < 0.3 ? 0.03 : 0;
};
const mindOverload: BossPoseFn = (b, _a, u, _s, o) => {
  const e = smooth(u * 2);
  const beat = Math.max(0, Math.sin(u * 3 * Math.PI)) ** 4 * (0.4 + 0.6 * u); // three thumps, brighter each
  part(b, 'shU').position.y += 0.35 * e;
  part(b, 'shD').position.y -= 0.35 * e;
  part(b, 'shL').position.x -= 0.35 * e;
  part(b, 'shR').position.x += 0.35 * e;
  part(b, 'core').scale.multiplyScalar(1 + 0.35 * beat + 0.1 * e);
  for (const k of ['L', 'R']) part(b, `sho${k}`).rotation.x -= 0.5 * e;
  o.heat = 0.4 + beat;
  o.shake = 0.02 * beat;
};
const mindOverloadAct: BossPoseFn = (b, _a, u, s, o) => {
  const beat = Math.max(0, Math.cos((s / 0.6) * Math.PI * 2)) ** 6;
  const open = 1 - smooth((u - 0.8) / 0.2);
  part(b, 'shU').position.y += 0.35 * open;
  part(b, 'shD').position.y -= 0.35 * open;
  part(b, 'shL').position.x -= 0.35 * open;
  part(b, 'shR').position.x += 0.35 * open;
  part(b, 'core').scale.multiplyScalar(1.1 + 0.3 * beat);
  for (const k of ['L', 'R']) part(b, `sho${k}`).rotation.x -= 0.5 * open;
  o.heat = 1;
  o.shake = 0.02 * beat;
};

// The phase burst (every boss): brace, then thrown open.
const phaseBurst: BossPoseFn = (b, _a, u, _s, o) => {
  const e = smooth(u);
  if (b.look === 'warden') {
    for (const s of [-1, 1]) {
      const k = s < 0 ? 'L' : 'R';
      part(b, `sh${k}`).rotation.x -= 0.7 * e;
      part(b, `sh${k}`).rotation.z -= s * 0.4 * e;
    }
  } else if (b.look === 'lamplighter') {
    part(b, 'boom').rotation.x += 0.25 - 0.9 * e; // lifts the lantern to slam it down
    part(b, 'torso').rotation.x -= 0.2 * e;
  } else {
    for (const k of ['L', 'R']) { part(b, `sho${k}`).rotation.x -= 0.9 * e; part(b, `arm${k}`).rotation.y += (k === 'L' ? -0.4 : 0.4) * e; }
  }
  o.y -= 0.2 * e;
  o.heat = e;
  o.shake = 0.03 * e;
};
const phaseBurstAct: BossPoseFn = (b, _a, u, _s, o) => {
  const k = kick(u, 0.1);
  if (b.look === 'lamplighter') { part(b, 'boom').rotation.x += 0.7 * k; part(b, 'torso').rotation.x += 0.3 * k; }
  else if (b.look === 'warden') for (const s of [-1, 1]) part(b, `sh${s < 0 ? 'L' : 'R'}`).rotation.z += s * 0.9 * k;
  else for (const n of ['L', 'R']) part(b, `sho${n}`).rotation.x += 0.6 * k;
  o.y -= 0.25 * k;
  o.heat = 1 - u;
};

/** The wind-up pose of every pattern (it IS the tell), by pattern id. */
export const BOSS_TELL_POSES: Readonly<Record<string, BossPoseFn>> = {
  'warden-ring': wardenRing, 'warden-gap-ring': wardenRing, 'warden-fan': wardenFan, 'warden-spiral': wardenSpiral, 'warden-sweep': wardenSweep,
  // The stomp winds up like a ring (the body flares); its floor ring is the boss telegraph's landing circle.
  'warden-stomp': wardenRing,
  'lamp-mortar': lampMortar, 'lamp-trail': lampTrail, 'lamp-sweep': lampSweep, 'lamp-toss': lampToss,
  'mind-lattice': mindLattice, 'mind-rivets': mindRivets, 'mind-slam': mindSlam, 'mind-overload': mindOverload,
  [PHASE_BURST_ID]: phaseBurst,
};
/** The attack and its follow-through, by pattern id. */
export const BOSS_ACT_POSES: Readonly<Record<string, BossPoseFn>> = {
  'warden-ring': wardenRingAct, 'warden-gap-ring': wardenRingAct, 'warden-fan': wardenFanAct, 'warden-spiral': wardenSpiralAct, 'warden-sweep': wardenSweepAct, 'warden-stomp': wardenRingAct,
  'lamp-mortar': lampMortarAct, 'lamp-trail': lampTrailAct, 'lamp-sweep': lampSweepAct, 'lamp-toss': lampTossAct,
  'mind-lattice': mindLatticeAct, 'mind-rivets': mindRivetsAct, 'mind-slam': mindSlamAct, 'mind-overload': mindOverloadAct,
  [PHASE_BURST_ID]: phaseBurstAct,
};

/** The Lamplighter's stride (rigmotion gait): long legs, a slow heavy step. */
export const LAMP_GAIT: Gait = { legM: 1.7, ampWalk: 0.28, ampRun: 0.5, runSpeed: 6, knee: 1.0, bob: 0.09 };

const OUT: PoseOut = { y: 0, pitch: 0, roll: 0, yaw: 0, heat: 0, shake: 0 };
const cTmp = new THREE.Color();
const WHITE = new THREE.Color(0xffffff);

/**
 * Poses the boss for this frame: rest, idle weight, the stride, tracking, the tell or
 * attack under way, the phase set piece and the intro. `t` is the rig's clock (s).
 * Returns the body offsets for the pose group (robots.ts adds them to its springs).
 */
export function poseBoss(b: BossRig, a: BossAnim, t: number, dt: number): PoseOut {
  reset(b);
  const o = OUT;
  o.y = 0; o.pitch = 0; o.roll = 0; o.yaw = 0; o.heat = 0; o.shake = 0;
  const ph = Math.max(1, Math.min(3, a.phase));
  // The Warden's spin: winds up through the Spiral's tell, runs through its attack, then settles facing front.
  const spinning = a.tellId === 'warden-spiral' ? 7 * smooth(a.tellT / Math.max(0.05, a.tellS)) : a.actId === 'warden-spiral' && a.actT < a.actS ? 8 : 0;
  if (spinning > 0) { a.spinV += (spinning - a.spinV) * Math.min(1, dt * 3); a.spin += a.spinV * dt; }
  else {
    a.spinV = 0;
    const home = Math.round(a.spin / (Math.PI * 2)) * Math.PI * 2;
    a.spin += (home - a.spin) * Math.min(1, dt * 2.5);
    if (Math.abs(home - a.spin) < 1e-3) a.spin = 0;
  }
  // Idle weight: every boss breathes slowly; parts lag behind.
  if (b.look === 'warden') {
    o.y += Math.sin(t * 0.8) * 0.1;
    o.roll += Math.sin(t * 0.5) * 0.025 * ph;
    for (const s of [-1, 1]) {
      const k = s < 0 ? 'L' : 'R';
      part(b, `sh${k}`).rotation.x += Math.sin(t * 0.8 - 0.6) * 0.05;
      part(b, `el${k}`).rotation.x += Math.sin(t * 0.8 - 1.1) * 0.06;
    }
    part(b, 'vanes').rotation.x += Math.sin(t * 0.8 - 0.3) * 0.04;
    part(b, 'ring').rotation.y = t * (0.4 + 0.5 * (ph - 1)) + a.spin * 0.5;
    part(b, 'head').rotation.y += clampAbs(a.trackYaw, 0.5) * 0.6;
    part(b, 'head').rotation.x += clampAbs(a.trackPitch, 0.3) * 0.6;
  } else if (b.look === 'lamplighter') {
    // The stride: legs from rigmotion's gait, coat tails swinging, the torso rocking over the planted foot.
    const amp = gaitAmplitude(LAMP_GAIT, a.speed);
    a.gphase = gaitAdvance(LAMP_GAIT, a.gphase, a.speed * dt, amp, dt);
    for (let i = 0; i < b.legs.length; i++) {
      const [hip, knee] = b.legs[i]!;
      const off = i === 0 ? 0 : Math.PI;
      hip.rotation.x += hipAngle(a.gphase, amp, off);
      knee.rotation.x += kneeAngle(LAMP_GAIT, a.gphase, amp, off);
    }
    const w = Math.min(1, amp / LAMP_GAIT.ampWalk);
    o.y += gaitBob(LAMP_GAIT, a.gphase, amp) - LAMP_GAIT.bob * 0.5 * w + Math.sin(t * 1.1) * 0.03 * (1 - w);
    o.roll += Math.sin(a.gphase) * 0.06 * w;
    part(b, 'torso').rotation.z -= Math.sin(a.gphase) * 0.06 * w;
    part(b, 'torso').rotation.x += 0.05 * w + Math.sin(t * 1.1) * 0.02;
    part(b, 'tailF').rotation.x -= 0.25 * w + Math.sin(a.gphase * 2) * 0.08 * w;
    part(b, 'tailB').rotation.x += 0.15 * w + Math.sin(a.gphase * 2 + 1) * 0.08 * w;
    for (const k of ['L', 'R']) part(b, `arm${k}`).rotation.x += Math.sin(a.gphase + (k === 'L' ? 0 : Math.PI)) * 0.3 * w;
    part(b, 'head').rotation.y += clampAbs(a.trackYaw, 0.6) * 0.7;
    part(b, 'head').rotation.x += clampAbs(a.trackPitch, 0.3) * 0.5;
    // The lantern: a damped pendulum, kicked by the stride, turns and hits.
    const drive = -a.speed * 0.02 - Math.cos(a.gphase * 2) * 0.03 * w;
    a.swingV += (-(a.swing - drive) * 18 - a.swingV * 2.2) * dt;
    a.swing += a.swingV * dt;
    a.swayV += (-a.sway * 18 - a.swayV * 2.2 + Math.sin(t * 0.9) * 0.3) * dt;
    a.sway += a.swayV * dt;
    part(b, 'lantern').rotation.x += clampAbs(a.swing, 1.2);
    part(b, 'lantern').rotation.z += clampAbs(a.sway, 0.8);
    part(b, 'boom').rotation.x += Math.sin(t * 1.1 - 0.5) * 0.02;
  } else {
    // The Mind: gyros turn, the core pulses, the arms scan with a lag and their pistons breathe.
    part(b, 'gyroA').rotation.y = t * 0.7 * ph;
    part(b, 'gyroA').rotation.x = 0.4;
    part(b, 'gyroB').rotation.x = -t * 0.55 * ph;
    part(b, 'gyroB').rotation.z = 0.5;
    part(b, 'coreIn').rotation.y += t * 1.5;
    part(b, 'coreOut').rotation.y -= t * 0.6;
    part(b, 'core').scale.multiplyScalar(1 + 0.04 * Math.sin(t * 3.2));
    part(b, 'prongs').rotation.y += t * 0.25;
    for (const s of [-1, 1]) {
      const k = s < 0 ? 'L' : 'R';
      part(b, `arm${k}`).rotation.y += clampAbs(a.trackYaw - s * 0.15, 0.7) * 0.5 + Math.sin(t * 0.6 + s) * 0.05;
      part(b, `sho${k}`).rotation.x += Math.sin(t * 0.9 + s) * 0.04;
      part(b, `elb${k}`).rotation.x += Math.sin(t * 0.9 + s - 0.7) * 0.05 - clampAbs(a.trackPitch, 0.3) * 0.4;
    }
  }
  // The attack under way, else the tell (a new tell takes over a finishing follow-through).
  if (a.tellId) {
    const f = BOSS_TELL_POSES[a.tellId];
    if (f) f(b, a, clamp01(a.tellT / Math.max(0.05, a.tellS)), a.tellT, o);
  } else if (a.actId && a.actT < a.actS) {
    const f = BOSS_ACT_POSES[a.actId];
    if (f) f(b, a, clamp01(a.actT / Math.max(0.05, a.actS)), a.actT, o);
  }
  // A hit's jolt: the head (or the lantern) snaps, the body gives a little.
  if (a.jolt > 0) {
    o.pitch -= 0.04 * a.jolt;
    if (b.look === 'lamplighter') a.swingV -= a.jolt * 8 * dt;
  }
  // The phase change: brace, blow (plates go at BOSS_BLOW_S, robots.ts throws them), roar, settle.
  if (a.phaseT >= 0) {
    const u = a.phaseT;
    if (u < BOSS_BLOW_S) { const k = u / BOSS_BLOW_S; o.y -= 0.35 * k; o.pitch -= 0.2 * k; }
    else if (u < 0.6) { const k = (u - BOSS_BLOW_S) / (0.6 - BOSS_BLOW_S); o.y -= 0.35 * (1 - k); o.pitch += 0.15 * Math.sin(k * Math.PI); o.heat = Math.max(o.heat, 1); }
    else if (u < BOSS_PHASE_S) { const k = (u - 0.6) / (BOSS_PHASE_S - 0.6); o.shake = Math.max(o.shake, 0.05 * (1 - k)); o.heat = Math.max(o.heat, 1 - k); }
  }
  // The intro.
  if (a.introT < BOSS_INTRO_S) introPose(b, a.introT / BOSS_INTRO_S, o);
  // Colours: the phase's eye and glow; the hot core runs hotter with the heat.
  const look = BOSS_PHASE_LOOK[b.look][ph as 1 | 2 | 3];
  const heat = clamp01(o.heat);
  const flick = 0.85 + 0.15 * Math.sin(t * 23) * Math.sin(t * 7.3);
  b.m.hot.color.setHex(look.hot).lerp(WHITE, heat * 0.6).multiplyScalar(b.look === 'lamplighter' ? flick : 1);
  b.m.ember.color.copy(b.base.ember).lerp(cTmp.setHex(look.hot), heat * 0.8);
  if (b.look === 'lamplighter') {
    // Feet glow for the Ember Trail; chimney mouths for the mortar.
    const feet = a.tellId === 'lamp-trail' || (a.actId === 'lamp-trail' && a.actT < a.actS) ? 1 : 0;
    b.m.ember.color.copy(b.base.ember).multiplyScalar(0.55 + 0.45 * feet).lerp(WHITE, feet * heat * 0.5);
  }
  const mortarFire = b.look === 'lamplighter' && a.tellId === 'lamp-mortar' ? kick(a.tellT / Math.max(0.05, a.tellS), 0.04) : 0;
  for (const f of b.flames) {
    const s = b.look === 'warden' ? f.s * (1 + 0.35 * (ph - 1)) : b.look === 'lamplighter' ? 0.03 + 0.2 * mortarFire + 0.04 * heat : f.s;
    f.m.scale.set(s, s * (2.2 + 0.6 * Math.sin(t * 31 + f.s * 50)), s);
  }
  return o;
}

/** Intro poses: the Warden rises from under the floor, the Lamplighter drops in, the Mind unfolds and powers up. */
function introPose(b: BossRig, u: number, o: PoseOut): void {
  const e = smooth(u);
  if (b.look === 'warden') {
    o.y -= 4.6 * (1 - smooth(u / 0.7));
    part(b, 'eye').scale.y *= u < 0.75 ? 0.05 : u < 0.8 ? 1.5 : 1; // the eye opens on arrival
    part(b, 'iris').visible = u > 0.75;
    part(b, 'vanes').rotation.x -= 1.2 * (1 - smooth((u - 0.4) / 0.5));
    o.heat = Math.max(o.heat, u > 0.75 ? 1 - (u - 0.75) * 4 : 0);
  } else if (b.look === 'lamplighter') {
    const fall = u < 0.45 ? 1 - u / 0.45 : 0;
    o.y += 9 * fall * fall;
    const land = u >= 0.45 ? kick((u - 0.45) / 0.55, 0.15) : 0;
    o.y -= 0.6 * land;
    part(b, 'torso').rotation.x += 0.4 * land;
    for (const [hip, knee] of b.legs) { hip.rotation.x += 0.6 * land - 0.3 * fall; knee.rotation.x -= 1.0 * land; }
    part(b, 'glass').visible = u > 0.55; // the lantern lights as it lands
    o.heat = Math.max(o.heat, u > 0.55 ? 1 - (u - 0.55) * 2 : 0);
  } else {
    // Arms folded down, core dark, then it unfolds and the core powers up.
    const fold = 1 - smooth((u - 0.2) / 0.6);
    for (const k of ['L', 'R']) { part(b, `sho${k}`).rotation.x += 1.3 * fold; part(b, `elb${k}`).rotation.x += 1.0 * fold; }
    part(b, 'core').scale.multiplyScalar(0.3 + 0.7 * e);
    part(b, 'prongs').position.y -= 0.5 * fold;
    o.heat = Math.max(o.heat, u > 0.6 ? 1 - (u - 0.6) * 2.5 : 0);
  }
}

/** Intro moments the renderer marks with effects (s into the intro): dust as it rises, the landing, the power-up. */
export const BOSS_INTRO_CUES: Record<BossLook, { at: number; kind: 'rise' | 'land' | 'power' }[]> = {
  warden: [{ at: 0, kind: 'rise' }, { at: 0.75 * BOSS_INTRO_S, kind: 'power' }],
  lamplighter: [{ at: 0.45 * BOSS_INTRO_S, kind: 'land' }, { at: 0.55 * BOSS_INTRO_S, kind: 'power' }],
  'foundry-mind': [{ at: 0.6 * BOSS_INTRO_S, kind: 'power' }],
};

/**
 * The staged death (u 0..1 over BOSS_DEATH_S): the Warden's thrusters fail and it
 * drops and tips; the Lamplighter falls to its knees and lets the lantern go; the
 * Mind's arms sag and the core swells white. Plates come off one by one on the way
 * (deathPlateAt); robots.ts adds the blasts, chunks and the final flash.
 */
export function poseBossDeath(b: BossRig, a: BossAnim, u: number, t: number, o: PoseOut): void {
  reset(b);
  o.y = 0; o.pitch = 0; o.roll = 0; o.yaw = 0; o.heat = 0; o.shake = 0.03 + 0.05 * u;
  const e = smooth(u);
  if (b.look === 'warden') {
    const drop = smooth((u - 0.25) / 0.25);
    o.y -= 0.85 * drop - 0.15 * kick((u - 0.5) / 0.5, 0.1);
    o.pitch += 0.35 * smooth((u - 0.5) / 0.5);
    o.roll += 0.15 * Math.sin(t * 3) * e;
    for (const s of [-1, 1]) { part(b, `sh${s < 0 ? 'L' : 'R'}`).rotation.z -= s * 0.4 * drop; part(b, `el${s < 0 ? 'L' : 'R'}`).rotation.x += 0.4 * drop; }
    part(b, 'head').rotation.x += 0.5 * e;
    part(b, 'eye').scale.y *= u > 0.6 && Math.sin(t * 40) > 0 ? 0.1 : 1;
    for (const f of b.flames) f.m.visible = u < 0.25 && Math.sin(t * 50) > -0.5;
  } else if (b.look === 'lamplighter') {
    const knees = smooth((u - 0.1) / 0.35);
    o.y -= 0.9 * knees;
    for (const [hip, knee] of b.legs) { hip.rotation.x += 1.2 * knees; knee.rotation.x -= 1.9 * knees; }
    part(b, 'torso').rotation.x += 0.25 + 0.6 * smooth((u - 0.45) / 0.5);
    part(b, 'head').rotation.x += 0.6 * e;
    part(b, 'boom').rotation.x += 0.9 * smooth((u - 0.3) / 0.4);
    part(b, 'lamp').visible = u < 0.5; // the lantern falls and smashes (robots.ts: the fire burst)
    for (const k of ['L', 'R']) part(b, `arm${k}`).rotation.x -= 0.5 * knees;
  } else {
    for (const [k, at] of [['L', 0.15], ['R', 0.4]] as const) {
      const sag = smooth((u - at) / 0.3);
      part(b, `sho${k}`).rotation.x += 1.4 * sag;
      part(b, `elb${k}`).rotation.x += 0.7 * sag;
    }
    part(b, 'gyroA').rotation.set(t * 6 * (1 - u), 0.4, 0);
    part(b, 'gyroB').rotation.set(0.5, -t * 5 * (1 - u), 0);
    part(b, 'core').scale.multiplyScalar(1 + 0.8 * e * e);
    o.heat = e;
  }
  b.m.hot.color.copy(b.base.hot).lerp(WHITE, 0.5 + 0.5 * e);
  void a;
}

/** When (u of the death) each plate comes off: spread over the first two thirds. */
export function deathPlateAt(i: number, n: number): number {
  return 0.08 + (0.6 * i) / Math.max(1, n);
}

/** World position of an anchor (muzzle, lantern, mortar mouth, eye, core); false when the boss has none by that name. */
export function bossAnchor(b: BossRig, name: string, out: THREE.Vector3): boolean {
  const o = b.anchors[name];
  if (!o) return false;
  o.getWorldPosition(out);
  return true;
}

/** Which arm (L/R) the Mind uses for an aim relative to its facing. */
export function mindArm(aimRel: number): 'L' | 'R' {
  return aimRel >= 0 ? 'R' : 'L';
}

export { has as bossHasPart };
