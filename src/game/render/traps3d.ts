// Traps on the floor: one world model per trap kind, drawn wherever the sim says a trap lies.
//
//   registerTrapModel(kind, model)  a kind's model: a payload descriptor (payloadmodel.ts), a
//                                   recipe model string ("ring.metal.sh.-.8a9098.5a6068"), or a
//                                   builder returning an Object3D. Kinds are plain strings.
//   TrapLayer.sync(traps, dt)       draws the traps given (by id), pooled: a trap keeps its
//                                   object while it lies there; armed traps blink a light, and a
//                                   faint ring on the floor shows how far it reaches (bright once
//                                   armed). Shots.sync feeds it the gun's laid traps (Shot.trap).
//   trapKindOf(words)               which built-in kind a typed trap is (bear, mine, spike, glue, net).
//
// The built-in kinds: bear (a toothed jaw trap), mine (a plate with a dome and a light),
// spike (a plate of spikes), glue (a sticky puddle), net (a folded net on a weight). An
// unknown kind draws as a bear trap in its colour, so nothing is ever invisible.

import * as THREE from 'three';
import { parseModel } from '../../recipe/model';
import { buildPayloadModel, type PayloadDesc } from './payloadmodel';
import { modelGeometries } from './shotmesh';

/** A trap as the sim reports it. */
export interface TrapView {
  id: number;
  kind: string;
  pos: readonly [number, number, number];
  /** Armed traps blink; a sprung one does not. Default true. */
  armed?: boolean;
  /** Radius it catches in, m (the model is drawn about this wide). Default 0.5. */
  radius?: number;
  /** The reach of its spring, m: drawn as a ring on the floor. Absent: no ring. */
  ring?: number;
  /** '#rrggbb' tint for the built-in models. */
  color?: string;
}

export type TrapModel = PayloadDesc | string | ((color: string) => THREE.Object3D);

const MODELS = new Map<string, TrapModel>();

/** Makes trap kind `kind` draw as `model` (later registrations replace earlier ones). */
export function registerTrapModel(kind: string, model: TrapModel): void {
  MODELS.set(kind, model);
}

/** True when `kind` has a model of its own (otherwise it draws as a bear trap). */
export function hasTrapModel(kind: string): boolean {
  return MODELS.has(kind);
}

const mats = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string, glow = 0): THREE.MeshLambertMaterial {
  const key = `${color}|${glow}`;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshLambertMaterial({ color, flatShading: true });
    if (glow > 0) m.emissive.set(color).multiplyScalar(glow);
    mats.set(key, m);
  }
  return m;
}
const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
const CONE = new THREE.ConeGeometry(1, 1, 5);
const DOME = new THREE.SphereGeometry(1, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2);

