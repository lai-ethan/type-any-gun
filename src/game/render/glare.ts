// Glare limits: no effect, and no pile of overlapping effects, may blind the player.
//   - no single effect and no sum of effects may cover more than GLARE.maxCover of the
//     screen at more than GLARE.strongAlpha opacity for longer than GLARE.graceS;
//   - a muzzle flash never covers more than GLARE.flashCover of the screen;
//   - effect fragments fade out within GLARE.nearFadeM of the camera (nearFade, a shader
//     patch), so a cloud or a fireball the player stands in is a thin haze, never a wall.
//
// measureGlare projects every effect in a scene (transparent or additive materials, and
// anything marked userData.fx) to the screen as a bounding disc: its covered fraction ×
// its effective opacity. GlareGuard runs it every frame after the effects update and,
// once the strong cover has stayed over the cap past the grace time, scales the worst
// offenders' opacity down (restored the next frame, so effects that set their own
// opacity keep working). Tests use the same measure on staged scenes.

import * as THREE from 'three';

export const GLARE = {
  /** Most of the screen (0..1) strong effects may cover together... */
  maxCover: 0.15,
  /** ... where strong means more opaque than this... */
  strongAlpha: 0.35,
  /** ... for longer than this (s). */
  graceS: 0.1,
  /** A muzzle flash's most screen cover. */
  flashCover: 0.06,
  /** Effect fragments nearer the camera than this (m) fade out (fully gone at NEAR_GONE_M). */
  nearFadeM: 1.5,
  nearGoneM: 0.35,
} as const;

const TAN = (fovDeg: number) => Math.tan((fovDeg * Math.PI) / 360);

/**
 * The fraction (0..1) of a screen of `aspect` and vertical FOV `fovDeg` that a sphere of
 * `radius` m covers, centred at camera-space (x, y, z) (camera looking down -z): 1 when the
 * eye is inside it, 0 when it is wholly behind the eye or off screen. Its disc is clipped to
 * the screen (its bounding box clipped, × π/4).
 */
export function sphereCover(x: number, y: number, z: number, radius: number, fovDeg: number, aspect: number): number {
  if (!(radius > 0)) return 0;
  const d = Math.hypot(x, y, z);
  if (d <= radius) return 1;
  const depth = -z;
  if (depth <= -radius) return 0;
  const t = TAN(fovDeg);
  // Angular radius, and the disc's centre on screen (NDC). A disc reaching behind the eye plane is clamped to a near depth.
  const ang = Math.asin(Math.min(1, radius / d));
  const dz = Math.max(depth, radius * 0.25, 1e-3);
  const cx = x / dz / (t * aspect), cy = y / dz / t;
  const ry = Math.tan(Math.min(1.45, ang)) / t, rx = ry / aspect;
  const x0 = Math.max(-1, cx - rx), x1 = Math.min(1, cx + rx), y0 = Math.max(-1, cy - ry), y1 = Math.min(1, cy + ry);
  if (x1 <= x0 || y1 <= y0) return 0;
  const box = ((x1 - x0) * (y1 - y0)) / 4;
  // A disc fully inside its box covers π/4 of it; a heavily clipped one covers more of what is left.
  const clipped = (x1 - x0) * (y1 - y0) / (4 * rx * ry);
  return Math.min(1, box * (Math.PI / 4 + (1 - Math.PI / 4) * (1 - Math.min(1, clipped))));
}

/** The opacity an effect material shows at (0..1): additive by its colour's brightness, else its opacity. */
export function effectiveAlpha(mat: THREE.Material, tint?: THREE.Color): number {
  const m = mat as THREE.MeshBasicMaterial;
  let a = m.opacity ?? 1;
  if (mat.blending === THREE.AdditiveBlending) {
    const c = m.color ? Math.max(m.color.r, m.color.g, m.color.b) : 1;
    const t = tint ? Math.max(tint.r, tint.g, tint.b) : 1;
    a *= Math.min(1, c * t);
  }
  return Math.max(0, Math.min(1, a));
}

/** True for an effect: an object or material marked as one (markEffects, or userData.fx set by hand). */
function isEffect(o: THREE.Object3D): boolean {
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  if (!m || Array.isArray(m)) return false;
  if (o.userData.noGlare) return false;
  return m.visible && (o.userData.fx === true || m.userData.fx === true);
}

/**
 * Marks every transparent or additive material under `root` as an effect (measured by the
 * guard) and patches it to fade near the camera, skipping anything under `skip` (the camera:
 * the gun, its flash, the screen tint) and objects marked userData.noNearFade (shots leaving
 * the barrel stay drawn; they are still measured).
 */
export function markEffects(root: THREE.Object3D, skip: THREE.Object3D | null): void {
  const walk = (o: THREE.Object3D): void => {
    if (o === skip) return;
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (m && !Array.isArray(m) && (m.transparent || m.blending === THREE.AdditiveBlending)) {
      if (o.userData.noNearFade) o.userData.fx = true;
      else { m.userData.fx = true; nearFade(m); }
    }
    for (const c of o.children) walk(c);
  };
  walk(root);
}

