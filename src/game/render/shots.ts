// The live shots, drawn from the sim's shot list each frame. Each shot is drawn
// by its own recipe (so a child gun's shots look like the child), in the style
// shotstyle.ts reads from it: plasma balls in glow shells, bombs with lit fuses,
// finned rockets with exhaust, spinning saw blades, glowing crystals, tumbling
// blocks, and themed nouns as small blocky 3D models (shotmodels.ts: a chicken
// flaps, a banana tumbles, a shuriken spins; anything unmodelled is a faceted
// gem, never a letter on a card). Every moving shot leaves a
// tapered tracer (a beam gun's is long and in its primary colour), and some
// leave particles: smoke and fire behind rockets, fuse sparks, flames, frost or
// sparks by what the shot does on hit (budgeted per frame).
//
// Flights add their own look on top (flightfx.ts): a phasing shot is a ghost in a
// wire shell with fading echoes, flickering and rippling while inside a solid; an
// accelerating shot drags a streak that stretches and heats to white with the speed
// it gains; an airdrop shot marks its landing spot on the floor with a ring that
// tightens and blinks faster as it falls, under a sky beam, and bursts on impact.
// `onCue` hears an airdrop start to fall and land, and a phasing shot enter a solid.
//
// Flight cues on top (projectile.ts): homing, orbiting, boomerang and bouncing
// shots and themed models leave a curling ribbon trail (a bounded point history);
// a bouncing shot squashes on each bounce; a boomerang spins flat; a piercing
// shot is a thin fast lance with after-images; a stuck sticky shot blinks; a
// beam has a core, a sheath and a flare at its head. When a themed, crystal,
// block or bubble shot ends it pops (impacts.ts) in its own colours.
//
// One InstancedMesh per piece (capacity LIMITS.maxLive each); models one pair
// per model (shotmesh.ts). sync() allocates nothing.

import * as THREE from 'three';
import { LIMITS } from '../../recipe/schema';
import type { AABB, Shot, Vec3 } from '../../sim/types';
import { FLIGHT_ACCELERATING, FLIGHT_AIRDROP, FLIGHT_PHASING } from '../../sim/flight';
import { accelHeat, accelStreak, bounceGlow, airdropMarker, fallSeconds, floorBelow, insideSolid, phaseVisible } from './flightfx';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorOf, type ShotDrawer } from './scene';
import { sharedFx, type SharedFx } from './particles';
import { trailScale, trailWidth } from './feel';
import { shotLookOf, type ShotLook } from './shotstyle';
import { BLEND_M, beamLength, endOnWidth, muzzleBlend, nearScale, ownNearGlow, ownShotRgb } from './muzzleblend';
import { FLIGHT_BOOMERANG, FLIGHT_BOUNCING, FLIGHT_HOMING, FLIGHT_ORBITING, FLIGHT_PIERCING, FLIGHT_STICKY } from '../../sim/flight';
import { modelDrawRadius, shotModelFor, type ShotModel } from './shotmodels';
import './shotmodeltable';
import { ModelLayer } from './shotmesh';
import {
  BOUNCE_SQUASH_S, PIERCE_ECHOES, TRAIL_MAX_M, TRAIL_POINTS, TrailHistory, boomerangSpin, bounceSquash, headPulse, pierceEchoBright, pierceEchoScale, pierceGap,
  speedStretch, stickyOn, streamDropLength,
} from './projectile';
import { impactFx, type ImpactFx } from './impacts';
import { matterFx, type MatterFx } from './matterfx';
import { ownColour, shotPayloadModel, thingShotModel } from './conceptlook';
import { TrapLayer, trapKindOf, type TrapView } from './traps3d';
import { playerTyped } from './gunfamily';
import { trapRadius } from '../../sim/traps';

const Y_UP = new THREE.Vector3(0, 1, 0);
const CAP = LIMITS.maxLive;
const HOSTILE = '#ff3030';
/** Moves `c` (in place) off the enemies' danger hue (muzzleblend.ownShotRgb). */
function awayFromDanger(c: THREE.Color): THREE.Color {
  const [r, g, b] = ownShotRgb(c.r, c.g, c.b);
  return c.setRGB(r, g, b);
}
const HOSTILE_STREAK = '#ff9a30';
/**
 * The smallest a shot is drawn: SHOT_MIN_ANG radians of radius (about 3 px at 576 px high, 5 at 1080), from
 * SHOT_MIN_FROM_M on (closer, the shot's own size and the muzzle blend rule).
 */
export const SHOT_MIN_ANG = 0.006;
/** An orbiting shot's smallest drawn radius (m): at the ring's 2 m it spans about 9° of the view. */
export const ORBIT_DRAW_MIN_M = 0.3;
export const SHOT_MIN_FROM_M = 4;
/**
 * The biggest a gun's own shot is drawn on screen: OWN_MAX_ANG radians of radius (about 40 px at 576 px high), so a
 * giant or scaled-up shot near the eye never hides the boss and its tells; past OWN_MAX_ANG's distance it is its own size.
 */
export const OWN_MAX_ANG = 0.12;
/** A gun's own shot's drawn radius `rad` at `eyeDist` m, capped at OWN_MAX_ANG of the view. */
export function ownShotRadius(rad: number, eyeDist: number): number {
  return Math.min(rad, Math.max(0.02, eyeDist) * OWN_MAX_ANG);
}
/** A gun shot at least this fast (m/s) draws a long, bright bullet streak. */
const FAST_TRACER = 60;


/** A model shot's halo: at least this big on screen (radians of radius), from this far from the eye (m). */
const HALO_MIN_ANGLE = 0.016;
const HALO_NEAR_M = 2.5;
/** The biggest a scaled-up (look.scale) payload model is drawn, m. */
const SCALED_MODEL_MAX_M = 3.6;

/** How much bigger a shot's model is drawn for look.scale (0.4-3); 1 when absent. */
export function shotDrawScale(scale: number | undefined): number {
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? Math.min(3, Math.max(0.4, scale)) : 1;
}
/** A laid trap's model is drawn about twice this wide (m). */
const TRAP_MODEL_HALF_M = 0.45;
/** A hose's pour is at least this thick (m) at the eye, and this much more per metre away. */
const STREAM_MIN_THICK_M = 0.03;
const STREAM_THICK_PER_M = 0.012;

const playerLooks = new WeakMap<object, ShotLook>();
/** Generic shapes a typed thing's own model replaces (a "wooden boomerang" is a boomerang, not a saw blade). */
const GENERIC_STYLES: ReadonlySet<string> = new Set(['plasma', 'blade', 'crystal', 'block']);
/**
 * A player's shot look: a plain plasma ball is drawn as the gun's payload model instead, and so is a generic
 * disc, shard or cube when the shot is a thing typed by name with a model of its own (thrown, orbiting or
 * coming back alike: the same model).
 */
export function playerLookOf(r: Shot['recipe']): ShotLook {
  let l = playerLooks.get(r);
  if (!l) {
    const base = shotLookOf(r);
    const own = GENERIC_STYLES.has(base.style) && r.emitter.kind !== 'beam' && (base.style === 'plasma' || thingShotModel(r) !== null);
    l = own ? { style: 'glyph', trail: base.trail } : base;
    playerLooks.set(r, l);
  }
  return l;
}

const ownColours = new WeakMap<object, THREE.Color | null>();
/**
 * The colour a player's shot is tinted: a typed thing keeps its own colours (its model's), unless the player
 * typed a colour (look.paint); anything else its look's primary. Null: use look.primary.
 */
export function thingTint(r: Shot['recipe']): THREE.Color | null {
  let c = ownColours.get(r);
  if (c === undefined) {
    const m = r.look.paint === undefined ? thingShotModel(r) : null;
    const own = m ? ownColour(m) : null;
    c = own ? new THREE.Color(own) : null;
    ownColours.set(r, c);
  }
  return c;
}

/** One instanced mesh per drawn piece, capacity CAP; hidden while empty. */
function instanced(scene: THREE.Scene, geo: THREE.BufferGeometry, mat: THREE.Material, order = 0): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, CAP);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, colorOf('#ffffff')); // creates instanceColor
  mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  // Measured by the glare guard, but drawn right out of the barrel (no near-camera fade).
  mesh.userData.noNearFade = true;
  scene.add(mesh);
  return mesh;
}

const additive = (opacity: number) => new THREE.MeshBasicMaterial({
  transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false,
});

/** A rocket along +z, length 1 from z = -0.5 to 0.5: body, nose cone and four fins. */
function rocketGeometry(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.22, 0.22, 0.7, 8).rotateX(Math.PI / 2).translate(0, 0, -0.05);
  const nose = new THREE.ConeGeometry(0.22, 0.3, 8).rotateX(Math.PI / 2).translate(0, 0, 0.45);
  const parts: THREE.BufferGeometry[] = [body, nose];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.BoxGeometry(0.04, 0.26, 0.22).translate(0, 0.28, -0.32).rotateZ((i * Math.PI) / 2);
    parts.push(fin);
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeVertexNormals();
  return g;
}

