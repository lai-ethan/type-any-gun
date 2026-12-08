// Hit and fire effects, all presentation (wall-clock dt, Math.random):
//   - muzzle flash: a star card and two crossed flame cards at the gun's muzzle,
//     a point light, sparks, a smoke puff and an ejected shell casing;
//   - hit sparks in the hitting shot's colour (hit.color; the gun's colour without
//     one); where a shot ends on a wall, the floor or a block: a bullet hole (fast
//     shots) or a scorch mark, sparks, and a dust puff in the surface's own colour;
//   - a kill: a white flash puff at the enemy, a score pop, a screen-edge kick, a
//     camera punch and a short render-side slow-down (the sim never pauses);
//   - explosions: a white flash, a fireball of low-poly puffs, a shockwave ring
//     and dome, smoke, embers, rubble chunks, a light, a scorch decal and shake;
//     far blasts are drawn bigger (feel.blastScale) so they never shrink to a dot;
//   - other area effects: an expanding ring and dome tinted per kind, frost
//     shards for freeze, flames for burn, forked bolts for shock, rim particles
//     rushing in for pull, confetti for confetti;
//   - a screen-edge tint for effects on the player (heal, shield, slow time, ...)
//     and for getting hurt;
//   - screen shake proportional to kick, scaled down on fast guns so sustained fire
//     stays under ~35% of maximum (feel.ts; read shakePos / shakeYaw / shakePitch);
//   - hit-stop: for HIT_STOP_S after a kill `timeScale` drops (the effects, robots
//     and gun are drawn slowed); the sim keeps running at full speed;
//   - damage numbers that pop, rise and fade, merged per target while hits keep
//     coming (for at most 0.6 s, so a beam's number restarts), redrawn at most once a frame;
//   - each live `zone`: a pulsing ground ring and disc, a glowing column and rising motes (syncZones).
// Particles and chunks are the scene's shared pools (particles.ts); everything
// else here is pooled too. Nothing allocates per frame.

import { HurtCue } from './hurtcue';
import { AreaThingLayer, areaThingStyle } from './hazards';
import { SwingArcs } from './swingarc';
import { recipeModel } from './conceptlook';
import { matterLook, type MatterLook, type MatterView } from './matterlook';
import * as THREE from 'three';
import { elementTint } from './gunmats';
import type { EffectKind, Emitter, Look, Recipe } from '../../recipe/schema';
import type { AABB, SimEvent, Vec3, Zone } from '../../sim/types';
import { MAX_ZONES } from '../../sim/effect-handlers';
import {
  RateMeter, rateScale, blastBudget, blastDrawScale, puffCentreFade, PUFF_CENTRE_RAD, SMOKE_CENTRE_SCALE, BLAST_FLASH_S, canMergeNumber, puffCrowdFade, PUFF_PEAK, decayTrauma, fireTrauma, HIT_STOP_S, hitStopScale, bossSlowScale, BOSS_SLOW_S, NUMBER_LIFE_S, numberOpacity, puffNearFade, zoneOpacity, numberScale, NUMBER_STALE_SHARE, NUMBER_MIN_PX, NUMBER_BIG_MIN_PX, NUMBER_CRIT_MIN_PX, NUMBERS_SHOWN_MAX,
} from './feel';
import { sharedFx, updateSharedFx, type Particles, type SharedFx } from './particles';
import { colorOf } from './scene';
import { impactSurface } from './surface';
import { gunFamily } from './gunfamily';
import { impactFx, type ImpactFx } from './impacts';
import { overLava } from './impactpool';
import { MuzzleFx } from './muzzlefx';
import { GlareGuard, markEffects } from './glare';
import { matterFx, type MatterFx } from './matterfx';
import { findShotModel, type ModelMatter } from './shotmodels';

const RINGS = 24;
const NUMBERS = 24;
const PUFFS = 160;
const DECALS = 96;
const BOLTS = 12;
const BOLT_SEGS = 8;
const XLIGHTS = 2;
const HOLES = 64;
/** A gun whose shots fly at least this fast (m/s) leaves bullet holes, not scorch marks. */
const HOLE_SPEED = 45;
/** Height of zone rings above the floor, clear of floor paint. */
const ZONE_Y = 0.03;
const SHAKE_MAX_M = 0.08;
const SHAKE_MAX_RAD = 0.03;
/** Distance of the screen-tint card and hit marker in front of the camera (beyond the 0.05 near plane). */
const TINT_Z = 0.06;
const DECAL_LIFE_S = 10;
/** Hits and impacts beyond this distance (m) also flash a puff sized to the distance (Fx.farPuff). */
export const FAR_PUFF_M = 10;
/** The far puff's full size per metre away (its angular size). */
export const FAR_PUFF_ANG = 0.02;
/** A shockwave ring's inner edge (its outer is 1): a thin band, never a filled disc. */
const RING_INNER = 0.9;
/** A shockwave ring's peak opacity (additive). */
const RING_PEAK = 0.7;
/**
 * Measured on screen (debug.measure): a fireball, its puffs thrown out and grown, spans
 * about 1.35 R round its centre. R is held to this share of the blast's distance from the
 * eye so the whole cloud stays inside a ~0.35 rad circle (~8% of an 80° view).
 */
const BLAST_R_PER_M = 0.25;
/** Live blasts share this much of the screen (0..1, their estimated discs); a blast past it is drawn smaller. */
const BLAST_SCREEN_BUDGET = 0.1;
/** Seconds a blast's fireball holds its claim on that budget. */
const BLAST_CLAIM_S = 0.55;

