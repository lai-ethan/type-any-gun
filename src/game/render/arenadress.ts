// Arena dressing on top of world.ts's walls and blocks: each layout's landmark (a tall,
// unique silhouette above its solid footprint), the dress points a layout lists
// (braziers, lamp posts, banners, vents, pipes, crowd seats, statues), and the biome's
// own small props along the floor. Decoration only: nothing here is solid (the
// landmark's footprint is already one of the layout's solids).
//
// Static boxes are merged per material (one draw each); flames and lamp heads are
// unlit so they stay bright when a room goes dark, and `lights` lists where the warm
// light sources stand so the scene can hang its lamps there in the dark.
// Pure three.js: no DOM, no clock; allocation only while building.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AABB } from '../../sim/types';
import { seeded, type RoomTheme } from './theme';


import type { Dress as DressPoint, Layout } from '../rooms';

type Landmark = NonNullable<Layout['landmark']>;

export interface DressBuild {
  group: THREE.Group;
  /** Warm light sources (brazier bowls, lamp heads), world space: the scene lights the nearest in the dark. */
  lights: THREE.Vector3[];
  /** Flames and blinking lights the scene animates (scale flicker). */
  flicker: THREE.Object3D[];
}

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CONE = new THREE.ConeGeometry(0.5, 1, 6).translate(0, 0.5, 0);

/** Collects boxes per material and merges them into one mesh each at the end. */
export class Batch {
  private readonly lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    this.e.set(rx, ry, rz);
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(w, h, d));
    let l = this.lists.get(mat);
    if (!l) this.lists.set(mat, (l = []));
    l.push(BOX.clone().applyMatrix4(this.m));
  }
  /** A box from (ax, ay, az) to (bx, by, bz), `t` thick. */
  rod(mat: THREE.Material, ax: number, ay: number, az: number, bx: number, by: number, bz: number, t: number): void {
    const d = new THREE.Vector3(bx - ax, by - ay, bz - az);
    const len = d.length();
    this.q.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(Math.max(1e-6, len)));
    this.m.compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), this.q, new THREE.Vector3(t, len, t));
    let l = this.lists.get(mat);
    if (!l) this.lists.set(mat, (l = []));
    l.push(BOX.clone().applyMatrix4(this.m));
  }
  into(g: THREE.Group): void {
    for (const [mat, list] of this.lists) {
      if (list.length === 0) continue;
      const geo = mergeGeometries(list, false);
      for (const x of list) x.dispose();
      if (geo) g.add(new THREE.Mesh(geo, mat));
    }
    this.lists.clear();
  }
}

const tmp = new THREE.Color();
function shade(hex: number, f: number): THREE.Color {
  tmp.setHex(hex);
  return f >= 0 ? tmp.clone().lerp(new THREE.Color(0xffffff), f) : tmp.clone().multiplyScalar(1 + f);
}

/** Biome prop sets: what litters the floor of an act's rooms (by acts.ts biome id). */
const BIOME_PROPS: Record<string, 'yard' | 'works' | 'core'> = {
  yards: 'yard', glasshouse: 'yard', works: 'works', undercroft: 'works', core: 'core', skyworks: 'works',
};