/** A flat saw blade in the xz plane, radius 1: a toothed disc. */
function bladeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const TEETH = 10;
  for (let i = 0; i < TEETH * 2; i++) {
    const a = (i / (TEETH * 2)) * Math.PI * 2;
    const r = i % 2 === 0 ? 1 : 0.78;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  s.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.22, 0, Math.PI * 2, true);
  s.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -0.06).rotateX(Math.PI / 2);
  return g;
}

/** A tracer: a tapered bar from z = 0 (wide, at the shot) to z = 1 (a point, behind it). */
export function tracerGeometry(): THREE.BufferGeometry {
  // The cone's point (+y) turned to +z, its base to z = 0 at the shot. (Turned the other
  // way the wide end sat behind the shot, where it bloomed over the crosshair.)
  return new THREE.CylinderGeometry(0, 0.5, 1, 4, 1).rotateX(Math.PI / 2).translate(0, 0, 0.5);
}

/** A little quad drone, radius about 1: a body, four arms and rotors. */
function droneGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.8, 0.35, 0.8)];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    parts.push(new THREE.BoxGeometry(0.9, 0.08, 0.12).translate(0.55, 0, 0).rotateY(a));
    parts.push(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 8).translate(Math.cos(a) * 0.95, 0.12, -Math.sin(a) * 0.95));
  }
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  g.computeVertexNormals();
  return g;
}

/** A funnel, narrow at the bottom (y = -1) and wide at the top (y = 1), open. */
function funnelGeometry(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(1, 0.2, 2, 10, 3, true);
}

/** Spawns of trail particles allowed per frame across all shots. */
const TRAIL_BUDGET = 160;
/** Trail particles are not spawned within this distance of the eye, m. */
const TRAIL_NEAR_M = 2.5;
/** Slots for the per-shot muzzle gap, indexed by shot id (a power of two well above LIMITS.maxLive). */
const SLOTS = 2048;
/** Flight looks tracked per shot (airdrop and phasing cues), at most this many at once. */
const TRACK_CAP = 256;
/** Airdrop strikes are drawn this much bigger than their hit radius. */
export const AIRDROP_DRAW_SCALE = 2.4;
const FLIGHT_LOOKS = FLIGHT_PHASING | FLIGHT_ACCELERATING | FLIGHT_AIRDROP;
/** Flights that curl: their shots leave a ribbon along the path they really took. */
const FLIGHT_CURLS = FLIGHT_HOMING | FLIGHT_ORBITING | FLIGHT_BOOMERANG | FLIGHT_BOUNCING;
/** Ribbon segments drawn per frame across all shots. */
const RIBBON_CAP = CAP * 3;
/** What a shot pops into when it ends. */
const POP_NONE = 0, POP_MODEL = 1, POP_BITS = 2;
/** The themed model per recipe (recipes are not mutated once built). */
const modelOf = new WeakMap<object, ShotModel>();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** An airdrop shot that vanishes within this height of the floor under it has landed (or struck something low). */
const AIRDROP_LAND_M = 4;

/** Moments the shot layer hears (main.ts turns them into sound and effects). Positions are scratch: copy to keep. */
export interface ShotCues {
  airdropFall(pos: Vec3, fallS: number): void;
  airdropLand(pos: Vec3, css: string): void;
  phaseEnter(pos: Vec3, css: string): void;
}

export class ShotLayer implements ShotDrawer {
  private readonly plasmaCore: THREE.InstancedMesh;
  private readonly plasmaGlow: THREE.InstancedMesh;
  private readonly bomb: THREE.InstancedMesh;
  private readonly fuse: THREE.InstancedMesh;
  private readonly rocket: THREE.InstancedMesh;
  private readonly flame: THREE.InstancedMesh;
  private readonly blade: THREE.InstancedMesh;
  private readonly bladeGlow: THREE.InstancedMesh;
  private readonly crystal: THREE.InstancedMesh;
  private readonly block: THREE.InstancedMesh;
  private readonly tracerCore: THREE.InstancedMesh;
  private readonly tracerGlow: THREE.InstancedMesh;
  private readonly mine: THREE.InstancedMesh;
  private readonly band: THREE.InstancedMesh;
  private readonly rock: THREE.InstancedMesh;
  private readonly funnel: THREE.InstancedMesh;
  private readonly drone: THREE.InstancedMesh;
  private readonly bubble: THREE.InstancedMesh;
  // Flight looks.
  private readonly ghost: THREE.InstancedMesh;
  private readonly ghostShell: THREE.InstancedMesh;
  private readonly streak: THREE.InstancedMesh;
  private readonly marker: THREE.InstancedMesh;
  private readonly skyBeam: THREE.InstancedMesh;
  private readonly all: THREE.InstancedMesh[];
  private readonly n = new Map<THREE.InstancedMesh, number>();
  private readonly models: ModelLayer;
  private readonly ribbon: THREE.InstancedMesh;
  private readonly impacts: ImpactFx;
  private readonly matter: MatterFx;
  private readonly history = new TrailHistory(SLOTS);
  // Per shot by id & (SLOTS - 1): the id seen, its last flight direction, its last bounce
  // (time and the bounce normal), and what to pop when it ends (kind, model, colours, size).
  private readonly seenId = new Int32Array(SLOTS).fill(-1);
  private readonly seenFrame = new Int32Array(SLOTS);
  private readonly lastDir = new Float32Array(SLOTS * 3);
  private readonly lastPos = new Float32Array(SLOTS * 3);
  private readonly bounceAt = new Float32Array(SLOTS).fill(-9);
  private readonly bounceN = new Float32Array(SLOTS * 3);
  /** Bounces so far and where the last one was (the streak after it starts there). */
  private readonly bounces = new Uint8Array(SLOTS);
  private readonly bouncePos = new Float32Array(SLOTS * 3);
  private readonly popKind = new Uint8Array(SLOTS);
  private readonly popModel: (ShotModel | null)[] = new Array<ShotModel | null>(SLOTS).fill(null);
  private readonly popCol = new Float32Array(SLOTS * 6);
  private readonly popSize = new Float32Array(SLOTS);
  private readonly liveA = new Int32Array(SLOTS);
  private readonly liveB = new Int32Array(SLOTS);
  private nLivePrev = 0;
  private nRibbon = 0;
  private nLive = 0;
  private flipLive = false;
  /** The current shot's bounce squash (applied by put / putModel), off while trails are drawn. */
  private sqOn = false;
  private readonly sqm = new THREE.Matrix4();
  private readonly pt = [0, 0, 0];
  private readonly trailC = new THREE.Color();
  private readonly popA = new THREE.Color();
  private readonly popB = new THREE.Color();
  private readonly popPos: Vec3 = [0, 0, 0];
  private readonly fx: SharedFx;
  private frame = 0;
  private budget = 0;
  /** How busy the screen is (feel.ts clutter01, set each frame): own-shot trails thin and shorten with it. */
  clutter = 0;

  // Per-shot muzzle gap (muzzleblend.ts), by shot id & (SLOTS - 1): the id held, the gap, and
  // the barrel point the shot left from (its tracer runs back to it while the gap closes).
  private readonly slotId = new Int32Array(SLOTS).fill(-1);
  private readonly gap = new Float32Array(SLOTS * 3);
  private readonly birth = new Float32Array(SLOTS * 3);
  /** The slot of the shot being drawn (set by blendFromMuzzle). */
  private slot = 0;
  private readonly eye = new THREE.Vector3();
  private readonly muzzleW = new THREE.Vector3();
  private hasMuzzle = false;
  private readonly view = new THREE.Vector3();

  /** The level's solids (phasing flicker, airdrop floor); set by setSolids. */
  private solids: readonly AABB[] = [];
  /** Listener for airdrop and phasing moments. */
  onCue: ShotCues | null = null;
  private time = 0;
  // Per-shot flight tracking by shot id & (SLOTS - 1): the id held, its flight bits, the
  // frame it was last drawn, whether it is inside a solid, where it was, its colour.
  private readonly trackId = new Int32Array(SLOTS).fill(-1);
  private readonly trackFlags = new Uint16Array(SLOTS);
  private readonly trackSeen = new Int32Array(SLOTS);
  private readonly trackInside = new Uint8Array(SLOTS);
  private readonly trackPos = new Float32Array(SLOTS * 3);
  private readonly trackCss: string[] = new Array<string>(SLOTS).fill('#ffffff');
  private readonly tracked = new Int32Array(TRACK_CAP);
  private nTracked = 0;
  private readonly cuePos: Vec3 = [0, 0, 0];
  private readonly up = new THREE.Vector3(0, 1, 0);

