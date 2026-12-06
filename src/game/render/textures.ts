// Small pixel-art textures drawn once at startup on canvases: floor tiles, wall
// panels, crates, metal plate and a hazard stripe. Drawn near-white with darker
// detail so materials tint them per room (theme.ts). Nearest filtering when
// magnified keeps the pixels crisp; mipmaps stop shimmer in the distance.

import * as THREE from 'three';
import { seeded } from './theme';

const PX = 32;

function make(draw: (c: CanvasRenderingContext2D, rnd: () => number) => void, seed: number, size = PX): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  draw(c, seeded(seed));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

/** Grey level g (0..255) as a CSS colour. */
const g = (v: number) => `rgb(${v | 0},${v | 0},${v | 0})`;

/** Fills with `base` and sprinkles single-pixel speckle ± `amp`. */
function speckle(c: CanvasRenderingContext2D, rnd: () => number, base: number, amp: number, n: number, size = PX): void {
  c.fillStyle = g(base);
  c.fillRect(0, 0, size, size);
  for (let i = 0; i < n; i++) {
    c.fillStyle = g(base + (rnd() * 2 - 1) * amp);
    c.fillRect((rnd() * size) | 0, (rnd() * size) | 0, 1, 1);
  }
}

export interface WorldTextures {
  floor: THREE.CanvasTexture;
  wall: THREE.CanvasTexture;
  crate: THREE.CanvasTexture;
  /** Crate variants beside `crate`: plank slats, a ribbed steel cargo box, a supply crate with a stencil band. */
  crates: THREE.CanvasTexture[];
  metal: THREE.CanvasTexture;
  hazard: THREE.CanvasTexture;
}

let cached: WorldTextures | null = null;

/** The shared world textures (made on first call). */
export function worldTextures(): WorldTextures {
  if (cached) return cached;
  // Floor: 2 × 2 tiles with bevelled edges, one tile a shade darker (tinted per room).
  const floor = make((c, rnd) => {
    speckle(c, rnd, 236, 14, 180);
    const h = PX / 2;
    for (const [x, y, dark] of [[0, 0, 0], [h, 0, 1], [0, h, 1], [h, h, 0]] as const) {
      if (dark) { c.fillStyle = 'rgba(0,0,0,0.10)'; c.fillRect(x, y, h, h); }
      c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(x, y, h, 1); c.fillRect(x, y, 1, h);
      c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(x, y + h - 1, h, 1); c.fillRect(x + h - 1, y, 1, h);
    }
    // A few scuffs.
    for (let i = 0; i < 6; i++) { c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect((rnd() * PX) | 0, (rnd() * PX) | 0, 2, 1); }
  }, 11);

  // Wall: horizontal planks of panel with rivets and a dark base band.
  const wall = make((c, rnd) => {
    speckle(c, rnd, 230, 12, 160);
    for (let y = 0; y < PX; y += 8) {
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, y + 7, PX, 1);
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(0, y, PX, 1);
      const off = (y / 8) % 2 ? 8 : 24;
      c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(off, y, 1, 7);
    }
    c.fillStyle = 'rgba(0,0,0,0.3)';
    for (const [x, y] of [[3, 3], [28, 3], [3, 19], [28, 19]]) c.fillRect(x!, y!, 1, 1);
  }, 23);

  // Crate: a frame with a diagonal brace.
  const crate = make((c, rnd) => {
    speckle(c, rnd, 220, 16, 200);
    c.fillStyle = 'rgba(0,0,0,0.12)';
    for (let y = 4; y < PX; y += 6) c.fillRect(3, y, PX - 6, 1);
    c.fillStyle = g(250); c.fillRect(0, 0, PX, 3); c.fillRect(0, PX - 3, PX, 3); c.fillRect(0, 0, 3, PX); c.fillRect(PX - 3, 0, 3, PX);
    c.fillStyle = 'rgba(0,0,0,0.35)';
    c.fillRect(0, 3, PX, 1); c.fillRect(0, PX - 4, PX, 1); c.fillRect(3, 0, 1, PX); c.fillRect(PX - 4, 0, 1, PX);
    c.fillStyle = g(245);
    for (let i = 3; i < PX - 3; i++) c.fillRect(i, i - 1, 1, 3);
    c.fillStyle = 'rgba(0,0,0,0.3)';
    for (let i = 3; i < PX - 3; i++) c.fillRect(i, i + 2, 1, 1);
  }, 37);

  // Slat crate: horizontal planks with gaps and nail heads, no brace.
  const slat = make((c, rnd) => {
    speckle(c, rnd, 215, 18, 220);
    for (let y = 0; y < PX; y += 8) {
      c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, y + 6, PX, 2);
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(0, y, PX, 1);
      c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(3, y + 3, 1, 1); c.fillRect(PX - 4, y + 3, 1, 1);
    }
    c.fillStyle = g(240); c.fillRect(0, 0, 3, PX); c.fillRect(PX - 3, 0, 3, PX);
  }, 59);

  // Cargo box: ribbed steel, vertical corrugations and a dark lip.
  const cargo = make((c, rnd) => {
    speckle(c, rnd, 205, 10, 120);
    for (let x = 2; x < PX; x += 4) {
      c.fillStyle = 'rgba(255,255,255,0.3)'; c.fillRect(x, 0, 1, PX);
      c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(x + 2, 0, 1, PX);
    }
    c.fillStyle = 'rgba(0,0,0,0.45)'; c.fillRect(0, 0, PX, 2); c.fillRect(0, PX - 2, PX, 2);
  }, 61);

  // Supply crate: the braced frame with a painted band and a square stencil across the middle.
  const supply = make((c, rnd) => {
    speckle(c, rnd, 225, 14, 200);
    c.fillStyle = g(250); c.fillRect(0, 0, PX, 3); c.fillRect(0, PX - 3, PX, 3); c.fillRect(0, 0, 3, PX); c.fillRect(PX - 3, 0, 3, PX);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, 3, PX, 1); c.fillRect(0, PX - 4, PX, 1);
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(3, PX / 2 - 5, PX - 6, 10);
    c.fillStyle = g(250);
    c.fillRect(PX / 2 - 3, PX / 2 - 3, 6, 6);
    c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(PX / 2 - 1, PX / 2 - 1, 2, 2);
  }, 67);

  // Metal plate: a riveted square with a cross seam.
  const metal = make((c, rnd) => {
    speckle(c, rnd, 210, 10, 120);
    c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(0, 0, PX, 1); c.fillRect(0, 0, 1, PX);
    c.fillStyle = 'rgba(0,0,0,0.3)'; c.fillRect(0, PX - 1, PX, 1); c.fillRect(PX - 1, 0, 1, PX);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(PX / 2, 0, 1, PX); c.fillRect(0, PX / 2, PX, 1);
    c.fillStyle = 'rgba(0,0,0,0.4)';
    for (const x of [3, 12, 19, 28]) for (const y of [3, 12, 19, 28]) if ((x < 16) === (y < 16) || x === 3 || y === 3) c.fillRect(x, y, 1, 1);
  }, 41);

  // Hazard stripe: diagonal bands, used on trims and low blocks' edges (8 px tall, tiles in x).
  const hazard = make((c) => {
    c.fillStyle = g(250); c.fillRect(0, 0, PX, PX);
    c.fillStyle = g(40);
    for (let y = 0; y < PX; y++) for (let x = 0; x < PX; x++) if (((x + y) >> 3) % 2 === 0) c.fillRect(x, y, 1, 1);
  }, 53);

  cached = { floor, wall, crate, crates: [crate, slat, cargo, supply], metal, hazard };
  return cached;
}