function mesh(geo: THREE.BufferGeometry, m: THREE.Material, s: [number, number, number], p: [number, number, number], r: [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.scale.set(...s);
  o.position.set(...p);
  o.rotation.set(...r);
  return o;
}

/** The light that blinks on an armed trap (named so TrapLayer finds it). */
function blinker(g: THREE.Group, at: [number, number, number], color: string): void {
  const l = mesh(BOX, mat(color, 1), [0.06, 0.04, 0.06], at);
  l.name = 'blink';
  g.add(l);
}

const BUILTIN: Record<string, (color: string) => THREE.Object3D> = {
  bear(color) {
    // A round plate, two toothed jaws standing open, a pan in the middle: about 1 m across.
    const g = new THREE.Group();
    g.add(mesh(CYL, mat('#3a3d42'), [0.42, 0.05, 0.42], [0, 0.025, 0]));
    g.add(mesh(CYL, mat(color, 0.25), [0.16, 0.04, 0.16], [0, 0.06, 0]));
    for (const side of [-1, 1]) {
      g.add(mesh(BOX, mat('#8a9098'), [0.06, 0.26, 0.8], [side * 0.36, 0.17, 0], [0, 0, side * 0.5]));
      for (let i = 0; i < 5; i++) g.add(mesh(CONE, mat('#e8e8e0'), [0.05, 0.12, 0.05], [side * 0.28, 0.34, -0.3 + i * 0.15], [0, 0, -side * 0.5]));
    }
    blinker(g, [0, 0.1, 0.3], '#ff3030');
    return g;
  },
  mine(color) {
    const g = new THREE.Group();
    g.add(mesh(CYL, mat('#4b5320'), [0.35, 0.08, 0.35], [0, 0.04, 0]));
    g.add(mesh(DOME, mat(color), [0.24, 0.12, 0.24], [0, 0.08, 0]));
    blinker(g, [0, 0.21, 0], '#ff2a2a');
    return g;
  },
  spike(color) {
    const g = new THREE.Group();
    g.add(mesh(BOX, mat('#3a3d42'), [0.9, 0.05, 0.9], [0, 0.025, 0]));
    for (let i = 0; i < 9; i++) g.add(mesh(CONE, mat(color), [0.07, 0.3, 0.07], [((i % 3) - 1) * 0.28, 0.2, (Math.floor(i / 3) - 1) * 0.28]));
    return g;
  },
  glue(color) {
    const g = new THREE.Group();
    g.add(mesh(CYL, mat(color, 0.2), [0.55, 0.02, 0.5], [0, 0.01, 0]));
    g.add(mesh(CYL, mat(color, 0.3), [0.2, 0.03, 0.22], [0.25, 0.015, 0.15]));
    return g;
  },
  net(color) {
    const g = new THREE.Group();
    g.add(mesh(BOX, mat(color), [0.7, 0.04, 0.7], [0, 0.02, 0]));
    for (let i = -1; i <= 1; i++) {
      g.add(mesh(BOX, mat('#d8d0b0'), [0.72, 0.05, 0.03], [0, 0.03, i * 0.22]));
      g.add(mesh(BOX, mat('#d8d0b0'), [0.03, 0.05, 0.72], [i * 0.22, 0.03, 0]));
    }
    blinker(g, [0.3, 0.07, 0.3], '#40ff80');
    return g;
  },
};

const payloadMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

/** A new object for a trap of `kind`, about 1 m across. */
export function buildTrapModel(kind: string, color = '#c0c4c8'): THREE.Object3D {
  const m = MODELS.get(kind);
  if (typeof m === 'function') return m(color);
  const desc: PayloadDesc | null = typeof m === 'string' ? specDesc(m) : m ?? null;
  if (desc) {
    const { lit, glow } = modelGeometries(buildPayloadModel(desc));
    const g = new THREE.Group();
    for (const geo of [lit, glow]) if (geo) g.add(new THREE.Mesh(geo, payloadMat));
    g.scale.setScalar(0.5);
    g.position.y = 0.25;
    const outer = new THREE.Group();
    outer.add(g);
    return outer;
  }
  return (BUILTIN[kind] ?? BUILTIN.bear!)(color);
}

function specDesc(s: string): PayloadDesc | null {
  const spec = parseModel(s);
  return spec ? { shape: spec.shape, material: spec.material, ...(spec.surface ? { surface: spec.surface } : {}), alive: spec.alive, colours: [...spec.colours] } : null;
}

/** Which built-in kind a trap is, from what was typed or the gun's name: an unknown trap is a bear trap. */
export function trapKindOf(text: string): string {
  const t = text.toLowerCase();
  if (/\b(land ?)?mines?\b|minelayer|claymore|explosive|bomb/.test(t)) return 'mine';
  if (/spike|caltrop|punji|nail|thorn/.test(t)) return 'spike';
  if (/glue|sticky|tar|goo|slime|honey|banana|peel|oil|grease/.test(t)) return 'glue';
  if (/\bnets?\b|snare|tripwire|wire|lasso|rope/.test(t)) return 'net';
  return 'bear';
}

const RING_GEO = new THREE.RingGeometry(0.94, 1, 40).rotateX(-Math.PI / 2);
RING_GEO.userData.fill = 1 - 0.94 * 0.94;

interface Placed { obj: THREE.Object3D; blink: THREE.Object3D | null; kind: string; seen: number; ring: THREE.Mesh | null }

/** The traps in the world, pooled by id: no allocation while the same traps lie there. */
export class TrapLayer {
  readonly root = new THREE.Group();
  private readonly placed = new Map<number, Placed>();
  private frame = 0;
  private time = 0;

  constructor(scene: THREE.Object3D) {
    this.root.name = 'traps';
    scene.add(this.root);
  }

  sync(traps: readonly TrapView[], dt: number): void {
    this.frame++;
    this.time += dt;
    for (const t of traps) {
      let p = this.placed.get(t.id);
      if (!p || p.kind !== t.kind) {
        if (p) this.root.remove(p.obj);
        if (p?.ring) { this.root.remove(p.ring); (p.ring.material as THREE.Material).dispose(); }
        const obj = buildTrapModel(t.kind, t.color);
        p = { obj, blink: obj.getObjectByName('blink') ?? null, kind: t.kind, seen: 0, ring: null };
        this.placed.set(t.id, p);
        this.root.add(obj);
      }
      p.seen = this.frame;
      p.obj.position.set(t.pos[0], t.pos[1], t.pos[2]);
      p.obj.scale.setScalar(Math.max(0.3, (t.radius ?? 0.5) * 2));
      if (p.blink) p.blink.visible = t.armed !== false && Math.sin(this.time * 7 + t.id) > 0;
      if (t.ring && t.ring > 0) {
        if (!p.ring) {
          p.ring = new THREE.Mesh(RING_GEO, new THREE.MeshBasicMaterial({ color: t.color ?? '#ffcc55', transparent: true,
            depthWrite: false, blending: THREE.AdditiveBlending }));
          p.ring.name = 'trap-ring';
          this.root.add(p.ring);
        }
        p.ring.position.set(t.pos[0], t.pos[1] + 0.03, t.pos[2]);
        p.ring.scale.setScalar(t.ring);
        // Unarmed: a faint outline; armed: brighter, breathing slowly.
        (p.ring.material as THREE.MeshBasicMaterial).opacity = t.armed === false ? 0.12 : 0.3 + 0.1 * Math.sin(this.time * 3 + t.id);
      } else if (p.ring) { this.root.remove(p.ring); (p.ring.material as THREE.Material).dispose(); p.ring = null; }
    }
    for (const [id, p] of this.placed) {
      if (p.seen === this.frame) continue;
      this.root.remove(p.obj);
      if (p.ring) { this.root.remove(p.ring); (p.ring.material as THREE.Material).dispose(); }
      this.placed.delete(id);
    }
  }

  clear(): void {
    for (const p of this.placed.values()) {
      this.root.remove(p.obj);
      if (p.ring) { this.root.remove(p.ring); (p.ring.material as THREE.Material).dispose(); }
    }
    this.placed.clear();
  }
}