  // Scratch, reused every frame.
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly q2 = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly back = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3(0, 0, 1);
  /** Whether the shot being drawn is still closing its muzzle gap (this.slot holds its gap). */
  private fromGunNow = false;
  /** The gun's laid traps (Shot.trap, sim/traps.ts) are drawn here as trap models with their reach, not as shots. */
  readonly traps: TrapLayer;
  private readonly trapViews: TrapView[] = [];
  private trapClock = -1;
  private readonly seen = new THREE.Vector3();
  private readonly e2v = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly bombDark = new THREE.Color(0x24242c);
  private readonly smokeC = new THREE.Color(0.55, 0.55, 0.58);

  constructor(scene: THREE.Scene) {
    this.fx = sharedFx(scene);
    const lit = () => new THREE.MeshLambertMaterial({ flatShading: true });
    this.plasmaCore = instanced(scene, new THREE.IcosahedronGeometry(1, 1), new THREE.MeshBasicMaterial(), 4);
    this.plasmaGlow = instanced(scene, new THREE.IcosahedronGeometry(1, 1), additive(0.45), 5);
    this.bomb = instanced(scene, new THREE.IcosahedronGeometry(1, 1), lit());
    this.fuse = instanced(scene, new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    this.rocket = instanced(scene, rocketGeometry(), lit());
    this.flame = instanced(scene, new THREE.ConeGeometry(0.5, 1, 6).rotateX(-Math.PI / 2).translate(0, 0, -0.5), additive(0.9), 5);
    this.blade = instanced(scene, bladeGeometry(), new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x202020 }));
    this.bladeGlow = instanced(scene, new THREE.TorusGeometry(1.02, 0.07, 4, 20).rotateX(Math.PI / 2), additive(0.9), 5);
    this.crystal = instanced(scene, new THREE.OctahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ flatShading: true, emissive: 0x404040 }));
    this.block = instanced(scene, new THREE.BoxGeometry(1.5, 1.5, 1.5), lit());
    // The core is drawn solid (not added) so it reads against a bright sky or floor too.
    this.tracerCore = instanced(scene, tracerGeometry(), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), 6);
    this.tracerGlow = instanced(scene, tracerGeometry(), additive(0.35), 6);
    this.mine = instanced(scene, new THREE.CylinderGeometry(1, 1.15, 0.45, 8), lit());
    this.band = instanced(scene, new THREE.TorusGeometry(1.02, 0.12, 4, 16).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial());
    this.rock = instanced(scene, new THREE.DodecahedronGeometry(1, 0), lit());
    this.funnel = instanced(scene, funnelGeometry(), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, wireframe: true,
    }), 5);
    this.drone = instanced(scene, droneGeometry(), lit());
    this.bubble = instanced(scene, new THREE.IcosahedronGeometry(1, 2), new THREE.MeshLambertMaterial({
      transparent: true, opacity: 0.35, depthWrite: false, emissive: 0x203040,
    }), 5);
    this.ghost = instanced(scene, new THREE.IcosahedronGeometry(1, 1), additive(0.4), 6);
    this.ghostShell = instanced(scene, new THREE.IcosahedronGeometry(1, 0), new THREE.MeshBasicMaterial({
      // Seen through walls: a phasing shot stays readable while it is inside or behind one.
      transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, wireframe: true,
    }), 6);
    this.streak = instanced(scene, tracerGeometry(), additive(0.6), 6);
    this.marker = instanced(scene, new THREE.RingGeometry(0.82, 1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }), 3);
    this.skyBeam = instanced(scene, new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), new THREE.MeshBasicMaterial({
      transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }), 5);
    this.all = [this.plasmaCore, this.plasmaGlow, this.bomb, this.fuse, this.rocket, this.flame, this.blade, this.bladeGlow,
      this.crystal, this.block, this.tracerCore, this.tracerGlow, this.mine, this.band, this.rock, this.funnel, this.drone, this.bubble,
      this.ghost, this.ghostShell, this.streak, this.marker, this.skyBeam];
    this.models = new ModelLayer(scene, CAP, 0);
    // Ribbon segments: unit boxes from z = 0 to 1, laid between trail points.
    this.ribbon = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), additive(0.55), RIBBON_CAP);
    this.ribbon.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ribbon.setColorAt(0, colorOf('#ffffff'));
    this.ribbon.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.ribbon.count = 0;
    this.ribbon.frustumCulled = false;
    this.ribbon.renderOrder = 5;
    scene.add(this.ribbon);
    this.impacts = impactFx(scene);
    this.matter = matterFx(scene);
    this.traps = new TrapLayer(scene);
  }

  /**
   * A gun's own shot (depth 1, not hostile) is remembered the first time it is drawn: the gap
   * from where the sim spawned it to the gun's muzzle. Moves this.p by what is left of the
   * gap and returns true for such a shot (its tracer may then run back to the barrel).
   */
  private blendFromMuzzle(s: Shot, speed: number): boolean {
    if (s.hostile || s.depth !== 1) return false;
    const k = s.id & (SLOTS - 1);
    this.slot = k;
    const i = k * 3;
    if (this.slotId[k] !== s.id) {
      this.slotId[k] = s.id;
      if (!this.hasMuzzle || s.age > 0.12) { this.gap[i] = this.gap[i + 1] = this.gap[i + 2] = 0; return false; }
      // Where the sim spawned it: back along its flight (exact for a straight shot).
      const bx = s.pos[0] - s.vel[0] * s.age, by = s.pos[1] - s.vel[1] * s.age, bz = s.pos[2] - s.vel[2] * s.age;
      this.gap[i] = this.muzzleW.x - bx; this.gap[i + 1] = this.muzzleW.y - by; this.gap[i + 2] = this.muzzleW.z - bz;
      this.birth[i] = this.muzzleW.x; this.birth[i + 1] = this.muzzleW.y; this.birth[i + 2] = this.muzzleW.z;
    }
    if (this.gap[i] === 0 && this.gap[i + 1] === 0 && this.gap[i + 2] === 0) return false;
    const b = muzzleBlend(s.age, speed * s.age);
    this.p.x += this.gap[i]! * b; this.p.y += this.gap[i + 1]! * b; this.p.z += this.gap[i + 2]! * b;
    return true;
  }

  /** The level's solids: a phasing shot flickers inside them, an airdrop marks the floor on top of them. */
  setSolids(solids: readonly AABB[]): void {
    this.solids = solids;
  }

  /** Adds one instance to `mesh` with the current scratch matrix. */
  private put(mesh: THREE.InstancedMesh, color: THREE.Color): void {
    const k = this.n.get(mesh) ?? 0;
    if (k >= CAP) return;
    if (this.sqOn) this.squash();
    mesh.setMatrixAt(k, this.m);
    mesh.setColorAt(k, color);
    this.n.set(mesh, k + 1);
  }

  /** Applies the current shot's bounce squash to this.m, about the shot's centre this.p. */
  private squash(): void {
    const e = this.m.elements;
    e[12] -= this.p.x; e[13] -= this.p.y; e[14] -= this.p.z;
    this.m.premultiply(this.sqm);
    e[12] += this.p.x; e[13] += this.p.y; e[14] += this.p.z;
  }

  /** Sets this.sqm to squash by `k` along unit normal (nx, ny, nz) and bulge by `b` across it. */
  private setSquash(nx: number, ny: number, nz: number, k: number, b: number): void {
    const d = k - b;
    this.sqm.set(
      b + d * nx * nx, d * nx * ny, d * nx * nz, 0,
      d * ny * nx, b + d * ny * ny, d * ny * nz, 0,
      d * nz * nx, d * nz * ny, b + d * nz * nz, 0,
      0, 0, 0, 1,
    );
  }

  /**
   * Draws `shots`. `eye` is the camera's position this frame; `muzzle` the gun's muzzle in
   * the world (null: no gun in view, shots are drawn where they are).
   */
  sync(shots: Shot[], eye?: THREE.Vector3, muzzle?: THREE.Vector3 | null): void {
    if (eye) this.eye.copy(eye);
    this.hasMuzzle = !!muzzle;
    if (muzzle) this.muzzleW.copy(muzzle);
    for (const mesh of this.all) this.n.set(mesh, 0);
    this.models.begin();
    this.nRibbon = 0;
    this.frame++;
    // This frame's live shot slots; last frame's are checked for shots that ended.
    this.flipLive = !this.flipLive;
    this.nLivePrev = this.nLive;
    this.nLive = 0;
    this.budget = Math.round(TRAIL_BUDGET * trailScale(this.clutter));
    this.time = performance.now() / 1000;

    let nTraps = 0;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i]!;
      if (s.dead) continue;
      if (s.trap && !s.hostile) { this.trapView(nTraps++, s); continue; }
      const r = s.recipe;
      // A player's plain ball is drawn as its payload (a slug, a pellet, a bolt, a drop: shotPayloadModel), never a bare sphere.
      const look = s.hostile ? shotLookOf(r) : playerLookOf(r);
      const tint = s.hostile ? null : thingTint(r);
      const color = tint ? this.c.copy(tint) : this.c.copy(colorOf(s.hostile ? HOSTILE : r.look.primary));
      const second = tint ? this.c2.copy(tint).multiplyScalar(0.6) : this.c2.copy(colorOf(s.hostile ? HOSTILE_STREAK : r.look.secondary));
      // The gun's own shots never wear the enemies' hot magenta (muzzleblend.ownShotRgb).
      if (!s.hostile) { awayFromDanger(color); awayFromDanger(second); }
      const vx = s.vel[0], vy = s.vel[1], vz = s.vel[2];
      const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
      if (speed > 1e-4) this.dir.set(vx / speed, vy / speed, vz / speed);
      else this.dir.set(0, 0, -1);
      this.p.set(s.pos[0], s.pos[1], s.pos[2]);
      // A gun's own shot is drawn from the barrel at first (muzzleblend.ts); `fromGun` while it is.
      // An airdrop shot starts in the sky, not at the barrel.
      const flight = s.hostile ? 0 : s.flightFlags & FLIGHT_LOOKS;
      const flags = s.hostile ? 0 : s.flightFlags;
      const fromGun = (flight & FLIGHT_AIRDROP) === 0 && this.blendFromMuzzle(s, speed);
      this.fromGunNow = fromGun;
      // Right against the eye a shot is drawn smaller, so it never fills the view as it leaves the barrel.
      const eyeDist = this.p.distanceTo(this.eye);
      // A strike falling from the sky is drawn bigger: it is seen from far off and has to read as a meteor, not a spark.
      // Far off, a shot is never drawn under SHOT_MIN_ANG of the view (a bolt, a black hole, a revolver round read at 30 m).
      const own = (flags & FLIGHT_ORBITING) !== 0 ? Math.max(s.radius, ORBIT_DRAW_MIN_M * 0.8) : s.radius;
      const orbits = (flags & FLIGHT_ORBITING) !== 0 && eyeDist > 1.2; // the ring is never against the eye: full size
      const rad0 = Math.max(own * (orbits ? 1 : nearScale(eyeDist)), eyeDist > SHOT_MIN_FROM_M ? eyeDist * SHOT_MIN_ANG : 0) * ((flight & FLIGHT_AIRDROP) !== 0 ? AIRDROP_DRAW_SCALE : 1);
      // The gun's own shot never fills the view near the eye (ownShotRadius); an orbiting ring keeps its size.
      const rad = s.hostile || orbits ? rad0 : ownShotRadius(rad0, eyeDist);
      const k = this.track(s, speed, flags);
      // A phasing shot inside a solid flickers: its body shows on alternate beats.
      const inside = (flight & FLIGHT_PHASING) !== 0 && insideSolid(this.solids, this.p.x, this.p.y, this.p.z);
      const hideBody = inside && !phaseVisible(this.time, s.id);

      const model = look.style === 'glyph' ? this.modelFor(s) : null;
      if (!hideBody) switch (look.style) {
        case 'glyph':
          this.drawModel(s, model!, rad, eyeDist, speed, flags, color);
          break;
        case 'wave': {
          // A shout or a sound blast: two glowing rings across the flight, widening as the wave does.
          this.q.setFromUnitVectors(Y_UP, this.dir);
          for (let w = 0; w < 2; w++) {
            const k = rad * (1 - 0.3 * w) * (1 + 0.06 * Math.sin(this.time * 30 + w * 2 + s.id));
            this.p2.copy(this.p).addScaledVector(this.dir, -rad * 0.35 * w);
            this.sc.set(k, k * 0.6, k);
            this.m.compose(this.p2, this.q, this.sc);
            this.put(this.bladeGlow, w ? this.white.copy(color).multiplyScalar(0.6) : this.white.setRGB(1, 1, 1).lerp(color, 0.4));
          }
          break;
        }
        case 'plasma':
        case 'beam': {
          // Core: near-white, stretched along the flight by speed; glow: the shot colour, bigger, pulsing.
          // A beam's head is its end flare: a hotter, flickering bloom where the beam is reaching.
          const beamHead = look.style === 'beam';
          this.q.setFromUnitVectors(this.fwd, this.dir);
          const stretch = speedStretch(speed);
          this.sc.set(rad * 0.75, rad * 0.75, rad * 0.75 * stretch);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaCore, this.white.setRGB(1, 1, 1).lerp(color, 0.25));
          const pulse = rad * (beamHead ? 2.1 + 0.6 * Math.random() : 1.6 * headPulse(this.time, s.id, 4));
          this.sc.set(pulse, pulse, pulse * (beamHead ? 1 : stretch));
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, color);
          break;
        }
        case 'mine': {
          // A puck lying flat; once stuck it blinks red (faster as its life runs out).
          this.q.setFromEuler(this.e.set(0, s.id, 0));
          this.sc.set(rad * 1.1, rad * 1.1, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.mine, color);
          const life = r.projectile.lifeS;
          const rate = s.stuck ? 3 + 9 * Math.min(1, s.age / Math.max(0.1, life)) : 0;
          const on = !s.stuck || Math.sin(s.age * rate * Math.PI * 2) > 0;
          const f = on ? rad * (s.stuck ? 0.4 : 0.25) : 0.0001;
          this.p2.set(this.p.x, this.p.y + rad * 0.32, this.p.z);
          this.sc.set(f, f * 0.6, f);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.15, 0.1));
          if (s.stuck && on) {
            const g = rad * 1.6;
            this.sc.set(g, g * 0.5, g);
            this.m.compose(this.p2, this.q, this.sc);
            this.put(this.plasmaGlow, this.white.setRGB(1, 0.1, 0.05));
          }
          break;
        }
        case 'nuke': {
          // A fat bomb with tail fins' band glowing in the secondary colour, and a fuse.
          this.q.setFromEuler(this.e.set(s.age * 1.5 + s.id, s.age, 0));
          this.sc.set(rad * 1.15, rad * 1.3, rad * 1.15);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.bomb, this.white.copy(this.bombDark).lerp(color, 0.5));
          this.sc.set(rad * 1.2, rad * 1.2, rad * 1.2);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.band, second);
          const f = rad * (0.25 + 0.1 * Math.random());
          this.p2.set(this.p.x, this.p.y + rad * 1.35, this.p.z);
          this.sc.set(f, f, f);
          this.m.compose(this.p2, this.q.identity(), this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.9, 0.4));
          break;
        }
        case 'meteor': {
          // A tumbling rock inside a fire shell stretched back along its fall.
          this.q.setFromEuler(this.e.set(s.age * 4 + s.id, s.age * 3, 0));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.rock, this.white.setRGB(0.35, 0.25, 0.2));
          this.q.setFromUnitVectors(this.fwd, this.dir);
          const g = rad * (1.5 + 0.2 * Math.random());
          this.sc.set(g, g, g * 1.8);
          this.p2.copy(this.p).addScaledVector(this.dir, -rad * 0.5);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.plasmaGlow, this.white.setRGB(1, 0.45, 0.1));
          break;
        }
        case 'vortex': {
          // A spinning funnel standing upright, wobbling.
          this.q.setFromEuler(this.e.set(0.15 * Math.sin(s.age * 5 + s.id), s.age * 14, 0.15 * Math.cos(s.age * 4)));
          this.sc.set(rad * 1.6, rad * 2.2, rad * 1.6);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.funnel, color);
          this.q.setFromEuler(this.e.set(0, -s.age * 20, 0));
          this.sc.set(rad * 1.1, rad * 1.6, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.funnel, second);
          break;
        }
        case 'bubble': {
          const w = 1 + 0.08 * Math.sin(s.age * 9 + s.id);
          this.sc.set(rad * w, rad / w, rad * w);
          this.m.compose(this.p, this.q.identity(), this.sc);
          this.put(this.bubble, color);
          const h = rad * 0.25;
          this.p2.set(this.p.x - rad * 0.4, this.p.y + rad * 0.45, this.p.z);
          this.sc.set(h, h, h);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.plasmaCore, this.white.setRGB(1, 1, 1));
          break;
        }
        case 'drone': {
          // Level, facing its flight in yaw, banking a little; a glowing eye.
          const yaw = Math.atan2(this.dir.x, this.dir.z);
          this.q.setFromEuler(this.e.set(0.25, yaw, 0.2 * Math.sin(s.age * 6 + s.id), 'YXZ'));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.drone, color);
          const g = rad * (0.5 + 0.1 * Math.sin(s.age * 20));
          this.sc.set(g, g, g);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, second);
          break;
        }
        case 'bomb': {
          this.q.setFromEuler(this.e.set(s.age * 3 + s.id, s.age * 2, 0));
          this.sc.set(rad * 1.15, rad * 1.15, rad * 1.15);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.bomb, this.white.copy(this.bombDark).lerp(color, 0.25));
          // Fuse spark on top, flickering.
          const f = rad * (0.28 + 0.12 * Math.random());
          this.p2.set(this.p.x, this.p.y + rad * 1.2, this.p.z);
          this.sc.set(f, f, f);
          this.m.compose(this.p2, this.q.identity(), this.sc);
          this.put(this.fuse, this.white.setRGB(1, 0.85 + Math.random() * 0.15, 0.4));
          break;
        }
        case 'rocket': {
          this.q.setFromUnitVectors(this.fwd, this.dir);
          this.q.multiply(this.q2.setFromAxisAngle(this.fwd, s.age * 8));
          const len = Math.max(0.35, rad * 3.2);
          this.sc.set(len, len, len);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.rocket, color);
          const fl = len * (0.5 + Math.random() * 0.4);
          this.p2.copy(this.p).addScaledVector(this.dir, -len * 0.5);
          this.sc.set(len * 0.32, len * 0.32, fl);
          this.m.compose(this.p2, this.q, this.sc);
          this.put(this.flame, this.white.setRGB(1, 0.6, 0.2));
          break;
        }
        case 'blade': {
          // Flat to the world, a little tilted, spinning fast.
          this.q.setFromEuler(this.e.set(0.2 * Math.sin(s.id), s.age * 30, 0.15 * Math.cos(s.id)));
          this.sc.set(rad * 1.1, rad * 1.1, rad * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.blade, second);
          this.put(this.bladeGlow, color);
          break;
        }
        case 'crystal': {
          this.q.setFromUnitVectors(this.fwd, this.dir);
          this.q.multiply(this.q2.setFromAxisAngle(this.fwd, s.age * 5 + s.id));
          const stretch = 2.4 + Math.min(2, speed * 0.02);
          this.sc.set(rad * 0.6, rad * 0.6, rad * stretch);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.crystal, color);
          this.sc.set(rad * 1.1, rad * 1.1, rad * stretch * 1.2);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.plasmaGlow, color);
          break;
        }
        case 'block':
          this.q.setFromEuler(this.e.set(s.age * 7 + s.id, s.age * 5, s.age * 3));
          this.sc.set(rad, rad, rad);
          this.m.compose(this.p, this.q, this.sc);
          this.put(this.block, color);
          break;
      }

      if (!s.hostile) this.notePop(k, look.style, model, color, rad);
      // Flight cues drawn on the body (squashed with it on a bounce).
      if (flags !== 0 && !hideBody) this.flightBody(s, flags, speed, rad, color, look.style === 'glyph' || look.style === 'blade');
      this.sqOn = false;

      // A curling flight or a themed model leaves a ribbon along the path it really took;
      // everything else a straight tracer.
      // A fast bullet-like model keeps its straight hot tracer; slower models curl a ribbon behind them.
      const curls = !s.hostile && ((flags & FLIGHT_CURLS) !== 0 || (look.style === 'glyph' && speed < FAST_TRACER));
      if (curls) this.ribbonFor(k, rad, model, color, speed);

      // Tracer: from the shot back along its path (back toward the barrel while it leaves the gun),
      // no longer than the path so far; thinned when seen end-on so it never blooms over the crosshair.
      if (speed > 3 && !curls) {
        const beam = look.style === 'beam';
        // Fast, bullet-like shots get a long, hot streak (hitscan feel); slow ones a short tail.
        const fast = !beam && !s.hostile && speed >= FAST_TRACER;
        const travelled = speed * s.age;
        let len = Math.min(travelled, beam ? beamLength(speed, r.emitter.rate) : fast ? Math.min(9, speed * 0.085) + rad : Math.min(5, speed * 0.06) + rad);
        // A busy screen: the gun's own tracers shorten (feel.ts trailScale), so a hail of them does not bury the enemies.
        const busy = !s.hostile && !beam ? this.clutter : 0;
        if (busy > 0) len = Math.max(rad * 2, len * trailScale(busy));
        if (fromGun && (beam || travelled < 2 * BLEND_M)) {
          this.back.set(this.birth[this.slot * 3]! - this.p.x, this.birth[this.slot * 3 + 1]! - this.p.y, this.birth[this.slot * 3 + 2]! - this.p.z);
          const toBarrel = this.back.length();
          len = Math.min(len, toBarrel);
          if (toBarrel > 1e-4) this.back.multiplyScalar(1 / toBarrel);
          else this.back.copy(this.dir).negate();
        } else {
          this.back.copy(this.dir).negate();
        }
        // A ricochet: the streak runs back only to the last bounce, brighter with each bounce.
        const bn = this.bounces[k]!;
        if (bn > 0) {
          const b3 = k * 3;
          len = Math.min(len, Math.hypot(this.p.x - this.bouncePos[b3]!, this.p.y - this.bouncePos[b3 + 1]!, this.p.z - this.bouncePos[b3 + 2]!) + rad);
          this.back.copy(this.dir).negate();
        }
        if (len > 0.03) {
          // A payload's streak is in its own colour.
          if (model?.trail && model.trail !== 'p' && !s.hostile) second.copy(colorOf(model.trail));
          this.view.copy(this.p).sub(this.eye);
          const vd = this.view.length();
          const endOn = endOnWidth(vd > 1e-4 ? this.back.dot(this.view) / vd : 1, vd);
          this.q.setFromUnitVectors(this.fwd, this.back);
          const w = (beam ? Math.max(rad, 0.06) * 1.2 : Math.max(rad * 0.9, fast ? 0.03 : 0.035)) * endOn;
          this.sc.set(w, w, len);
          this.m.compose(this.p, this.q, this.sc);
          const bg = bounceGlow(bn, this.time - this.bounceAt[k]!);
          this.put(this.tracerCore, this.white.setRGB(1, 1, 0.92).lerp(beam ? color : second, (beam ? 0.45 : fast ? 0.15 : 0.3) * (1 - bg.white)));
          const gw = w * 3 * (bn > 0 ? 1.2 : 1) * trailWidth(busy);
          this.sc.set(gw, gw, len * 1.1);
          this.m.compose(this.p, this.q, this.sc);
          // The gun's own glow dims right by the eye (muzzleblend.ownNearGlow): never a bright smear over the view.
          const near = s.hostile ? 1 : ownNearGlow(vd);
          this.put(this.tracerGlow, this.white.copy(beam ? color : second).multiplyScalar((fast ? 1.8 : 1) * bg.gain * (1 - 0.45 * busy) * near));
          if (beam) {
            // The beam's sheath: a wide faint skin round the core, breathing.
            const sw = w * (5 + Math.sin(this.time * 18 + s.id));
            this.sc.set(sw, sw, len);
            this.m.compose(this.p, this.q, this.sc);
            this.put(this.tracerGlow, this.white.copy(color).multiplyScalar(0.35));
          }
        }
      }

      if (flight !== 0) this.flight(s, flight, speed, rad, inside, color);

      // No trail puffs right in front of the eye (a rocket's smoke would fog the crosshair).
      if (look.trail !== 'none' && this.budget > 0 && this.p.distanceToSquared(this.eye) > TRAIL_NEAR_M * TRAIL_NEAR_M) this.trail(look.trail, s, color);
    }

    this.untrack();
    this.ended();
    for (const mesh of this.all) this.finish(mesh, this.n.get(mesh) ?? 0);
    this.models.end();
    this.trapViews.length = nTraps;
    const dt = this.trapClock < 0 ? 0 : Math.min(0.1, Math.max(0, this.time - this.trapClock));
    this.trapClock = this.time;
    this.traps.sync(this.trapViews, dt);
    this.ribbon.count = this.nRibbon;
    this.ribbon.visible = this.nRibbon > 0;
    if (this.nRibbon > 0) { this.ribbon.instanceMatrix.needsUpdate = true; this.ribbon.instanceColor!.needsUpdate = true; }
  }


  /** Fills trap view `k` from a laid trap shot: its kind from what was typed, drawn about a metre across, its reach ringed. */
  private trapView(k: number, s: Shot): void {
    const r = s.recipe;
    let v = this.trapViews[k];
    if (!v) { v = { id: 0, kind: 'bear', pos: [0, 0, 0] }; this.trapViews[k] = v; }
    v.id = s.id;
    v.kind = trapKindOf(`${playerTyped(r.look.name) ?? ''} ${r.look.name}`);
    (v.pos as [number, number, number])[0] = s.pos[0];
    (v.pos as [number, number, number])[1] = s.pos[1] - s.radius;
    (v.pos as [number, number, number])[2] = s.pos[2];
    v.armed = s.trap!.armed;
    v.radius = TRAP_MODEL_HALF_M;
    v.ring = trapRadius(s);
    v.color = r.look.primary;
  }

  /** The shot's slot: notes it live this frame, spots a bounce (a sharp turn of a bouncing shot) and sets its squash. */
  private track(s: Shot, speed: number, flags: number): number {
    const k = s.id & (SLOTS - 1);
    const live = this.flipLive ? this.liveA : this.liveB;
    if (this.nLive < SLOTS) live[this.nLive++] = k;
    const k3 = k * 3;
    if (this.seenId[k] !== s.id) {
      this.seenId[k] = s.id;
      this.history.reset(k);
      this.bounceAt[k] = -9;
      this.bounces[k] = 0;
      this.popKind[k] = POP_NONE;
    } else if ((flags & FLIGHT_BOUNCING) !== 0 && speed > 1) {
      const d = this.lastDir[k3]! * this.dir.x + this.lastDir[k3 + 1]! * this.dir.y + this.lastDir[k3 + 2]! * this.dir.z;
      if (d < 0.35) {
        this.bounceAt[k] = this.time;
        if (this.bounces[k]! < 255) this.bounces[k]!++;
        this.bouncePos[k3] = this.lastPos[k3]!; this.bouncePos[k3 + 1] = this.lastPos[k3 + 1]!; this.bouncePos[k3 + 2] = this.lastPos[k3 + 2]!;
        let nx = this.dir.x - this.lastDir[k3]!, ny = this.dir.y - this.lastDir[k3 + 1]!, nz = this.dir.z - this.lastDir[k3 + 2]!;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
        this.bounceN[k3] = nx; this.bounceN[k3 + 1] = ny; this.bounceN[k3 + 2] = nz;
      }
    }
    this.lastDir[k3] = this.dir.x; this.lastDir[k3 + 1] = this.dir.y; this.lastDir[k3 + 2] = this.dir.z;
    this.lastPos[k3] = this.p.x; this.lastPos[k3 + 1] = this.p.y; this.lastPos[k3 + 2] = this.p.z;
    this.seenFrame[k] = this.frame;
    const t = this.time - this.bounceAt[k]!;
    this.sqOn = t >= 0 && t < BOUNCE_SQUASH_S;
    if (this.sqOn) {
      const sq = bounceSquash(t);
      this.setSquash(this.bounceN[k3]!, this.bounceN[k3 + 1]!, this.bounceN[k3 + 2]!, sq, 1 / Math.sqrt(sq));
    }
    return k;
  }

  /** The themed model for a shot's recipe (cached per recipe). */
  private modelFor(s: Shot): ShotModel {
    // A player's shot follows what was typed (shotPayloadModel caches it per recipe and words).
    if (!s.hostile) return shotPayloadModel(s.recipe);
    let m = modelOf.get(s.recipe);
    if (!m) { m = shotModelFor(s.recipe.projectile.glyph); modelOf.set(s.recipe, m); }
    return m;
  }

  /**
   * A themed shot as its model, sized to read far away (shotmodels.modelDrawRadius), with its
   * secondary motion: facing, tumbling, spinning flat, flapping, wobbling or rolling (a
   * boomerang always spins flat). Remembers what to pop into when it ends.
   */
  private drawModel(s: Shot, model: ShotModel, rad: number, eyeDist: number, speed: number, flags: number, color: THREE.Color): void {
    // look.scale ("make it huge"): the payload is drawn that much bigger (the sim's hit size is its own business).
    const R0 = modelDrawRadius(s.radius, eyeDist) * (s.radius > 0 ? Math.min(1, rad / s.radius) : 1);
    const big = shotDrawScale(s.recipe.look.scale);
    const R1 = big === 1 ? R0 : big < 1 ? R0 * big : Math.max(R0, Math.min(SCALED_MODEL_MAX_M, R0 * big));
    // An orbiting shot (the ring round the player, 2 m off at chest height) is drawn big enough to tell what it is.
    // A scaled-up payload near the eye is capped like every own shot (ownShotRadius): a giant egg never hides the boss.
    const R = (flags & FLIGHT_ORBITING) !== 0 && !s.hostile ? Math.max(R1, ORBIT_DRAW_MIN_M) : s.hostile ? R1 : ownShotRadius(R1, eyeDist);
    const rate = model.rate ?? 6;
    const a = s.age;
    const yaw = Math.atan2(this.dir.x, this.dir.z);
    const pitch = -Math.asin(Math.max(-1, Math.min(1, this.dir.y)));
    let sx = R, sy = R, sz = R;
    this.p2.copy(this.p);
    const motion = (flags & (FLIGHT_BOOMERANG | FLIGHT_ORBITING)) !== 0 && !model.keep ? 'spin' : model.motion;
    switch (motion) {
      case 'face':
        this.q.setFromUnitVectors(this.fwd, this.dir).multiply(this.q2.setFromAxisAngle(this.fwd, a * rate + s.id));
        break;
      case 'tumble':
        this.q.setFromEuler(this.e.set(pitch, yaw, 0, 'YXZ')).multiply(this.q2.setFromAxisAngle(X_AXIS, a * rate + s.id));
        break;
      case 'spin': {
        const spin = (flags & (FLIGHT_BOOMERANG | FLIGHT_ORBITING)) !== 0 ? boomerangSpin(s.radius) : rate;
        // Flat, spinning, tipped back toward the shooter so the face reads (tilt in the flight's yaw frame).
        this.q.setFromAxisAngle(Y_AXIS, yaw).multiply(this.q2.setFromAxisAngle(X_AXIS, -0.45 - 0.1 * Math.sin(s.id)));
        this.q.multiply(this.q2.setFromAxisAngle(Y_AXIS, a * spin + s.id));
        break;
      }
      case 'flap': {
        const beat = Math.sin(a * rate * 2.2 + s.id);
        this.q.setFromEuler(this.e.set(pitch * 0.6 - 0.15 * beat, yaw, 0.22 * Math.sin(a * rate * 0.7 + s.id), 'YXZ'));
        this.p2.y += beat * 0.1 * R;
        sy = R * (1 + 0.06 * beat);
        break;
      }
      case 'wobble': {
        const w = 1 + 0.09 * Math.sin(a * rate * 2 + s.id);
        this.q.setFromEuler(this.e.set(pitch, yaw, 0.15 * Math.sin(a * rate + s.id), 'YXZ'));
        sx = R * w; sy = R / w; sz = R * (2 - w);
        break;
      }
      case 'roll':
        this.q.setFromEuler(this.e.set(pitch, yaw, 0, 'YXZ')).multiply(this.q2.setFromAxisAngle(X_AXIS, (a * speed) / Math.max(0.1, R) + s.id));
        break;
      case 'puff': {
        // Gas: breathes in and out, lags and drifts up a little, turning slowly.
        const b = Math.sin(a * rate * 3 + s.id);
        this.q.setFromEuler(this.e.set(0.2 * Math.sin(a * rate + s.id), yaw + a * rate * 0.5, 0.15 * b, 'YXZ'));
        sx = sz = R * (1 + 0.14 * b); sy = R * (1 - 0.08 * b);
        this.p2.y += 0.06 * R * Math.sin(a * rate * 1.3 + s.id);
        break;
      }
      case 'drip': {
        // Goo: sags under its own weight and wobbles, a little behind its flight.
        const w = Math.sin(a * rate * 2.4 + s.id);
        this.q.setFromEuler(this.e.set(pitch * 0.5 + 0.12 * w, yaw, 0.1 * Math.sin(a * rate + s.id), 'YXZ'));
        sx = sz = R * (1 + 0.12 * w); sy = R * (1 - 0.16 * w);
        this.p2.y -= 0.08 * R * (1 + w);
        break;
      }
      case 'stream': {
        // Liquid: a run of droplets pointing along its flight, longer the faster it goes. While a drop
        // is still closing its muzzle gap it points along the path it is seen to take (from the hose
        // in to the crosshair), not straight down the line of sight, where it would show end-on as a dot.
        if (this.fromGunNow) {
          const i = this.slot * 3, dt = 0.01;
          const db = (muzzleBlend(a + dt, speed * (a + dt)) - muzzleBlend(a, speed * a)) / dt;
          this.seen.copy(this.dir).multiplyScalar(speed).add(this.e2v.set(this.gap[i]! * db, this.gap[i + 1]! * db, this.gap[i + 2]! * db));
          if (this.seen.lengthSq() > 1e-8) this.q.setFromUnitVectors(this.fwd, this.seen.normalize());
          else this.q.setFromUnitVectors(this.fwd, this.dir);
        } else this.q.setFromUnitVectors(this.fwd, this.dir);
        const st = speedStretch(speed);
        sz = R * (0.8 + 0.4 * st); sx = sy = R * (1 - 0.1 * Math.sin(a * 20 + s.id));
        // Poured from a hose: each drop reaches most of the way to the next, one unbroken pour.
        if (s.recipe.emitter.kind === 'stream') {
          sz = Math.max(sz, streamDropLength(speed, s.recipe.emitter.rate) / 2);
          // Near the muzzle the drops are shrunk (nearScale) so they never blot the view, but a pour
          // must still leave the hose: never thinner than a few centimetres there.
          sx = sy = Math.max(R * 1.15, STREAM_MIN_THICK_M + STREAM_THICK_PER_M * eyeDist);
        }
        break;
      }
      case 'scurry': {
        // A live thing: faces its flight, legs going (a quick bob) and its body wagging.
        const step = Math.sin(a * rate * 3 + s.id);
        this.q.setFromEuler(this.e.set(pitch, yaw + 0.25 * Math.sin(a * rate * 1.5 + s.id), 0.12 * step, 'YXZ'));
        this.p2.y += Math.abs(step) * 0.12 * R;
        sy = R * (1 + 0.05 * step);
        break;
      }
    }
    this.sc.set(sx, sy, sz);
    this.m.compose(this.p2, this.q, this.sc);
    if (this.sqOn) this.squash();
    this.models.add(model, this.m, color, 1, headPulse(this.time, s.id, 3));
    // A soft halo in the payload's colour, never under HALO_MIN_ANGLE on screen: a thin or dark payload
    // (a loaf end-on, a stone) still reads at 10-30 m. Not right at the eye, where it would bloom.
    if (eyeDist > HALO_NEAR_M) {
      const hr = Math.max(R * 0.7, HALO_MIN_ANGLE * eyeDist);
      this.sc.set(hr, hr, hr);
      this.m.compose(this.p2, this.q, this.sc);
      const tc = model.trail && model.trail !== 'p' ? this.trailC.copy(colorOf(model.trail)) : this.trailC.copy(color);
      this.put(this.plasmaGlow, tc.multiplyScalar(Math.min(1, (eyeDist - HALO_NEAR_M) / 4) * (s.recipe.look.glow === 1 ? 0.9 : 0.55)));
    }
    if (model.matter) this.matter.trail(this.p, this.dir, speed, model.matter, R);
  }

  /** Remembers what a player's shot pops into when it ends (themed models, crystals, blocks, bubbles). */
  private notePop(k: number, style: string, model: ShotModel | null, color: THREE.Color, rad: number): void {
    const kind = style === 'glyph' ? POP_MODEL : style === 'crystal' || style === 'block' || style === 'bubble' ? POP_BITS : POP_NONE;
    this.popKind[k] = kind;
    if (kind === POP_NONE) return;
    this.popModel[k] = model;
    const t = model?.trail && model.trail !== 'p' ? colorOf(model.trail) : color;
    const k6 = k * 6;
    this.popCol[k6] = t.r; this.popCol[k6 + 1] = t.g; this.popCol[k6 + 2] = t.b;
    this.popCol[k6 + 3] = color.r; this.popCol[k6 + 4] = color.g; this.popCol[k6 + 5] = color.b;
    this.popSize[k] = rad;
  }

  /** Shots drawn last frame and not this one have ended: themed and solid shots pop where they were. */
  private ended(): void {
    const prev = this.flipLive ? this.liveB : this.liveA;
    for (let i = 0; i < this.nLivePrev; i++) {
      const k = prev[i]!;
      if (this.seenFrame[k] === this.frame) continue;
      const kind = this.popKind[k]!;
      if (kind === POP_NONE) continue;
      this.popKind[k] = POP_NONE;
      const k3 = k * 3, k6 = k * 6;
      this.popPos[0] = this.lastPos[k3]!; this.popPos[1] = this.lastPos[k3 + 1]!; this.popPos[2] = this.lastPos[k3 + 2]!;
      this.popA.setRGB(this.popCol[k6]!, this.popCol[k6 + 1]!, this.popCol[k6 + 2]!);
      this.popB.setRGB(this.popCol[k6 + 3]!, this.popCol[k6 + 4]!, this.popCol[k6 + 5]!);
      const pm = this.popModel[k];
      // A payload with a material lands as what it is made of (matterfx.ts); others pop into bits.
      if (kind === POP_MODEL && pm?.matter) this.matter.hit(this.popPos, pm.matter, this.popSize[k]! * 2.2);
      else this.impacts.pop(this.popPos, this.popA, this.popB, this.popSize[k]! * (kind === POP_MODEL ? 2.2 : 1.2));
    }
  }

  /**
   * Flight cues on the body: a piercing lance with after-images, a stuck sticky shot's blink,
   * a boomerang's spinning halo, an orbiting shot's tilted ring.
   */
  private flightBody(s: Shot, flags: number, speed: number, rad: number, color: THREE.Color, spinsOwn: boolean): void {
    if (flags & FLIGHT_PIERCING) {
      // A thin hot lance along the flight, and after-images trailing it.
      this.q.setFromUnitVectors(this.fwd, this.dir);
      const st = speedStretch(speed);
      this.sc.set(rad * 0.3, rad * 0.3, rad * 3.2 * st);
      this.m.compose(this.p, this.q, this.sc);
      this.put(this.plasmaCore, this.white.setRGB(1, 1, 1).lerp(color, 0.15));
      const gap = pierceGap(speed, rad);
      for (let e = 1; e <= PIERCE_ECHOES; e++) {
        this.p2.copy(this.p).addScaledVector(this.dir, -gap * e);
        const k = pierceEchoScale(e);
        this.sc.set(rad * 0.9 * k, rad * 0.9 * k, rad * 2.4 * st * k);
        this.m.compose(this.p2, this.q, this.sc);
        this.put(this.ghost, this.white.copy(color).multiplyScalar(pierceEchoBright(e)));
      }
    }
    if ((flags & FLIGHT_STICKY) && s.stuck && shotLookOf(s.recipe).style !== 'mine') {
      if (stickyOn(s.age, s.recipe.projectile.lifeS)) {
        this.q.identity();
        this.sc.set(rad * 1.7, rad * 1.7, rad * 1.7);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.band, this.white.setRGB(1, 0.2, 0.12));
        this.sc.setScalar(rad * 1.3);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.plasmaGlow, this.white.setRGB(1, 0.15, 0.08));
      }
    }
    if ((flags & FLIGHT_BOOMERANG) && !spinsOwn) {
      this.q.setFromEuler(this.e.set(0.2, s.age * boomerangSpin(s.radius), 0));
      this.sc.set(rad * 1.8, rad * 1.8, rad * 1.8);
      this.m.compose(this.p, this.q, this.sc);
      this.put(this.bladeGlow, color);
    }
    if (flags & FLIGHT_ORBITING) {
      this.q.setFromEuler(this.e.set(1.1, s.age * 3 + s.id, 0.4));
      // A thin tilted ring round the body: kept near the body's own size (it was 1.6 × a far larger halo at the ring's 2 m).
      const br = Math.min(rad * 1.25, 0.32);
      this.sc.set(br, br, br);
      this.m.compose(this.p, this.q, this.sc);
      this.put(this.band, this.white.copy(color).lerp(this.c2.setRGB(1, 1, 1), 0.4));
      this.c2.copy(colorOf(s.recipe.look.secondary));
    }
  }

  /** A tapering ribbon from the shot back through its point history (curls with a homing, orbiting or boomerang flight). */
  private ribbonFor(k: number, rad: number, model: ShotModel | null, color: THREE.Color, speed: number): void {
    this.history.push(k, this.p.x, this.p.y, this.p.z);
    const n = this.history.count(k);
    if (n < 1 || speed < 0.5) return;
    const tc = model?.trail && model.trail !== 'p' ? this.trailC.copy(colorOf(model.trail)) : this.trailC.copy(color).lerp(this.white.setRGB(1, 1, 1), 0.25);
    const w0 = Math.max(0.015, rad * 0.45 * trailWidth(this.clutter));
    const maxM = TRAIL_MAX_M * trailScale(this.clutter);
    let px = this.p.x, py = this.p.y, pz = this.p.z;
    let total = 0;
    for (let i = 0; i < n && this.nRibbon < RIBBON_CAP; i++) {
      this.history.point(k, i, this.pt);
      const dx = this.pt[0]! - px, dy = this.pt[1]! - py, dz = this.pt[2]! - pz;
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len < 1e-3) continue;
      const use = Math.min(len, maxM - total);
      if (use <= 0) break;
      total += use;
      const f = 1 - i / TRAIL_POINTS;
      this.back.set(dx / len, dy / len, dz / len);
      this.q.setFromUnitVectors(this.fwd, this.back);
      this.p2.set(px, py, pz);
      this.sc.set(w0 * f, w0 * f, use);
      this.m.compose(this.p2, this.q, this.sc);
      this.ribbon.setMatrixAt(this.nRibbon, this.m);
      this.ribbon.setColorAt(this.nRibbon, this.white.copy(tc).multiplyScalar(0.1 + 0.6 * f * f));
      this.nRibbon++;
      px = this.pt[0]!; py = this.pt[1]!; pz = this.pt[2]!;
    }
  }

  /** The flight looks for one shot (this.p, this.dir set); tracks it for its cues. */
  private flight(s: Shot, flight: number, speed: number, rad: number, inside: boolean, color: THREE.Color): void {
    const k = s.id & (SLOTS - 1);
    const fresh = this.trackId[k] !== s.id;
    if (fresh) {
      this.trackId[k] = s.id;
      this.trackFlags[k] = flight;
      this.trackInside[k] = 0;
      this.trackCss[k] = s.recipe.look.primary;
      if (this.nTracked < TRACK_CAP) this.tracked[this.nTracked++] = k;
    }
    this.trackSeen[k] = this.frame;
    this.trackPos[k * 3] = this.p.x; this.trackPos[k * 3 + 1] = this.p.y; this.trackPos[k * 3 + 2] = this.p.z;
    const glow = this.white;

    if (flight & FLIGHT_PHASING) {
      // A translucent ghost in a turning wire shell, with three fading echoes behind it.
      const flick = inside ? 0.8 + 0.4 * Math.random() : 1;
      this.q.setFromEuler(this.e.set(s.age * 3 + s.id, s.age * 4, 0));
      this.sc.setScalar(rad * 2.1 * flick);
      this.m.compose(this.p, this.q, this.sc);
      this.put(this.ghostShell, glow.copy(color).lerp(this.c2.setRGB(1, 1, 1), inside ? 0.7 : 0.35));
      this.sc.setScalar(rad * 1.45);
      this.m.compose(this.p, this.q.identity(), this.sc);
      this.put(this.ghost, glow.copy(color).lerp(this.c2.setRGB(0.8, 0.9, 1), 0.4));
      for (let e = 1; e <= 3; e++) {
        this.p2.copy(this.p).addScaledVector(this.dir, -(rad * 1.7 + Math.min(0.6, speed * 0.012)) * e);
        this.sc.setScalar(rad * (1.35 - 0.25 * e));
        this.m.compose(this.p2, this.q, this.sc);
        this.put(this.ghost, glow.copy(color).multiplyScalar(0.75 - 0.2 * e));
      }
      if (inside && !this.trackInside[k]) {
        this.cuePos[0] = this.p.x; this.cuePos[1] = this.p.y; this.cuePos[2] = this.p.z;
        this.onCue?.phaseEnter(this.cuePos, this.trackCss[k]!);
      }
      this.trackInside[k] = inside ? 1 : 0;
    }

    if (flight & FLIGHT_ACCELERATING) {
      // A streak dragged behind, longer and whiter with the speed gained, and a heating glow.
      const u = accelHeat(speed, s.recipe.projectile.speed);
      const st = accelStreak(u, rad);
      const len = Math.min(st.len, speed * s.age);
      this.c2.setRGB(1, 0.95, 0.8);
      if (len > 0.05) {
        this.back.copy(this.dir).negate();
        this.q.setFromUnitVectors(this.fwd, this.back);
        this.sc.set(st.width * 2, st.width * 2, len);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.streak, glow.copy(color).lerp(this.c2, st.hot).multiplyScalar(0.7 + 0.6 * u));
      }
      const g = rad * st.glow * (1 + 0.12 * Math.sin(s.age * 40 + s.id));
      this.sc.setScalar(g);
      this.m.compose(this.p, this.q.identity(), this.sc);
      this.put(this.plasmaGlow, glow.copy(color).lerp(this.c2, st.hot));
      if (u > 0.55) {
        // Past half speed a shock ring rides just behind the nose.
        this.q.setFromUnitVectors(this.up, this.dir);
        this.p2.copy(this.p).addScaledVector(this.dir, -rad * 1.4);
        this.sc.setScalar(rad * (1.1 + 1.2 * u));
        this.m.compose(this.p2, this.q, this.sc);
        this.put(this.band, glow.setRGB(1, 1, 1).multiplyScalar(0.4 + 0.6 * u));
      }
    }

    if (flight & FLIGHT_AIRDROP) {
      const floor = floorBelow(this.solids, this.p.x, this.p.y, this.p.z, 0);
      const above = this.p.y - floor;
      if (fresh) {
        this.cuePos[0] = this.p.x; this.cuePos[1] = floor; this.cuePos[2] = this.p.z;
        this.onCue?.airdropFall(this.cuePos, fallSeconds(above - s.radius, s.vel[1]));
      }
      // The floor marker: a ring closing in and blinking faster as the shot nears, and a dot.
      const mk = airdropMarker(above, rad);
      const on = Math.sin(this.time * Math.PI * 2 * mk.blinkHz + s.id) > -0.2;
      this.p2.set(this.p.x, floor + 0.04, this.p.z);
      this.sc.set(mk.radius, 1, mk.radius);
      this.m.compose(this.p2, this.q.identity(), this.sc);
      this.put(this.marker, glow.copy(color).lerp(this.c2.setRGB(1, 0.3, 0.2), 0.35).multiplyScalar(mk.alpha * (on ? 1 : 0.35)));
      this.sc.set(mk.radius * 0.3, 1, mk.radius * 0.3);
      this.m.compose(this.p2, this.q, this.sc);
      this.put(this.marker, glow.setRGB(1, 1, 1).multiplyScalar(mk.alpha * 0.7));
      // A faint column from the shot up into the sky, and a hot falling streak behind it.
      const beam = 7;
      this.p2.set(this.p.x, this.p.y + beam * 0.5, this.p.z);
      this.sc.set(rad * 0.55, beam, rad * 0.55);
      this.m.compose(this.p2, this.q, this.sc);
      this.put(this.skyBeam, glow.copy(color));
      const len = Math.min(speed * s.age, 3.5);
      if (len > 0.05) {
        this.q.setFromUnitVectors(this.fwd, this.up);
        this.sc.set(rad * 2.4, rad * 2.4, len);
        this.m.compose(this.p, this.q, this.sc);
        this.put(this.streak, glow.copy(color).lerp(this.c2.setRGB(1, 0.9, 0.7), 0.5));
      }
    }
  }

  /** Shots tracked for flight cues that were not drawn this frame are gone: an airdrop near the floor has landed. */
  private untrack(): void {
    for (let i = 0; i < this.nTracked;) {
      const k = this.tracked[i]!;
      if (this.trackSeen[k] === this.frame) { i++; continue; }
      if (this.trackFlags[k]! & FLIGHT_AIRDROP) {
        const x = this.trackPos[k * 3]!, y = this.trackPos[k * 3 + 1]!, z = this.trackPos[k * 3 + 2]!;
        const floor = floorBelow(this.solids, x, y, z, 0);
        if (y - floor < AIRDROP_LAND_M) {
          this.cuePos[0] = x; this.cuePos[1] = Math.max(floor, y - 0.2); this.cuePos[2] = z;
          this.onCue?.airdropLand(this.cuePos, this.trackCss[k]!);
        }
      }
      this.trackId[k] = -1;
      this.tracked[i] = this.tracked[--this.nTracked]!;
    }
  }

  /** Trail particles behind one shot, within the frame's budget. */
  private trail(kind: ShotLook['trail'], s: Shot, color: THREE.Color): void {
    const sp = this.fx.sparks;
    const x = this.p.x, y = this.p.y, z = this.p.z;
    const r = s.radius;
    const j = () => (Math.random() - 0.5) * r;
    switch (kind) {
      case 'smoke':
        this.fx.smoke.spawn(x - this.dir.x * r * 2, y - this.dir.y * r * 2, z - this.dir.z * r * 2, j(), 0.4, j(), this.smokeC,
          0.6 + Math.random() * 0.4, 0.25 + r, -0.3, 1.5, 3);
        this.white.setRGB(1, 0.6 + Math.random() * 0.3, 0.2);
        sp.spawn(x, y, z, -this.dir.x * 4 + j() * 6, -this.dir.y * 4 + j() * 6, -this.dir.z * 4 + j() * 6, this.white, 0.18, 0.09, 0, 3);
        this.budget -= 2;
        break;
      case 'fuse':
        this.white.setRGB(1, 0.8, 0.3);
        sp.spawn(x, y + r * 1.25, z, j() * 8, 2 + Math.random() * 2, j() * 8, this.white, 0.2, 0.05, 9, 1);
        this.budget--;
        break;
      case 'fire':
        if ((this.frame + s.id) % 2) break;
        this.white.setRGB(1, 0.35 + Math.random() * 0.4, 0.05);
        sp.spawn(x + j(), y + j(), z + j(), 0, 1 + Math.random(), 0, this.white, 0.3, 0.12 + r * 0.4, -2, 2, 0.2);
        this.budget--;
        break;
      case 'dust':
        if ((this.frame + s.id) % 2) break;
        this.white.copy(color).lerp(this.c2.setRGB(0.8, 0.8, 0.75), 0.6);
        this.fx.smoke.spawn(x + j() * 2, y - r, z + j() * 2, j() * 6, 1.5, j() * 6, this.white, 0.6, 0.15 + r * 0.4, -0.5, 1, 2);
        this.budget--;
        break;
      case 'frost':
        if ((this.frame + s.id) % 2) break;
        this.white.setRGB(0.7, 0.92, 1);
        sp.spawn(x + j(), y + j(), z + j(), j(), -0.3, j(), this.white, 0.45, 0.07 + r * 0.2, 1.5, 2, 0.5);
        this.budget--;
        break;
      case 'spark':
        if ((this.frame + s.id) % 3) break;
        this.white.copy(color).lerp(this.c2.setRGB(1, 1, 1), 0.5);
        sp.spawn(x, y, z, j() * 14, j() * 14, j() * 14, this.white, 0.12, 0.06, 0, 4);
        this.budget--;
        break;
      default:
        break;
    }
  }

  private finish(mesh: THREE.InstancedMesh, n: number): void {
    mesh.count = n;
    mesh.visible = n > 0;
    if (n === 0) return;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}
