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
  /** Shares of the central region (CENTRE_BOX: where the enemies the player aims at are) covered by effects above `alpha`, and by the held gun. */
  fxCentre: number; viewCentre: number;
  /** Share of the screen the held gun covers, and its pixel box (fractions of width, height, area). */
  view: number; viewBoxW: number; viewBoxH: number; viewBox: number;
  /** Share of the screen every enemy covers together, and of the central region (CENTRE_BOX). */
  enemyCover: number; enemyCentre: number;
  /** Each living robot: distance (m), on-screen height (CSS px and fraction of the screen height). */
  enemies: EnemyMeasure[];
  /** With opts.blame: the effects with the most strong cover, each measured alone. */
  blame?: { what: string; cover: number; centre: number }[];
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

/** The central region the centre covers are read over: this span of the width and of the height (the middle 40% each way). */
export const CENTRE_BOX: readonly [number, number] = [0.3, 0.7];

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
    if (o.userData.measure === 'fx') k = 'fx'; // an effect hung on the gun (its flash) or anything else marked
    else if (o === gun) k = 'gun';
    else if (enemyRoots.has(o)) k = 'enemy';
    else if (!k && o.userData.measure && o.userData.measure !== 'fx') k = o.userData.measure as MeasureKind;
    if (isRenderable(o)) out.set(o, k ?? (looksFx(o) ? 'fx' : 'world'));
    for (const ch of o.children) walk(ch, k);
  };
  walk(scene, null);
  return out;
}

