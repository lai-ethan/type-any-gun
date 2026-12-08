// The bosses' attacks as things in the world, keyed off the sim's bossTell /
// bossAttack events by pattern id (marks.ts still draws the floor telegraphs
// the sim emits: landing circles, lanes, aim lines):
//   Warden        a light column as the ring charges, then a shock ring (gapped
//                 toward the player for the Gap Ring); an eye laser and tracer
//                 streaks for the Fan; two arms of light tracing the Spiral; a
//                 floor arc showing the Sweep's width and its sweeping beam.
//   Lamplighter   mortar shells arcing from its chimneys to land as the circles
//                 fill, bursting into scorched, smouldering patches; ember patches
//                 burning behind the Ember Trail; the Flame Sweep as a layered jet
//                 (white-hot core, orange body, red fringe) raking the floor; the
//                 lantern flying out on its chain for the Lantern Toss.
//   Foundry Mind  Lattice beams that grow from the guide lines and turn; muzzle
//                 flares, smoke and spent rivets for the Rivet Burst; a press head
//                 hanging over the Arm Slam's shadow that drops into an impact
//                 ring; the Overload's core flare and three shock rings.
//   all           the phase burst's ring, the intro's power-up ring, the death flash.
// Every mesh is pooled; nothing allocates per frame. No DOM (the glow is a DataTexture).

import * as THREE from 'three';
import type { SimEvent } from '../../sim/types';
import { WARN_COLOR } from './marks';
import { latticeAngle, spiralAngle, sweepAngle, beamAngle } from '../../sim/bosses';
import { sharedFx, type SharedFx } from './particles';
import { BOSS_PATTERNS, PHASE_BURST_ID, actSeconds } from './bossrigs';
import { blastDrawScale, PUFF_PEAK, puffNearFade } from './feel';

const RINGS = 12;
const FLASHES = 6;
const BEAMS = 16;
const SHELLS = 8;
const PATCHES = 40;
const LINKS = 10;
const TRACERS = 8;
const DEG = Math.PI / 180;
/** Seconds a mortar's burnt patch smoulders (visual only: the sim's blast is instant). */
export const SCORCH_S = 1.6;
/** Seconds an ember patch of the trail burns (the sim's fuse, 0.9 s) and then fades. */
export const EMBER_BURN_S = 0.9;
export const EMBER_FADE_S = 0.7;
/** The Lantern Toss: seconds out on the chain before it is hauled back. */
export const LANTERN_OUT_FRAC = 0.7;

/** What draws a tell or an attack, per pattern id: the tests hold every spec pattern to having both. */
export type BossVisualKind = 'column' | 'laser' | 'arms' | 'arc' | 'shells' | 'feet' | 'guide' | 'flare' | 'glow' | 'press' | 'pulse' | 'brace'
  | 'ring' | 'tracers' | 'spiral' | 'sweep' | 'impacts' | 'embers' | 'jet' | 'lantern' | 'lattice' | 'rivets' | 'slam' | 'rings' | 'burst';
export const BOSS_TELL_FX: Readonly<Record<string, BossVisualKind>> = {
  'warden-ring': 'column', 'warden-gap-ring': 'column', 'warden-fan': 'laser', 'warden-spiral': 'arms', 'warden-sweep': 'arc', 'warden-stomp': 'column',
  'lamp-mortar': 'shells', 'lamp-trail': 'feet', 'lamp-sweep': 'guide', 'lamp-toss': 'flare',
  'mind-lattice': 'glow', 'mind-rivets': 'flare', 'mind-slam': 'press', 'mind-overload': 'pulse',
  [PHASE_BURST_ID]: 'brace',
};
export const BOSS_ATTACK_FX: Readonly<Record<string, BossVisualKind>> = {
  'warden-ring': 'ring', 'warden-gap-ring': 'ring', 'warden-fan': 'tracers', 'warden-spiral': 'spiral', 'warden-sweep': 'sweep', 'warden-stomp': 'impacts',
  'lamp-mortar': 'impacts', 'lamp-trail': 'embers', 'lamp-sweep': 'jet', 'lamp-toss': 'lantern',
  'mind-lattice': 'lattice', 'mind-rivets': 'rivets', 'mind-slam': 'slam', 'mind-overload': 'rings',
  [PHASE_BURST_ID]: 'burst',
};

/** A soft radial glow, white centre to clear edge, as a DataTexture (no canvas). */
function glowTexture(): THREE.DataTexture {
  const n = 32;
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
    const a = Math.max(0, 1 - r) ** 1.6;
    const i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.round(a * 255);
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.needsUpdate = true;
  t.magFilter = THREE.LinearFilter;
  return t;
}

const additive = (c = 0xffffff) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });

interface Timed { t: number; dur: number; x: number; y: number; z: number; a: number; b: number; col: number; live: boolean }
const timed = (): Timed => ({ t: 0, dur: 1, x: 0, y: 0, z: 0, a: 0, b: 0, col: 0xffffff, live: false });

/** The boss's current tell or attack, copied from its events. */
interface Active { id: string; t: number; dur: number; aim: number; ox: number; oy: number; oz: number; points: number[]; n: number; emit: number; live: boolean }
const active = (): Active => ({ id: '', t: 0, dur: 1, aim: 0, ox: 0, oy: 0, oz: 0, points: new Array<number>(16).fill(0), n: 0, emit: 0, live: false });

/** Anchors on the live boss rig (world positions), filled by robots.ts. */
export type AnchorFn = (name: string, out: THREE.Vector3) => boolean;

