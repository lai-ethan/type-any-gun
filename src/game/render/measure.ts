// Pixel measurement of a rendered frame (debug.measure): renders the current scene
// a few more times into a small off-screen target and reads the pixels back.
//   - effects: the world is drawn for depth, then only the effects over a black and
//     over a white clear; per pixel, effective opacity = 1 - (white - black) (exact for
//     normal blending, the added brightness for additive), worst channel. Cover is the
//     share of pixels above a threshold (0.35 by default, the glare cap's "strong").
//   - viewmodel: only the held gun over a transparent clear; cover is the share of
//     pixels it draws, plus its pixel box.
//   - enemies: each robot's on-screen height in CSS px (its mesh box projected), and the
//     share of the screen every enemy covers together (enemy-only pass).
// Nothing here runs unless called; it allocates its target on the first call.

import * as THREE from 'three';

/** What one leaf object is, for the measuring passes. */
export type MeasureKind = 'fx' | 'gun' | 'enemy' | 'world';

export interface EnemyMeasure { id: number; kind: string; dist: number; px: number; frac: number }
export interface FrameMeasure {
  w: number; h: number;
  /** Share of the screen covered by effects above `alpha` effective opacity, and above 0.1. */
  fx: number; fxAny: number;
  /** The most opaque effect pixel. */
  fxMax: number;
  /** Share of the screen the held gun covers, and its pixel box (fractions of width, height, area). */
  view: number; viewBoxW: number; viewBoxH: number; viewBox: number;
  /** Share of the screen every enemy covers together. */
  enemyCover: number;
  /** Each living robot: distance (m), on-screen height (CSS px and fraction of the screen height). */
  enemies: EnemyMeasure[];
}

export interface MeasureInput {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** The held gun's root (a camera child). */
  gun: THREE.Object3D | null;
  /** Robot and dummy roots in the world. */
  enemies: readonly { id: number; kind: string; root: THREE.Object3D }[];
  /** Height of the screen in CSS px (robots' pixel heights). */
  cssHeight: number;
}

let rt: THREE.WebGLRenderTarget | null = null;
const box = new THREE.Box3();
const c = new THREE.Vector3();
const black = new THREE.Color(0, 0, 0);
const white = new THREE.Color(1, 1, 1);

function isRenderable(o: THREE.Object3D): boolean {
  const x = o as THREE.Mesh & THREE.Points & THREE.Sprite & THREE.Line;
  return !!(x.isMesh || x.isPoints || x.isSprite || x.isLine);
}

/** An effect: a transparent or additive material, a particle pool, or anything marked userData.fx. */
function looksFx(o: THREE.Object3D): boolean {
  if (o.userData.measure) return o.userData.measure === 'fx';
  if ((o as THREE.Points).isPoints) return true;
  if (o.userData.fx) return true;
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  const mats = Array.isArray(m) ? m : m ? [m] : [];
  return mats.some((x) => x.transparent || x.blending === THREE.AdditiveBlending || x.userData.fx === true);
}

/** Every renderable leaf, by kind (a `measure` tag on an ancestor wins: 'world', 'enemy', 'fx'). */
export function classify(scene: THREE.Scene, gun: THREE.Object3D | null, enemyRoots: Set<THREE.Object3D>): Map<THREE.Object3D, MeasureKind> {
  const out = new Map<THREE.Object3D, MeasureKind>();
  const walk = (o: THREE.Object3D, inherited: MeasureKind | null): void => {
    let k = inherited;
    if (o === gun) k = 'gun';
    else if (enemyRoots.has(o)) k = 'enemy';
    else if (!k && o.userData.measure && o.userData.measure !== 'fx') k = o.userData.measure as MeasureKind;
    if (isRenderable(o)) out.set(o, k ?? (looksFx(o) ? 'fx' : 'world'));
    for (const ch of o.children) walk(ch, k);
  };
  walk(scene, null);
  return out;
}

function read(renderer: THREE.WebGLRenderer, t: THREE.WebGLRenderTarget, buf: Uint8Array): void {
  renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, buf);
}