/** Tint per effect kind. */
export const EFFECT_TINT: Record<EffectKind, string> = {
  spawn: '#ffd75a', explode: '#ff7a1a', freeze: '#8fe3ff', burn: '#ff4a12', shock: '#c9a7ff', pull: '#7a5cff',
  push: '#5ce1ff', swap: '#ff5ce1', shrink: '#b0ff5c', grow: '#ffb05c', slowTime: '#5c8cff', split: '#ffe75c',
  teleport: '#e15cff', heal: '#5cff8a', shield: '#5cc8ff', zone: '#c8ff3a', charm: '#ff8ad8', damageBoost: '#ff3a3a',
  rateBoost: '#ffea3a', recoilJump: '#ffffff', ricochet: '#d0d0d0', leech: '#b0003a', mark: '#ff2a6a',
  gravityFlip: '#9a7aff', confetti: '#ffffff',
  speedBoost: '#5cffd8', jumpBoost: '#9affc8', lowGravitySelf: '#b8a7ff', glide: '#d8f0ff', jetpack: '#ff9a3a',
  dashReset: '#5cd8ff', dashBoost: '#5cb0ff', ammoRefill: '#ffd25c', reloadBoost: '#ffe48a', maxPipUp: '#ff5c8a',
  extraLife: '#ffd700', invisibility: '#a0a0c8', growSelf: '#ffb05c', shrinkSelf: '#b0ff5c', invulnerable: '#fff6a0',
  magnet: '#7a5cff', scoreMult: '#ffd700', thorns: '#7aff3a', armor: '#a8b8c8', rampDamage: '#ff5c3a',
  rocketJump: '#ff7a1a', grapple: '#c8c8c8', blink: '#e15cff', dropPickup: '#5cff8a', luck: '#3aff7a',
  slowEnemies: '#5c8cff', stunDance: '#ff5ce1', polymorph: '#ffe75c', fear: '#6a3aff', corpseExplode: '#ff4a12',
  chainOnDeath: '#c9ff3a', gravityWorld: '#9a7aff', freezeTime: '#c8f0ff', reveal: '#ff2a6a', enlarge: '#ffb05c',
  launchEnemy: '#9a7aff', yank: '#7a5cff', bounty: '#ffd700', summonDrone: '#7df9ff', summonPet: '#ffb86c',
  summonTurret: '#c8c8c8', summonOrbs: '#c9a7ff', summonDecoy: '#ff8ad8',
  knockDown: '#ffe0a0', glue: '#f0d070', repelAura: '#a0c040', shatter: '#e0f4ff', puddle: '#6aa0ff', gasCloud: '#b8d860',
  poison: '#5cff3a', blind: '#fffbe0', critter: '#ffb86c', eat: '#ff5c8a', slam: '#d0a070',
};
/** Effects felt by the player: they also tint the screen edge. */
const SCREEN_TINT: Partial<Record<EffectKind, number>> = {
  heal: 0.35, shield: 0.3, slowTime: 0.45, damageBoost: 0.3, rateBoost: 0.3, teleport: 0.12, swap: 0.4,
  gravityFlip: 0.4, recoilJump: 0.2, leech: 0.25,
  speedBoost: 0.25, jumpBoost: 0.2, lowGravitySelf: 0.25, jetpack: 0.2, dashReset: 0.2, ammoRefill: 0.2, maxPipUp: 0.4,
  extraLife: 0.4, invisibility: 0.35, invulnerable: 0.35, armor: 0.25, rocketJump: 0.2, blink: 0.12, freezeTime: 0.5,
  gravityWorld: 0.3, reveal: 0.25, thorns: 0.2, scoreMult: 0.2,
};
/** A player's own effect tints the screen's edge at most this strongly, and the same kind at most every SELF_TINT_GAP_S. */
export const SELF_TINT_MAX = 0.14;
export const SELF_TINT_GAP_S = 2.5;
export function selfTint(peak: number): number {
  return Math.max(0, Math.min(SELF_TINT_MAX, peak));
}
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4d96ff', '#c77dff', '#ffffff'];
/** A silenced gun's (look.silent) muzzle flash, as a share of a normal one. */
export const SILENT_FLASH = 0.35;
/** Paper squares in one confetti pop. */
export const CONFETTI_PIECES = 70;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** A canvas texture made once. */
function canvasTexture(draw: (c: CanvasRenderingContext2D, size: number) => void, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** An expanding (or, for pull, contracting) flat ring plus a dome. */
interface Ring { group: THREE.Group; ring: THREE.Mesh; shell: THREE.Mesh; mat: THREE.MeshBasicMaterial; shellMat: THREE.MeshBasicMaterial;
  t: number; dur: number; radius: number; inward: boolean; shellPeak: number }

/** `t`: seconds since the last hit merged in; `age`: since it appeared; `dirty`: redraw the canvas in update. */
interface DamageNumber { sprite: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.SpriteMaterial;
  t: number; age: number; target: number; total: number; big: boolean; dirty: boolean;
  /** Some hit merged into it was a crit (weak point): drawn bigger, in hot gold. */
  crit: boolean;
  /** A score pop's text (drawn gold, bigger); null for a damage number. */
  label: string | null }

/** A pooled zone look. */
interface ZoneLook { group: THREE.Group; ringMat: THREE.MeshBasicMaterial; discMat: THREE.MeshBasicMaterial; colMat: THREE.MeshBasicMaterial; column: THREE.Mesh }

/** A forked lightning bolt (line segments), flickering for a moment. */
interface Bolt { line: THREE.LineSegments; pos: Float32Array; attr: THREE.BufferAttribute; mat: THREE.LineBasicMaterial;
  t: number; from: THREE.Vector3; to: THREE.Vector3 }

export class Fx {
  /** Camera shake for this frame: add to the eye position and the view angles before rendering. */
  readonly shakePos = new THREE.Vector3();
  shakeYaw = 0;
  shakePitch = 0;

  private readonly shared: SharedFx;
  private readonly sparks: Particles;
  private readonly smoke: Particles;
  private readonly rings: Ring[] = [];
  private nextRing = 0;
  private readonly numbers: DamageNumber[] = [];
  private readonly hurtCue: HurtCue;
  private nextNumber = 0;
  private readonly zones: ZoneLook[] = [];
  /** Zones that say what they are (a black hole, lava): drawn as that thing (hazards.ts), not the generic ring. */
  private readonly areaThings: AreaThingLayer;
  private zoneTime = 0;
  private zoneEmit = 0;

  // Fireball puffs: additive low-poly balls, colour fades white → yellow → orange → red → nothing.
  private readonly puffs: THREE.InstancedMesh;
  private readonly puffPos = new Float32Array(PUFFS * 3);
  private readonly puffVel = new Float32Array(PUFFS * 3);
  private readonly puffSize = new Float32Array(PUFFS * 2);
  private readonly puffLife = new Float32Array(PUFFS * 2);
  private readonly puffHue = new Float32Array(PUFFS);
  private nextPuff = 0;
  private livePuffs = 0;

  // Scorch marks and bullet holes on walls and the floor.
  private readonly decals: THREE.InstancedMesh;
  private readonly decalLife = new Float32Array(DECALS);
  private readonly decalSize = new Float32Array(DECALS);
  private readonly decalMat4: THREE.Matrix4[] = [];
  private nextDecal = 0;
  private liveDecals = 0;

  private readonly bolts: Bolt[] = [];
  private nextBolt = 0;
  /** How many shock bursts and blasts a second are being drawn: past a few each is drawn smaller and shorter (feel.rateScale). */
  private readonly shockRate = new RateMeter();
  private readonly blastRate = new RateMeter();

  private readonly xlights: { light: THREE.PointLight; t: number; peak: number }[] = [];
  private nextXLight = 0;

  // Muzzle flash, parented to the gun's muzzle by setGun.
  private readonly flash: THREE.Group;
  private readonly flashStar: THREE.Mesh;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly flameMat: THREE.MeshBasicMaterial;
  private readonly light = new THREE.PointLight(0xffffff, 0, 9, 2);
  private flashT = 0;
  private flashSize = 0.1;
  private muzzle: THREE.Object3D | null = null;
  private look: Look | null = null;
  private emitter: Emitter | null = null;

  // Screen-edge tint, a card just in front of the camera.
  private readonly tint: THREE.Mesh;
  private readonly tintMat: THREE.MeshBasicMaterial;
  private tintT = 0;
  /** Real seconds since this layer started (update), and when each self effect last tinted the edge. */
  private clock = 0;
  private readonly tintAt = new Map<EffectKind, number>();
  private tintDur = 1;
  private tintPeak = 0;

  // Bullet holes: small dark holes with a pale chipped rim.
  private readonly holes: THREE.InstancedMesh;
  private readonly holeLife = new Float32Array(HOLES);
  private readonly holeMat4: THREE.Matrix4[] = [];
  private nextHole = 0;
  private liveHoles = 0;
  private shotSpeed = 60;

  /** Impacts by what was hit (impacts.ts) and the muzzle by gun family (muzzlefx.ts). */
  readonly impacts: ImpactFx;
  /** Trails, landings and zone puddles / clouds by what the payload is made of (matterfx.ts). */
  readonly matter: MatterFx;
  /** The sim's matter parts and the matter events (matterlook.ts). */
  readonly matterLook: MatterLook;
  private payloadMatter: ModelMatter | null = null;
  private readonly muzzleFx: MuzzleFx;

  private trauma = 0;
  private stopLeft = 0;
  /** The boss's id, from its own events (bossPhase, bossTell, bossSummon, bossAttack), and its slow-motion beat. */
  private bossId = -1;
  private bossSlowLeft = 0;
  /** Called once when the boss dies (main shows the BOSS DEFEATED banner). */
  onBossDown: (() => void) | null = null;
  /** Camera punch on a kill (rad of pitch), easing back. */
  private punch = 0;

  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly c2 = new THREE.Color();
  private readonly zeroM = new THREE.Matrix4().makeScale(0, 0, 0);
  private readonly up = new THREE.Vector3(0, 0, 1);
  private readonly eyeP = new THREE.Vector3();
  private readonly eyeF = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.Camera) {
    this.shared = sharedFx(scene);
    this.sparks = this.shared.sparks;
    this.smoke = this.shared.smoke;
    this.impacts = impactFx(scene);
    this.matter = matterFx(scene);
    this.matterLook = matterLook(scene);
    this.muzzleFx = new MuzzleFx(this.shared, camera, this.light);
    this.hurtCue = new HurtCue(camera);
    this.swings = new SwingArcs(scene);

    const ringGeo = new THREE.RingGeometry(RING_INNER, 1, 48).rotateX(-Math.PI / 2);
    // A thin band: under a fifth of its bounding disc (glare.ts reads geometry.userData.fill).
    ringGeo.userData.fill = 1 - RING_INNER * RING_INNER;
    const shellGeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const shellMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const ring = new THREE.Mesh(ringGeo, mat);
      const shell = new THREE.Mesh(shellGeo, shellMat);
      const group = new THREE.Group();
      group.add(ring, shell);
      group.visible = false;
      scene.add(group);
      this.rings.push({ group, ring, shell, mat, shellMat, t: 0, dur: 1, radius: 1, inward: false, shellPeak: 0.2 });
    }

    for (let i = 0; i < NUMBERS; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 128; canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      // Text on a clear card: its glyphs fill about a third of it.
      sprite.userData.glareFill = 0.35;
      sprite.renderOrder = 20;
      sprite.visible = false;
      scene.add(sprite);
      this.numbers.push({ sprite, ctx: canvas.getContext('2d')!, tex, mat, t: NUMBER_LIFE_S, age: 0, target: -1, total: 0, big: false, dirty: false, label: null, crit: false });
    }

    // Zones: one per possible zone (the sim keeps at most MAX_ZONES), shown by syncZones.
    const zoneRingGeo = new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2);
    zoneRingGeo.userData.fill = 1 - 0.92 * 0.92;
    const zoneDiscGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    const columnGeo = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).translate(0, 0.5, 0);
    const columnTex = canvasTexture((c, s) => {
      const g = c.createLinearGradient(0, 0, 0, s);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,255,255,1)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
      c.globalCompositeOperation = 'destination-out';
      for (let x = 0; x < s; x += 16) c.fillRect(x, 0, 6, s);
    }, 64);
    const zoneCol = colorOf(EFFECT_TINT.zone);
    for (let i = 0; i < MAX_ZONES; i++) {
      const ringMat = new THREE.MeshBasicMaterial({ color: zoneCol, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const discMat = new THREE.MeshBasicMaterial({ color: zoneCol, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const colMat = new THREE.MeshBasicMaterial({ color: zoneCol, map: columnTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const group = new THREE.Group();
      const column = new THREE.Mesh(columnGeo, colMat);
      group.add(new THREE.Mesh(zoneRingGeo, ringMat), new THREE.Mesh(zoneDiscGeo, discMat), column);
      group.visible = false;
      scene.add(group);
      this.zones.push({ group, ringMat, discMat, colMat, column });
    }
    this.areaThings = new AreaThingLayer(scene, MAX_ZONES);

    // Fireball puffs.
    this.puffs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), PUFFS);
    this.puffs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.puffs.setColorAt(0, this.c.setRGB(1, 1, 1));
    this.puffs.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < PUFFS; i++) this.puffs.setMatrixAt(i, this.zeroM);
    this.puffs.frustumCulled = false;
    this.puffs.renderOrder = 4;
    scene.add(this.puffs);

    // Decals: a dark scorch texture, pushed slightly off the surface.
    const scorch = canvasTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(10,8,8,0.95)');
      g.addColorStop(0.45, 'rgba(20,16,14,0.7)');
      g.addColorStop(1, 'rgba(20,16,14,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
      // Chunky splatter pixels.
      c.fillStyle = 'rgba(10,8,8,0.8)';
      for (let i = 0; i < 40; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * s * 0.45;
        c.fillRect(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r, 4, 4);
      }
    }, 64);
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: scorch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
      DECALS);
    this.decals.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < DECALS; i++) { this.decals.setMatrixAt(i, this.zeroM); this.decalMat4.push(new THREE.Matrix4()); }
    this.decals.frustumCulled = false;
    this.decals.renderOrder = 1;
    // A mark on a surface is not glare (glare.ts): measured as a sphere it would claim the whole screen and take the blast's cut.
    this.decals.userData.noGlare = true;
    this.decals.userData.measure = 'world'; // debug.measure: a mark on a surface, not an effect in the air
    scene.add(this.decals);

    const hole = canvasTexture((c, s) => {
      // A pale chipped ring, a dark core, a few cracks.
      const m = s / 2;
      const g = c.createRadialGradient(m, m, 0, m, m, m);
      g.addColorStop(0, 'rgba(6,6,8,1)');
      g.addColorStop(0.32, 'rgba(12,12,14,1)');
      g.addColorStop(0.42, 'rgba(235,228,215,0.9)');
      g.addColorStop(0.6, 'rgba(120,115,108,0.55)');
      g.addColorStop(1, 'rgba(60,58,55,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
      c.strokeStyle = 'rgba(20,20,22,0.7)';
      c.lineWidth = 1.5;
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.4;
        c.beginPath();
        c.moveTo(m + Math.cos(a) * s * 0.18, m + Math.sin(a) * s * 0.18);
        c.lineTo(m + Math.cos(a + 0.2) * s * 0.42, m + Math.sin(a + 0.2) * s * 0.42);
        c.stroke();
      }
    }, 32);
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
      HOLES);
    this.holes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < HOLES; i++) { this.holes.setMatrixAt(i, this.zeroM); this.holeMat4.push(new THREE.Matrix4()); }
    this.holes.frustumCulled = false;
    this.holes.userData.noGlare = true;
    this.holes.userData.measure = 'world';
    this.holes.renderOrder = 1;
    scene.add(this.holes);

    for (let i = 0; i < BOLTS; i++) {
      const pos = new Float32Array(BOLT_SEGS * 2 * 3 * 2); // a main bolt and a fork
      const geo = new THREE.BufferGeometry();
      const attr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', attr);
      const mat = new THREE.LineBasicMaterial({ color: 0xe8d8ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const line = new THREE.LineSegments(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.bolts.push({ line, pos, attr, mat, t: 0, from: new THREE.Vector3(), to: new THREE.Vector3() });
    }

    for (let i = 0; i < XLIGHTS; i++) {
      const light = new THREE.PointLight(0xffa040, 0, 18, 1.6);
      scene.add(light);
      this.xlights.push({ light, t: 1, peak: 0 });
    }

    const star = canvasTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.3, 'rgba(255,255,255,0.85)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath();
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const r = (k % 4 === 0 ? 0.5 : k % 2 === 0 ? 0.26 : 0.14) * s;
        c.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
    });
    const flame = canvasTexture((c, s) => {
      // A flame tongue along the card's x: wide and hot at the left (muzzle), a point at the right.
      const g = c.createLinearGradient(0, 0, s, 0);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.7)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, s * 0.3);
      c.quadraticCurveTo(s * 0.6, s * 0.2, s, s / 2);
      c.quadraticCurveTo(s * 0.6, s * 0.8, 0, s * 0.7);
      c.closePath();
      c.fill();
    });
    this.flashMat = new THREE.MeshBasicMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flameMat = new THREE.MeshBasicMaterial({ map: flame, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    this.flashStar = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.flashMat);
    this.flashStar.renderOrder = 5;
    this.flash.add(this.flashStar);
    // Two crossed cards along -z, the gun's forward.
    const tongue = new THREE.PlaneGeometry(1, 0.5).translate(0.5, 0, 0).rotateY(Math.PI / 2);
    const f1 = new THREE.Mesh(tongue, this.flameMat);
    const f2 = new THREE.Mesh(tongue, this.flameMat);
    f2.rotation.z = Math.PI / 2;
    f1.scale.set(1, 1, 1.4); f2.scale.set(1, 1, 1.4);
    f1.renderOrder = f2.renderOrder = 5;
    this.flash.add(f1, f2);
    this.flash.visible = false;
    this.flash.userData.measure = 'fx'; // debug.measure: an effect, not the gun

    const vignette = canvasTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s * 0.72);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,255,255,1)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    });
    this.tintMat = new THREE.MeshBasicMaterial({ map: vignette, transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    this.tint = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.tintMat);
    this.tint.position.set(0, 0, -TINT_Z);
    this.tint.renderOrder = 1000;
    this.tint.visible = false;
    camera.add(this.tint);

    // The tint card follows the window (GameScene updates the camera first).
    if (camera instanceof THREE.PerspectiveCamera) {
      const onResize = () => {
        const h = 2 * TINT_Z * Math.tan((camera.fov * Math.PI) / 360);
        this.tint.scale.set(h * camera.aspect, h, 1);
      };
      onResize();
      window.addEventListener('resize', onResize);
    }
    // Glare (glare.ts): every effect fades near the eye and is measured each frame; the flash is measured too.
    markEffects(scene, camera);
    this.muzzleFx.markEffects();
  }

  /** Holds the screen to the glare limits (glare.ts): call once a frame after every effect has updated. */
  readonly glare = new GlareGuard();
  guardGlare(dt: number): void {
    if (this.camera instanceof THREE.PerspectiveCamera) this.glare.apply(this.scene, this.camera, dt);
  }

  /** The gun now in hand: colours for sparks, its kick, and the muzzle to flash at. */
  setGun(look: Look, emitter: Emitter, muzzle: THREE.Object3D, shotSpeed = 60, recipe?: Pick<Recipe, 'rules'> & Partial<Pick<Recipe, 'projectile'>>): void {
    // The matter of what is shown flying (the typed thing first: a nuke is metal, whatever its goo descriptor), for puddles and clouds.
    const thing = recipe?.projectile?.thing ? findShotModel(recipe.projectile.thing) : undefined;
    this.payloadMatter = recipe?.projectile ? (thing ?? recipeModel({ projectile: recipe.projectile, look }))?.matter ?? null : null;
    this.look = look;
    this.emitter = emitter;
    this.shotSpeed = shotSpeed;
    if (muzzle !== this.muzzle) {
      muzzle.add(this.flash, this.light);
      this.muzzle = muzzle;
    }
    // The flash is the newest effect's colour (a freeze pick flashes ice blue, a burn orange), else the look's.
    const el = elementTint(recipe);
    const tint = el !== null ? new THREE.Color(el) : colorOf(look.secondary);
    this.flashMat.color.copy(tint).lerp(colorOf('#ffffff'), el !== null ? 0.2 : 0.45);
    this.flameMat.color.copy(tint).lerp(colorOf('#ffe0a0'), el !== null ? 0.15 : 0.4);
    this.light.color.copy(tint).lerp(colorOf('#ffd8a0'), el !== null ? 0.15 : 0.4);
    // Beams barely flash; big kickers flash big.
    this.flashSize = emitter.kind === 'beam' ? 0.07 : 0.1 + 0.26 * emitter.kick + 0.012 * Math.min(8, emitter.count);
    this.muzzleFx.setGun(muzzle, gunFamily(look, emitter, recipe), tint, emitter.kick, emitter.count, emitter.rate,
      look.silent === 1 ? SILENT_FLASH : 1);
    // A silenced gun (look.silent) barely flashes: a wisp at the muzzle, little light.
    if (look.silent === 1) this.flashSize *= SILENT_FLASH;
  }

  /**
   * The boss is down: a slow-motion beat (bossSlowScale), a loot burst of gold and the
   * look's colours thrown up and raining down round the body, a tall ring, and the banner
   * (onBossDown). Presentation only.
   */
  /** A hit on the player from `angle` (0 ahead, π/2 right): the arc near the crosshair (hurtcue.ts). */
  hurtFrom(angle: number): void { this.hurtCue.show(angle); }

  bossDown(pos: Vec3): void {
    this.bossSlowLeft = BOSS_SLOW_S;
    this.trauma = Math.min(1, this.trauma + 0.45);
    this.burst(pos, this.c2.set('#ffd23f'), 48, 4, 10, 1.4, 0.12, 9, false);
    this.burst(pos, this.c2.set('#fff4c0'), 24, 2, 7, 1.2, 0.1, 7, false);
    this.burst(pos, colorOf(this.look?.secondary ?? '#ff8a3a'), 30, 3, 9, 1.3, 0.11, 9, false);
    this.ring(pos, 5, 0.6, '#ffd23f', false, 0.2);
    this.onBossDown?.();
  }

  /** Render time scale: below 1 during a kill's hit-stop (effects, robots and the gun play slowed). The sim is never slowed. */
  get timeScale(): number {
    return Math.min(hitStopScale(this.stopLeft), bossSlowScale(this.bossSlowLeft));
  }

  /** Live particle count (sparks + smoke), for checks. */
  get particleCount(): number {
    return this.sparks.count + this.smoke.count;
  }

  /** Melee swing arcs (swingarc.ts). */
  private readonly swings: SwingArcs;

  onEvent(e: SimEvent): void {
    const primary = colorOf(this.look?.primary ?? '#ffffff');
    const secondary = colorOf(this.look?.secondary ?? '#ffffff');
    switch (e.t) {
      case 'fire': {
        // The muzzle flash, light, casing and barrel smoke by gun family (muzzlefx.ts).
        this.muzzleFx.fire(e.kick);
        this.trauma = fireTrauma(this.trauma, e.kick, this.emitter?.rate ?? 1);
        break;
      }
      case 'hit': {
        const n = 6 + Math.min(22, Math.round(e.damage / 3));
        // The hitting shot's own colour (a child shot sparks in the child's); effect damage has none.
        this.burst(e.pos, e.color ? colorOf(e.color) : primary, n, 3, 9, 0.3, 0.07, 9, true);
        this.burst(e.pos, this.c2.setRGB(1, 1, 1), 3, 1, 3, 0.12, 0.14, 0, true);
        if (e.crit) {
          // A weak-point hit: a hot gold spray and a small flash ring on top.
          this.burst(e.pos, this.c2.setRGB(1, 0.82, 0.2), 14, 4, 12, 0.35, 0.08, 6, true);
          this.ring(e.pos, 0.7, 0.16, '#ffd23f', false, 0);
        }
        this.damageNumber(e.target, e.pos, e.damage, e.crit === true);
        this.farPuff(e.pos);
        break;
      }
      case 'bossPhase': case 'bossTell': case 'bossSummon': case 'bossAttack':
        this.bossId = e.target;
        break;
      case 'kill':
        if (e.target === this.bossId) { this.bossId = -1; this.bossDown(e.pos); }
        this.stopLeft = HIT_STOP_S;
        this.trauma = Math.min(1, this.trauma + 0.3);
        this.punch = Math.min(0.03, this.punch + 0.018);
        // A snap: a white flash puff, a hard burst, a quick ring, and a warm kick at the screen edge.
        this.puff(e.pos[0], e.pos[1], e.pos[2], 0, 0, 0, 0.25, 0.9, 0.09, 0);
        this.burst(e.pos, primary, 30, 4, 11, 0.6, 0.09, 10, false);
        this.burst(e.pos, this.c2.setRGB(1, 1, 1), 14, 2, 7, 0.35, 0.13, 3, false);
        this.ring(e.pos, 1.8, 0.3, '#ffffff', false, 0.15);
        // No screen tint for a kill: the crosshair's kill marker says it (hud.ts), the view stays clear.
        if (e.crit) { this.punch = Math.min(0.035, this.punch + 0.008); this.ring(e.pos, 2.6, 0.35, '#ffd23f', false, 0.1); }
        break;
      case 'bounce':
        // A ricochet: a spray of hot white-yellow sparks off the surface, and a small flash.
        this.burst(e.pos, secondary, 6, 2, 6, 0.25, 0.05, 9, false);
        this.burst(e.pos, this.c2.setRGB(1, 0.95, 0.7), 10, 3, 9, 0.18, 0.035, 12, false);
        this.impact(e.pos, 0.22, this.c.setRGB(1, 1, 0.85));
        break;
      case 'swing': {
        // The arc the swing cut, at its reach; a heavy weapon (a hammer) also slams a dust ring into the floor ahead.
        const heavy = this.look?.body === 'hammer' && (this.emitter?.kick ?? 0) >= 0.7;
        this.swings.show(e.pos, e.dir, e.reach, e.arcDeg, this.look?.secondary ?? '#ffffff', heavy);
        if (heavy) {
          const h = Math.hypot(e.dir[0], e.dir[2]) || 1;
          const d = Math.min(e.reach, 2.4);
          this.ring([e.pos[0] + (e.dir[0] / h) * d, 0.05, e.pos[2] + (e.dir[2] / h) * d], 2.5, 0.35, '#d8c8a8', false, 0);
          this.burst([e.pos[0] + (e.dir[0] / h) * d, 0.1, e.pos[2] + (e.dir[2] / h) * d], this.c2.setRGB(0.75, 0.68, 0.55), 14, 1, 4, 0.45, 0.08, 3, false);
          this.trauma = Math.min(1, this.trauma + 0.25);
        }
        if (e.hits > 0) this.trauma = Math.min(1, this.trauma + 0.08 * Math.min(3, e.hits));
        break;
      }
      case 'guard': {
        // A shot or bite stopped by the held shield: sparks off it where it landed, a ring when it breaks.
        const c = this.c2.setRGB(0.6, 0.9, 1);
        this.burst(e.pos, c, e.broke ? 24 : 10, 2, e.broke ? 8 : 5, 0.3, 0.06, 4, true);
        if (e.reflected) this.burst(e.pos, this.c.setRGB(1, 0.85, 0.4), 8, 3, 8, 0.25, 0.05, 0, true);
        if (e.broke) { this.ring(e.pos, 1.2, 0.3, '#9fe4ff', false, 0); this.trauma = Math.min(1, this.trauma + 0.3); }
        break;
      }
      case 'expire':
        this.burst(e.pos, primary, 6, 0.3, 1.2, 0.4, 0.08, -0.5, false);
        this.farPuff(e.pos);
        if (this.emitter?.kind === 'beam') this.impacts.beamEnd(e.pos, primary);
        else if (this.shotSpeed >= HOLE_SPEED && this.emitter?.kind !== 'thrown') { this.hole(e.pos, primary); this.impacts.surface(e.pos, 'bullet', primary, false); }
        else this.impacts.surface(e.pos, (this.emitter?.kick ?? 0) > 0.6 ? 'heavy' : 'energy', primary);
        break;
      case 'effect':
        this.effect(e.kind, e.pos, e.radius);
        break;
      case 'matter':
        this.matterLook.onEvent(e);
        break;
      case 'trap': {
        // A laid trap (sim/traps.ts; drawn by Shots' TrapLayer): a puff of floor dust when set down, a bright
        // ring the width of its reach and a snap of sparks and grit when it springs.
        const tint = this.c.copy(colorOf(this.look?.primary ?? '#ffcc55'));
        if (e.state === 'laid') this.burst(e.pos, this.c2.setRGB(0.7, 0.66, 0.58), 8, 0.6, 1.6, 0.4, 0.06, 4, false);
        else if (e.state === 'sprung') {
          this.ring(e.pos, Math.max(0.6, e.radius), 0.35, '#' + tint.getHexString(), false, 0.15);
          this.burst(e.pos, tint, 22, 2, 6, 0.45, 0.08, 6, false);
          this.trauma = Math.min(1, this.trauma + 0.12);
        }
        break;
      }
      case 'playerHurt':
        this.trauma = Math.min(1, this.trauma + 0.5);
        this.screenTint('#ff2020', 0.55, 0.45);
        break;
      case 'enemyFire':
        // A hot puff where an enemy fires.
        this.c.setRGB(1, 0.25, 0.45);
        for (let i = 0; i < 6 + e.count; i++) {
          this.sparks.spawn(e.pos[0], e.pos[1], e.pos[2], rand(-3, 3), rand(-1, 3), rand(-3, 3), this.c, 0.25, 0.1, 2, 3);
        }
        break;
      default:
        break;
    }
  }

  /** Advances every effect by real `realDt` (slowed by timeScale during hit-stop). */
  update(realDt: number): void {
    if (!(realDt > 0)) realDt = 0;
    this.clock += realDt;
    const dt = realDt * this.timeScale;
    this.stopLeft = Math.max(0, this.stopLeft - realDt);
    this.bossSlowLeft = Math.max(0, this.bossSlowLeft - realDt);
    this.camera.getWorldPosition(this.shared.chunks.eye);
    updateSharedFx(this.shared, dt);
    this.impacts.update(dt);
    this.matter.update(dt, this.shared.chunks.eye);
    for (let i = this.blastClaims.length - 1; i >= 0; i--) if ((this.blastClaims[i]!.t -= dt) <= 0) this.blastClaims.splice(i, 1);
    this.muzzleFx.update(dt);
    this.swings.update(dt);
    this.hurtCue.update(realDt);
    this.updateHoles(dt);
    this.updatePuffs(dt);
    this.updateDecals(dt);
    this.updateBolts(dt);
    this.shockRate.decay(dt);
    this.blastRate.decay(dt);

    for (const x of this.xlights) {
      if (x.t >= 1) continue;
      x.t += dt / 0.4;
      x.light.intensity = x.t >= 1 ? 0 : x.peak * (1 - x.t) * (1 - x.t);
    }

    // Muzzle flash: a quick star with a random roll, crossed flame cards, and the light.
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      this.flash.visible = on;
      const f = on ? this.flashT / 0.06 : 0;
      this.light.intensity = on ? 4 + 40 * this.flashSize * f : 0;
      if (on) {
        const size = this.flashSize * (0.75 + 0.5 * Math.random()) * (0.5 + f);
        this.flash.scale.setScalar(size);
        this.flashStar.rotation.z = Math.random() * Math.PI;
        this.flash.rotation.z = Math.random() * Math.PI;
        this.flashMat.opacity = f;
        this.flameMat.opacity = f;
      }
    }

    let eyeKnown = false;
    for (const r of this.rings) {
      if (!r.group.visible) continue;
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { r.group.visible = false; continue; }
      const ease = 1 - (1 - u) * (1 - u) * (1 - u);
      const s = Math.max(0.01, r.radius * (r.inward ? 1 - ease * 0.95 : ease));
      r.ring.scale.setScalar(s);
      r.shell.scale.setScalar(s * 0.98);
      // A ring sweeping under the eye would smear across the bottom of the view: it fades as its band nears the player.
      if (!eyeKnown) { this.camera.getWorldPosition(this.eyeP); eyeKnown = true; }
      const gap = Math.abs(Math.hypot(this.eyeP.x - r.group.position.x, this.eyeP.z - r.group.position.z) - s);
      const near = Math.max(0.1, Math.min(1, (gap - 0.4) / 2));
      r.mat.opacity = (1 - u) * RING_PEAK * near;
    }

    for (const d of this.numbers) {
      if (!d.sprite.visible) continue;
      if (d.dirty) this.drawNumber(d);
      d.t += dt;
      d.age += dt;
      if (d.t >= NUMBER_LIFE_S) { d.sprite.visible = false; d.target = -1; continue; }
      d.sprite.position.y += dt * 1.3 * (1 - d.t / NUMBER_LIFE_S);
      if (d.label !== null) d.sprite.position.y += dt * 0.9 * (1 - d.t / NUMBER_LIFE_S);
      const pop = d.t < 0.06 ? 1 + 8 * d.t : 1.48 - Math.min(0.48, (d.t - 0.06) * 3);
      // A score pop keeps a readable size on screen however far away the kill was; so does a damage number
      // (numberScale: its digits never under NUMBER_MIN_PX, a crit's under NUMBER_CRIT_MIN_PX).
      if (!eyeKnown) { this.camera.getWorldPosition(this.eyeP); eyeKnown = true; }
      const dist = this.eyeP.distanceTo(d.sprite.position);
      const fov = (this.camera as THREE.PerspectiveCamera).fov ?? 80;
      const viewH = typeof window !== 'undefined' ? window.innerHeight : 720;
      const s = (d.label !== null ? Math.max(1.05, dist * 0.09)
        : numberScale(d.crit ? (d.big ? 1.15 : 0.95) : d.big ? 0.8 : 0.55, dist, fov, viewH, d.crit ? NUMBER_CRIT_MIN_PX : d.big ? NUMBER_BIG_MIN_PX : NUMBER_MIN_PX)) * pop;
      d.sprite.scale.set(s, s / 2, 1);
      d.mat.opacity = numberOpacity(d.t);
    }

    if (this.tintT > 0) {
      this.tintT -= realDt;
      const f = Math.max(0, this.tintT / this.tintDur);
      this.tintMat.opacity = this.tintPeak * f;
      this.tint.visible = f > 0;
    }

    // Shake: trauma squared, so small kicks stay subtle; decays linearly (in real time).
    this.trauma = decayTrauma(this.trauma, realDt);
    this.punch = Math.max(0, this.punch - realDt * 0.25);
    const s = this.trauma * this.trauma;
    if (s > 0) {
      this.shakePos.set(rand(-1, 1), rand(-1, 1), 0).multiplyScalar(s * SHAKE_MAX_M);
      this.shakeYaw = rand(-1, 1) * s * SHAKE_MAX_RAD;
      this.shakePitch = rand(-1, 1) * s * SHAKE_MAX_RAD + this.punch;
    } else {
      this.shakePos.set(0, 0, 0);
      this.shakeYaw = 0;
      this.shakePitch = this.punch;
    }
  }

  /**
   * Each live zone, every frame for its whole duration: a pulsing ground ring and
   * disc, a faint glowing column and rising motes; fades over its last 0.5 s.
   */
  /** The sim's matter parts (puddles, clouds, stink rings, creatures, glue), every frame (matterlook.ts). */
  syncMatter(sim: MatterView, dt: number): void {
    this.matterLook.sync(sim, dt);
  }

  syncZones(zones: readonly Zone[], dt: number): void {
    this.matter.syncZones(zones, this.payloadMatter);
    this.areaThings.sync(zones, Math.max(0, dt));
    if (dt > 0) { this.zoneTime += dt; this.zoneEmit += dt; }
    const n = Math.min(zones.length, MAX_ZONES);
    const pulse = 0.85 + 0.15 * Math.sin(this.zoneTime * 6);
    const emit = this.zoneEmit >= 0.05;
    if (emit) this.zoneEmit = 0;
    for (let i = 0; i < MAX_ZONES; i++) {
      const zl = this.zones[i]!;
      const z = i < n ? zones[i]! : null;
      // A zone that is a thing of its own (a black hole, lava) is drawn as that thing instead.
      const f = z && !areaThingStyle(z.thing) ? zoneOpacity(z.secondsLeft) : 0;
      zl.group.visible = f > 0;
      if (!z || f <= 0) continue;
      const r = Math.max(0.3, z.radius);
      zl.group.position.set(z.pos[0], ZONE_Y, z.pos[2]);
      zl.group.scale.set(r, 1, r);
      zl.column.scale.set(1, 1.2 + 0.3 * pulse, 1);
      zl.column.rotation.y = this.zoneTime * 0.8;
      zl.ringMat.opacity = 0.9 * f * pulse;
      zl.discMat.opacity = 0.16 * f;
      zl.colMat.opacity = 0.22 * f * pulse;
      if (emit) {
        this.c.copy(colorOf(EFFECT_TINT.zone));
        for (let k = 0; k < 2; k++) {
          const a = rand(0, Math.PI * 2), d = Math.sqrt(Math.random()) * r;
          this.sparks.spawn(z.pos[0] + Math.cos(a) * d, ZONE_Y + 0.05, z.pos[2] + Math.sin(a) * d, 0, rand(1, 2.5), 0, this.c, 0.7, 0.08, -0.5, 0.5, 0.3);
        }
      }
    }
  }

  private effect(kind: EffectKind, pos: Vec3, radius: number): void {
    const tint = EFFECT_TINT[kind] ?? '#ffffff';
    const col = this.c.copy(colorOf(tint));
    if (kind === 'explode') {
      this.explosion(pos, Math.max(0.6, radius));
    } else if (kind === 'confetti') {
      // A party popper, not a glint: flat paper squares big enough to read across a room,
      // thrown up and out over the effect's radius and fluttering down, a few glitter sparks
      // and a bright pop ring.
      const reach = Math.max(2.5, radius);
      for (let i = 0; i < CONFETTI_PIECES; i++) {
        const c = colorOf(CONFETTI[i % CONFETTI.length]!);
        const s = rand(0.1, 0.16);
        this.shared.chunks.spawn(pos[0], pos[1] + 0.2, pos[2], rand(-1, 1) * reach * 1.4, rand(3, 8), rand(-1, 1) * reach * 1.4,
          s, 0.012, s * rand(0.6, 1), c, rand(1.4, 2.2));
      }
      for (let i = 0; i < 24; i++) {
        const c = colorOf(CONFETTI[i % CONFETTI.length]!);
        this.sparks.spawn(pos[0], pos[1], pos[2], rand(-3, 3), rand(2, 7), rand(-3, 3), c, rand(0.6, 1.1), rand(0.05, 0.08), 7, 1.2, 1);
      }
      this.ring(pos, reach * 0.8, 0.4, '#ffd23f', false, 0.12);
    } else if (radius > 0) {
      const dur = kind === 'zone' ? 0.9 : kind === 'freeze' ? 0.65 : 0.45;
      this.ring(pos, radius, dur, tint, kind === 'pull', 0.18);
      const n = Math.min(60, 10 + Math.round(radius * 6));
      if (kind === 'pull') {
        for (let i = 0; i < n; i++) {
          const a = rand(0, Math.PI * 2);
          const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
          this.sparks.spawn(pos[0] + x, pos[1] + rand(-0.3, 0.6), pos[2] + z, -x * 2.2, 0, -z * 2.2, col, 0.45, 0.09, 0, 0);
        }
      } else {
        this.burst(pos, col, n, radius * 1.5, radius * 4, 0.5, 0.11, kind === 'freeze' ? 3 : 4, false);
      }
      this.elemental(kind, pos, radius, col);
    } else if (kind === 'teleport' || kind === 'blink') {
      // The player lands here: a brief small arrival flash at the feet (a floor ring and a few
      // sparks), never a cloud round the eye.
      this.ring([pos[0], 0.05, pos[2]], 0.9, 0.25, tint, false, 0.1);
      this.burst([pos[0], 0.2, pos[2]], col, 6, 0.6, 2, 0.25, 0.05, 2, false);
    } else {
      // A small puff where it happened.
      this.burst(pos, col, 14, 1, 3, 0.45, 0.08, 1, false);
      this.elemental(kind, pos, 0.6, col);
    }
    // The player's own effects tint only the screen's edge, faintly (selfTint), and a kind at most every
    // SELF_TINT_GAP_S: a leech or heal on every hit never washes the view in its colour.
    const peak = SCREEN_TINT[kind];
    const now = this.clock;
    if (peak !== undefined && now - (this.tintAt.get(kind) ?? -99) >= SELF_TINT_GAP_S) {
      this.tintAt.set(kind, now);
      this.screenTint(tint, selfTint(peak), kind === 'slowTime' ? 1.2 : kind === 'teleport' || kind === 'blink' ? 0.2 : 0.5);
    }
  }

  /** Extra looks for freeze (frost shards), burn (flames and smoke) and shock (forked bolts). */
  private elemental(kind: EffectKind, pos: Vec3, radius: number, col: THREE.Color): void {
    if (kind === 'freeze') this.impacts.ice(pos, radius);
    else if (kind === 'burn') this.impacts.fire(pos, radius);
    else if (kind === 'shock') this.impacts.shock(pos, radius, col);
    if (kind === 'freeze') {
      this.c2.setRGB(0.85, 0.97, 1);
      for (let i = 0; i < 10; i++) {
        const s = rand(0.05, 0.12) * Math.min(2, 0.6 + radius * 0.3);
        this.shared.chunks.spawn(pos[0], pos[1], pos[2], rand(-4, 4), rand(1, 6), rand(-4, 4), s, s * 2.5, s, this.c2, rand(0.6, 1.1));
      }
    } else if (kind === 'burn') {
      for (let i = 0; i < 18; i++) {
        this.c2.setRGB(1, rand(0.3, 0.7), 0.05);
        this.sparks.spawn(pos[0] + rand(-radius, radius) * 0.5, pos[1], pos[2] + rand(-radius, radius) * 0.5, rand(-0.5, 0.5), rand(1.5, 4), rand(-0.5, 0.5),
          this.c2, rand(0.35, 0.6), rand(0.15, 0.3), -2, 2, 0.2);
      }
      this.c2.setRGB(0.2, 0.18, 0.18);
      for (let i = 0; i < 4; i++) this.smoke.spawn(pos[0], pos[1] + 0.3, pos[2], rand(-0.5, 0.5), rand(1, 2), rand(-0.5, 0.5), this.c2, 1, 0.4, -0.3, 1, 2.5);
    } else if (kind === 'shock') {
      // Chain lightning many times a second: fewer, shorter, shorter-lived bolts each (feel.rateScale).
      this.shockRate.hit();
      const k = rateScale(this.shockRate.perS);
      const n = Math.max(1, Math.round((3 + Math.min(3, Math.round(radius))) * k));
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2);
        const d = Math.max(0.8, radius) * rand(0.6, 1.1) * (0.5 + 0.5 * k);
        this.w.set(pos[0] + Math.cos(a) * d, pos[1] + rand(-0.8, 0.8) * k, pos[2] + Math.sin(a) * d);
        this.bolt(this.v.set(pos[0], pos[1], pos[2]), this.w, col, k);
      }
    }
  }

  /** A big explosion: flash, fireball, shockwave, smoke, embers, rubble, light, scorch and shake. */
  private explosion(pos: Vec3, radius: number): void {
    // Far blasts are drawn bigger (never smaller than BLAST_MIN_ANGLE on screen); the damage radius is the sim's.
    this.camera.getWorldPosition(this.w);
    // The fireball that shows is about half the blast radius across: that is what gets the floor.
    // Up close it is drawn smaller (feel.blastDrawScale): a point-blank blast never fills the screen.
    const dist = this.w.distanceTo(this.v.set(pos[0], pos[1], pos[2]));
    let R = Math.min(radius * blastDrawScale(radius * 0.5, dist), Math.max(0.15, BLAST_R_PER_M * dist));
    // Blasts many times a second (a split gun's rounds all bursting): each is drawn smaller (feel.rateScale).
    this.blastRate.hit();
    R *= rateScale(this.blastRate.perS);
    // Blasts alive together share one screen budget: a pellet spread of blasts draws each one smaller.
    const claim = this.blastShare(R, dist);
    const used = this.blastClaimed();
    if (used + claim > BLAST_SCREEN_BUDGET) R *= Math.max(0.35, Math.sqrt(Math.max(0, BLAST_SCREEN_BUDGET - used) / claim));
    this.blastClaims.push({ t: BLAST_CLAIM_S, share: this.blastShare(R, dist) });
    // Overlapping blasts share one budget (feel.blastBudget): fewer layers, not a white wall.
    const budget = blastBudget(this.livePuffs);
    // Flash: one additive puff, gone in under 100 ms.
    this.puff(pos[0], pos[1], pos[2], 0, 0, 0, R * 0.2, R * 0.7, BLAST_FLASH_S, 0);
    // Fireball: puffs thrown out from the centre, growing and rising, cooling as they go.
    const n = Math.max(4, Math.round(Math.min(26, 8 + Math.round(R * 4)) * budget));
    for (let i = 0; i < n; i++) {
      this.v.set(rand(-1, 1), rand(-0.4, 1), rand(-1, 1)).normalize();
      const sp = rand(0.8, 2.6) * R;
      this.puff(pos[0] + this.v.x * R * 0.15, pos[1] + this.v.y * R * 0.15, pos[2] + this.v.z * R * 0.15,
        this.v.x * sp, this.v.y * sp + R * 0.4, this.v.z * sp, R * rand(0.15, 0.25), R * rand(0.35, 0.6), rand(0.35, 0.6), rand(0, 0.15));
    }
    // Big blasts (nukes) also throw up a mushroom: a rising stem and a wide cap.
    if (R >= 6) {
      for (let i = 0; i < 8; i++) {
        this.puff(pos[0] + rand(-0.3, 0.3) * R * 0.2, pos[1], pos[2] + rand(-0.3, 0.3) * R * 0.2,
          0, R * (0.6 + i * 0.25), 0, R * 0.12, R * 0.3, rand(0.8, 1.1), i * 0.03);
      }
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        this.puff(pos[0], pos[1] + R * 0.4, pos[2], Math.cos(a) * R * 0.8, R * 2.4, Math.sin(a) * R * 0.8, R * 0.15, R * 0.45, 1.1, 0.15);
      }
    }
    // Shockwave: a ground-level ring and a quick dome.
    this.ring(pos, R * 1.15, 0.45, '#ffd890', false, 0.35);
    this.ring([pos[0], Math.max(0.05, pos[1] - R * 0.4), pos[2]], R * 1.6, 0.6, '#ff8a3a', false, 0);
    // Smoke: dark billows that rise and spread after the fire (smaller when the blast is on the crosshair).
    this.c2.setRGB(0.16, 0.15, 0.15);
    this.camera.getWorldDirection(this.eyeF);
    const onAxis = this.v.set(pos[0] - this.w.x, pos[1] - this.w.y, pos[2] - this.w.z).normalize().dot(this.eyeF) > Math.cos(PUFF_CENTRE_RAD * 2);
    const smokeS = onAxis ? SMOKE_CENTRE_SCALE : 1;
    for (let i = 0; i < Math.round(Math.min(18, 6 + Math.round(R * 3)) * budget); i++) {
      this.smoke.spawn(pos[0] + rand(-R, R) * 0.4, pos[1] + rand(-0.2, 0.6) * R, pos[2] + rand(-R, R) * 0.4,
        rand(-1, 1) * R * 0.6, rand(0.5, 2) * R * 0.5, rand(-1, 1) * R * 0.6, this.c2, rand(1.2, 2.2), R * rand(0.5, 0.8) * smokeS, -0.4, 1.2, 2.4);
    }
    // Embers and sparks.
    for (let i = 0; i < Math.min(80, 20 + Math.round(R * 14)); i++) {
      this.v.set(rand(-1, 1), rand(-0.2, 1), rand(-1, 1)).normalize();
      const sp = rand(4, 16) * Math.min(1.6, 0.6 + R * 0.25);
      this.c2.setRGB(1, rand(0.5, 0.9), rand(0.1, 0.3));
      this.sparks.spawn(pos[0], pos[1], pos[2], this.v.x * sp, this.v.y * sp, this.v.z * sp, this.c2, rand(0.4, 1.1), rand(0.05, 0.1), 14, 1.2, 0.3);
    }
    // Rubble.
    for (let i = 0; i < Math.min(14, 4 + Math.round(R * 2)); i++) {
      this.c2.setRGB(0.22, 0.2, 0.2);
      const s = rand(0.06, 0.16) * Math.min(2, 0.6 + R * 0.25);
      this.shared.chunks.spawn(pos[0], pos[1], pos[2], rand(-6, 6), rand(3, 10), rand(-6, 6), s, s, s, this.c2, rand(1, 1.8));
    }
    // Light.
    const x = this.xlights[this.nextXLight]!;
    this.nextXLight = (this.nextXLight + 1) % XLIGHTS;
    x.light.position.set(pos[0], pos[1] + 0.5, pos[2]);
    x.peak = 30 + R * 12;
    x.light.distance = 6 + R * 4;
    x.t = 0;
    x.light.intensity = x.peak;
    this.impact(pos, radius * 0.9, null, radius * 0.9);
    this.camShakeAt(pos, 0.35 + 0.08 * radius);
  }

  /** Live blasts' screen claims (BLAST_SCREEN_BUDGET), aged in update. */
  private readonly blastClaims: { t: number; share: number }[] = [];
  private blastClaimed(): number {
    let s = 0;
    for (const c of this.blastClaims) s += c.share;
    return s;
  }
  /** The share of the screen a fireball of draw radius R at `dist` m covers (a disc of 1.35 R). */
  private blastShare(R: number, dist: number): number {
    const cam = this.camera as THREE.PerspectiveCamera;
    const t = Math.tan(((cam.fov ?? 80) * Math.PI) / 360);
    const rr = Math.min(3, Math.tan(Math.min(1.4, Math.atan2(1.35 * R, Math.max(0.1, dist))))) / t;
    return Math.min(1, (Math.PI * rr * rr) / (4 * (cam.aspect || 16 / 9)));
  }

  /**
   * A far hit or impact (beyond FAR_PUFF_M): a quick flash puff grown with the distance, so it still spans
   * about FAR_PUFF_ANG of the view (~10 px at 576 px high) at 30 m, where the sparks are a pixel each.
   */
  private farPuff(pos: Vec3): void {
    this.camera.getWorldPosition(this.u);
    const d = this.u.distanceTo(this.v.set(pos[0], pos[1], pos[2]));
    if (d < FAR_PUFF_M) return;
    const s = d * FAR_PUFF_ANG;
    this.puff(pos[0], pos[1], pos[2], 0, 0, 0, s * 0.5, s, 0.16, 0);
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, s0: number, s1: number, life: number, delay: number): void {
    const i = this.nextPuff;
    this.nextPuff = (i + 1) % PUFFS;
    if (this.puffLife[i * 2]! <= 0) this.livePuffs++;
    this.puffPos[i * 3] = x; this.puffPos[i * 3 + 1] = y; this.puffPos[i * 3 + 2] = z;
    this.puffVel[i * 3] = vx; this.puffVel[i * 3 + 1] = vy; this.puffVel[i * 3 + 2] = vz;
    this.puffSize[i * 2] = s0; this.puffSize[i * 2 + 1] = s1;
    this.puffLife[i * 2] = life + delay; this.puffLife[i * 2 + 1] = life;
    this.puffHue[i] = Math.random();
  }

  private updatePuffs(dt: number): void {
    if (this.livePuffs === 0) return;
    this.camera.getWorldPosition(this.eyeP);
    this.camera.getWorldDirection(this.eyeF);
    const crowd = puffCrowdFade(this.livePuffs);
    let live = 0;
    for (let i = 0; i < PUFFS; i++) {
      let l = this.puffLife[i * 2]!;
      if (l <= 0) continue;
      l -= dt;
      this.puffLife[i * 2] = l;
      if (l <= 0) { this.puffs.setMatrixAt(i, this.zeroM); continue; }
      live++;
      const max = this.puffLife[i * 2 + 1]!;
      if (l > max) { this.puffs.setMatrixAt(i, this.zeroM); continue; } // still delayed
      const u = 1 - l / max; // 0 → 1 over its life
      const i3 = i * 3;
      const k = Math.max(0, 1 - 3.5 * dt);
      this.puffVel[i3] = this.puffVel[i3]! * k;
      this.puffVel[i3 + 1] = this.puffVel[i3 + 1]! * k + 2.5 * dt;
      this.puffVel[i3 + 2] = this.puffVel[i3 + 2]! * k;
      this.puffPos[i3] = this.puffPos[i3]! + this.puffVel[i3]! * dt;
      this.puffPos[i3 + 1] = this.puffPos[i3 + 1]! + this.puffVel[i3 + 1]! * dt;
      this.puffPos[i3 + 2] = this.puffPos[i3 + 2]! + this.puffVel[i3 + 2]! * dt;
      const grow = 1 - (1 - u) * (1 - u);
      const s = this.puffSize[i * 2]! + (this.puffSize[i * 2 + 1]! - this.puffSize[i * 2]!) * grow;
      this.s.set(s, s, s);
      this.v.set(this.puffPos[i3]!, this.puffPos[i3 + 1]!, this.puffPos[i3 + 2]!);
      this.q.setFromAxisAngle(this.up, this.puffHue[i]! * 6);
      this.m.compose(this.v, this.q, this.s);
      this.puffs.setMatrixAt(i, this.m);
      // White-yellow → orange → deep red → black (additive: black is gone).
      // Dimmed when the eye is in or right against it, so a close blast does not white out the screen.
      const d = this.v.distanceTo(this.eyeP);
      // Thinned over the crosshair after the flash (feel.puffCentreFade), so the target stays visible.
      const off = Math.acos(Math.max(-1, Math.min(1, ((this.v.x - this.eyeP.x) * this.eyeF.x + (this.v.y - this.eyeP.y) * this.eyeF.y + (this.v.z - this.eyeP.z) * this.eyeF.z) / Math.max(1e-6, d))));
      const fade = (1 - u) * (1 - u) * puffNearFade(d - s) * puffCentreFade(off, u * max) * crowd;
      const g = Math.max(0, 1 - u * 1.6) * 0.9 + 0.1 * this.puffHue[i]!;
      const b = Math.max(0, 1 - u * 4) * 0.8;
      this.puffs.setColorAt(i, this.c.setRGB(fade * PUFF_PEAK * 1.2, fade * PUFF_PEAK * g, fade * PUFF_PEAK * b));
    }
    this.livePuffs = live;
    this.puffs.instanceMatrix.needsUpdate = true;
    this.puffs.instanceColor!.needsUpdate = true;
  }

  /**
   * A scorch mark where `pos` touches a wall, the floor or a block (the scene's current
   * arena, from scene.userData.arena), plus a few sparks off the surface (`spark` colour).
   */
  private impact(pos: Vec3, size: number, spark: THREE.Color | null, reach = 0.35): void {
    const arena = this.scene.userData.arena as { bounds: AABB; solids: AABB[] } | undefined;
    if (!arena) return;
    const hit = impactSurface(pos, arena.bounds, arena.solids, Math.max(0.35, reach));
    if (!hit) return;
    const n = hit.normal;
    // Lava swallows it: no mark, no dust on a pool (impactpool.overLava).
    if (n[1] > 0.5 && overLava(hit.point[0], hit.point[2])) return;
    const i = this.nextDecal;
    this.nextDecal = (i + 1) % DECALS;
    if (this.decalLife[i]! <= 0) this.liveDecals++;
    this.decalLife[i] = DECAL_LIFE_S;
    this.decalSize[i] = size;
    this.w.set(n[0], n[1], n[2]);
    this.q.setFromUnitVectors(this.up, this.w);
    this.q.multiply(this.puffQ.setFromAxisAngle(this.up, Math.random() * Math.PI * 2));
    this.v.set(hit.point[0] + n[0] * 0.01, hit.point[1] + n[1] * 0.01, hit.point[2] + n[2] * 0.01);
    this.s.set(size, size, 1);
    this.decalMat4[i]!.compose(this.v, this.q, this.s);
    this.decals.setMatrixAt(i, this.decalMat4[i]!);
    this.decals.instanceMatrix.needsUpdate = true;
    if (spark) this.impactPuff(n, spark);
  }

  /** Sparks off the surface at this.v (normal `n`) and a dust puff in the surface's own colour. */
  private impactPuff(n: readonly number[], spark: THREE.Color): void {
    for (let k = 0; k < 5; k++) {
      this.sparks.spawn(this.v.x, this.v.y, this.v.z, n[0]! * rand(2, 6) + rand(-2, 2), n[1]! * rand(2, 6) + rand(-1, 3), n[2]! * rand(2, 6) + rand(-2, 2),
        spark, rand(0.12, 0.28), 0.045, 12, 2);
    }
    this.surfaceColor(n, this.c2);
    for (let k = 0; k < 3; k++) {
      this.smoke.spawn(this.v.x, this.v.y, this.v.z, n[0]! * rand(0.8, 2) + rand(-0.4, 0.4), n[1]! * rand(0.8, 2) + 0.3, n[2]! * rand(0.8, 2) + rand(-0.4, 0.4),
        this.c2, rand(0.35, 0.6), rand(0.1, 0.18), 0, 3, 2.6);
    }
  }

  /** The colour of the surface facing `n` in the current room (the floor, a wall or a block), lightened as dust, into `out`. */
  private surfaceColor(n: readonly number[], out: THREE.Color): THREE.Color {
    const arena = this.scene.userData.arena as { colors?: { floor: number; wall: number; block: number } } | undefined;
    const cols = arena?.colors;
    if (!cols) return out.setRGB(0.6, 0.58, 0.55);
    // Up-facing hits are the floor (or a block's top); sideways ones a wall or block side: walls are the common case.
    out.setHex(n[1]! > 0.5 ? cols.floor : cols.wall);
    return out.lerp(this.c.setRGB(0.92, 0.9, 0.86), 0.35);
  }

  /** A bullet hole where a fast shot ends on a surface, with sparks and a dust puff. */
  private hole(pos: Vec3, spark: THREE.Color): void {
    const arena = this.scene.userData.arena as { bounds: AABB; solids: AABB[] } | undefined;
    if (!arena) return;
    const hit = impactSurface(pos, arena.bounds, arena.solids, 0.45);
    if (!hit) return;
    const n = hit.normal;
    if (n[1] > 0.5 && overLava(hit.point[0], hit.point[2])) return;
    const i = this.nextHole;
    this.nextHole = (i + 1) % HOLES;
    if (this.holeLife[i]! <= 0) this.liveHoles++;
    this.holeLife[i] = DECAL_LIFE_S;
    this.w.set(n[0], n[1], n[2]);
    this.q.setFromUnitVectors(this.up, this.w);
    this.q.multiply(this.puffQ.setFromAxisAngle(this.up, Math.random() * Math.PI * 2));
    this.v.set(hit.point[0] + n[0] * 0.008, hit.point[1] + n[1] * 0.008, hit.point[2] + n[2] * 0.008);
    const size = rand(0.075, 0.1);
    this.s.set(size, size, 1);
    this.holeMat4[i]!.compose(this.v, this.q, this.s);
    this.holes.setMatrixAt(i, this.holeMat4[i]!);
    this.holes.instanceMatrix.needsUpdate = true;
    this.impactPuff(n, spark);
  }

  private updateHoles(dt: number): void {
    if (this.liveHoles === 0) return;
    let live = 0;
    let changed = false;
    for (let i = 0; i < HOLES; i++) {
      let l = this.holeLife[i]!;
      if (l <= 0) continue;
      l -= dt;
      this.holeLife[i] = l;
      if (l <= 0) { this.holes.setMatrixAt(i, this.zeroM); changed = true; continue; }
      live++;
      if (l < 1) {
        this.m.copy(this.holeMat4[i]!);
        this.m.scale(this.s.set(l, l, 1));
        this.holes.setMatrixAt(i, this.m);
        changed = true;
      }
    }
    this.liveHoles = live;
    if (changed) this.holes.instanceMatrix.needsUpdate = true;
  }
  private readonly puffQ = new THREE.Quaternion();

  private updateDecals(dt: number): void {
    if (this.liveDecals === 0) return;
    let live = 0;
    let changed = false;
    for (let i = 0; i < DECALS; i++) {
      let l = this.decalLife[i]!;
      if (l <= 0) continue;
      l -= dt;
      this.decalLife[i] = l;
      if (l <= 0) { this.decals.setMatrixAt(i, this.zeroM); changed = true; continue; }
      live++;
      if (l < 1) {
        // Shrink away over the last second.
        this.m.copy(this.decalMat4[i]!);
        this.m.scale(this.s.set(l, l, 1));
        this.decals.setMatrixAt(i, this.m);
        changed = true;
      }
    }
    this.liveDecals = live;
    if (changed) this.decals.instanceMatrix.needsUpdate = true;
  }

  /** A forked, jagged bolt from `a` to `b` that flickers for 0.18 s. */
  private bolt(a: THREE.Vector3, b: THREE.Vector3, col: THREE.Color, k = 1): void {
    const bl = this.bolts[this.nextBolt]!;
    this.nextBolt = (this.nextBolt + 1) % BOLTS;
    bl.from.copy(a);
    bl.to.copy(b);
    bl.t = 0.18 * k;
    bl.mat.color.copy(col).lerp(this.c2.setRGB(1, 1, 1), 0.5);
    bl.line.visible = true;
    this.jag(bl);
  }

  private jag(bl: Bolt): void {
    const p = bl.pos;
    const len = bl.from.distanceTo(bl.to);
    let k = 0;
    let px = bl.from.x, py = bl.from.y, pz = bl.from.z;
    for (let i = 1; i <= BOLT_SEGS; i++) {
      const f = i / BOLT_SEGS;
      const j = i === BOLT_SEGS ? 0 : len * 0.12;
      const x = bl.from.x + (bl.to.x - bl.from.x) * f + rand(-j, j);
      const y = bl.from.y + (bl.to.y - bl.from.y) * f + rand(-j, j);
      const z = bl.from.z + (bl.to.z - bl.from.z) * f + rand(-j, j);
      p[k++] = px; p[k++] = py; p[k++] = pz; p[k++] = x; p[k++] = y; p[k++] = z;
      px = x; py = y; pz = z;
    }
    // A fork from the middle.
    px = p[BOLT_SEGS * 3]!; py = p[BOLT_SEGS * 3 + 1]!; pz = p[BOLT_SEGS * 3 + 2]!;
    for (let i = 0; i < BOLT_SEGS; i++) {
      const x = px + rand(-1, 1) * len * 0.12, y = py + rand(-1, 0.5) * len * 0.12, z = pz + rand(-1, 1) * len * 0.12;
      p[k++] = px; p[k++] = py; p[k++] = pz; p[k++] = x; p[k++] = y; p[k++] = z;
      px = x; py = y; pz = z;
    }
    bl.attr.needsUpdate = true;
  }

  private updateBolts(dt: number): void {
    for (const bl of this.bolts) {
      if (!bl.line.visible) continue;
      bl.t -= dt;
      if (bl.t <= 0) { bl.line.visible = false; continue; }
      bl.mat.opacity = Math.random() < 0.3 ? 0.3 : 1;
      if (Math.random() < 0.5) this.jag(bl);
    }
  }

  private ring(pos: Vec3, radius: number, dur: number, css: string, inward: boolean, shellPeak: number): void {
    const r = this.rings[this.nextRing]!;
    this.nextRing = (this.nextRing + 1) % RINGS;
    r.group.position.set(pos[0], pos[1], pos[2]);
    r.group.visible = true;
    r.t = 0;
    r.dur = dur;
    r.radius = Math.max(0.3, radius);
    r.inward = inward;
    r.shellPeak = shellPeak;
    // No domes: a translucent sphere round a blast reads as a full-screen wash from inside or near it.
    r.shell.visible = false;
    r.mat.color.copy(colorOf(css));
    r.shellMat.color.copy(colorOf(css));
    r.ring.scale.setScalar(inward ? r.radius : 0.01);
    r.shell.scale.setScalar(inward ? r.radius : 0.01);
  }

  /** `n` particles flying out from `pos`; `towardCamera` biases them back toward the shooter. */
  private burst(pos: Vec3, c: THREE.Color, n: number, vMin: number, vMax: number, life: number, size: number,
    gravity: number, towardCamera: boolean): void {
    if (towardCamera) this.camera.getWorldPosition(this.u).sub(this.v.set(pos[0], pos[1], pos[2])).normalize();
    for (let i = 0; i < n; i++) {
      this.v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
      if (this.v.lengthSq() < 1e-4) this.v.set(0, 1, 0);
      this.v.normalize();
      if (towardCamera) this.v.addScaledVector(this.u, 1.2).normalize();
      const sp = rand(vMin, vMax);
      this.sparks.spawn(pos[0], pos[1], pos[2], this.v.x * sp, this.v.y * sp, this.v.z * sp, c,
        life * rand(0.6, 1.2), size * rand(0.7, 1.3), gravity, 2);
    }
  }

  private camShakeAt(pos: Vec3, amount: number): void {
    this.camera.getWorldPosition(this.w);
    const d = this.w.distanceTo(this.v.set(pos[0], pos[1], pos[2]));
    this.trauma = Math.min(1, this.trauma + amount / (1 + d * 0.12));
  }

  private screenTint(css: string, peak: number, dur: number): void {
    this.tintMat.color.copy(colorOf(css));
    this.tintPeak = Math.max(peak, this.tintT > 0 ? this.tintMat.opacity : 0);
    this.tintT = dur;
    this.tintDur = dur;
    this.tint.visible = true;
  }

  private damageNumber(target: number, pos: Vec3, damage: number, crit = false): void {
    // Hits on the same target in quick succession add up in one number, until it is NUMBER_MAX_AGE_S old.
    let d: DamageNumber | null = null;
    let shown = 0;
    let any: DamageNumber | null = null;
    let oldest: DamageNumber | null = null;
    for (const x of this.numbers) {
      if (!x.sprite.visible || x.label !== null) continue;
      shown++;
      if (!oldest || x.t > oldest.t) oldest = x;
      if (x.target === target) { any ??= x; if (!d && canMergeNumber(x.age, x.t)) d = x; }
    }
    // A flood (a minigun across a crowd): past NUMBERS_SHOWN_MAX a hit grows its target's number, however old.
    if (!d && shown >= NUMBERS_SHOWN_MAX && any) d = any;
    if (d) {
      d.total += damage;
      d.crit ||= crit;
    } else {
      // A new number; an older one on this target (a beam past 0.6 s, a slow gun's last shot) fades out quickly
      // where it is, so one target never wears a stack of numbers. At the cap the most faded one makes way.
      if (any) any.t = Math.max(any.t, NUMBER_LIFE_S * NUMBER_STALE_SHARE);
      if (shown >= NUMBERS_SHOWN_MAX && oldest) d = oldest;
      else {
        d = this.numbers[this.nextNumber]!;
        this.nextNumber = (this.nextNumber + 1) % NUMBERS;
      }
      d.total = damage;
      d.target = target;
      d.age = 0;
      d.label = null;
      d.crit = crit;
      d.sprite.position.set(pos[0] + rand(-0.3, 0.3), pos[1] + 0.55, pos[2] + rand(-0.3, 0.3));
    }
    d.t = 0;
    d.sprite.visible = true;
    d.big = d.total >= 40;
    d.dirty = true; // drawn once in update, however many hits merged this frame
  }

  /** A score pop rising from where an enemy died ("+150"). */
  scorePop(pos: Vec3, text: string): void {
    const d = this.numbers[this.nextNumber]!;
    this.nextNumber = (this.nextNumber + 1) % NUMBERS;
    d.target = -1;
    d.total = 0;
    d.age = 0;
    d.t = 0;
    d.label = text;
    d.crit = false;
    d.big = true;
    d.sprite.position.set(pos[0], pos[1] + 0.9, pos[2]);
    d.sprite.visible = true;
    d.dirty = true;
  }

  /** An airdrop strike lands at `pos` (the shot's colour `css`): floor rings, a dust and spark fountain, a small punch. */
  airdropImpact(pos: Vec3, css: string): void {
    this.ring(pos, 2.4, 0.42, css, false, 0.25);
    this.ring(pos, 1.1, 0.22, '#ffffff', false, 0);
    this.burst(pos, colorOf(css), 18, 3, 10, 0.45, 0.08, 9, false);
    this.c2.setRGB(0.75, 0.72, 0.66);
    for (let i = 0; i < 5; i++) this.smoke.spawn(pos[0], pos[1] + 0.2, pos[2], rand(-2, 2), rand(0.5, 1.5), rand(-2, 2), this.c2, 0.8, 0.45, -0.3, 1, 2.5);
    this.punch = Math.min(0.035, this.punch + 0.006);
  }

  /** A phasing shot slips into a solid at `pos`: a quick inward ripple and a few motes. */
  phaseRipple(pos: Vec3, css: string): void {
    this.ring(pos, 0.7, 0.2, css, true, 0);
    this.burst(pos, colorOf(css), 6, 1, 3, 0.25, 0.05, 0, false);
  }

  private drawNumber(d: DamageNumber): void {
    d.dirty = false;
    const text = d.label ?? String(Math.round(d.total));
    const c = d.ctx;
    c.clearRect(0, 0, 128, 64);
    c.font = d.label !== null ? `italic 900 ${text.length > 5 ? 34 : 42}px system-ui, sans-serif`
      : d.crit ? `italic 900 ${text.length > 3 ? 44 : 52}px system-ui, sans-serif` : '900 46px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    c.lineWidth = 9;
    c.strokeStyle = d.crit ? 'rgba(90,20,0,0.98)' : 'rgba(0,0,0,0.95)';
    c.strokeText(text, 64, 34);
    // Crits in hot gold; plain hits white (big ones warm white), so gold always means a crit.
    c.fillStyle = d.label !== null ? '#ffe14a' : d.crit ? '#ffc21a' : d.big ? '#fff2cc' : '#ffffff';
    c.fillText(text, 64, 34);
    d.tex.needsUpdate = true;
  }
}