export class BossFx {
  private readonly fx: SharedFx;
  private readonly rings: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; s: Timed }[] = [];
  private readonly flashes: { m: THREE.Sprite; mat: THREE.SpriteMaterial; s: Timed }[] = [];
  private readonly beams: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly shells: { g: THREE.Group; s: Timed; tx: number; tz: number }[] = [];
  private readonly patches: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; s: Timed }[] = [];
  private readonly links: THREE.Mesh[] = [];
  private readonly tracers: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial; s: Timed }[] = [];
  private readonly jet: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly lantern: THREE.Group;
  private readonly lanternGlass: THREE.MeshBasicMaterial;
  private readonly press: THREE.Group;
  private readonly pressGlow: THREE.MeshBasicMaterial;
  private pressMats: THREE.Material[] = [];

  /**
   * The Arm Slam's press over the camera would fill the screen: when the camera stands under
   * it (inside its footprint, below it) its metal turns a faint see-through grey, so the
   * shadow, the glowing underside and the way out stay readable. Opaque again elsewhere.
   */
  private pressFade(r: number): void {
    const p = this.press.position;
    const k = r / 1.6;
    const under = Math.hypot(this.eye.x - p.x, this.eye.z - p.z) < 1.6 * k + 1.2 && p.y - 0.6 * k > this.eye.y - 0.8;
    const near = this.eye.distanceTo(p);
    const a = under ? Math.min(1, Math.max(0.18, (near - 2) / 8)) : 1;
    for (const m of this.pressMats) {
      const mm = m as THREE.MeshLambertMaterial;
      if (mm.opacity === a) continue;
      mm.transparent = a < 1;
      mm.depthWrite = a >= 1;
      mm.opacity = a;
    }
  }
  private readonly shadow: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly arc: THREE.Mesh;
  private readonly arcMat: THREE.MeshBasicMaterial;
  private readonly arcGeo = new Map<number, THREE.BufferGeometry>();
  private readonly column: THREE.Mesh;
  /** The Lamplighter's lantern halo (robots.ts sets `lit` while the lantern hangs on its boom). */
  private readonly halo: THREE.Sprite;
  lit = false;
  private readonly columnMat: THREE.MeshBasicMaterial;
  private readonly ringGeo = new Map<number, THREE.BufferGeometry>();
  readonly tell = active();
  readonly act = active();
  private time = 0;
  private bi = 0;
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly z = new THREE.Vector3(0, 0, 1);
  /** The camera, for the flash's near fade and size cap. */
  readonly eye = new THREE.Vector3();
  /** The boss's look, for colours (robots.ts sets it). */
  look = 'warden';
  /** Floor height of the room. */
  floorY = 0;

  constructor(scene: THREE.Scene) {
    this.fx = sharedFx(scene);
    const glow = glowTexture();
    for (let i = 0; i < RINGS; i++) {
      const mat = additive();
      const m = new THREE.Mesh(this.ringGeometry(0), mat);
      m.visible = false; m.renderOrder = 7; m.frustumCulled = false;
      scene.add(m);
      this.rings.push({ m, mat, s: timed() });
    }
    // Flashes are soft glow sprites (a solid ball reads as glass).
    for (let i = 0; i < FLASHES; i++) {
      const mat = new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
      const m = new THREE.Sprite(mat);
      m.visible = false; m.renderOrder = 8;
      scene.add(m);
      this.flashes.push({ m, mat, s: timed() });
    }
    const beamGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
    for (let i = 0; i < BEAMS; i++) {
      const mat = additive();
      const m = new THREE.Mesh(beamGeo, mat);
      m.visible = false; m.renderOrder = 7; m.frustumCulled = false;
      scene.add(m);
      this.beams.push({ m, mat });
    }
    for (let i = 0; i < TRACERS; i++) {
      const mat = additive(0xfff0a0);
      const m = new THREE.Mesh(beamGeo, mat);
      m.visible = false; m.renderOrder = 7;
      scene.add(m);
      this.tracers.push({ m, mat, s: timed() });
    }
    // Mortar shells: a dark slug with a hot band and nose.
    const shellBody = new THREE.MeshLambertMaterial({ color: 0x2a2220, flatShading: true });
    const shellHot = new THREE.MeshBasicMaterial({ color: 0xff8a2a });
    for (let i = 0; i < SHELLS; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.62), shellBody);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.1), shellHot);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.18), shellHot);
      nose.position.z = 0.38;
      g.add(body, band, nose);
      g.visible = false;
      scene.add(g);
      this.shells.push({ g, s: timed(), tx: 0, tz: 0 });
    }
    const disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);
    for (let i = 0; i < PATCHES; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: glow, color: 0xff6a1a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
      const m = new THREE.Mesh(disc, mat);
      m.visible = false; m.renderOrder = 2;
      scene.add(m);
      this.patches.push({ m, mat, s: timed() });
    }
    // The flame jet: three nested frustums along +z, narrow at the nozzle.
    for (const [r0, r1, col] of [[0.35, 1.9, 0xff3a10], [0.22, 1.2, 0xff9a20], [0.1, 0.55, 0xfff0b0]] as const) {
      const g = new THREE.CylinderGeometry(r1, r0, 1, 7, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
      const mat = additive(col);
      const m = new THREE.Mesh(g, mat);
      m.visible = false; m.renderOrder = 8; m.frustumCulled = false;
      scene.add(m);
      this.jet.push({ m, mat });
    }
    // The flying lantern and its chain.
    this.lantern = new THREE.Group();
    const brass = new THREE.MeshLambertMaterial({ color: 0xb07a3a, flatShading: true });
    const iron = new THREE.MeshLambertMaterial({ color: 0x15100e, flatShading: true });
    this.lanternGlass = new THREE.MeshBasicMaterial({ color: 0xfff0c0 });
    const lb = (mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, zz: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, zz); this.lantern.add(m);
    };
    lb(this.lanternGlass, 0.36, 0.5, 0.36, 0, 0, 0);
    lb(brass, 0.5, 0.08, 0.5, 0, 0.34, 0);
    lb(brass, 0.5, 0.08, 0.5, 0, -0.33, 0);
    for (const [x, zz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) lb(iron, 0.06, 0.62, 0.06, x * 0.2, 0, zz * 0.2);
    // Big enough to cage the sim's heavy orb (r 0.6) it rides on.
    this.lantern.scale.setScalar(2.0);
    this.lantern.visible = false;
    scene.add(this.lantern);
    const linkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.3);
    for (let i = 0; i < LINKS; i++) {
      const m = new THREE.Mesh(linkGeo, i % 2 ? brass : iron);
      m.visible = false;
      scene.add(m);
      this.links.push(m);
    }
    // The Arm Slam's press head and its shadow.
    this.press = new THREE.Group();
    const steel = new THREE.MeshLambertMaterial({ color: 0x5a6470, flatShading: true });
    this.pressGlow = new THREE.MeshBasicMaterial({ color: 0xff3a2a });
    const pb = (mat: THREE.Material, w: number, h: number, d: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.y = y; this.press.add(m);
    };
    // Its own copies of the metals: they turn see-through when the press hangs over the camera (pressFade).
    const pIron = iron.clone(), pBrass = brass.clone();
    this.pressMats = [steel, pIron, pBrass];
    pb(steel, 2.6, 0.7, 2.6, 0);
    pb(pIron, 2.8, 0.2, 2.8, -0.42);
    pb(this.pressGlow, 2.0, 0.06, 2.0, -0.55);
    pb(pIron, 1.0, 1.4, 1.0, 1.0);
    pb(pBrass, 1.1, 0.12, 1.1, 0.6);
    this.press.visible = false;
    scene.add(this.press);
    this.shadowMat = new THREE.MeshBasicMaterial({ map: glow, color: 0x000000, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.shadow = new THREE.Mesh(disc, this.shadowMat);
    this.shadow.visible = false; this.shadow.renderOrder = 3;
    scene.add(this.shadow);
    this.arcMat = additive(0xff5030);
    this.arc = new THREE.Mesh(this.arcGeometry(100), this.arcMat);
    this.arc.visible = false; this.arc.renderOrder = 2;
    scene.add(this.arc);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffa040, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
    this.halo.visible = false; this.halo.renderOrder = 8;
    scene.add(this.halo);
    this.columnMat = additive(0xff4a9a);
    this.column = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 16, 1, true).translate(0, 0.5, 0), this.columnMat);
    this.column.visible = false; this.column.renderOrder = 6;
    scene.add(this.column);
  }

  /** A flat ring (inner 0.86) with a gap of `gapDeg` centred on −z... on +z after rotation (cached per gap). */
  private ringGeometry(gapDeg: number): THREE.BufferGeometry {
    let g = this.ringGeo.get(gapDeg);
    if (!g) {
      const gap = gapDeg * DEG;
      // Ring theta starts at +x going counter-clockwise; after rotateX(-π/2) +y maps to −z. The gap is centred on theta = π/2 (−z),
      // and robots of this file turn it to the aim.
      g = new THREE.RingGeometry(0.86, 1, 48, 1, Math.PI / 2 + gap / 2, Math.PI * 2 - gap).rotateX(-Math.PI / 2);
      this.ringGeo.set(gapDeg, g);
    }
    return g;
  }

  /** A floor sector of `arcDeg`, 2 to 14 m, centred on +z (cached per arc). */
  private arcGeometry(arcDeg: number): THREE.BufferGeometry {
    let g = this.arcGeo.get(arcDeg);
    if (!g) {
      const a = arcDeg * DEG;
      g = new THREE.RingGeometry(1.6, 14, 32, 1, Math.PI / 2 - a / 2, a).rotateX(-Math.PI / 2).rotateY(Math.PI);
      this.arcGeo.set(arcDeg, g);
    }
    return g;
  }

  // ------------------------------------------------------------ events

  onEvent(e: SimEvent): void {
    if (e.t === 'bossTell') {
      const a = this.tell;
      a.id = e.pattern; a.t = 0; a.dur = Math.max(0.05, e.leftS); a.aim = e.aim; a.live = true; a.emit = 0;
      a.ox = e.pos[0]; a.oy = e.pos[1]; a.oz = e.pos[2];
      a.n = Math.min(a.points.length, e.points.length);
      for (let i = 0; i < a.n; i++) a.points[i] = e.points[i]!;
      if (e.pattern === 'lamp-mortar') this.launchShells(a);
      if (e.pattern === 'lamp-sweep' || e.pattern === 'warden-sweep') this.showArc(a);
    } else if (e.t === 'bossAttack') {
      const tl = this.tell;
      const a = this.act;
      a.id = e.pattern; a.t = 0; a.dur = actSeconds(e.pattern); a.aim = tl.aim; a.live = true; a.emit = 0;
      a.ox = tl.ox; a.oy = tl.oy; a.oz = tl.oz; a.n = tl.n;
      for (let i = 0; i < tl.n; i++) a.points[i] = tl.points[i]!;
      tl.live = false;
      this.fire(a);
    } else if (e.t === 'bossPhase') {
      this.act.live = false;
    }
  }

  /** Forgets everything (a new room). */
  clear(): void {
    this.tell.live = false;
    this.act.live = false;
    for (const r of this.rings) { r.s.live = false; r.m.visible = false; }
    for (const f of this.flashes) { f.s.live = false; f.m.visible = false; }
    for (const s of this.shells) { s.s.live = false; s.g.visible = false; }
    for (const p of this.patches) { p.s.live = false; p.m.visible = false; }
    for (const t of this.tracers) { t.s.live = false; t.m.visible = false; }
    this.hideFrame();
  }

  /** The boss died: its tell and attack stop where they are. */
  stop(): void {
    this.tell.live = false;
    this.act.live = false;
  }

  // ------------------------------------------------------------ one-shots

  /** An expanding flat ring at (x, y, z) from r0 to r1 over dur, gap toward yaw `aim` (0: no gap). */
  ring(x: number, y: number, z: number, r0: number, r1: number, dur: number, col: number, gapDeg = 0, aim = 0): void {
    let slot = this.rings[0]!;
    let oldest = -1;
    for (const r of this.rings) {
      if (!r.s.live) { slot = r; break; }
      if (r.s.t > oldest) { oldest = r.s.t; slot = r; }
    }
    const s = slot.s;
    s.live = true; s.t = 0; s.dur = dur; s.x = x; s.y = y; s.z = z; s.a = r0; s.b = r1; s.col = col;
    slot.m.geometry = this.ringGeometry(gapDeg);
    slot.m.rotation.set(0, aim + Math.PI, 0);
  }

  /** A flash ball at (x, y, z), radius r0 → r1 over dur, its brightness capped by feel.ts (PUFF_PEAK, near fade, size cap). */
  flash(x: number, y: number, z: number, r0: number, r1: number, dur: number, col: number): void {
    let slot = this.flashes[0]!;
    let oldest = -1;
    for (const f of this.flashes) {
      if (!f.s.live) { slot = f; break; }
      if (f.s.t > oldest) { oldest = f.s.t; slot = f; }
    }
    const s = slot.s;
    s.live = true; s.t = 0; s.dur = dur; s.x = x; s.y = y; s.z = z; s.a = r0; s.b = r1; s.col = col;
  }

  /** A burning (or smouldering) floor patch. */
  patch(x: number, z: number, r: number, dur: number, col: number): void {
    let slot = this.patches[0]!;
    let oldest = -1;
    for (const p of this.patches) {
      if (!p.s.live) { slot = p; break; }
      if (p.s.t > oldest) { oldest = p.s.t; slot = p; }
    }
    const s = slot.s;
    s.live = true; s.t = 0; s.dur = dur; s.x = x; s.y = this.floorY + 0.03; s.z = z; s.a = r; s.b = 0; s.col = col;
  }

  private launchShells(a: Active): void {
    for (let i = 0; i + 1 < a.n && i / 2 < SHELLS; i += 2) {
      const sh = this.shells[i / 2]!;
      // Launched one after another, all landing as the tell ends (the sim's blasts go off together).
      sh.s.live = true; sh.s.t = -0.05 * (i / 2); sh.s.dur = Math.max(0.2, a.dur - 0.05 * (i / 2));
      // From over its back (the chimney mouths are about 3.5 m up), to the landing point.
      sh.s.x = a.ox - Math.sin(a.aim) * 0.8 + ((i / 2) % 2 ? 0.3 : -0.3);
      sh.s.y = a.oy + 1.9;
      sh.s.z = a.oz - Math.cos(a.aim) * 0.8;
      sh.tx = a.points[i]!; sh.tz = a.points[i + 1]!;
      sh.s.a = 7 + (i / 2) * 0.6; // apex height over the line
    }
    this.c.setHex(0xff8a2a);
    for (let k = 0; k < 18; k++) this.fx.sparks.spawn(a.ox, a.oy + 2, a.oz, (Math.random() - 0.5) * 3, 5 + Math.random() * 5, (Math.random() - 0.5) * 3, this.c, 0.5, 0.12, 6, 1.5);
    this.c.setRGB(0.12, 0.1, 0.1);
    for (let k = 0; k < 5; k++) this.fx.smoke.spawn(a.ox, a.oy + 2, a.oz, (Math.random() - 0.5), 2.5, (Math.random() - 0.5), this.c, 1.2, 0.6, -0.3, 0.8, 2.5);
  }

  private showArc(a: Active): void {
    const p = BOSS_PATTERNS.get(a.id);
    const deg = a.id === 'lamp-sweep' ? p?.params.arcDeg ?? 120 : 2 * (p?.params.halfDeg ?? 50);
    this.arc.geometry = this.arcGeometry(Math.round(deg));
    this.arcMat.color.setHex(a.id === 'lamp-sweep' ? 0xff7a20 : 0xff3a6a);
    this.arc.position.set(a.ox, this.floorY + 0.04, a.oz);
    this.arc.rotation.set(0, a.aim, 0);
  }

  /** The attack fires: one-shot effects. */
  private fire(a: Active): void {
    const p = BOSS_PATTERNS.get(a.id);
    const q = p?.params ?? {};
    const y0 = this.floorY;
    switch (a.id) {
      case 'warden-ring':
      case 'warden-gap-ring':
        this.ring(a.ox, y0 + 0.5, a.oz, 1.8, 1.8 + (q.speed ?? 9) * 2.2, 2.2, 0xff4a9a, q.gapDeg ?? 0, a.aim);
        this.ring(a.ox, y0 + 0.08, a.oz, 1, 6, 0.45, 0xffffff);
        this.flash(a.ox, a.oy, a.oz, 1.2, 3.2, 0.25, 0xff9ac0);
        break;
      case 'warden-fan': {
        const n = Math.max(1, q.orbs ?? 5);
        const spread = (q.spreadDeg ?? 30) * DEG;
        for (let i = 0; i < n && i < TRACERS; i++) {
          const t = this.tracers[i]!;
          t.s.live = true; t.s.t = 0; t.s.dur = 0.35; t.s.a = a.aim + (n === 1 ? 0 : (i / (n - 1) - 0.5) * spread);
          t.s.x = a.ox; t.s.y = a.oy + 1.35; t.s.z = a.oz;
        }
        this.flash(a.ox + Math.sin(a.aim) * 0.9, a.oy + 1.35, a.oz + Math.cos(a.aim) * 0.9, 0.3, 1.1, 0.15, 0xfff0a0);
        break;
      }
      case 'lamp-mortar':
      case 'warden-stomp':
        for (let i = 0; i + 1 < a.n; i += 2) this.impact(a.points[i]!, a.points[i + 1]!, q.radius ?? 2.5);
        break;
      case 'mind-rivets': {
        const c = this.c.setHex(0xffd070);
        for (let k = 0; k < 7; k++) {
          // Spent rivets jump off the arm.
          this.fx.chunks.spawn(a.ox + Math.sin(a.aim) * 2.5, a.oy + 1.2, a.oz + Math.cos(a.aim) * 2.5, (Math.random() - 0.5) * 4, 3 + Math.random() * 3, (Math.random() - 0.5) * 4, 0.12, 0.12, 0.22, c, 1.5);
        }
        break;
      }
      case 'mind-overload':
        this.burstRing(a, q.gapDeg ?? 30);
        break;
      case 'mind-slam': {
        const x = a.points[0] ?? a.ox, z = a.points[1] ?? a.oz;
        const r = q.radius ?? 3.5;
        this.ring(x, y0 + 0.1, z, r * 0.5, r * 1.15, 0.35, 0xffffff);
        this.ring(x, y0 + 0.5, z, r, r + 5 * 2.5, 2.5, 0xff5030);
        this.flash(x, y0 + 0.5, z, 1, r, 0.2, 0xffb080);
        this.c.setRGB(0.45, 0.42, 0.4);
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2;
          this.fx.smoke.spawn(x + Math.sin(ang) * r, y0 + 0.3, z + Math.cos(ang) * r, Math.sin(ang) * 3, 0.8, Math.cos(ang) * 3, this.c, 1.1, 0.9, -0.2, 1.2, 2.2);
        }
        this.c.setRGB(0.3, 0.3, 0.32);
        for (let k = 0; k < 8; k++) {
          const ang = Math.random() * Math.PI * 2;
          this.fx.chunks.spawn(x + Math.sin(ang) * r * 0.6, y0 + 0.3, z + Math.cos(ang) * r * 0.6, Math.sin(ang) * 4, 5 + Math.random() * 4, Math.cos(ang) * 4, 0.3, 0.2, 0.3, this.c, 1.8);
        }
        break;
      }
      case PHASE_BURST_ID:
        this.burstRing(a, 60);
        this.flash(a.ox, a.oy, a.oz, 1.5, 4.5, 0.35, 0xffffff);
        break;
      default:
        break;
    }
  }

  private burstRing(a: Active, gapDeg: number): void {
    this.ring(a.ox, this.floorY + 0.5, a.oz, 1.8, 1.8 + 8 * 2.4, 2.4, this.look === 'foundry-mind' ? 0xff5a2a : this.look === 'lamplighter' ? 0xff8a20 : 0xff4a9a, gapDeg, a.aim);
    this.ring(a.ox, this.floorY + 0.08, a.oz, 1, 5, 0.4, 0xffffff);
  }

  /** A mortar shell lands: a fire burst, a flash, a smouldering scorch. */
  private impact(x: number, z: number, r: number): void {
    const y = this.floorY;
    this.flash(x, y + 0.6, z, 0.6, r * 0.9, 0.22, 0xffa040);
    this.ring(x, y + 0.08, z, r * 0.4, r * 1.1, 0.3, 0xffd080);
    this.patch(x, z, r * 0.85, SCORCH_S, 0xff5a10);
    this.c.setRGB(1, 0.55, 0.15);
    for (let k = 0; k < 16; k++) {
      const ang = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 6;
      this.fx.sparks.spawn(x, y + 0.3, z, Math.sin(ang) * sp, 3 + Math.random() * 6, Math.cos(ang) * sp, this.c, 0.5 + Math.random() * 0.3, 0.14, 9, 1.2);
    }
    this.c.setRGB(0.14, 0.12, 0.11);
    for (let k = 0; k < 3; k++) this.fx.smoke.spawn(x, y + 0.5, z, (Math.random() - 0.5) * 2, 1.6, (Math.random() - 0.5) * 2, this.c, 1.3, r * 0.45, -0.2, 1, 2.4);
  }

  // ------------------------------------------------------------ per frame

  /**
   * Advances everything by `dt`. `anchor` reads the live boss rig's anchors (lantern,
   * muzzles, eye, mortar mouths, core); `boss` is its body centre (null when gone).
   */
  update(dt: number, anchor: AnchorFn, boss: THREE.Vector3 | null): void {
    this.time += dt;
    this.hideFrame();
    const tl = this.tell, ac = this.act;
    if (tl.live) { tl.t += dt; if (tl.t > tl.dur + 0.2) tl.live = false; }
    if (ac.live) { ac.t += dt; if (ac.t > ac.dur + 0.1) ac.live = false; }
    if (tl.live) this.drawTell(tl, anchor);
    if (ac.live) this.drawAct(ac, dt, anchor, boss);
    this.stepShells(dt);
    this.stepTimed(dt);
    this.halo.visible = this.lit && anchor('lantern', this.v);
    if (this.halo.visible) {
      const fl = 1 + 0.08 * Math.sin(this.time * 23) + 0.05 * Math.sin(this.time * 37);
      this.halo.position.copy(this.v);
      this.halo.scale.setScalar(3.4 * fl);
      (this.halo.material as THREE.SpriteMaterial).opacity = Math.min(PUFF_PEAK, 0.8) * puffNearFade(this.v.distanceTo(this.eye) - 1.7);
    }
  }

  private hideFrame(): void {
    for (let i = 0; i < BEAMS; i++) this.beams[i]!.m.visible = false;
    this.bi = 0;
    for (const j of this.jet) j.m.visible = false;
    for (const l of this.links) l.visible = false;
    this.lantern.visible = false;
    this.press.visible = false;
    this.shadow.visible = false;
    this.arc.visible = false;
    this.column.visible = false;
    const last = this.flashes[FLASHES - 1]!;
    if (!last.s.live) last.m.visible = false;
  }

  /** A beam box from (x, y, z) along yaw `a` (pitch `p`, + up), `len` long, w wide, h high. */
  private beam(x: number, y: number, z: number, a: number, len: number, w: number, h: number, col: number, op: number, p = 0): void {
    if (this.bi >= BEAMS) return;
    const b = this.beams[this.bi++]!;
    b.m.visible = true;
    b.m.position.set(x, y, z);
    b.m.rotation.set(-p, a, 0, 'YXZ');
    b.m.scale.set(w, h, len);
    b.mat.color.setHex(col);
    b.mat.opacity = op;
  }

  private drawTell(a: Active, anchor: AnchorFn): void {
    const u = Math.min(1, a.t / a.dur);
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 18);
    const y0 = this.floorY;
    switch (a.id) {
      case 'warden-ring':
      case 'warden-gap-ring':
      case 'mind-overload':
      case PHASE_BURST_ID: {
        // A column of light rising round the boss as it charges.
        this.column.visible = true;
        const r = this.look === 'foundry-mind' ? 2.6 : 2.0;
        this.column.position.set(a.ox, y0, a.oz);
        this.column.scale.set(r * (1.15 - 0.15 * u), 2 + 5 * u, r * (1.15 - 0.15 * u));
        this.columnMat.color.setHex(this.look === 'foundry-mind' ? 0xff5a2a : this.look === 'lamplighter' ? 0xff8a20 : 0xff4a9a);
        this.columnMat.opacity = (0.08 + 0.22 * u) * pulse;
        if (a.id === 'mind-overload' && anchor('core', this.v)) {
          const beat = Math.max(0, Math.sin(u * 3 * Math.PI)) ** 4 * (0.4 + 0.6 * u);
          this.flashAt(this.v, 0.6 + 1.2 * beat, 0x9ff8ff, 0.25 + 0.5 * beat);
        }
        break;
      }
      case 'warden-fan': {
        // A thin laser from the eye along the locked aim, blinking faster as it nears.
        if (!anchor('eye', this.v)) break;
        const blink = Math.sin(this.time * (10 + 30 * u)) > -0.2 ? 1 : 0.3;
        const dx = Math.sin(a.aim), dz = Math.cos(a.aim);
        // Pitched down to touch the floor just short of the player (never through the camera).
        const run = Math.max(4, Math.min(18, Math.hypot(this.eye.x - this.v.x, this.eye.z - this.v.z) - 1.2));
        const drop = this.v.y - y0 - 0.05;
        const p = -Math.atan2(drop, run);
        const len = Math.hypot(drop, run);
        this.beam(this.v.x + dx * 0.2, this.v.y, this.v.z + dz * 0.2, a.aim, len, 0.03 + 0.03 * u, 0.03 + 0.03 * u, 0xffe04a, 0.9 * blink, p);
        this.beam(this.v.x + dx * 0.2, this.v.y, this.v.z + dz * 0.2, a.aim, len, 0.14, 0.14, 0xff4a20, 0.12 + 0.12 * u, p);
        this.flashAt(this.v.set(this.v.x + dx * run, y0 + 0.1, this.v.z + dz * run), 0.25 + 0.2 * u, 0xffe04a, 0.6 * blink);
        break;
      }
      case 'warden-spiral': {
        const q = BOSS_PATTERNS.get(a.id)?.params ?? {};
        const ang = spiralAngle(a.aim, q, 0) - (1 - u) * 1.2;
        for (const k of [0, Math.PI]) this.beam(a.ox, y0 + 0.07, a.oz, ang + k, 3 + 9 * u, 0.25, 0.04, 0xff4a9a, 0.3 + 0.5 * u * pulse);
        break;
      }
      case 'warden-sweep':
      case 'lamp-sweep':
        this.arc.visible = true;
        this.arcMat.opacity = (a.id === 'lamp-sweep' ? 0.06 + 0.1 * u : 0.08 + 0.16 * u) * pulse;
        if (a.id === 'lamp-sweep' && anchor('lantern', this.v) && Math.random() < 0.5) {
          this.c.setHex(0xffd080);
          this.fx.sparks.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, this.c, 0.3, 0.06, -1, 1, 0.3);
        }
        break;
      case 'lamp-toss':
        if (anchor('lantern', this.v)) this.flashAt(this.v, 0.5 + 0.5 * u, 0xffffff, 0.2 + 0.5 * u * pulse);
        break;
      case 'lamp-trail':
        if (Math.random() < 0.6) {
          this.c.setHex(0xff7a20);
          this.fx.sparks.spawn(a.ox + (Math.random() - 0.5) * 1.2, y0 + 0.15, a.oz + (Math.random() - 0.5) * 1.2, 0, 1 + Math.random() * 2, 0, this.c, 0.4, 0.1, -1, 1, 0.4);
        }
        break;
      case 'mind-lattice':
        if (anchor('core', this.v)) this.flashAt(this.v, 0.7 + 0.6 * u, 0xff6a5a, 0.15 + 0.35 * u * pulse);
        break;
      case 'mind-rivets': {
        if (anchor('muzzle', this.v)) this.flashAt(this.v, 0.2 + 0.35 * u, 0xffd070, 0.3 + 0.6 * u * pulse);
        break;
      }
      case 'mind-slam': {
        // The press hangs high over the target and sinks; its shadow sharpens under it.
        const x = a.points[0] ?? a.ox, z = a.points[1] ?? a.oz;
        const r = BOSS_PATTERNS.get(a.id)?.params.radius ?? 3.5;
        this.press.visible = true;
        this.press.position.set(x, y0 + 9 - 4 * u * u, z);
        this.press.rotation.set(0, a.aim, 0);
        this.press.scale.setScalar(r / 1.6);
        this.pressFade(r);
        this.pressGlow.color.setHex(0xff3a2a).multiplyScalar(0.5 + 0.5 * pulse * u);
        this.shadow.visible = true;
        this.shadow.position.set(x, y0 + 0.04, z);
        this.shadow.scale.setScalar(r * (1.6 - 0.5 * u));
        this.shadowMat.opacity = 0.35 + 0.5 * u;
        break;
      }
      default:
        break;
    }
  }

  private drawAct(a: Active, dt: number, anchor: AnchorFn, boss: THREE.Vector3 | null): void {
    const q = BOSS_PATTERNS.get(a.id)?.params ?? {};
    const y0 = this.floorY;
    const s = a.t;
    switch (a.id) {
      case 'warden-spiral': {
        const every = q.every ?? 0.12;
        const ang = spiralAngle(a.aim, q, s / every);
        for (const k of [0, Math.PI]) {
          this.beam(a.ox, a.oy - 0.55, a.oz, ang + k, 12, 0.12, 0.12, 0xffc0e0, 0.6);
          this.beam(a.ox, y0 + 0.07, a.oz, ang + k, 12, 0.6, 0.03, 0xff4a9a, 0.35);
        }
        break;
      }
      case 'warden-sweep': {
        const ang = sweepAngle(a.aim, q, s);
        this.arc.visible = true;
        this.arcMat.opacity = 0.08;
        this.beam(a.ox, a.oy - 0.55, a.oz, ang, 14, 0.14, 0.14, 0xffe0f0, 0.8);
        this.beam(a.ox, a.oy - 0.55, a.oz, ang, 14, 0.7, 0.7, 0xff4a9a, 0.25);
        break;
      }
      case 'lamp-sweep': {
        const u = s / Math.max(0.05, a.dur);
        const ang = beamAngle(a.aim, q, u);
        const range = q.range ?? 14;
        const ok = anchor('lantern', this.v);
        if (!ok) this.v.set(a.ox, a.oy + 1.35, a.oz);
        const drop = this.v.y - (y0 + 0.4);
        const pitch = -Math.atan2(drop, range);
        const len = Math.hypot(range, drop);
        const flick = 0.85 + 0.15 * Math.sin(this.time * 47) * Math.sin(this.time * 13);
        const grow = Math.min(1, s / 0.12);
        for (let i = 0; i < this.jet.length; i++) {
          const j = this.jet[i]!;
          j.m.visible = true;
          j.m.position.copy(this.v);
          j.m.rotation.set(-pitch, ang, 0, 'YXZ');
          j.m.scale.set(flick * (1 + 0.08 * i), flick * (1 + 0.08 * i), len * grow);
          j.mat.opacity = [0.35, 0.55, 0.9][i]! * flick;
        }
        // Scorch along the floor where the flame rakes, and embers off it.
        if (Math.random() < dt * 30) {
          const d = 2 + Math.random() * (range - 2);
          const px = a.ox + Math.sin(ang) * d, pz = a.oz + Math.cos(ang) * d;
          this.patch(px, pz, 0.9 + Math.random() * 0.6, 0.6, 0xff4a10);
          this.c.setRGB(1, 0.6 + Math.random() * 0.3, 0.2);
          this.fx.sparks.spawn(px, y0 + 0.4, pz, (Math.random() - 0.5) * 3, 2 + Math.random() * 3, (Math.random() - 0.5) * 3, this.c, 0.45, 0.16, -1.5, 1, 0.5);
        }
        break;
      }
      case 'lamp-trail': {
        // Embers drop behind the stride (the sim's fuses: every 0.25 s at the boss).
        a.emit -= dt;
        if (a.emit <= 0 && boss) {
          a.emit += 0.25;
          this.patch(boss.x, boss.z, (q.width ?? 1.6) / 2 + 0.4, EMBER_BURN_S + EMBER_FADE_S, 0xff6a1a);
        }
        break;
      }
      case 'lamp-toss': {
        // Out along the aim on its chain, then hauled back to the hook.
        const speed = q.speed ?? 16;
        const out = a.dur * LANTERN_OUT_FRAC;
        const back = a.dur - out;
        const d = s < out ? speed * s : speed * out * (1 - Math.min(1, (s - out) / Math.max(0.05, back)) ** 2);
        const hx = a.ox + Math.sin(a.aim) * 0.5, hz = a.oz + Math.cos(a.aim) * 0.5, hy = a.oy + 2.9;
        // It rides on the sim's heavy orb (launched 1.5 m out at the boss's height), then is hauled back.
        const lx = a.ox + Math.sin(a.aim) * (1.5 + d), lz = a.oz + Math.cos(a.aim) * (1.5 + d);
        const ly = a.oy + (s < out ? 0 : 1.35 * Math.min(1, (s - out) / Math.max(0.05, back)));
        this.lantern.visible = true;
        this.lantern.position.set(lx, ly, lz);
        this.lantern.rotation.set(s * 9, a.aim, s * 4);
        this.lanternGlass.color.setHex(0xffffff).lerp(this.c.setHex(0xffb040), Math.min(1, s * 2));
        this.flashAt(this.lantern.position, 0.9, 0xffa040, 0.35);
        // The chain sags between the hook and the lantern.
        const n = this.links.length;
        for (let i = 0; i < n; i++) {
          const f = (i + 0.5) / n;
          const m = this.links[i]!;
          m.visible = true;
          m.position.set(hx + (lx - hx) * f, hy + (ly - hy) * f - Math.sin(f * Math.PI) * Math.min(1.2, d * 0.05), hz + (lz - hz) * f);
          m.rotation.set(0, a.aim, i * 0.8);
        }
        if (Math.random() < 0.7) {
          this.c.setRGB(1, 0.6, 0.2);
          this.fx.sparks.spawn(lx, ly, lz, (Math.random() - 0.5), Math.random(), (Math.random() - 0.5), this.c, 0.35, 0.12, -1, 1.5, 0.3);
        }
        break;
      }
      case 'mind-lattice': {
        const n = Math.max(1, q.lines ?? 3);
        const grow = Math.min(1, s / 0.18);
        const fade = 1 - Math.max(0, (s - (a.dur - 0.2)) / 0.2);
        for (let i = 0; i < n; i++) {
          const ang = latticeAngle(a.aim, q, i, s);
          const x0 = a.ox - Math.sin(ang) * 30, z0 = a.oz - Math.cos(ang) * 30;
          // A thin hot beam and a bright floor line in the warning colour; the glow is faint and fades as the beam
          // nears the eye, so a beam sweeping past the player is a line to step over, never a red screen.
          const near = latticeNearFade(this.eye.x - a.ox, this.eye.z - a.oz, ang);
          this.beam(x0, y0 + 0.6, z0, ang, 60, 0.05 + 0.07 * grow, 0.05 + 0.07 * grow, 0xfff0f6, 0.85 * fade * near);
          this.beam(x0, y0 + 0.6, z0, ang, 60, 0.18 + 0.12 * grow, 0.18 + 0.12 * grow, WARN_COLOR, 0.12 * fade * near);
          this.beam(x0, y0 + 0.04, z0, ang, 60, 0.3 + 0.4 * grow, 0.03, WARN_COLOR, 0.65 * fade);
        }
        if (anchor('core', this.v)) this.flashAt(this.v, 1.2, 0xff6a5a, 0.45 * fade);
        break;
      }
      case 'mind-rivets': {
        if (s < 0.12 && anchor('muzzle', this.v)) {
          this.flashAt(this.v, 0.9 * (1 - s / 0.12), 0xffe0a0, 1);
          if (Math.random() < 0.6) {
            this.c.setRGB(0.3, 0.3, 0.32);
            this.fx.smoke.spawn(this.v.x, this.v.y, this.v.z, (Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2, this.c, 0.8, 0.4, -0.2, 1, 2);
          }
        }
        break;
      }
      case 'mind-slam': {
        // The press is down for a beat, then hauled back up.
        const x = a.points[0] ?? a.ox, z = a.points[1] ?? a.oz;
        const r = q.radius ?? 3.5;
        const up = Math.max(0, (s - 0.3) / 0.3);
        this.press.visible = up < 1;
        this.press.position.set(x, y0 + 0.4 + 9 * up * up, z);
        this.press.rotation.set(0, a.aim, 0);
        this.press.scale.setScalar(r / 1.6);
        this.pressFade(r);
        this.pressGlow.color.setHex(0xff3a2a);
        break;
      }
      case 'mind-overload': {
        // Rings follow 0.6 s apart (the sim's RING_GAP_S), each with a core flare.
        const rings = Math.max(1, q.rings ?? 1);
        a.emit -= dt;
        if (a.emit <= -0.6 + 1e-6 && Math.round(s / 0.6) < rings) { a.emit += 0.6; this.burstRing(a, q.gapDeg ?? 30); }
        if (anchor('core', this.v)) this.flashAt(this.v, 1.0 + 0.6 * Math.max(0, Math.cos((s / 0.6) * Math.PI * 2)) ** 6, 0xe8ffff, 0.6);
        break;
      }
      default:
        break;
    }
  }

  /** A flash ball drawn this frame only (from the beam pool's spare flashes: uses a ring-free flash slot). */
  private flashAt(p: THREE.Vector3, r: number, col: number, op: number): void {
    // Reuses the last flash slot as a per-frame glow (the one-shot flashes use the others first).
    const f = this.flashes[FLASHES - 1]!;
    if (f.s.live) return;
    f.m.visible = true;
    f.m.position.copy(p);
    f.m.scale.setScalar(2.4 * r);
    f.mat.color.setHex(col);
    f.mat.opacity = Math.min(PUFF_PEAK, op) * puffNearFade(p.distanceTo(this.eye) - r);
  }

  private stepShells(dt: number): void {
    for (const sh of this.shells) {
      const s = sh.s;
      if (!s.live) { sh.g.visible = false; continue; }
      s.t += dt;
      const u = s.t / s.dur;
      if (u < 0) { sh.g.visible = false; continue; }
      if (u >= 1) { s.live = false; sh.g.visible = false; continue; }
      // A ballistic arc from the chimneys to the landing point, apex s.a over the line.
      const x = s.x + (sh.tx - s.x) * u, z = s.z + (sh.tz - s.z) * u;
      const y = s.y + (this.floorY + 0.2 - s.y) * u + 4 * s.a * u * (1 - u);
      const vx = sh.tx - s.x, vz = sh.tz - s.z;
      const vy = (this.floorY + 0.2 - s.y) + 4 * s.a * (1 - 2 * u);
      sh.g.visible = true;
      sh.g.position.set(x, y, z);
      this.w.set(vx, vy, vz).normalize();
      sh.g.quaternion.setFromUnitVectors(this.z, this.w);
      this.c.setRGB(1, 0.5 + Math.random() * 0.3, 0.15);
      this.fx.sparks.spawn(x, y, z, 0, 0.5, 0, this.c, 0.35, 0.18, 0, 1, 0.2);
      if (Math.random() < 0.3) { this.c.setRGB(0.15, 0.13, 0.12); this.fx.smoke.spawn(x, y, z, 0, 0.3, 0, this.c, 0.8, 0.3, 0, 1, 2); }
    }
  }

  private stepTimed(dt: number): void {
    for (const r of this.rings) {
      const s = r.s;
      if (!s.live) { r.m.visible = false; continue; }
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) { s.live = false; r.m.visible = false; continue; }
      const rad = s.a + (s.b - s.a) * u;
      r.m.visible = true;
      r.m.position.set(s.x, s.y, s.z);
      r.m.scale.set(rad, 1, rad);
      r.mat.color.setHex(s.col);
      r.mat.opacity = (1 - u) * (1 - u) * 0.9;
    }
    for (let i = 0; i < FLASHES; i++) {
      const f = this.flashes[i]!;
      const s = f.s;
      if (!s.live) { if (i < FLASHES - 1) f.m.visible = false; continue; }
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) { s.live = false; f.m.visible = false; continue; }
      const r = s.a + (s.b - s.a) * Math.sqrt(u);
      const dist = Math.hypot(s.x - this.eye.x, s.y - this.eye.y, s.z - this.eye.z);
      f.m.visible = true;
      f.m.position.set(s.x, s.y, s.z);
      f.m.scale.setScalar(2.4 * r * blastDrawScale(r, dist));
      f.mat.color.setHex(s.col);
      f.mat.opacity = PUFF_PEAK * (1 - u) * puffNearFade(dist - r);
    }
    for (const p of this.patches) {
      const s = p.s;
      if (!s.live) { p.m.visible = false; continue; }
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) { s.live = false; p.m.visible = false; continue; }
      p.m.visible = true;
      p.m.position.set(s.x, s.y, s.z);
      p.m.scale.setScalar(s.a * (0.9 + 0.1 * Math.sin(this.time * 9 + s.x)));
      p.mat.color.setHex(s.col);
      // Burning hot, then smouldering down to nothing.
      p.mat.opacity = (u < 0.15 ? 1 : 1 - (u - 0.15) / 0.85) * (0.75 + 0.25 * Math.sin(this.time * 13 + s.z));
      if (Math.random() < dt * 6 * (1 - u)) {
        this.c.setRGB(1, 0.45 + Math.random() * 0.3, 0.1);
        this.fx.sparks.spawn(s.x + (Math.random() - 0.5) * s.a, s.y + 0.1, s.z + (Math.random() - 0.5) * s.a, 0, 1.5 + Math.random() * 2, 0, this.c, 0.5, 0.12, -1.5, 1, 0.3);
      }
    }
    for (const tr of this.tracers) {
      const s = tr.s;
      if (!s.live) { tr.m.visible = false; continue; }
      s.t += dt;
      const u = s.t / s.dur;
      if (u >= 1) { s.live = false; tr.m.visible = false; continue; }
      const d = 1 + 30 * u;
      tr.m.visible = true;
      tr.m.position.set(s.x + Math.sin(s.a) * d, s.y - u * 1.5, s.z + Math.cos(s.a) * d);
      tr.m.rotation.set(0, s.a, 0);
      tr.m.scale.set(0.08, 0.08, 2.5);
      tr.mat.opacity = 1 - u;
    }
  }
}

/**
 * A lattice beam's glow near the eye: 1 when the beam's line passes LATTICE_NEAR_M or farther from the eye (dx, dz from
 * the beam's origin, yaw `ang`), down to LATTICE_NEAR_MIN when it passes through it.
 */
export const LATTICE_NEAR_M = 2;
export const LATTICE_NEAR_MIN = 0.15;
export function latticeNearFade(dx: number, dz: number, ang: number): number {
  const d = Math.abs(dx * Math.cos(ang) - dz * Math.sin(ang));
  return LATTICE_NEAR_MIN + (1 - LATTICE_NEAR_MIN) * Math.min(1, Math.max(0, (d - 0.3) / (LATTICE_NEAR_M - 0.3)));
}