export function buildDress(opts: {
  solids: readonly AABB[]; bounds: AABB; theme: RoomTheme; seed: number;
  landmark?: Landmark; dress?: readonly DressPoint[]; biome?: string; accent?: number;
}): DressBuild {
  const { theme, bounds } = opts;
  const group = new THREE.Group();
  const lights: THREE.Vector3[] = [];
  const flicker: THREE.Object3D[] = [];
  const rnd = seeded(opts.seed ^ 0x51ab);
  const b = new Batch();
  const y0 = bounds.min[1];

  const lam = (c: THREE.Color | number) => new THREE.MeshLambertMaterial({ color: c });
  const glow = (c: number, k = 1.4) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  const metal = lam(shade(theme.wallTrim, 0.15));
  const dark = lam(shade(theme.wallTrim, -0.25));
  const stone = lam(shade(theme.wall, 0.12));
  const pale = lam(shade(theme.block, 0.1));
  const accent = glow(theme.accent, 1.25);
  const lampGlow = glow(theme.lamp, 1.6);
  const cloth = lam(shade(opts.accent ?? theme.accent, -0.35));
  const clothTrim = lam(shade(opts.accent ?? theme.accent, 0.1));
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffa040).multiplyScalar(1.5), transparent: true, opacity: 0.9, depthWrite: false });
  const flameCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0a0).multiplyScalar(1.4) });

  const flame = (x: number, y: number, z: number, s: number) => {
    const f = new THREE.Mesh(CONE, flameMat);
    f.position.set(x, y, z);
    f.scale.set(s, s * 1.8, s);
    f.userData.s = s;
    group.add(f);
    flicker.push(f);
    const c = new THREE.Mesh(CONE, flameCore);
    c.position.set(x, y, z);
    c.scale.set(s * 0.5, s * 1.1, s * 0.5);
    c.userData.s = s * 0.5;
    group.add(c);
    flicker.push(c);
  };

  // ------------------------------------------------------------ the landmark
  const L = opts.landmark;
  if (L) {
    const [x, z] = L.at;
    const [w, d] = L.size;
    const top = y0 + L.h;
    switch (L.kind) {
      case 'clocktower': {
        const sh = 7;
        b.box(stone, w * 0.8, sh, d * 0.8, x, top + sh / 2, z);
        b.box(metal, w * 0.95, 0.3, d * 0.95, x, top + sh, z);
        for (let i = 0; i < 4; i++) b.box(dark, w * 0.6 - i * 0.4, 0.6, d * 0.6 - i * 0.4, x, top + sh + 0.45 + i * 0.6, z);
        // Clock faces on all four sides, hands at ten past ten.
        for (const [dx, dz, ry] of [[0, 1, 0], [0, -1, Math.PI], [1, 0, Math.PI / 2], [-1, 0, -Math.PI / 2]] as const) {
          const fx = x + dx * (w * 0.4 + 0.03), fz = z + dz * (d * 0.4 + 0.03), fy = top + sh - 1.4;
          b.box(lampGlow, dx ? 0.06 : 1.8, 1.8, dz ? 0.06 : 1.8, fx, fy, fz);
          b.box(dark, dx ? 0.1 : 0.12, 0.7, dz ? 0.1 : 0.12, fx + dx * 0.03, fy + 0.25, fz + dz * 0.03, ry, 0, 0.5);
          b.box(dark, dx ? 0.1 : 0.12, 0.5, dz ? 0.1 : 0.12, fx + dx * 0.03, fy + 0.15, fz + dz * 0.03, ry, 0, -0.9);
        }
        break;
      }
      case 'mast': {
        const H = 12;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.rod(metal, x + sx * w * 0.4, top, z + sz * d * 0.4, x + sx * 0.15, top + H, z + sz * 0.15, 0.12);
        for (let i = 1; i < 6; i++) {
          const k = 1 - (i / 6) * 0.85, yy = top + (H * i) / 6;
          b.box(metal, w * 0.8 * k + 0.1, 0.08, 0.08, x, yy, z + d * 0.4 * k);
          b.box(metal, w * 0.8 * k + 0.1, 0.08, 0.08, x, yy, z - d * 0.4 * k);
          b.box(metal, 0.08, 0.08, d * 0.8 * k + 0.1, x + w * 0.4 * k, yy, z);
          b.box(metal, 0.08, 0.08, d * 0.8 * k + 0.1, x - w * 0.4 * k, yy, z);
        }
        const blink = new THREE.Mesh(BOX, glow(0xff3a2a, 1.6));
        blink.scale.setScalar(0.4);
        blink.position.set(x, top + H + 0.3, z);
        blink.userData.blink = true;
        group.add(blink);
        flicker.push(blink);
        break;
      }
      case 'crane': {
        const H = 11;
        b.box(lam(shade(theme.accent, -0.15)), 1.2, H, 1.2, x, top + H / 2, z);
        for (let i = 0; i < 8; i++) b.box(dark, 1.25, 0.1, 1.25, x, top + 0.8 + i * 1.3, z, 0, 0, 0);
        b.box(lam(shade(theme.accent, -0.15)), 16, 0.8, 0.9, x + 5, top + H, z);
        b.box(dark, 2.2, 1.6, 1.6, x - 3.6, top + H - 0.2, z);
        b.box(stone, 1.8, 1.2, 1.4, x + 0.2, top + H + 1, z);
        b.rod(metal, x + 11, top + H, z, x + 11, top + H - 5, z, 0.05);
        b.box(dark, 0.6, 0.5, 0.6, x + 11, top + H - 5.3, z);
        break;
      }
      case 'beacon': {
        const H = 4;
        b.box(stone, w * 0.6, H, d * 0.6, x, top + H / 2, z);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(metal, 0.2, 1.6, 0.2, x + sx * w * 0.32, top + H + 0.8, z + sz * d * 0.32);
        b.box(dark, w * 0.8, 0.3, d * 0.8, x, top + H + 1.75, z);
        b.box(lampGlow, w * 0.4, 1.0, d * 0.4, x, top + H + 0.6, z);
        lights.push(new THREE.Vector3(x, top + H + 0.6, z));
        flame(x, top + H + 1.1, z, 0.55);
        break;
      }
      case 'obelisk': {
        let s = Math.min(w, d) * 0.7;
        let yy = top;
        for (let i = 0; i < 6; i++) { const h = 1.6; b.box(i % 2 ? stone : pale, s, h, s, x, yy + h / 2, z); yy += h; s *= 0.86; }
        b.box(accent, s * 0.8, 0.8, s * 0.8, x, yy + 0.4, z, Math.PI / 4);
        break;
      }
      case 'watertower': {
        const H = 7;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.rod(metal, x + sx * w * 0.45, top, z + sz * d * 0.45, x + sx * w * 0.3, top + H, z + sz * d * 0.3, 0.18);
        b.box(lam(shade(theme.block, -0.05)), w * 0.95, 3, d * 0.95, x, top + H + 1.5, z);
        b.box(dark, w * 1.0, 0.2, d * 1.0, x, top + H + 0.1, z);
        for (let i = 0; i < 3; i++) b.box(dark, w * 0.7 - i * 0.5, 0.4, d * 0.7 - i * 0.5, x, top + H + 3.2 + i * 0.4, z);
        b.box(accent, w * 0.96, 0.15, d * 0.96, x, top + H + 2.2, z);
        break;
      }
      case 'forge': {
        b.box(dark, w * 0.9, 2.2, d * 0.9, x, top + 1.1, z);
        for (const sx of [-1, 1]) {
          b.box(stone, 1.1, 6, 1.1, x + sx * w * 0.28, top + 3, z);
          b.box(lampGlow, 0.7, 0.2, 0.7, x + sx * w * 0.28, top + 6.05, z);
          lights.push(new THREE.Vector3(x + sx * w * 0.28, top + 6.2, z));
        }
        b.box(lampGlow, w * 0.5, 0.6, 0.1, x, top + 1, z + d * 0.46);
        break;
      }
      case 'statue': {
        // A blocky pilot on a plinth, one arm raised with a torch.
        const s = Math.min(w, d) * 0.5;
        b.box(pale, s * 1.4, 1.0, s * 1.4, x, top + 0.5, z);
        b.box(stone, s * 0.5, 2.2, s * 0.35, x - s * 0.18, top + 2.1, z);
        b.box(stone, s * 0.5, 2.2, s * 0.35, x + s * 0.18, top + 2.1, z);
        b.box(stone, s * 0.95, 2.4, s * 0.55, x, top + 4.3, z);
        b.box(stone, s * 0.55, 0.8, s * 0.55, x, top + 5.95, z);
        b.box(stone, s * 0.3, 2.2, s * 0.3, x + s * 0.62, top + 6.2, z);
        b.box(stone, s * 0.28, 1.8, s * 0.28, x - s * 0.62, top + 4.2, z);
        b.box(dark, s * 0.25, 0.5, s * 0.25, x + s * 0.62, top + 7.5, z);
        flame(x + s * 0.62, top + 7.75, z, 0.4);
        lights.push(new THREE.Vector3(x + s * 0.62, top + 8, z));
        break;
      }
      case 'gate': {
        // An arch over the royal box: two towers and a lintel with a crest.
        for (const sx of [-1, 1]) {
          b.box(stone, 1.4, 6, 1.4, x + sx * w * 0.5, top + 3, z);
          b.box(metal, 1.7, 0.4, 1.7, x + sx * w * 0.5, top + 6.2, z);
          flame(x + sx * w * 0.5, top + 6.4, z, 0.45);
          lights.push(new THREE.Vector3(x + sx * w * 0.5, top + 6.8, z));
        }
        b.box(stone, w + 1.4, 1.2, 1.2, x, top + 5.4, z);
        b.box(accent, 1.4, 1.4, 0.2, x, top + 5.4, z + 0.65, 0, 0, Math.PI / 4);
        for (let i = -3; i <= 3; i++) b.box(cloth, 0.7, 2.4, 0.05, x + i * 1.1, top + 3.6, z + 0.62);
        break;
      }
      case 'pylon': {
        const H = 10;
        for (const sx of [-1, 1]) {
          b.rod(metal, x + sx * w * 0.45, top, z, x + sx * 0.3, top + H, z, 0.3);
          b.rod(metal, x + sx * w * 0.45, top, z - d * 0.3, x + sx * 0.3, top + H, z, 0.2);
          b.rod(metal, x + sx * w * 0.45, top, z + d * 0.3, x + sx * 0.3, top + H, z, 0.2);
        }
        b.box(metal, w * 1.6, 0.3, 0.3, x, top + H * 0.75, z);
        b.box(metal, w * 1.1, 0.3, 0.3, x, top + H, z);
        for (const sx of [-1, 1]) b.box(accent, 0.25, 0.6, 0.25, x + sx * w * 0.75, top + H * 0.75 - 0.4, z);
        break;
      }
      case 'chimney': {
        const H = 10;
        b.box(dark, w * 0.6, H, d * 0.7, x, top + H / 2, z);
        for (let i = 0; i < 4; i++) b.box(metal, w * 0.66, 0.25, d * 0.76, x, top + 2 + i * 2.4, z);
        b.box(lampGlow, w * 0.5, 0.15, d * 0.55, x, top + H + 0.05, z);
        lights.push(new THREE.Vector3(x, top + H + 0.5, z));
        flame(x - 0.6, top + H, z, 0.6);
        flame(x + 0.6, top + H, z, 0.5);
        break;
      }
    }
  }

  // ------------------------------------------------------------ dress points
  for (const p of opts.dress ?? []) {
    const [x, z] = p.at;
    const yy = y0 + (p.y ?? 0);
    const s = p.s ?? 1;
    switch (p.kind) {
      case 'brazier':
        b.box(metal, 1.1 * s, 0.25, 1.1 * s, x, yy + 0.12, z);
        b.box(dark, 0.8 * s, 0.35, 0.8 * s, x, yy + 0.42, z);
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(metal, 0.12, 0.5, 0.12, x + sx * 0.5 * s, yy + 0.5, z + sz * 0.5 * s);
        b.box(lampGlow, 0.6 * s, 0.1, 0.6 * s, x, yy + 0.62, z);
        flame(x, yy + 0.6, z, 0.55 * s);
        lights.push(new THREE.Vector3(x, yy + 1.4, z));
        break;
      case 'lamppost': {
        const H = 3.6;
        b.box(dark, 0.4, 0.3, 0.4, x, yy + 0.15, z);
        b.box(metal, 0.14, H, 0.14, x, yy + H / 2, z);
        b.box(metal, 0.7, 0.1, 0.1, x, yy + H - 0.2, z);
        b.box(lampGlow, 0.36, 0.42, 0.36, x, yy + H + 0.1, z);
        b.box(dark, 0.5, 0.1, 0.5, x, yy + H + 0.36, z);
        lights.push(new THREE.Vector3(x, yy + H, z));
        break;
      }
      case 'banner': {
        // A long cloth hanging from the top of a pillar on two sides, with a crest.
        for (const [dx, dz] of [[0, 1.02], [0, -1.02]] as const) {
          b.box(cloth, 1.3, 3.6, 0.06, x + dx, yy - 2.1, z + dz);
          b.box(clothTrim, 1.36, 0.2, 0.08, x + dx, yy - 0.4, z + dz);
          b.box(clothTrim, 0.5, 0.5, 0.08, x + dx, yy - 1.9, z + dz, 0, 0, Math.PI / 4);
        }
        b.box(metal, 2.3, 0.15, 0.15, x, yy - 0.25, z);
        break;
      }
      case 'vent':
        b.box(dark, 2.2 * s, 0.25, 2.2 * s, x, yy + 0.12, z);
        for (let i = -2; i <= 2; i++) b.box(metal, 2.0 * s, 0.08, 0.12, x, yy + 0.28, z + i * 0.38 * s);
        b.box(glow(theme.lava, 1.3), 1.8 * s, 0.04, 1.8 * s, x, yy + 0.2, z);
        lights.push(new THREE.Vector3(x, yy + 0.8, z));
        break;
      case 'pipe': {
        // A fat feed pipe from the floor into the ground by the island, with collars.
        const a = Math.atan2(z, x);
        const ox = Math.cos(a) * 1.5, oz = Math.sin(a) * 1.5;
        b.rod(metal, x - ox, yy + 0.35, z - oz, x + ox, yy + 0.35, z + oz, 0.7);
        b.rod(dark, x - ox * 0.6, yy + 0.35, z - oz * 0.6, x - ox * 0.4, yy + 0.35, z - oz * 0.4, 0.85);
        b.rod(dark, x + ox * 0.4, yy + 0.35, z + oz * 0.4, x + ox * 0.6, yy + 0.35, z + oz * 0.6, 0.85);
        break;
      }
      case 'statue':
        b.box(pale, 1.2, 0.8, 1.2, x, yy + 0.4, z);
        b.box(stone, 0.8, 2.0, 0.6, x, yy + 1.8, z);
        b.box(stone, 0.5, 0.5, 0.5, x, yy + 3.05, z);
        break;
      case 'seat': {
        // A row of blocky spectators on the stands.
        for (let i = -3; i <= 3; i++) {
          const k = rnd();
          const c = k < 0.33 ? cloth : k < 0.66 ? stone : pale;
          const hx = x + i * 0.9;
          const st = opts.solids.reduce((h, s2) => (hx >= s2.min[0] && hx <= s2.max[0] && z >= s2.min[2] && z <= s2.max[2] && s2.min[1] <= 0.05 ? Math.max(h, s2.max[1]) : h), 0);
          b.box(c, 0.5, 0.6, 0.4, hx, y0 + st + 0.3, z);
          b.box(pale, 0.32, 0.3, 0.3, hx, y0 + st + 0.75, z);
        }
        break;
      }
    }
  }

  // ------------------------------------------------------------ the biome's floor props
  const set = opts.biome ? BIOME_PROPS[opts.biome] : undefined;
  if (set) {
    const clear = (x: number, z: number, r: number) => !opts.solids.some((s) => x > s.min[0] - r && x < s.max[0] + r && z > s.min[2] - r && z < s.max[2] + r);
    const lim = bounds.max[0] - 4;
    let placed = 0;
    for (let tries = 0; tries < 80 && placed < 10; tries++) {
      const x = (rnd() * 2 - 1) * lim, z = (rnd() * 2 - 1) * lim;
      // Keep the middle and the start lane open; props sit near walls and solids.
      if (Math.hypot(x, z) < 10 || (Math.abs(x) < 3 && z > 10) || !clear(x, z, 1.2)) continue;
      placed++;
      const ry = rnd() * Math.PI;
      if (set === 'yard') {
        // Pallets with a sack or two, a traffic cone.
        b.box(lam(shade(theme.block, -0.3)), 1.2, 0.14, 1.0, x, y0 + 0.07, z, ry);
        b.box(pale, 0.6, 0.35, 0.45, x, y0 + 0.32, z, ry + 0.3);
        if (rnd() < 0.5) b.box(accent, 0.25, 0.5, 0.25, x + 0.9, y0 + 0.25, z, 0);
      } else if (set === 'works') {
        // A cable drum and a pipe stub with a valve wheel.
        b.box(metal, 0.9, 0.9, 0.3, x, y0 + 0.45, z, ry);
        b.box(dark, 0.5, 0.5, 0.36, x, y0 + 0.45, z, ry);
        b.box(metal, 0.3, 1.1, 0.3, x + 1, y0 + 0.55, z, 0);
        b.box(accent, 0.5, 0.06, 0.5, x + 1, y0 + 1.1, z, ry);
      } else {
        // Slag heaps and a glowing crack.
        b.box(dark, 1.1, 0.4, 0.9, x, y0 + 0.2, z, ry);
        b.box(stone, 0.6, 0.35, 0.6, x + 0.2, y0 + 0.5, z, ry + 0.4);
        b.box(glow(theme.lava, 1.2), 1.4, 0.02, 0.12, x, y0 + 0.01, z + 0.8, ry);
      }
    }
  }

  b.into(group);
  return { group, lights, flicker };
}

/** One frame of flame flicker and the mast's blink (`t` seconds). */
export function animateDress(d: DressBuild, t: number): void {
  for (let i = 0; i < d.flicker.length; i++) {
    const o = d.flicker[i]!;
    if (o.userData.blink) { o.visible = Math.sin(t * 3) > 0.2; continue; }
    const s = o.userData.s as number;
    const k = 1 + 0.12 * Math.sin(t * 13 + i * 1.7) + 0.08 * Math.sin(t * 29 + i);
    o.scale.set(s * (1.05 - 0.05 * k), s * 1.8 * k, s * (1.05 - 0.05 * k));
  }
}
