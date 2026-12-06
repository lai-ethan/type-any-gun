// PayloadModel → a blocky low-poly part table in the renderer's ShotModel format
// (src/game/render/shotmodels.ts: parts of box/ball/cone/cyl/wedge/gem/ring/tet within
// radius 1, +z = flight, +y = up, at most 24 parts). Structural copy of that type so this
// module stays free of render imports; integration passes the result straight to
// registerShotModel(model.key, buildShotModel(model)). Pure data.

import type { PayloadModel } from './look';

export interface ConceptPart {
  s: 'box' | 'ball' | 'cone' | 'cyl' | 'wedge' | 'gem' | 'ring' | 'tet';
  w: number; h: number; d: number; x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number;
  c: string; glow?: boolean;
}
export interface ConceptShotModel { parts: ConceptPart[]; motion: PayloadModel['motion']; rate: number; trail: string }

const H = Math.PI / 2;
const r2 = (x: number) => Math.round(x * 100) / 100;

/** Eyes on the front (+z) of a body whose front surface is at z, top half at y. */
function eyes(kind: PayloadModel['eyes'], y: number, z: number, spread: number): ConceptPart[] {
  if (kind === 'none') return [];
  const out: ConceptPart[] = [];
  for (const sx of [-1, 1]) {
    out.push({ s: 'ball', w: 0.2, h: kind === 'sleepy' ? 0.08 : 0.22, d: 0.08, x: sx * spread, y, z, c: '#ffffff' });
    out.push({ s: 'box', w: 0.09, h: kind === 'sleepy' ? 0.04 : 0.11, d: 0.05, x: sx * spread, y: y - 0.01, z: z + 0.04, c: '#111111' });
    if (kind === 'angry') out.push({ s: 'box', w: 0.22, h: 0.05, d: 0.05, x: sx * spread, y: y + 0.14, z: z + 0.02, rz: sx * 0.4, c: '#111111' });
  }
  return out;
}

