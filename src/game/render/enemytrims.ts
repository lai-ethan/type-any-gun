// Rank trims and affix markers for ordinary enemies, built from boxes in shared
// materials (no per-rig material, no texture), so robots.ts can dress any kind:
//
//   elite     a gold band round the body, a stepped gold crest on the head, and
//             gold lights at the shoulders.
//   miniboss  all of that plus a gold crown and a slow ring of gold shards turning
//             under it on the floor.
//
// Affixes (an elite's extra behaviour, acts.ts AFFIXES) each get one small marker
// that floats over the head, in a colour of its own, readable at range:
//
//   hasted        two yellow chevrons pointing forward, flicking
//   armored       a steel shield badge (the body also gets steel shoulder plates)
//   volatile      a red-orange cube that pulses faster as it nears death
//   regenerating  a green plus that turns
//   warding       a cyan ring that spins; warded allies wear a cyan bubble (tg.ward)
//   splitting     two violet halves that drift apart and back
//   shielded      a blue diamond frame (its own ward shows as the bubble)
//
// robots.ts animates them (animateTrims) and passes nothing per frame but time.

import * as THREE from 'three';
import type { Affix, EnemyRank } from '../../sim/types';
import { RIG_BOX } from './bossrigs';

/** The shared unit box (robots.ts merges same-paint boxes on it). */
export const TRIM_BOX = RIG_BOX;