/** Renders the frame's passes and reads them back (see the file comment). `alpha`: the strong-opacity threshold. */
export function measureFrame(inp: MeasureInput, alpha = 0.35, width = 160): FrameMeasure {
  const { renderer, scene, camera } = inp;
  const size = renderer.getSize(new THREE.Vector2());
  const w = width, h = Math.max(8, Math.round((width * size.y) / Math.max(1, size.x)));
  if (!rt || rt.width !== w || rt.height !== h) {
    rt?.dispose();
    rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: true });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
  }
  const roots = new Set(inp.enemies.map((e) => e.root));
  const kinds = classify(scene, inp.gun, roots);
  const saved = new Map<THREE.Object3D, boolean>();
  for (const o of kinds.keys()) saved.set(o, o.visible);
  const show = (pred: (k: MeasureKind) => boolean) => { for (const [o, k] of kinds) o.visible = saved.get(o)! && pred(k); };
  const n = w * h;
  const b0 = new Uint8Array(n * 4), b1 = new Uint8Array(n * 4), bv = new Uint8Array(n * 4);
  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const bg = scene.background;
  renderer.autoClear = false;
  try {
    renderer.setRenderTarget(rt);
    // Effects over black, then over white, each with the world's depth under them.
    for (const [col, buf] of [[black, b0], [white, b1]] as const) {
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, true);
      show((k) => k === 'world' || k === 'enemy');
      renderer.render(scene, camera);
      renderer.setClearColor(col, 1);
      renderer.clear(true, false, false);
      show((k) => k === 'fx');
      renderer.render(scene, camera);
      read(renderer, rt, buf);
    }
    let fx = 0, fxAny = 0, fxMax = 0;
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let ch = 0; ch < 3; ch++) a = Math.max(a, 1 - (b1[i * 4 + ch]! - b0[i * 4 + ch]!) / 255);
      if (a > alpha) fx++;
      if (a > 0.1) fxAny++;
      if (a > fxMax) fxMax = a;
    }
    // The gun alone over a clear.
    renderer.setClearColor(0x000000, 0);
    renderer.clear(true, true, true);
    show((k) => k === 'gun');
    renderer.render(scene, camera);
    read(renderer, rt, bv);
    let view = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (bv[(y * w + x) * 4 + 3]! > 25) { view++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    // Every enemy alone over a clear.
    renderer.clear(true, true, true);
    show((k) => k === 'enemy');
    renderer.render(scene, camera);
    read(renderer, rt, bv);
    let enemy = 0;
    for (let i = 0; i < n; i++) if (bv[i * 4 + 3]! > 25) enemy++;
    const bw = x1 >= x0 ? (x1 - x0 + 1) / w : 0, bh = y1 >= y0 ? (y1 - y0 + 1) / h : 0;
    // Each robot's projected height (its visible meshes' box).
    show(() => true);
    const enemies: EnemyMeasure[] = [];
    camera.updateMatrixWorld();
    for (const e of inp.enemies) {
      if (!e.root.visible) continue;
      box.makeEmpty();
      e.root.traverseVisible((o) => { if (isRenderable(o) && kinds.get(o) === 'enemy') box.expandByObject(o); });
      if (box.isEmpty()) continue;
      let lo = Infinity, hi = -Infinity, front = false;
      for (let k = 0; k < 8; k++) {
        c.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
        const d = c.clone().applyMatrix4(camera.matrixWorldInverse);
        if (-d.z < camera.near) continue;
        front = true;
        c.project(camera);
        lo = Math.min(lo, c.y); hi = Math.max(hi, c.y);
      }
      if (!front) continue;
      const frac = Math.max(0, Math.min(1, hi) - Math.max(-1, lo)) / 2;
      box.getCenter(c);
      enemies.push({ id: e.id, kind: e.kind, dist: +c.distanceTo(camera.position).toFixed(1), px: Math.round(frac * inp.cssHeight), frac: +frac.toFixed(3) });
    }
    return {
      w, h, fx: fx / n, fxAny: fxAny / n, fxMax, view: view / n, viewBoxW: bw, viewBoxH: bh, viewBox: bw * bh,
      enemyCover: enemy / n, enemies,
    };
  } finally {
    for (const [o, v] of saved) o.visible = v;
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAuto;
    renderer.setClearColor(prevClear, prevAlpha);
    scene.background = bg;
  }
}