export interface GlareItem { obj: THREE.Object3D; cover: number; alpha: number }
export interface GlareReading {
  /** Screen covered by strong effects, summed (may pass 1). */
  strong: number;
  /** The largest single effect's cover at strong opacity. */
  worst: number;
  items: GlareItem[];
}

const v = new THREE.Vector3();
const s = new THREE.Vector3();
const q = new THREE.Quaternion();
const mi = new THREE.Matrix4();
const mw = new THREE.Matrix4();
const view = new THREE.Matrix4();
const tint = new THREE.Color();

function visibleChain(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (!p.visible) return false;
  return true;
}

/** A particle is never taller on screen than this fraction of the view (particles.ts MAX_POINT_FRAC). */
const POINT_FRAC = 0.045;

/** Strong screen cover of a particle pool (aSize m, aAlpha, aColor per point; squares, faded near the eye like the shader). */
function pointsCover(p: THREE.Points, fov: number, aspect: number): number {
  const g = p.geometry;
  const pos = g.getAttribute('position'), size = g.getAttribute('aSize'), alpha = g.getAttribute('aAlpha'), col = g.getAttribute('aColor');
  if (!pos || !size || !alpha) return 0;
  const additive = (p.material as THREE.Material).blending === THREE.AdditiveBlending;
  const ug = ((p.material as THREE.ShaderMaterial).uniforms?.uGlare?.value as number | undefined) ?? 1;
  const t = TAN(fov);
  let cover = 0;
  for (let i = 0; i < pos.count; i++) {
    let a = alpha.getX(i) * ug;
    if (!(a > 0.02)) continue;
    v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(p.matrixWorld).applyMatrix4(view);
    const depth = -v.z;
    if (depth <= 0.05) continue;
    a *= nearK(depth);
    if (additive && col) a *= Math.min(1, Math.max(col.getX(i), col.getY(i), col.getZ(i)));
    if (a <= GLARE.strongAlpha) continue;
    const frac = Math.min(POINT_FRAC, size.getX(i) / (2 * depth * t));
    cover += (frac * frac) / aspect;
  }
  return cover;
}

/** The near-camera fade factor at `depth` m (smoothstep from GLARE.nearGoneM to GLARE.nearFadeM). */
export function nearK(depth: number): number {
  const u = Math.max(0, Math.min(1, (depth - GLARE.nearGoneM) / (GLARE.nearFadeM - GLARE.nearGoneM)));
  return u * u * (3 - 2 * u);
}

/** Every effect's screen cover and opacity, for a camera (its matrices must be current). */
export function measureGlare(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, out: GlareItem[] = []): GlareReading {
  out.length = 0;
  view.copy(camera.matrixWorldInverse);
  const fov = camera.fov / Math.max(1e-3, camera.zoom || 1);
  const aspect = camera.aspect || 1;
  let strong = 0, worst = 0;
  scene.traverseVisible((o) => {
    if (!isEffect(o)) return;
    const mesh = o as THREE.Mesh;
    const geo = mesh.geometry as THREE.BufferGeometry | undefined;
    if (!geo) return;
    if ((o as THREE.Points).isPoints) {
      const c = pointsCover(o as THREE.Points, fov, aspect);
      if (c > 0) { strong += c; worst = Math.max(worst, c); out.push({ obj: o, cover: c, alpha: 1 }); }
      return;
    }
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const bs = geo.boundingSphere!;
    const mat = mesh.material as THREE.Material;
    const inst = (o as THREE.InstancedMesh).isInstancedMesh ? o as THREE.InstancedMesh : null;
    const n = inst ? inst.count : 1;
    let cover = 0, alphaMax = 0;
    // How much of its bounding disc the shape fills (a thin ring, text on a card).
    const fill = ((geo.userData.fill as number | undefined) ?? 1) * ((o.userData.glareFill as number | undefined) ?? 1);
    for (let i = 0; i < n; i++) {
      if (inst) {
        inst.getMatrixAt(i, mi);
        mw.multiplyMatrices(o.matrixWorld, mi);
      } else mw.copy(o.matrixWorld);
      mw.decompose(v, q, s);
      const scale = Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
      if (!(scale > 1e-5)) continue;
      v.copy(bs.center).applyMatrix4(mw).applyMatrix4(view);
      const c = sphereCover(v.x, v.y, v.z, bs.radius * scale, fov, aspect) * fill;
      if (c <= 0) continue;
      if (inst?.instanceColor) inst.getColorAt(i, tint);
      const a = effectiveAlpha(mat, inst?.instanceColor ? tint : undefined) * ((o.userData.glareAlpha as number | undefined) ?? 1);
      if (a <= 0.02) continue;
      if (a > GLARE.strongAlpha) { cover += c; worst = Math.max(worst, c); }
      alphaMax = Math.max(alphaMax, a);
    }
    if (cover > 0) { strong += cover; out.push({ obj: o, cover, alpha: alphaMax }); }
  });
  return { strong, worst, items: out };
}

