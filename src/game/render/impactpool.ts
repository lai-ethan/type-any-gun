// Pure bookkeeping behind the impact effects (impacts.ts): the decal pool (pock
// marks, scorches, frost patches) that recycles its oldest mark and fades each
// one out, the room's lava pools (no dust or decals land on lava), how an impact
// reads by what it hit, and the timings the effects promise. No three.js.

import { insideAny, type Rect } from './pits';

/** How long a decal stays, s, and how long it takes to fade out at the end. */
export const DECAL_LIFE_S = 8;
export const DECAL_FADE_S = 1.5;

/**
 * A fixed pool of `cap` decals: `alloc` hands out a free slot, or the oldest when
 * all are in use (so the newest marks always show); `step` ages them; `scale`
 * is 1 while fresh and shrinks to 0 over the last DECAL_FADE_S.
 */
export class DecalPool {
  readonly life: Float32Array;
  private readonly born: Float64Array;
  private clock = 0;
  live = 0;

  constructor(readonly cap: number, readonly lifeS = DECAL_LIFE_S) {
    this.life = new Float32Array(cap);
    this.born = new Float64Array(cap);
  }

  /** A slot for a new decal (free, else the oldest live one), now live with a full life. */
  alloc(): number {
    let best = -1;
    let oldest = Infinity;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i]! <= 0) { best = i; break; }
      if (this.born[i]! < oldest) { oldest = this.born[i]!; best = i; }
    }
    if (this.life[best]! <= 0) this.live++;
    this.life[best] = this.lifeS;
    this.born[best] = this.clock++;
    return best;
  }

  /** Ages every decal by `dt`; calls `gone(i)` for each that just ran out. */
  step(dt: number, gone?: (i: number) => void): void {
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < this.cap; i++) {
      const l = this.life[i]!;
      if (l <= 0) continue;
      const n = l - dt;
      this.life[i] = n;
      if (n <= 0) { this.life[i] = 0; gone?.(i); } else live++;
    }
    this.live = live;
  }

  /** Size factor of decal `i`: 1, then down to 0 over its last DECAL_FADE_S. */
  scale(i: number): number {
    const l = this.life[i]!;
    if (l <= 0) return 0;
    return l >= DECAL_FADE_S ? 1 : l / DECAL_FADE_S;
  }

  clear(): void {
    this.life.fill(0);
    this.live = 0;
  }
}

// ---------------------------------------------------------------- lava

let lava: readonly Rect[] = [];

/** The room's lava pools (scene.ts hands HazardLayer.lavaRects over when they change). */
export function setLavaRects(rects: readonly Rect[]): void {
  lava = rects;
}

/** The current lava pools. */
export function lavaRects(): readonly Rect[] {
  return lava;
}

/** True when (x, z) is over a lava pool: impacts there get no dust or decal (the lava swallows them). */
export function overLava(x: number, z: number): boolean {
  return lava.length > 0 && insideAny(lava, x, z);
}

// ---------------------------------------------------------------- timings and reads

/** A blast's opening additive flash, s (feel.BLAST_FLASH_S keeps the explosion's own; this is the impacts' flare). */
export const IMPACT_FLASH_S = 0.06;
/** A shield ripple's life, s. */
export const RIPPLE_S = 0.32;
/** A shock arc's life, s, and how far it looks for metal to jump to, m. */
export const ARC_S = 0.16;
export const ARC_REACH_M = 4.5;

/** Chips thrown by a hit of `damage` (2..8), sparks (4..18). */
export function hitDebris(damage: number): { chips: number; sparks: number } {
  const d = Math.max(0, Number.isFinite(damage) ? damage : 0);
  return { chips: Math.min(8, 2 + Math.round(d / 12)), sparks: Math.min(18, 4 + Math.round(d / 4)) };
}

/**
 * The nearest point on any of `boxes` to (x, y, z) within `reach` m (not inside one),
 * written to `out`; false when none is that close. Shock arcs jump to it.
 */
export function nearestMetal(boxes: readonly { min: readonly number[]; max: readonly number[] }[], x: number, y: number, z: number,
  reach: number, out: number[]): boolean {
  let best = reach * reach;
  let found = false;
  for (const b of boxes) {
    const px = Math.max(b.min[0]!, Math.min(x, b.max[0]!));
    const py = Math.max(b.min[1]!, Math.min(y, b.max[1]!));
    const pz = Math.max(b.min[2]!, Math.min(z, b.max[2]!));
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < 0.01 || d >= best) continue;
    best = d; found = true;
    out[0] = px; out[1] = py; out[2] = pz;
  }
  return found;
}
