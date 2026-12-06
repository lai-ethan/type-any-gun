// The sim's matter parts (sim/matter.ts), drawn: puddles on the floor, lingering gas
// clouds, stink rings that keep enemies away, the creatures shots turn into, goo blobs
// stuck on glued enemies, and a beat for each matter event (a knock-down's dust, a
// shatter's shards, a bite's chomp, a slam's ring, a patch going up in flames).
// The enemy poses for the new statuses (tipped over, glued, rooted, blinded, slipping,
// poisoned) are registered here with rigmotion.registerEnemyState.
//
// Puddles and clouds share matterfx.ts's pools: the sim's patches own the slots right
// after the zone slots (PATCH_PUDDLE_SLOTS / PATCH_CLOUD_SLOTS), so impacts never
// steal them. Importing this file registers the poses.

import * as THREE from 'three';
import { encodeModel } from '../../recipe/model';
import { MAX_CLOUDS, MAX_CRITTERS, MAX_PUDDLES, type Critter, type Patch } from '../../sim/matter';
import type { SimEvent, Target, Vec3 } from '../../sim/types';
import { descriptorModel } from './conceptlook';
import { matterFx, type MatterFx } from './matterfx';
import { sharedFx, type SharedFx } from './particles';
import { impactFx } from './impacts';
import { registerEnemyState } from './rigmotion';
import { ModelLayer } from './shotmesh';
import { FALLBACK_MODEL, type ShotModel } from './shotmodels';

/** The poses of the matter statuses (Target.status keys set by sim/matter.ts). */
export const MATTER_STATES = {
  down: { status: 'down', tint: null, priority: 8, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    // Tipped over on its side, legs kicking.
    o.roll += 1.35 * w; o.y -= 0.45 * w; o.stop += w; o.limbs += 0.6 * w * Math.sin(t * 16); o.head += 0.3 * w;
  } },
  glued: { status: 'glue', tint: 0xc8a040, priority: 4, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    o.stop += 0.6 * w; o.squash -= 0.06 * w; o.shake += 0.006 * w * Math.sin(t * 20);
  } },
  rooted: { status: 'root', tint: 0xb08a30, priority: 6, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    o.stop += w; o.limbs += 0.35 * w * Math.sin(t * 22); o.pitch += 0.08 * w;
  } },
  blinded: { status: 'blind', tint: 0xfff3b0, priority: 3, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    o.head += 0.35 * w; o.yaw += 0.6 * w * Math.sin(t * 2.5); o.roll += 0.08 * w * Math.sin(t * 3.7);
  } },
  slipping: { status: 'slip', tint: null, priority: 2, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    o.roll += 0.45 * w * Math.sin(t * 9); o.limbs += 0.9 * w * Math.sin(t * 18); o.pitch -= 0.2 * w;
  } },
  poisoned: { status: 'poison', tint: 0x8cd040, priority: 2, pose: (t: number, w: number, o: import('./rigmotion').StatePose) => {
    o.shake += 0.008 * w; o.head += 0.15 * w * (1 + Math.sin(t * 4));
  } },
} as const;
for (const [name, def] of Object.entries(MATTER_STATES)) registerEnemyState(name, def);

/** Slots in matterfx's pools the sim's patches own (after the zone slots). */
export const PATCH_PUDDLE_SLOTS = MAX_PUDDLES;
export const PATCH_CLOUD_SLOTS = MAX_CLOUDS;
/** Goo blobs drawn on one glued enemy, at most (one per glue stack). */
export const GLUE_BLOBS = 3;
const MAX_GLUED = 12;

/** What MatterLook reads of the sim each frame. */
export interface MatterView {
  patches: readonly Patch[];
  critters: readonly Critter[];
  targets: readonly Pick<Target, 'id' | 'pos' | 'radius' | 'alive' | 'status' | 'statusPower'>[];
}

const GOO = 'blob.goo.st.-.d0b040.8a6a20';

function rand(a: number, b: number): number { return a + Math.random() * (b - a); }

/** A creature's model: its descriptor's, else a little creature in its colour. */
export function critterModel(c: Pick<Critter, 'model' | 'color'>): ShotModel {
  return descriptorModel(c.model)
    ?? descriptorModel(encodeModel({ shape: 'creature', material: 'flesh', alive: true, colours: [c.color, c.color] }))
    ?? FALLBACK_MODEL;
}

export class MatterLook {
  private readonly matter: MatterFx;
  private readonly shared: SharedFx;
  private readonly layer: ModelLayer;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly y = new THREE.Vector3(0, 1, 0);
  private time = 0;
  private wisp = 0;
  private frame = 0;
  /** Which patch id holds each puddle / cloud slot (-1: free), and the frame it was last seen. */
  private readonly puddleIds = new Int32Array(PATCH_PUDDLE_SLOTS).fill(-1);
  private readonly puddleSeen = new Int32Array(PATCH_PUDDLE_SLOTS);
  private readonly cloudIds = new Int32Array(PATCH_CLOUD_SLOTS).fill(-1);
  private readonly cloudSeen = new Int32Array(PATCH_CLOUD_SLOTS);

