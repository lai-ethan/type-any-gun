// The player's companions drawn (sim/companions.ts): a model per companion from
// critters.ts COMPANION_MODELS, keyed by its kind string, pooled by id; a pop-in
// with sparks when one arrives and a fizzle when it goes. Orbs draw ORB_COUNT
// shield orbs circling at the companion's angle. Wiring is one line in the frame:
//   companions.sync(companionsOf(sim), dt)
// (and `companions.setAccent(hex)` when the gun changes, optional).
// The critter models are toy-sized, so the pet, drone and turret are drawn COMPANION_SCALE
// times larger and carry a bobbing accent marker overhead (and the walkers a faint ground
// ring), so a companion reads as the player's at 5-15 m.

import * as THREE from 'three';
import { ORB_COUNT, ORB_RADIUS_M } from '../../sim/companions';
import type { Vec3 } from '../../sim/types';
import { COMPANION_MODELS, companionVariant } from './critters';
import { playerTypedNow, shownCompanionNow } from './gunfamily';
import { sharedFx, type SharedFx } from './particles';

/** What the layer reads of a companion (sim/companions.ts Companion). */
export interface CompanionView { id: number; kind: string; pos: Vec3; lifeS: number; angle: number }

interface Live { kind: string; model: { build: (a: THREE.Color) => THREE.Group; animate: (g: THREE.Group, t: number, dt: number, moving: boolean) => void; flyer: boolean }; group: THREE.Group; parts: THREE.Group[]; t: number; seen: number; lx: number; lz: number; yaw: number;
  marker: THREE.Mesh | null; ring: THREE.Mesh | null; top: number }

/** How much larger than the critter model each companion kind is drawn. */
export const COMPANION_SCALE: Readonly<Record<string, number>> = { pet: 1.8, drone: 1.8, turret: 1.3, decoy: 1.15 };
/** Kinds that carry the overhead marker. */
const MARKED = new Set(['pet', 'drone', 'turret']);
const MARK_GEO = new THREE.OctahedronGeometry(0.11, 0);
const RING_GEO = new THREE.RingGeometry(0.42, 0.52, 24).rotateX(-Math.PI / 2);

/** Seconds of the pop-in, and of the fade before a companion's life runs out. */
export const COMPANION_POP_S = 0.35;
export const COMPANION_FADE_S = 0.5;

export class CompanionLayer {
  private readonly live = new Map<number, Live>();
  private readonly fx: SharedFx;
  private readonly accent = new THREE.Color(0x7df9ff);
  private frame = 0;
  private readonly c = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    this.fx = sharedFx(scene);
  }

  /** The summoning gun's accent (gunmats.accentOf); applies to companions built from now on. */
  setAccent(hex: number): void {
    this.accent.setHex(hex);
  }

  get count(): number { return this.live.size; }

  sync(list: readonly CompanionView[], dt: number): void {
    this.frame++;
    for (const c of list) {
      let l = this.live.get(c.id);
      // What the player named follows them: a pet typed as a dog, a golden retriever or a shark is drawn as one.
      const model = (l ? l.model : COMPANION_MODELS.get(companionVariant(c.kind, playerTypedNow(), shownCompanionNow()))) ?? COMPANION_MODELS.get(c.kind);
      if (!model) continue;
      if (!l) {
        const group = new THREE.Group();
        const n = c.kind === 'orbs' ? ORB_COUNT : 1;
        const parts: THREE.Group[] = [];
        for (let i = 0; i < n; i++) { const m = model.build(this.accent); group.add(m); parts.push(m); }
        const k = COMPANION_SCALE[c.kind] ?? 1;
        let marker: THREE.Mesh | null = null, ring: THREE.Mesh | null = null, top = 0;
        if (MARKED.has(c.kind)) {
          const box = new THREE.Box3().setFromObject(parts[0]!);
          top = (Number.isFinite(box.max.y) ? box.max.y : 0.5) * k;
          marker = new THREE.Mesh(MARK_GEO, new THREE.MeshBasicMaterial({ color: this.accent.clone() }));
          group.add(marker);
          if (!model.flyer) {
            ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: this.accent.clone(), transparent: true, opacity: 0.3,
              depthWrite: false, blending: THREE.AdditiveBlending }));
            ring.position.y = 0.02;
            group.add(ring);
          }
        }
        this.scene.add(group);
        l = { kind: c.kind, model, group, parts, t: 0, seen: 0, lx: c.pos[0], lz: c.pos[2], yaw: 0, marker, ring, top };
        this.live.set(c.id, l);
        this.puff(c.pos, 14);
      }
      l.seen = this.frame;
      l.t += dt;
      const dx = c.pos[0] - l.lx, dz = c.pos[2] - l.lz;
      l.lx = c.pos[0]; l.lz = c.pos[2];
      const moving = dt > 0 && Math.hypot(dx, dz) / dt > 0.5;
      if (moving) l.yaw = Math.atan2(dx, dz);
      const pop = Math.min(1, l.t / COMPANION_POP_S);
      const fade = Math.min(1, Math.max(0, c.lifeS / COMPANION_FADE_S));
      const s = (1 - Math.pow(1 - pop, 3)) * (0.3 + 0.7 * fade);
      if (c.kind === 'orbs') {
        l.group.position.set(0, 0, 0);
        l.parts.forEach((m, i) => {
          const a = c.angle + (i * Math.PI * 2) / ORB_COUNT;
          m.position.set(c.pos[0] + Math.cos(a) * ORB_RADIUS_M, c.pos[1], c.pos[2] + Math.sin(a) * ORB_RADIUS_M);
          m.scale.setScalar(s);
          model.animate(m, l!.t + i, dt, false);
        });
      } else {
        const m = l.parts[0]!;
        l.group.position.set(c.pos[0], c.pos[1] - (model.flyer ? 0 : 0.4), c.pos[2]);
        if (c.kind === 'pet' || c.kind === 'drone') m.rotation.y += (wrap(l.yaw - m.rotation.y)) * Math.min(1, dt * 10);
        const k = s * (COMPANION_SCALE[c.kind] ?? 1);
        m.scale.setScalar(k);
        model.animate(m, l.t, dt, moving);
        if (l.marker) {
          l.marker.position.set(0, l.top * s + 0.3 + Math.sin(l.t * 3) * 0.06, 0);
          l.marker.rotation.y = l.t * 2;
          l.marker.scale.setScalar(s);
        }
        if (l.ring) l.ring.scale.setScalar(s * (COMPANION_SCALE[c.kind] ?? 1));
      }
    }
    for (const [id, l] of this.live) {
      if (l.seen === this.frame) continue;
      this.puff([l.group.position.x, l.group.position.y + 0.4, l.group.position.z], 10);
      drop(l);
      this.live.delete(id);
    }
  }

  clear(): void {
    for (const l of this.live.values()) drop(l);
    this.live.clear();
  }

  private puff(p: Vec3 | readonly number[], n: number): void {
    this.c.copy(this.accent);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      this.fx.sparks.spawn(p[0]!, p[1]! + 0.2, p[2]!, Math.cos(a) * 2.5, 1 + Math.random() * 3, Math.sin(a) * 2.5, this.c, 0.4, 0.08, 4, 1.5);
    }
  }
}

function drop(l: Live): void {
  l.group.removeFromParent();
  for (const m of [l.marker, l.ring]) if (m) (m.material as THREE.Material).dispose();
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