/**
 * Holds every frame to the glare limits: run after the effects update and before the
 * render. Over the cap for longer than the grace time, the largest strong effects have
 * their material opacity scaled until the rest fits (or they are down to strongAlpha).
 */
export class GlareGuard {
  private overS = 0;
  private readonly items: GlareItem[] = [];
  /** Materials scaled last frame: their own opacity, and what the guard set. */
  private readonly scaled = new Map<THREE.Material, { base: number; set: number }>();
  /** Particle materials (uGlare uniform) scaled last frame. */
  private readonly scaledU = new Set<THREE.ShaderMaterial>();
  /** The last reading (for checks). */
  last: GlareReading = { strong: 0, worst: 0, items: [] };
  /** Frames in which the guard had to cut something (for checks). */
  cuts = 0;

  apply(scene: THREE.Object3D, camera: THREE.PerspectiveCamera, dt: number): GlareReading {
    // Give back what was scaled last frame (unless the effect set its own opacity since).
    for (const [m, x] of this.scaled) if ((m as THREE.MeshBasicMaterial).opacity === x.set) (m as THREE.MeshBasicMaterial).opacity = x.base;
    this.scaled.clear();
    for (const m of this.scaledU) m.uniforms.uGlare!.value = 1;
    this.scaledU.clear();
    camera.updateMatrixWorld();
    const r = measureGlare(scene, camera, this.items);
    this.last = r;
    if (r.strong <= GLARE.maxCover) { this.overS = 0; return r; }
    this.overS += Math.max(0, dt);
    if (this.overS <= GLARE.graceS) return r;
    this.cuts++;
    // Largest first: bring each down to just under strong until the rest fits.
    r.items.sort((a, b) => b.cover - a.cover);
    let left = r.strong;
    for (const it of r.items) {
      if (left <= GLARE.maxCover) break;
      const mat = (it.obj as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (!visibleChain(it.obj) || this.scaled.has(mat)) continue;
      const sh = mat as unknown as THREE.ShaderMaterial;
      if (sh.isShaderMaterial) {
        // A particle pool: fade it under strong (uGlare scales every point's alpha). Thinning by its share of
        // the excess is not enough: a point at full alpha halved is still strong and covers just as much.
        const u = sh.uniforms?.uGlare;
        if (!u || this.scaledU.has(sh)) continue;
        u.value = GLARE.strongAlpha * 0.95;
        this.scaledU.add(sh);
        left -= it.cover;
        continue;
      }
      const k = (GLARE.strongAlpha * 0.95) / Math.max(1e-3, it.alpha);
      if (k >= 1) continue;
      const base = mat.opacity;
      mat.opacity = base * k;
      mat.transparent = true;
      this.scaled.set(mat, { base, set: mat.opacity });
      left -= it.cover;
    }
    return r;
  }
}

/**
 * Patches an effect material so its fragments fade out near the camera: fully gone at
 * GLARE.nearGoneM, full strength from GLARE.nearFadeM. Additive materials fade their
 * colour, the rest their alpha. Safe to call more than once on a material.
 */
export function nearFade(mat: THREE.Material): THREE.Material {
  // Custom shaders (the particle points) fade in their own vertex shader (particles.ts).
  if (mat.userData.nearFade || (mat as THREE.ShaderMaterial).isShaderMaterial) return mat;
  mat.userData.nearFade = true;
  const prev = mat.onBeforeCompile;
  const additive = mat.blending === THREE.AdditiveBlending;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    // A sprite's vertex shader has no <project_vertex> (it builds mvPosition itself): the depth is taken before its
    // <logdepthbuf_vertex>, or it would stay 0 and fade every sprite (damage numbers, glints) out entirely.
    const vs = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vNearDepth;');
    sh.vertexShader = vs.includes('#include <project_vertex>')
      ? vs.replace('#include <project_vertex>', '#include <project_vertex>\nvNearDepth = -mvPosition.z;')
      : vs.replace('#include <logdepthbuf_vertex>', 'vNearDepth = -mvPosition.z;\n#include <logdepthbuf_vertex>');
    const fade = `float nearK = smoothstep(${GLARE.nearGoneM.toFixed(3)}, ${GLARE.nearFadeM.toFixed(3)}, vNearDepth);\n`
      + (additive ? 'gl_FragColor.rgb *= nearK;\ngl_FragColor.a *= nearK;\n' : 'gl_FragColor.a *= nearK;\n');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vNearDepth;')
      .replace(/}\s*$/, `${fade}}`);
  };
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => `${key.call(mat)}|nearFade`;
  mat.needsUpdate = true;
  return mat;
}

/** The largest size (m, a square card's side) a flash `depth` m in front of the eye may have to cover at most GLARE.flashCover. */
export function flashMaxSize(depth: number, fovDeg: number, aspect: number): number {
  const h = 2 * Math.max(0.01, depth) * TAN(fovDeg);
  const area = GLARE.flashCover * h * h * aspect;
  // A star card is a square; its visible disc is about π/4 of it.
  // 5% under, so the disc's perspective growth (tan of its angle) stays inside the cap.
  return 0.95 * Math.sqrt(area / (Math.PI / 4));
}