/** The part table for a payload model. */
export function buildShotModel(m: PayloadModel): ConceptShotModel {
  const [w, h, d] = m.proportions;
  const [c0, c1, c2] = m.colors;
  const glow = m.finish === 'glow';
  const parts: ConceptPart[] = [];
  const P = (p: ConceptPart) => { if (parts.length < 24) parts.push({ ...p, w: r2(p.w), h: r2(p.h), d: r2(p.d) }); };
  switch (m.shape) {
    case 'ball':
      P({ s: 'ball', w: w * 0.9, h: h * 0.9, d: d * 0.9, c: c0, glow });
      P({ s: 'ring', w: w * 0.92, h: 0.12, d: d * 0.92, c: c1 });
      break;
    case 'disc': // a shell: domed top with plates, pale rim and underside
      P({ s: 'cyl', w: w * 0.95, h: 0.22, d: d * 0.95, y: -0.12, c: c1 });
      P({ s: 'ball', w: w * 0.85, h: h * 1.1, d: d * 0.85, y: 0.05, c: c0, glow });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        P({ s: 'gem', w: 0.28, h: 0.12, d: 0.28, x: Math.cos(a) * 0.42, y: 0.25, z: Math.sin(a) * 0.42, c: c2 === '#202020' ? c1 : c2 });
      }
      P({ s: 'gem', w: 0.34, h: 0.16, d: 0.34, y: 0.34, c: c1 });
      break;
    case 'blob': // a squashed pile: three stacked lumps and a drip
      P({ s: 'ball', w: w * 0.95, h: h * 0.55, d: d * 0.95, y: -0.25, c: c0, glow });
      P({ s: 'ball', w: w * 0.7, h: h * 0.5, d: d * 0.7, y: 0.08, c: c0, glow });
      P({ s: 'ball', w: w * 0.42, h: h * 0.42, d: d * 0.42, y: 0.38, c: c1 });
      P({ s: 'cone', w: 0.2, h: 0.25, d: 0.2, y: 0.62, c: c1 });
      P({ s: 'ball', w: 0.18, h: 0.26, d: 0.18, x: 0.5, y: -0.45, c: c1 });
      break;
    case 'cloud': // puffs around a core
      P({ s: 'ball', w: 0.9, h: 0.8, d: 0.9, c: c0, glow });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        P({ s: 'ball', w: 0.55, h: 0.5, d: 0.55, x: Math.cos(a) * 0.55, y: (i % 2) * 0.2 - 0.1, z: Math.sin(a) * 0.55, c: i % 2 ? c1 : c0 });
      }
      break;
    case 'stick':
      P({ s: 'cyl', w: w, h: d * 0.9, d: w, rx: H, c: c0, glow });
      P({ s: 'cone', w: w * 1.1, h: 0.4, d: w * 1.1, z: d * 0.55, rx: H, c: c1 });
      P({ s: 'box', w: w * 1.6, h: 0.06, d: 0.25, z: -d * 0.45, c: c2 });
      break;
    case 'blade':
      P({ s: 'box', w: w, h: h, d: d * 0.75, z: 0.15, c: c0, glow });
      P({ s: 'wedge', w: w, h: h, d: 0.35, z: d * 0.5, rx: -H, c: c0 });
      P({ s: 'box', w: 0.5, h: 0.08, d: 0.08, z: -0.45, c: c2 });
      P({ s: 'cyl', w: 0.12, h: 0.4, d: 0.12, z: -0.7, rx: H, c: c1 });
      break;
    case 'slab':
      P({ s: 'box', w, h, d, c: c0, glow });
      P({ s: 'box', w: w * 0.8, h: 0.06, d: d * 0.8, y: h / 2, c: c1 });
      break;
    case 'creature': {
      P({ s: 'ball', w: w, h: h * 0.85, d: d * 0.85, y: -0.05, c: c0, glow });
      P({ s: 'ball', w: w * 0.7, h: h * 0.65, d: d * 0.55, y: 0.32, z: 0.42, c: c0 });
      P({ s: 'ball', w: w * 0.5, h: h * 0.35, d: 0.2, y: 0.18, z: 0.62, c: c1 });
      for (const sx of [-1, 1]) {
        P({ s: 'cone', w: 0.18, h: 0.26, d: 0.12, x: sx * 0.22, y: 0.72, z: 0.38, c: c0 });
        P({ s: 'cyl', w: 0.14, h: 0.3, d: 0.14, x: sx * 0.28, y: -0.5, z: 0.25, c: c1 });
        P({ s: 'cyl', w: 0.14, h: 0.3, d: 0.14, x: sx * 0.28, y: -0.5, z: -0.25, c: c1 });
      }
      P({ s: 'cone', w: 0.14, h: 0.45, d: 0.14, y: 0.05, z: -0.6, rx: -H - 0.5, c: c0 });
      break;
    }
    case 'ring':
      P({ s: 'ring', w, h, d, c: c0, glow });
      P({ s: 'ring', w: w * 0.7, h: h * 0.6, d: d * 0.7, c: c1 });
      break;
    case 'cone':
      P({ s: 'cone', w, h, d, rx: H, c: c0, glow });
      P({ s: 'ring', w: w * 0.9, h: 0.1, d: d * 0.9, z: -0.35, c: c1 });
      break;
    case 'shard':
      P({ s: 'gem', w, h, d, c: c0, glow });
      P({ s: 'gem', w: w * 0.5, h: h * 0.6, d: d * 0.5, x: 0.3, z: -0.3, c: c1 });
      break;
    case 'drop':
      P({ s: 'ball', w: w, h: h * 0.75, d: d, y: -0.15, c: c0, glow });
      P({ s: 'cone', w: w * 0.65, h: h * 0.6, d: d * 0.65, y: 0.4, c: c0 });
      P({ s: 'ball', w: 0.2, h: 0.25, d: 0.1, x: -0.22, y: 0.05, z: 0.38, c: '#ffffff', glow: true });
      break;
    case 'box':
      P({ s: 'box', w: w * 0.85, h: h * 0.85, d: d * 0.85, c: c0, glow });
      P({ s: 'box', w: w * 0.9, h: 0.12, d: d * 0.9, c: c1 });
      break;
    default: break;
  }
  if (m.spikes) {
    for (const [x, y, z] of [[0, 1, 0], [0.8, 0.3, 0], [-0.8, 0.3, 0], [0, 0.3, 0.8], [0, 0.3, -0.8], [0.55, 0.65, 0.55]] as const) {
      P({ s: 'cone', w: 0.2, h: 0.35, d: 0.2, x: x * 0.75, y: y * 0.65, z: z * 0.75, rz: -x * 1.2, rx: z * 1.2, c: c2 === '#202020' ? '#f0f0f0' : c2 });
    }
  }
  const front = m.shape === 'creature' ? 0.72 : Math.max(0.3, d * 0.45);
  const eyeY = m.shape === 'creature' ? 0.42 : m.shape === 'blob' ? 0.12 : 0.15;
  for (const p of eyes(m.eyes, eyeY, front, m.shape === 'creature' ? 0.16 : 0.2)) P(p);
  return { parts, motion: m.motion, rate: m.motion === 'spin' ? 12 : m.motion === 'flap' ? 8 : 5, trail: c1 };
}