const basic = (color: number, slot: string, extra: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial => {
  const m = new THREE.MeshBasicMaterial({ color, ...extra });
  m.userData.slot = slot;
  m.userData.shared = true;
  return m;
};

/** The rank gold (one material for every elite and mini-boss). */
export const GOLD_MAT = basic(0xffd23f, 'gold');
const GOLD_DARK_MAT = new THREE.MeshLambertMaterial({ color: 0x8a6a1a, flatShading: true });
GOLD_DARK_MAT.userData.slot = 'goldDark';
GOLD_DARK_MAT.userData.shared = true;
/** The floor ring under a mini-boss (additive, faint). */
const AURA_MAT = basic(0xffc030, 'aura', { transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
const STEEL_MAT = new THREE.MeshLambertMaterial({ color: 0xaab4c0, flatShading: true });
STEEL_MAT.userData.slot = 'steel';
STEEL_MAT.userData.shared = true;

/** Each affix's marker colour. */
export const AFFIX_COLORS: Readonly<Record<Affix, number>> = {
  hasted: 0xffe23a,
  armored: 0xc8d4e0,
  volatile: 0xff5a1a,
  regenerating: 0x4aff7a,
  warding: 0x5ae8ff,
  splitting: 0xc77aff,
  shielded: 0x6f8cff,
};
const AFFIX_MATS = Object.fromEntries(
  (Object.keys(AFFIX_COLORS) as Affix[]).map((a) => [a, basic(AFFIX_COLORS[a], `affix-${a}`)]),
) as Record<Affix, THREE.MeshBasicMaterial>;
/** The ward bubble (warding allies): one shared additive shell. */
const WARD_MAT = basic(0x5ae8ff, 'ward', { transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false });
const WARD_GEO = new THREE.IcosahedronGeometry(1, 1);
/** Affix markers are drawn this much over their box sizes (read at 15 m+). */
const ICON_S = 1.5;

function box(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(TRIM_BOX, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export interface Trims {
  /** Turning floor ring (mini-boss), or null. */
  aura: THREE.Group | null;
  /** The affix marker over the head, or null. */
  icon: THREE.Group | null;
  affix: Affix | null;
  /** The ward bubble, shown while the target is warded. */
  bubble: THREE.Mesh;
  /** Marker height (pose space) it bobs about. */
  iconY: number;
  /** The splitting marker's two halves (they drift apart), or empty. */
  halves: THREE.Object3D[];
}

/**
 * Dresses pose group `P` for `rank` and `affix`. `R` is the kind's radius (pose
 * space is metres at that radius), `top` the top of the head, `head` the head group
 * (the crest and crown ride it); the mini-boss floor ring goes on `root` (it does
 * not tilt with the body; animateTrims keeps it on the floor).
 */
export function dressTrims(P: THREE.Object3D, root: THREE.Object3D, head: THREE.Object3D | undefined, R: number, top: number,
  rank: EnemyRank | undefined, affix: Affix | undefined): Trims {
  const out: Trims = { aura: null, icon: null, affix: affix ?? null, bubble: new THREE.Mesh(WARD_GEO, WARD_MAT), iconY: top + 0.7, halves: [] };
  out.bubble.visible = false;
  out.bubble.scale.setScalar(R * 1.7);
  out.bubble.renderOrder = 5;
  P.add(out.bubble);
  if (rank) {
    // A gold band round the middle and gold shoulder lights.
    box(P, GOLD_MAT, R * 2.05, 0.06, R * 2.05, 0, -R * 0.2, 0);
    for (const s of [-1, 1]) box(P, GOLD_MAT, 0.1, 0.1, 0.1, s * R * 0.95, R * 0.35, 0);
    // A stepped crest on the head (front to back, rising), riding the head when there is one.
    const H = head ?? P;
    const base = head ? Math.max(0.12, top - head.position.y) : top;
    // A fanned crest: three gold blades splayed from a dark socket, readable face-on and side-on.
    box(H, GOLD_DARK_MAT, 0.2, 0.07, 0.2, 0, base + 0.02, 0);
    for (const k of [-1, 0, 1]) {
      const blade = box(H, GOLD_MAT, 0.07, k === 0 ? 0.34 : 0.26, 0.16, k * 0.06, base + (k === 0 ? 0.2 : 0.15), -0.02);
      blade.rotation.z = -k * 0.55;
    }
    if (rank === 'miniboss') {
      // A crown: four gold points on a band.
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        box(H, GOLD_MAT, 0.09, 0.26, 0.09, Math.sin(a) * 0.24, base + 0.13, Math.cos(a) * 0.24);
      }
      box(H, GOLD_DARK_MAT, 0.56, 0.07, 0.56, 0, base + 0.02, 0);
      // A ring of shards turning under it on the floor.
      const aura = new THREE.Group();
      const n = 10;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const b = box(aura, AURA_MAT, 0.38 * R, 0.03, 0.1, Math.sin(a) * R * 1.55, 0, Math.cos(a) * R * 1.55);
        b.rotation.y = a + Math.PI / 2;
      }
      root.add(aura);
      out.aura = aura;
      out.iconY += 0.2;
    }
  }
  if (affix) {
    const g = new THREE.Group();
    // The marker animates its own parts: never merged into one mesh (robots.ts mergeStatic).
    g.userData.noMerge = true;
    g.position.y = out.iconY;
    g.scale.setScalar(ICON_S);
    const m = AFFIX_MATS[affix];
    switch (affix) {
      case 'hasted':
        // Two stacked up-chevrons (a speed stripe), thick enough to read edge-on too.
        for (const y of [-0.06, 0.08]) for (const s of [-1, 1]) {
          const c = box(g, m, 0.2, 0.06, 0.1, s * 0.065, y, 0);
          c.rotation.z = -s * 0.75;
        }
        break;
      case 'armored':
        box(g, m, 0.3, 0.3, 0.05, 0, 0.02, 0);
        box(g, m, 0.18, 0.1, 0.05, 0, -0.17, 0);
        box(g, STEEL_MAT, 0.08, 0.36, 0.06, 0, 0, 0.01);
        // The body's own steel: shoulder plates.
        for (const s of [-1, 1]) box(P, STEEL_MAT, R * 0.7, 0.07, R * 0.8, s * R * 0.7, R * 0.55, 0).rotation.z = -s * 0.35;
        break;
      case 'volatile':
        box(g, m, 0.22, 0.22, 0.22, 0, 0, 0).rotation.set(0.6, 0.6, 0);
        for (const s of [-1, 1]) box(g, m, 0.04, 0.04, 0.42, 0, 0, 0).rotation.y = s * 0.8;
        break;
      case 'regenerating':
        box(g, m, 0.32, 0.1, 0.1, 0, 0, 0);
        box(g, m, 0.1, 0.32, 0.1, 0, 0, 0);
        break;
      case 'warding':
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          box(g, m, 0.12, 0.05, 0.05, Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2).rotation.y = a + Math.PI / 2;
        }
        box(g, m, 0.08, 0.08, 0.08, 0, 0, 0);
        break;
      case 'splitting':
        for (const s of [-1, 1]) out.halves.push(box(g, m, 0.13, 0.26, 0.13, s * 0.09, 0, 0));
        break;
      case 'shielded':
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          box(g, m, 0.26, 0.06, 0.06, Math.sin(a) * 0.13, Math.cos(a) * 0.13, 0).rotation.z = -a + Math.PI / 4;
        }
        break;
    }
    P.add(g);
    out.icon = g;
  }
  return out;
}

/**
 * One frame of the trims: the aura turns on the floor (`floorLocal`, the floor's
 * height in the rig root's space), the marker bobs and does its own thing (`hp01`
 * speeds the volatile pulse), the bubble shows while `ward`.
 */
export function animateTrims(tr: Trims, t: number, phase: number, hp01: number, ward: boolean, floorLocal: number): void {
  if (tr.aura) { tr.aura.rotation.y = t * 0.8 + phase; tr.aura.position.y = floorLocal + 0.05; }
  tr.bubble.visible = ward;
  if (ward) tr.bubble.rotation.y = t * 0.6;
  const g = tr.icon;
  if (!g) return;
  g.position.y = tr.iconY + Math.sin(t * 2.4 + phase) * 0.05;
  switch (tr.affix) {
    case 'hasted':
      g.position.y += Math.abs(Math.sin(t * 9 + phase)) * 0.06;
      g.rotation.y = t * 1.2 + phase;
      break;
    case 'armored':
      g.rotation.y = Math.sin(t * 1.5 + phase) * 0.6;
      break;
    case 'volatile': {
      const rate = 4 + 10 * (1 - hp01);
      g.scale.setScalar(ICON_S * (1 + 0.25 * Math.max(0, Math.sin(t * rate + phase))));
      g.rotation.y = t * 2;
      break;
    }
    case 'regenerating':
      g.rotation.y = t * 1.8 + phase;
      break;
    case 'warding':
      g.rotation.y = t * 3 + phase;
      break;
    case 'splitting': {
      const gap = 0.04 * Math.max(0, Math.sin(t * 3 + phase));
      const [a, b] = tr.halves;
      if (a) a.position.x = -0.09 - gap;
      if (b) b.position.x = 0.09 + gap;
      break;
    }
    case 'shielded':
      g.rotation.y = Math.sin(t * 1.2 + phase) * 0.8;
      break;
    default:
      break;
  }
}

/** The affixes and ranks every kind can wear (tests check each kind dresses for each). */
export const TRIM_RANKS: readonly EnemyRank[] = ['elite', 'miniboss'];