function visibleUp(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o.parent; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** A short label for an effect: its name chain, geometry, material colour and blending. */
function describe(o: THREE.Object3D): string {
  const names: string[] = [];
  for (let p: THREE.Object3D | null = o; p && names.length < 3; p = p.parent) if (p.name) names.push(p.name);
  const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
  const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  const col = m && !Array.isArray(m) && m.color ? m.color.getHexString() : '-';
  const inst = (o as THREE.InstancedMesh).isInstancedMesh ? `x${(o as THREE.InstancedMesh).count}` : '';
  return `${names.join('<') || o.type}|${g?.type ?? ''}${inst}|#${col}|${m && !Array.isArray(m) ? (m.blending === THREE.AdditiveBlending ? 'add' : 'norm') + ' op' + (m.opacity ?? 1).toFixed(2) : ''}|${o.parent?.type ?? ''}`;
}

let measuring = false;

function read(renderer: THREE.WebGLRenderer, w: number, h: number, buf: Uint8Array): void {
  const gl = renderer.getContext();
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
}

/** Renders the frame's passes and reads them back (see the file comment). `alpha`: the strong-opacity threshold. */
export function measureFrame(inp: MeasureInput, alpha = 0.35, width = 160, opts: { blame?: boolean } = {}): FrameMeasure {
  const { renderer, scene, camera } = inp;
  const size = renderer.getSize(new THREE.Vector2());
  const w = width, h = Math.max(8, Math.round((width * size.y) / Math.max(1, size.x)));
  const roots = new Set(inp.enemies.map((e) => e.root));
  const kinds = classify(scene, inp.gun, roots);
  const saved = new Map<THREE.Object3D, boolean>();
  for (const o of kinds.keys()) saved.set(o, o.visible);
  const show = (pred: (k: MeasureKind) => boolean) => { for (const [o, k] of kinds) o.visible = saved.get(o)! && pred(k); };
  const n = w * h;
  const b0 = new Uint8Array(n * 4), b1 = new Uint8Array(n * 4);
  const prevAuto = renderer.autoClear;
  const prevClear = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const bg = scene.background;
  renderer.autoClear = false;
  // Particle sizes are in drawing-buffer pixels (particles.ts sets uScale, uMaxPx in onBeforeRender): scaled to the small target.
  const k = h / Math.max(1, renderer.getDrawingBufferSize(new THREE.Vector2()).y);
  const hooks: { o: THREE.Object3D; f: THREE.Object3D['onBeforeRender'] }[] = [];
  for (const o of kinds.keys()) {
    const u = (o as THREE.Points).isPoints ? ((o as THREE.Points).material as THREE.ShaderMaterial).uniforms : undefined;
    if (!u?.uScale) continue;
    const f = o.onBeforeRender;
    hooks.push({ o, f });
    o.onBeforeRender = function (this: THREE.Object3D, ...args: Parameters<THREE.Object3D['onBeforeRender']>) {
      f.apply(this, args);
      if (measuring) { u.uScale!.value *= k; if (u.uMaxPx) u.uMaxPx.value *= k; }
    };
  }
  try {
    // The passes draw into the canvas's own corner (w × h drawing-buffer px), blended exactly as the screen
    // is (sRGB-encoded values), and are read straight back; the next frame redraws the whole canvas.
    renderer.setRenderTarget(null);
    const pr = renderer.getPixelRatio();
    renderer.setViewport(0, 0, w / pr, h / pr);
    renderer.setScissor(0, 0, w / pr, h / pr);
    renderer.setScissorTest(true);
    measuring = true;
    // `layer` alone over black, then over white (with `depth`'s depth under it); per pixel the opacity it shows
    // is 1 - (white - black), worst channel (exact for normal blending, the added brightness for additive).
    const opacity = (layer: (k: MeasureKind) => boolean, depth: ((k: MeasureKind) => boolean) | null, only?: THREE.Object3D): Float32Array => {
      for (const [col, buf] of [[black, b0], [white, b1]] as const) {
        renderer.setClearColor(0x000000, 1);
        renderer.clear(true, true, true);
        if (depth) { show(depth); renderer.render(scene, camera); }
        renderer.setClearColor(col, 1);
        renderer.clear(true, false, false);
        if (only) for (const x of kinds.keys()) x.visible = x === only;
        else show(layer);
        renderer.render(scene, camera);
        read(renderer, w, h, buf);
      }
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        let a = 0;
        for (let ch = 0; ch < 3; ch++) a = Math.max(a, 1 - (b1[i * 4 + ch]! - b0[i * 4 + ch]!) / 255);
        out[i] = a;
      }
      return out;
    };
    const solid = (k: MeasureKind) => k === 'world' || k === 'enemy';
    const fxA = opacity((k) => k === 'fx', solid);
    let fx = 0, fxAny = 0, fxMax = 0;
    const cx0 = Math.floor(w * CENTRE_BOX[0]), cx1 = Math.ceil(w * CENTRE_BOX[1]), cy0 = Math.floor(h * CENTRE_BOX[0]), cy1 = Math.ceil(h * CENTRE_BOX[1]);
    const inCentre = (i: number): boolean => { const x = i % w, y = (i / w) | 0; return x >= cx0 && x < cx1 && y >= cy0 && y < cy1; };
    const nc = Math.max(1, (cx1 - cx0) * (cy1 - cy0));
    let fxC = 0, viewC = 0;
    for (let i = 0; i < n; i++) {
      const a = fxA[i]!;
      if (a > alpha && inCentre(i)) fxC++;
      if (a > alpha) fx++;
      if (a > 0.1) fxAny++;
      if (a > fxMax) fxMax = a;
    }
    // The gun alone, and its pixel box.
    const gunA = opacity((k) => k === 'gun', null);
    let view = 0, x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (gunA[y * w + x]! > 0.5 && x >= cx0 && x < cx1 && y >= cy0 && y < cy1) viewC++;
      if (gunA[y * w + x]! > 0.5) { view++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    // Every enemy, over the world's depth (what is behind a wall is not seen).
    const enA = opacity((k) => k === 'enemy', (k) => k === 'world');
    let enemy = 0, enemyC = 0;
    for (let i = 0; i < n; i++) if (enA[i]! > 0.5) { enemy++; if (inCentre(i)) enemyC++; }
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
    // blame: each visible effect alone (over the world's depth), its strong cover; the largest first.
    let blame: { what: string; cover: number; centre: number }[] | undefined;
    if (opts.blame) {
      blame = [];
      const fxs = [...kinds].filter(([o, k]) => k === 'fx' && saved.get(o) && visibleUp(o)).map(([o]) => o);
      for (const o of fxs) {
        const oa = opacity(() => false, solid, o);
        let k = 0, kc = 0;
        for (let i = 0; i < n; i++) if (oa[i]! > alpha) { k++; if (inCentre(i)) kc++; }
        if (k > 0) blame.push({ what: describe(o), cover: +(k / n).toFixed(3), centre: +(kc / nc).toFixed(3) });
      }
      blame.sort((a, b) => b.cover - a.cover);
      blame.length = Math.min(blame.length, 10);
    }
    return {
      blame,
      w, h, fx: fx / n, fxAny: fxAny / n, fxMax, fxCentre: fxC / nc, viewCentre: viewC / nc, view: view / n, viewBoxW: bw, viewBoxH: bh, viewBox: bw * bh,
      enemyCover: enemy / n, enemyCentre: enemyC / nc, enemies,
    };
  } finally {
    measuring = false;
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
    renderer.setScissor(0, 0, size.x, size.y);
    for (const x of hooks) x.o.onBeforeRender = x.f;
    for (const [o, v] of saved) o.visible = v;
    renderer.autoClear = prevAuto;
    renderer.setClearColor(prevClear, prevAlpha);
    scene.background = bg;
  }
}