  constructor(private readonly scene: THREE.Scene) {
    this.matter = matterFx(scene);
    this.shared = sharedFx(scene);
    this.layer = new ModelLayer(scene, MAX_CRITTERS + MAX_GLUED * GLUE_BLOBS, 2);
  }

  /** Draws the sim's patches, creatures and glue for this frame. Call once a frame. */
  sync(sim: MatterView, dt: number): void {
    this.time += dt;
    this.wisp += dt;
    const emit = this.wisp >= 0.06;
    if (emit) this.wisp = 0;
    this.frame++;
    for (const p of sim.patches) {
      if (p.kind === 'puddle') {
        const i = this.slotFor(this.puddleIds, this.puddleSeen, p.id);
        if (i >= 0) this.matter.patchPuddle(i, p.pos, p.radius * 2, this.c.set(p.color), p.life - p.age);
        if (p.fuel && emit && Math.random() < 0.3) this.glint(p);
      } else if (p.kind === 'cloud') {
        const i = this.slotFor(this.cloudIds, this.cloudSeen, p.id);
        if (i >= 0) this.matter.patchCloud(i, p.pos, p.radius, this.c.set(p.color), p.life - p.age);
      } else if (p.kind === 'repel' && emit) {
        this.stinkRing(p);
      }
    }
    // Patches gone this frame free their slots.
    for (let i = 0; i < PATCH_PUDDLE_SLOTS; i++) if (this.puddleSeen[i] !== this.frame && this.puddleIds[i] !== -1) { this.puddleIds[i] = -1; this.matter.patchPuddle(i, null); }
    for (let i = 0; i < PATCH_CLOUD_SLOTS; i++) if (this.cloudSeen[i] !== this.frame && this.cloudIds[i] !== -1) { this.cloudIds[i] = -1; this.matter.patchCloud(i, null); }

    this.layer.begin();
    for (const c of sim.critters) this.critter(c);
    let glued = 0;
    for (const t of sim.targets) {
      if (!t.alive || !(t.status.glue! > 0 || t.status.root! > 0) || glued >= MAX_GLUED) continue;
      glued++;
      this.glue(t);
    }
    this.layer.end();
  }

  /** The slot patch `id` keeps (a free one when it is new; -1 when none is free). */
  private slotFor(ids: Int32Array, seen: Int32Array, id: number): number {
    let free = -1;
    for (let i = 0; i < ids.length; i++) {
      if (ids[i] === id) { seen[i] = this.frame; return i; }
      if (free < 0 && ids[i] === -1) free = i;
    }
    if (free >= 0) { ids[free] = id; seen[free] = this.frame; }
    return free;
  }

  /** A creature: its model hopping along, facing where it runs. */
  private critter(c: Critter): void {
    const model = critterModel(c);
    const hop = Math.abs(Math.sin(this.time * 9 + c.id));
    const yaw = Math.atan2(c.facing[0], c.facing[2]);
    const r = 0.32;
    this.q.setFromAxisAngle(this.y, yaw);
    this.v.set(c.pos[0], c.pos[1] + r + hop * 0.15, c.pos[2]);
    // Bites when it gets there: a quick lunge squash.
    const bite = c.biteS > 0 ? 1 + 0.25 * Math.sin(this.time * 40) : 1;
    this.m.compose(this.v, this.q, this.s.set(r, r * (1 - 0.08 * hop), r * bite));
    this.layer.add(model, this.m, this.white);
  }

  /** Goo blobs stuck on a glued enemy, one per stack (all three once rooted). */
  private glue(t: MatterView['targets'][number]): void {
    const model = descriptorModel(GOO) ?? FALLBACK_MODEL;
    const n = t.status.root! > 0 ? GLUE_BLOBS : Math.max(1, Math.min(GLUE_BLOBS, t.statusPower.glueN ?? 1));
    for (let i = 0; i < n; i++) {
      const a = t.id * 1.7 + i * 2.3;
      const h = -0.3 + 0.35 * i;
      const r = t.radius * 0.38 * (1 + 0.06 * Math.sin(this.time * 3 + i));
      this.v.set(t.pos[0] + Math.cos(a) * t.radius * 0.8, t.pos[1] + h * t.radius, t.pos[2] + Math.sin(a) * t.radius * 0.8);
      this.q.setFromAxisAngle(this.y, a);
      this.m.compose(this.v, this.q, this.s.set(r, r * 0.8, r));
      this.layer.add(model, this.m, this.white);
    }
    if (Math.random() < 0.05) {
      this.c.set('#d0b040');
      this.shared.sparks.spawn(t.pos[0], t.pos[1] - t.radius * 0.5, t.pos[2], 0, -0.3, 0, this.c, 0.6, 0.05, 9, 0.5, 0);
    }
  }

  /** Green wisps curling up round a stink ring's edge, and a faint ring on the floor. */
  private stinkRing(p: Patch): void {
    const fx = this.shared;
    this.c.set(p.color).lerp(this.white.setRGB(0.55, 0.62, 0.2), 0.5);
    this.white.setRGB(1, 1, 1);
    for (let i = 0; i < 2; i++) {
      const a = Math.random() * Math.PI * 2;
      fx.smoke.spawn(p.pos[0] + Math.cos(a) * p.radius, p.pos[1] + 0.2, p.pos[2] + Math.sin(a) * p.radius, 0, rand(0.4, 0.8), 0, this.c, rand(0.8, 1.2), 0.35, -0.2, 1.2, 3);
    }
  }

  /** A fuel puddle's oily sheen: a glint now and then. */
  private glint(p: Patch): void {
    const a = Math.random() * Math.PI * 2, d = Math.random() * p.radius;
    this.c.setHSL(Math.random(), 0.7, 0.75);
    this.shared.sparks.spawn(p.pos[0] + Math.cos(a) * d, p.pos[1] + 0.03, p.pos[2] + Math.sin(a) * d, 0, 0.2, 0, this.c, 0.3, 0.04, 0, 3);
  }

  /** A matter event's beat. */
  onEvent(e: Extract<SimEvent, { t: 'matter' }>): void {
    const fx = this.shared;
    const [x, y, z] = e.pos;
    switch (e.kind) {
      case 'knockDown':
        this.c.setRGB(0.75, 0.7, 0.6);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          fx.smoke.spawn(x, y - 0.6, z, Math.cos(a) * 2.2, 0.3, Math.sin(a) * 2.2, this.c, rand(0.4, 0.6), 0.25, 0, 4, 2);
        }
        break;
      case 'glue':
      case 'root':
        this.c.set('#d0b040');
        for (let i = 0; i < (e.kind === 'root' ? 14 : 6); i++) fx.sparks.spawn(x, y, z, rand(-2, 2), rand(0, 2.5), rand(-2, 2), this.c, rand(0.4, 0.7), 0.07, 9, 1, 0);
        break;
      case 'shatter':
        this.c.setRGB(0.85, 0.95, 1);
        for (let i = 0; i < 12; i++) {
          const s = rand(0.03, 0.07);
          fx.chunks.spawn(x, y, z, rand(-5, 5), rand(1, 5), rand(-5, 5), s * 0.4, s, s * 1.8, this.c, rand(0.4, 0.8));
        }
        break;
      case 'ignite':
        impactFx(this.scene).fire(e.pos as Vec3, Math.max(0.8, e.radius));
        break;
      case 'blind':
        impactFx(this.scene).flare(e.pos, this.c.setRGB(1, 1, 0.85), 1.2, 0.12);
        break;
      case 'bite':
      case 'chomp':
        // Teeth: two white rows of sparks snapping together.
        this.c.setRGB(1, 1, 0.95);
        for (let i = 0; i < 6; i++) {
          fx.sparks.spawn(x + (i - 2.5) * 0.06, y + 0.15, z, 0, -3, 0, this.c, 0.12, 0.05, 0, 4);
          fx.sparks.spawn(x + (i - 2.5) * 0.06, y - 0.15, z, 0, 3, 0, this.c, 0.12, 0.05, 0, 4);
        }
        break;
      case 'eatHeal':
        this.c.setRGB(0.4, 1, 0.5);
        for (let i = 0; i < 8; i++) fx.sparks.spawn(x, y, z, rand(-0.5, 0.5), rand(1, 2), rand(-0.5, 0.5), this.c, 0.6, 0.06, -1, 2);
        break;
      case 'slam':
        impactFx(this.scene).flare(e.pos, this.c.setRGB(1, 0.95, 0.8), Math.max(1, e.radius * 0.5), 0.1);
        this.c.setRGB(0.7, 0.65, 0.55);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          fx.smoke.spawn(x, y + 0.1, z, Math.cos(a) * 6, 0.4, Math.sin(a) * 6, this.c, rand(0.4, 0.6), 0.35, 0, 4, 2);
        }
        break;
      case 'critter':
        this.c.setRGB(1, 1, 1);
        for (let i = 0; i < 6; i++) fx.smoke.spawn(x, y, z, rand(-1, 1), rand(0.3, 1.2), rand(-1, 1), this.c, rand(0.3, 0.5), 0.15, -0.3, 3, 2.5);
        break;
      default:
        break;
    }
  }

  /** Models drawn this frame (for checks). */
  get drawn(): number { return this.layer.drawn; }
}

const perScene = new WeakMap<THREE.Scene, MatterLook>();
/** The scene's matter look (made on first use). */
export function matterLook(scene: THREE.Scene): MatterLook {
  let m = perScene.get(scene);
  if (!m) { m = new MatterLook(scene); perScene.set(scene, m); }
  return m;
}
