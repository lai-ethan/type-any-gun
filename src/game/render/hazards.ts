// Floor hazards (sim/world.ts `hazards`), drawn as parts of the place rather
// than decals on it:
//   lava    a pit cut into the floor (GameScene recuts the floor round it). A
//           crust of dark plates drifts slowly on the surface with hot cracks
//           between them, pixel-snapped to the floor texture's density; the
//           banks glow; a ragged basalt lip rings the pool; the pit walls and
//           the floor and block faces beside it catch an additive glow; embers
//           rise now and then. Colours come from the room theme (`lava`).
//   spikes  a slotted steel grate in a low frame, a thin warning light inside
//           the frame that brightens while the spikes are up, and dark steel
//           spikes with bright tips rising out of the slots.
// Built once per hazard list (a new room), all merged or instanced: about five
// draw calls for every lava pool in a room together and four for every spike
// bed. Per frame only uniforms, two opacities and the spikes' height change.

import * as THREE from 'three';
import type { AABB } from '../../sim/types';
import type { Hazard, World } from '../../sim/world';
import { edgeField, openEdges, type Rect } from './pits';
import { seeded, type RoomTheme } from './theme';

/** Lava surface height below the floor, metres (shallow: enemies walk across it at floor height). */
export const LAVA_DROP = 0.08;
/** Pit walls reach this far below the floor (past the surface, so no gap shows). */
const PIT_DEPTH = 0.3;
/** Spike grate height above the floor. */
const GRATE_Y = 0.025;
/** Spike spacing (sim-independent, as before): one every 0.7 m from 0.35 m in. */
const SPIKE_STEP = 0.7;
const EMBERS_MAX = 220;

const LAVA_VERT = /* glsl */ `
#include <fog_pars_vertex>
varying vec2 vW;
void main() {
  vW = position.xz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// Two layers of drifting Voronoi plates: the big crust plates and a finer crazing.
// Cracks (where the nearest two cell points are about equally near) glow hot; the
// plates stay dark with a warm bloom near the cracks. Positions are snapped to
// 8 texels a metre, the floor texture's density, so it reads as the same pixel art.
const LAVA_FRAG = /* glsl */ `
#include <fog_pars_fragment>
uniform float uTime;
uniform vec3 uHot;
uniform vec3 uCore;
uniform vec3 uCrust;
uniform sampler2D uEdge;
uniform vec4 uEdgeBox; // origin x, z; size x, z (metres)
varying vec2 vW;
vec2 h2(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
vec3 cells(vec2 x, float wob) {
  vec2 n = floor(x), f = fract(x);
  float f1 = 8.0, f2 = 8.0, id = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j));
    vec2 o = h2(n + g);
    float idc = o.x;
    o = 0.5 + 0.36 * sin(uTime * wob + 6.2831 * o);
    vec2 r = g + o - f;
    float d = dot(r, r);
    if (d < f1) { f2 = f1; f1 = d; id = idc; } else if (d < f2) { f2 = d; }
  }
  return vec3(sqrt(f1), sqrt(f2), id);
}
void main() {
  vec2 p = (floor(vW * 8.0) + 0.5) / 8.0;
  vec2 flow = vec2(uTime * 0.06, uTime * 0.035);
  vec3 a = cells(p * 0.8 + flow, 0.25);
  vec3 b = cells(p * 2.2 - flow * 1.7 + 7.3, 0.6);
  float crack = 1.0 - smoothstep(0.02, 0.15, a.y - a.x);
  float fine = (1.0 - smoothstep(0.01, 0.045, b.y - b.x)) * (1.0 - crack);
  float pulse = 0.78 + 0.22 * sin(uTime * 1.6 + a.z * 6.2831);
  float edge = texture2D(uEdge, (vW - uEdgeBox.xy) / uEdgeBox.zw).r;
  float bank = 1.0 - smoothstep(0.0, 0.35, edge);
  float heat = clamp((crack * 0.95 + fine * 0.2) * pulse + bank * 0.7, 0.0, 1.0);
  // Plates: each its own shade, mottled by the fine layer, warmer toward their cracks.
  float mottle = 0.8 + 0.4 * fract(b.z * 7.0) - 0.25 * smoothstep(0.25, 0.0, b.x);
  vec3 crust = uCrust * (0.75 + 0.5 * a.z) * mottle + uHot * 0.1 * (1.0 - smoothstep(0.0, 0.4, a.y - a.x));
  vec3 col = mix(crust, uHot, heat);
  col = mix(col, uCore, smoothstep(0.8, 1.0, heat) * 0.65);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

const EMBER_VERT = /* glsl */ `
uniform float uTime;
uniform float uHalfH;
attribute float aSeed;
varying float vLife;
void main() {
  float rate = 0.16 + 0.2 * fract(aSeed * 7.13);
  float cyc = uTime * rate + aSeed * 13.7;
  float ph = fract(cyc);
  float on = step(0.62, fract(sin((floor(cyc) + aSeed * 91.0) * 12.9898) * 43758.5453));
  vec3 p = position;
  p.y += ph * (1.0 + 1.6 * fract(aSeed * 3.7));
  p.x += sin(ph * 5.0 + aSeed * 40.0) * 0.3 * ph;
  p.z += cos(ph * 4.0 + aSeed * 23.0) * 0.3 * ph;
  vLife = ph;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = on * clamp(0.05 * projectionMatrix[1][1] * uHalfH / max(0.1, -mv.z), 1.5, 7.0);
}`;

const EMBER_FRAG = /* glsl */ `
uniform vec3 uHot;
uniform vec3 uCore;
varying float vLife;
void main() {
  float fade = (1.0 - vLife) * smoothstep(0.0, 0.08, vLife);
  gl_FragColor = vec4(mix(mix(uHot, uCore, 0.35), uHot * 0.6, vLife) * fade, 1.0);
  #include <colorspace_fragment>
}`;

const tmp = new THREE.Color();

export class HazardLayer {
  readonly group = new THREE.Group();
  private hazardsOf: readonly Hazard[] | null = null;
  private lavaList: Rect[] = [];
  private time = 0;

  // Shared materials (live across rooms; recoloured by setTheme).
  private readonly lavaMat: THREE.ShaderMaterial;
  private readonly emberMat: THREE.ShaderMaterial;
  private readonly pitMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  private readonly lipMat = new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true });
  private readonly glowMat = new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  private readonly grateMat: THREE.MeshLambertMaterial;
  private readonly frameMat = new THREE.MeshLambertMaterial({ color: 0x5a606c, flatShading: true });
  private readonly warnMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
  private readonly spikeMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  private readonly spikeGeo: THREE.BufferGeometry;
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private edgeTex: THREE.DataTexture | null = null;

  private spikes: THREE.InstancedMesh | null = null;
  private spikeLift = -0.62;
  private warnDim = new THREE.Color();
  private warnHot = new THREE.Color();
  private readonly drawSize = new THREE.Vector2();

  private hot = new THREE.Color();
  private solids: readonly AABB[] = [];
  private floorY = 0;

  constructor(scene: THREE.Scene, private readonly renderer: THREE.WebGLRenderer | null = null) {
    scene.add(this.group);
    this.lavaMat = new THREE.ShaderMaterial({
      vertexShader: LAVA_VERT, fragmentShader: LAVA_FRAG, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uHot: { value: new THREE.Color() }, uCore: { value: new THREE.Color() }, uCrust: { value: new THREE.Color() },
        uEdge: { value: null }, uEdgeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      }]),
    });
    this.emberMat = new THREE.ShaderMaterial({
      vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      uniforms: { uTime: { value: 0 }, uHalfH: { value: 400 }, uHot: { value: new THREE.Color() }, uCore: { value: new THREE.Color() } },
    });
    // Spikes: dark steel at the root, bright worn tips.
    const cone = new THREE.ConeGeometry(0.12, 0.6, 4).translate(0, 0.3, 0).toNonIndexed();
    const pos = cone.getAttribute('position');
    const col: number[] = [];
    const lo = new THREE.Color(0x2c3038), hi = new THREE.Color(0xe4e8ee);
    for (let i = 0; i < pos.count; i++) {
      const k = Math.pow(Math.max(0, pos.getY(i)) / 0.6, 1.6);
      tmp.copy(lo).lerp(hi, k);
      col.push(tmp.r, tmp.g, tmp.b);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    cone.computeVertexNormals();
    this.spikeGeo = cone;
    this.grateMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: grateTexture() });

    // Hidden stand-ins for every program a hazard uses, outside `group` (which is
    // emptied per room), so GameScene's prewarm compiles them before the first
    // lava room instead of stalling on it.
    const warm = new THREE.Group();
    warm.visible = false;
    const tiny = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    for (const mat of [this.lavaMat, this.pitMat, this.glowMat, this.grateMat, this.warnMat]) warm.add(new THREE.Mesh(tiny, mat));
    const lipWarm = new THREE.InstancedMesh(tiny, this.lipMat, 1);
    lipWarm.setColorAt(0, tmp.setScalar(1));
    warm.add(lipWarm, new THREE.InstancedMesh(tiny, this.frameMat, 1), new THREE.InstancedMesh(this.spikeGeo, this.spikeMat, 1));
    const pts = new THREE.BufferGeometry();
    pts.setAttribute('position', new THREE.Float32BufferAttribute([0, -50, 0], 3));
    pts.setAttribute('aSeed', new THREE.Float32BufferAttribute([0], 1));
    warm.add(new THREE.Points(pts, this.emberMat));
    scene.add(warm);
  }

  /** Colours from the room's palette (call before the room's hazards arrive). */
  setTheme(t: RoomTheme): void {
    const u = this.lavaMat.uniforms;
    this.hot.setHex(t.lava);
    (u.uHot!.value as THREE.Color).copy(this.hot);
    (u.uCore!.value as THREE.Color).copy(this.hot).lerp(tmp.setHex(0xfff0c8), 0.6);
    (u.uCrust!.value as THREE.Color).setHex(0x3a1e16).lerp(tmp.setHex(t.wallTrim), 0.25);
    (this.emberMat.uniforms.uHot!.value as THREE.Color).copy(this.hot);
    (this.emberMat.uniforms.uCore!.value as THREE.Color).copy(u.uCore!.value as THREE.Color);
    this.lipMat.color.setHex(0x2e2420).lerp(tmp.setHex(t.floor), 0.3);
    this.grateMat.color.setHex(t.wallTrim).lerp(tmp.setHex(0x8a909c), 0.45);
    this.frameMat.color.setHex(t.wallTrim).lerp(tmp.setHex(0xb0b6c0), 0.4);
    this.warnDim.setHex(0xff3a24).multiplyScalar(0.28);
    this.warnHot.setHex(0xff4a2a).multiplyScalar(1.4);
    this.warnMat.color.copy(this.warnDim);
  }

  /** The room's solids and floor height, for the glow on block faces beside a pool. */
  setArena(solids: readonly AABB[], floorY: number): void {
    this.solids = solids;
    this.floorY = floorY;
  }

  /** The lava pools in use (holes to cut in the floor). */
  get lavaRects(): readonly Rect[] { return this.lavaList; }

  /** Drops the hazard meshes (a new room). */
  clear(): void {
    this.build([]);
  }

  /** Per frame. Returns true when the hazards were rebuilt (the floor needs recutting). */
  sync(world: World | null, dt: number): boolean {
    this.time += dt;
    const hazards = world?.hazards ?? [];
    let rebuilt = false;
    if (hazards !== this.hazardsOf && (hazards.length > 0 || (this.hazardsOf?.length ?? 0) > 0)) {
      this.build(hazards);
      rebuilt = true;
    }
    if (this.lavaList.length > 0) {
      this.lavaMat.uniforms.uTime!.value = this.time;
      this.emberMat.uniforms.uTime!.value = this.time;
      if (this.renderer) this.emberMat.uniforms.uHalfH!.value = this.renderer.getDrawingBufferSize(this.drawSize).y / 2;
      this.glowMat.opacity = 0.88 + 0.08 * Math.sin(this.time * 1.3) + 0.04 * Math.sin(this.time * 3.7);
    }
    if (this.spikes) {
      const up = !!world?.spikesUp;
      const target = up ? 0 : -0.62;
      this.spikeLift += (target - this.spikeLift) * Math.min(1, dt * (up ? 25 : 6));
      this.spikes.position.y = this.floorY + this.spikeLift;
      const k = Math.min(1, Math.max(0, (this.spikeLift + 0.62) / 0.62));
      this.warnMat.color.copy(this.warnDim).lerp(this.warnHot, k);
    }
    return rebuilt;
  }

  private build(list: readonly Hazard[]): void {
    this.hazardsOf = list;
    for (const c of [...this.group.children]) {
      this.group.remove(c);
      const m = c as THREE.Mesh;
      if (m.geometry && m.geometry !== this.box && m.geometry !== this.spikeGeo) m.geometry.dispose();
      if ((c as THREE.InstancedMesh).isInstancedMesh) (c as THREE.InstancedMesh).dispose();
    }
    this.spikes = null;
    this.edgeTex?.dispose();
    this.edgeTex = null;
    const toRect = (h: Hazard): Rect => ({ min: [h.min[0], h.min[1]], max: [h.max[0], h.max[1]] });
    this.lavaList = list.filter((h) => h.kind === 'lava').map(toRect);
    const beds = list.filter((h) => h.kind === 'spikes').map(toRect);
    if (this.lavaList.length > 0) this.buildLava(this.lavaList);
    if (beds.length > 0) this.buildSpikes(beds);
  }

  private buildLava(pools: Rect[]): void {
    const y0 = this.floorY;
    const ys = y0 - LAVA_DROP;
    const rnd = seeded(0x1a5a ^ Math.round(pools[0]!.min[0] * 31 + pools[0]!.min[1] * 17));

    // Surface: one quad per pool, merged.
    const sp: number[] = [], si: number[] = [];
    for (const r of pools) {
      const i = sp.length / 3;
      sp.push(r.min[0], ys, r.min[1], r.min[0], ys, r.max[1], r.max[0], ys, r.max[1], r.max[0], ys, r.min[1]);
      si.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
    const surf = new THREE.BufferGeometry();
    surf.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    surf.setIndex(si);
    surf.computeBoundingSphere();
    this.group.add(new THREE.Mesh(surf, this.lavaMat));

    // The banks' distance field, for the hot seam along the shore.
    const f = edgeField(pools, 8, 1);
    const bytes = new Uint8Array(f.nx * f.nz * 4);
    for (let k = 0; k < f.dist.length; k++) bytes[k * 4] = Math.round((f.dist[k]! / f.cap) * 255);
    const tex = new THREE.DataTexture(bytes, f.nx, f.nz, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    this.edgeTex = tex;
    const u = this.lavaMat.uniforms;
    u.uEdge!.value = tex;
    (u.uEdgeBox!.value as THREE.Vector4).set(f.origin[0], f.origin[1], f.nx / f.res, f.nz / f.res);

    // Pit walls, the lip, the glow on the floor and on block faces: all along the pools' open edges.
    const pieces = openEdges(pools, 0.6);
    const wp: number[] = [], wc: number[] = [];
    const gp: number[] = [], gc: number[] = [];
    const crustTop = new THREE.Color().setHex(0x1a1210);
    const hotLow = this.hot.clone().multiplyScalar(0.85);
    const quad = (P: number[], C: number[], v: number[][], c: THREE.Color[]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(...v[k]!); C.push(c[k]!.r, c[k]!.g, c[k]!.b); }
    };
    const black = new THREE.Color(0, 0, 0);
    const glowIn = this.hot.clone().multiplyScalar(0.13);
    const glowMid = this.hot.clone().multiplyScalar(0.045);
    const glowWall = this.hot.clone().multiplyScalar(0.22);
    const lip = new THREE.InstancedMesh(this.box, this.lipMat, pieces.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const yAxis = new THREE.Vector3(0, 1, 0);
    const pv = new THREE.Vector3(), sv = new THREE.Vector3();
    const lipC = new THREE.Color();
    const SKIRT = 1.6;
    pieces.forEach((pc, i) => {
      const [ax, az] = pc.a, [bx, bz] = pc.b, [nx, nz] = pc.out;
      // Wall: from the floor down past the surface, hot at the bottom.
      quad(wp, wc, [[ax, y0, az], [bx, y0, bz], [bx, y0 - PIT_DEPTH, bz], [ax, y0 - PIT_DEPTH, az]], [crustTop, crustTop, hotLow, hotLow]);
      // Lip: a ragged slab of crust straddling the bank, overhanging the pool a little.
      const len = Math.hypot(bx - ax, bz - az);
      const w = 0.2 + rnd() * 0.12;
      const h = 0.03 + rnd() * 0.05;
      const over = 0.04 + rnd() * 0.05;
      const off = w / 2 - over;
      pv.set((ax + bx) / 2 + nx * off, y0 + (h - 0.12) / 2, (az + bz) / 2 + nz * off);
      q.setFromAxisAngle(yAxis, nx !== 0 ? Math.PI / 2 : 0);
      sv.set(len + 0.1 + rnd() * 0.12, h + 0.12, w);
      m.compose(pv, q, sv);
      lip.setMatrixAt(i, m);
      lip.setColorAt(i, lipC.setScalar(0.75 + rnd() * 0.5));
      // Glow on the floor beside the bank, fading out.
      // Two bands so the fall-off curves (bright near the lip, a long faint tail).
      const i0 = w - over, i1 = i0 + 0.5, i2 = SKIRT, yg = y0 + 0.004;
      quad(gp, gc, [
        [ax + nx * i0, yg, az + nz * i0], [bx + nx * i0, yg, bz + nz * i0],
        [bx + nx * i1, yg, bz + nz * i1], [ax + nx * i1, yg, az + nz * i1],
      ], [glowIn, glowIn, glowMid, glowMid]);
      quad(gp, gc, [
        [ax + nx * i1, yg, az + nz * i1], [bx + nx * i1, yg, bz + nz * i1],
        [bx + nx * i2, yg, bz + nz * i2], [ax + nx * i2, yg, az + nz * i2],
      ], [glowMid, glowMid, black, black]);
      // Glow up a block face standing on the bank.
      const mx = (ax + bx) / 2 + nx * 0.3, mz = (az + bz) / 2 + nz * 0.3;
      for (const s of this.solids) {
        if (s.min[1] > y0 + 0.05 || mx <= s.min[0] || mx >= s.max[0] || mz <= s.min[2] || mz >= s.max[2]) continue;
        const fx = nx > 0 ? s.min[0] - 0.01 : nx < 0 ? s.max[0] + 0.01 : 0;
        const fz = nz > 0 ? s.min[2] - 0.01 : nz < 0 ? s.max[2] + 0.01 : 0;
        const top = Math.min(s.max[1], y0 + 1.5);
        const A = nx !== 0 ? [fx, az] : [ax, fz], B = nx !== 0 ? [fx, bz] : [bx, fz];
        quad(gp, gc, [[A[0]!, y0, A[1]!], [B[0]!, y0, B[1]!], [B[0]!, top, B[1]!], [A[0]!, top, A[1]!]], [glowWall, glowWall, black, black]);
        break;
      }
    });
    // Glow round the pools' outer corners, so the floor glow has no notches.
    for (const r of pools) {
      for (const [cx, cz, sx, sz] of [[r.min[0], r.min[1], -1, -1], [r.max[0], r.min[1], 1, -1], [r.min[0], r.max[1], -1, 1], [r.max[0], r.max[1], 1, 1]] as const) {
        const covered = pools.some((o) => o !== r && cx + sx * 0.05 > o.min[0] && cx + sx * 0.05 < o.max[0] && cz + sz * 0.05 > o.min[1] && cz + sz * 0.05 < o.max[1])
          || pools.some((o) => o !== r && cx + sx * 0.05 > o.min[0] && cx + sx * 0.05 < o.max[0] && cz - sz * 0.05 > o.min[1] && cz - sz * 0.05 < o.max[1])
          || pools.some((o) => o !== r && cx - sx * 0.05 > o.min[0] && cx - sx * 0.05 < o.max[0] && cz + sz * 0.05 > o.min[1] && cz + sz * 0.05 < o.max[1]);
        if (covered) continue;
        const i0 = 0.3, y = y0 + 0.004;
        quad(gp, gc, [
          [cx + sx * i0, y, cz + sz * i0], [cx + sx * SKIRT, y, cz + sz * i0],
          [cx + sx * SKIRT, y, cz + sz * SKIRT], [cx + sx * i0, y, cz + sz * SKIRT],
        ], [glowMid, black, black, black]);
      }
    }
    lip.instanceMatrix.needsUpdate = true;
    if (lip.instanceColor) lip.instanceColor.needsUpdate = true;
    lip.computeBoundingSphere();
    this.group.add(lip);
    this.group.add(new THREE.Mesh(geoOf(wp, wc), this.pitMat));
    const glow = new THREE.Mesh(geoOf(gp, gc), this.glowMat);
    glow.renderOrder = 1;
    this.group.add(glow);

    // Embers: points scattered over the pools, animated wholly in the shader.
    let area = 0;
    for (const r of pools) area += (r.max[0] - r.min[0]) * (r.max[1] - r.min[1]);
    const n = Math.min(EMBERS_MAX, Math.max(8, Math.round(area * 0.9)));
    const ep = new Float32Array(n * 3), es = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      // Pick a pool weighted by area, then a point in it.
      let t = rnd() * area, r = pools[0]!;
      for (const p of pools) { const a = (p.max[0] - p.min[0]) * (p.max[1] - p.min[1]); if (t < a) { r = p; break; } t -= a; }
      ep[i * 3] = r.min[0] + rnd() * (r.max[0] - r.min[0]);
      ep[i * 3 + 1] = ys;
      ep[i * 3 + 2] = r.min[1] + rnd() * (r.max[1] - r.min[1]);
      es[i] = rnd();
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
    eg.setAttribute('aSeed', new THREE.BufferAttribute(es, 1));
    eg.computeBoundingSphere();
    if (eg.boundingSphere) eg.boundingSphere.radius += 3;
    const embers = new THREE.Points(eg, this.emberMat);
    embers.renderOrder = 7;
    this.group.add(embers);
  }

  private buildSpikes(beds: Rect[]): void {
    const y0 = this.floorY;
    // Grates: one quad per bed, UVs from the bed's corner so the slots sit under the spikes.
    const gp: number[] = [], gu: number[] = [], gn: number[] = [], gi: number[] = [];
    const wp: number[] = [], wi: number[] = [];
    const spots: [number, number][] = [];
    const frames: [number, number, number, number][] = []; // centre x, z, size x, z
    const T = SPIKE_STEP * 2; // texture repeat: 2 × 2 slots
    const y = y0 + GRATE_Y;
    for (const r of beds) {
      const [x0, z0] = r.min, [x1, z1] = r.max;
      let i = gp.length / 3;
      gp.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
      gu.push(0, 0, 0, (z1 - z0) / T, (x1 - x0) / T, (z1 - z0) / T, (x1 - x0) / T, 0);
      gn.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      gi.push(i, i + 1, i + 2, i, i + 2, i + 3);
      // Warning light: a thin band just inside the frame.
      // (The frame covers the outer 0.07 m; the band is the next 0.06 m in.)
      const yw = y + 0.002;
      const i0 = 0.07, i1 = 0.13;
      for (const [ax, az, bx, bz] of [
        [x0 + i0, z0 + i0, x1 - i0, z0 + i1], [x0 + i0, z1 - i1, x1 - i0, z1 - i0],
        [x0 + i0, z0 + i1, x0 + i1, z1 - i1], [x1 - i1, z0 + i1, x1 - i0, z1 - i1],
      ] as const) {
        i = wp.length / 3;
        wp.push(ax, yw, az, ax, yw, bz, bx, yw, bz, bx, yw, az);
        wi.push(i, i + 1, i + 2, i, i + 2, i + 3);
      }
      const fw = 0.14;
      frames.push([(x0 + x1) / 2, z0, x1 - x0 + fw, fw], [(x0 + x1) / 2, z1, x1 - x0 + fw, fw], [x0, (z0 + z1) / 2, fw, z1 - z0 - fw], [x1, (z0 + z1) / 2, fw, z1 - z0 - fw]);
      for (let x = x0 + SPIKE_STEP / 2; x < x1; x += SPIKE_STEP) for (let z = z0 + SPIKE_STEP / 2; z < z1; z += SPIKE_STEP) spots.push([x, z]);
    }
    const grate = new THREE.BufferGeometry();
    grate.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    grate.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    grate.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2));
    grate.setIndex(gi);
    grate.computeBoundingSphere();
    this.group.add(new THREE.Mesh(grate, this.grateMat));
    const warn = new THREE.BufferGeometry();
    warn.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    warn.setIndex(wi);
    warn.computeBoundingSphere();
    this.group.add(new THREE.Mesh(warn, this.warnMat));

    const fr = new THREE.InstancedMesh(this.box, this.frameMat, frames.length);
    const m = new THREE.Matrix4();
    frames.forEach(([x, z, sx, sz], i) => fr.setMatrixAt(i, m.makeScale(sx, 0.07, sz).setPosition(x, y0 + 0.035, z)));
    fr.instanceMatrix.needsUpdate = true;
    fr.computeBoundingSphere();
    this.group.add(fr);

    const spikes = new THREE.InstancedMesh(this.spikeGeo, this.spikeMat, spots.length);
    const rnd = seeded(0x5b1e);
    spots.forEach(([x, z], i) => {
      const s = 0.9 + rnd() * 0.2;
      spikes.setMatrixAt(i, m.makeScale(1, s, 1).setPosition(x, 0, z));
    });
    spikes.instanceMatrix.needsUpdate = true;
    spikes.computeBoundingSphere();
    spikes.frustumCulled = false; // it moves up and down; its bounds are computed at rest
    spikes.position.y = y0 + this.spikeLift;
    this.spikes = spikes;
    this.group.add(spikes);
  }
}

function geoOf(pos: number[], col: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

/** A steel grate tile, 2 × 2 slots (one under each spike), near-white for tinting. */
function grateTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const c = canvas.getContext('2d')!;
  const rnd = seeded(77);
  c.fillStyle = 'rgb(200,200,200)';
  c.fillRect(0, 0, 32, 32);
  for (let i = 0; i < 90; i++) {
    const v = 200 + ((rnd() * 2 - 1) * 14) | 0;
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect((rnd() * 32) | 0, (rnd() * 32) | 0, 1, 1);
  }
  // Plate seams.
  c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(0, 31, 32, 1); c.fillRect(31, 0, 1, 32);
  c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(0, 0, 32, 1); c.fillRect(0, 0, 1, 32);
  // Slots: dark holes with a lit lower lip.
  for (const sx of [8, 24]) for (const sy of [8, 24]) {
    c.fillStyle = 'rgb(18,18,22)'; c.fillRect(sx - 3, sy - 3, 6, 6);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(sx - 4, sy - 4, 8, 1); c.fillRect(sx - 4, sy - 4, 1, 8);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(sx - 4, sy + 3, 8, 1); c.fillRect(sx + 3, sy - 4, 1, 8);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------- areas a gun leaves, by what they are
//
// A zone the player's gun leaves can say what it is (Effect.thing, sim Zone.thing): a black hole, a
// wormhole, a vortex, lava, tar, quicksand, acid (interpret/frame.ts AREA_THINGS). Each is drawn as a
// simple shape of its own instead of the generic zone ring (fx.ts):
//   black hole  a black sphere hovering over a flat purple accretion ring that spins, a faint violet halo
//   wormhole    a standing ring of cyan light round a bright pale disc, turning slowly
//   vortex      an open wire funnel, wide at the top, spinning fast in grey-blue
//   lava        a glowing orange pool with a dark crusted rim and bubbles
//   tar         a black pool with a brown rim
//   quicksand   a sand-coloured pool with a darker ring sinking toward its middle
//   acid        a bright green pool with bubbles rising and popping
// Slots are built once (fx's MAX_ZONES); per frame only transforms, colours and opacities change.

/** How an area thing is drawn (pure: tests read it). */
export type AreaShape = 'sink' | 'portal' | 'funnel' | 'pool';
export interface AreaStyle { shape: AreaShape; core: string; rim: string; glow: boolean; spin: number; bubbles: boolean }

const AREA_STYLES: Readonly<Record<string, AreaStyle>> = {
  'black hole': { shape: 'sink', core: '#050208', rim: '#9a4dff', glow: true, spin: 2.4, bubbles: false },
  wormhole: { shape: 'portal', core: '#e8fbff', rim: '#3fd8ff', glow: true, spin: 0.8, bubbles: false },
  vortex: { shape: 'funnel', core: '#9fb6c8', rim: '#e6f2ff', glow: false, spin: 6, bubbles: false },
  lava: { shape: 'pool', core: '#ff6a12', rim: '#3a1a10', glow: true, spin: 0.15, bubbles: true },
  tar: { shape: 'pool', core: '#0c0b0a', rim: '#3b2a1c', glow: false, spin: 0, bubbles: false },
  quicksand: { shape: 'pool', core: '#d7b46a', rim: '#8a6a34', glow: false, spin: 0.5, bubbles: false },
  acid: { shape: 'pool', core: '#9cff2e', rim: '#2f5a08', glow: true, spin: 0, bubbles: true },
};

/** The style of the area thing `thing`, or null when it has none of its own (the generic zone is drawn). */
export function areaThingStyle(thing: string | undefined): AreaStyle | null {
  return thing ? AREA_STYLES[thing.toLowerCase()] ?? null : null;
}

/** The area things this layer draws. */
export const AREA_THING_NAMES: readonly string[] = Object.keys(AREA_STYLES);

/** An area's opacity: full until its last half second, then fading out (as fx.ts's zones). */
const areaFade = (secondsLeft: number): number => Math.max(0, Math.min(1, secondsLeft / 0.5));

const BUBBLES = 5;

interface AreaSlot {
  group: THREE.Group;
  sink: THREE.Group; portal: THREE.Group; funnel: THREE.Group; pool: THREE.Group;
  sinkCore: THREE.Mesh; sinkRing: THREE.Mesh; sinkHalo: THREE.Mesh;
  portalRing: THREE.Mesh; portalDisc: THREE.Mesh;
  funnelMesh: THREE.Mesh;
  poolCore: THREE.Mesh; poolRim: THREE.Mesh; poolRings: THREE.Mesh; bubbles: THREE.Mesh[];
}

type AreaZone = { pos: readonly number[]; radius: number; secondsLeft: number; thing?: string };

/** The areas the gun leaves, drawn as what they are (see above). */
export class AreaThingLayer {
  private readonly slots: AreaSlot[] = [];
  private time = 0;

  constructor(scene: THREE.Scene, count: number) {
    const sphere = new THREE.SphereGeometry(1, 20, 14);
    const flatRing = new THREE.RingGeometry(0.45, 1, 40).rotateX(-Math.PI / 2);
    const halo = new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2);
    const torus = new THREE.TorusGeometry(1, 0.1, 10, 40);
    const disc = new THREE.CircleGeometry(0.9, 32);
    const funnel = new THREE.CylinderGeometry(1, 0.12, 1, 24, 3, true).translate(0, 0.5, 0);
    const pool = new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2);
    const rim = new THREE.RingGeometry(0.86, 1.06, 36).rotateX(-Math.PI / 2);
    const rings = new THREE.RingGeometry(0.3, 0.42, 28).rotateX(-Math.PI / 2);
    const bubble = new THREE.SphereGeometry(1, 8, 6);
    const mat = (opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts });
    const glow = () => mat({ blending: THREE.AdditiveBlending });
    for (let i = 0; i < count; i++) {
      const group = new THREE.Group();
      const sink = new THREE.Group();
      const sinkCore = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color: 0x000000 }));
      const sinkRing = new THREE.Mesh(flatRing, glow());
      const sinkHalo = new THREE.Mesh(halo, glow());
      sink.add(sinkHalo, sinkRing, sinkCore);
      const portal = new THREE.Group();
      const portalRing = new THREE.Mesh(torus, glow());
      const portalDisc = new THREE.Mesh(disc, glow());
      portal.add(portalRing, portalDisc);
      const fun = new THREE.Group();
      const funnelMesh = new THREE.Mesh(funnel, mat({ wireframe: true }));
      fun.add(funnelMesh);
      const poolG = new THREE.Group();
      const poolCore = new THREE.Mesh(pool, mat({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      const poolRim = new THREE.Mesh(rim, mat({ polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      const poolRings = new THREE.Mesh(rings, mat({ polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      const bubbles: THREE.Mesh[] = [];
      for (let b = 0; b < BUBBLES; b++) { const x = new THREE.Mesh(bubble, mat()); bubbles.push(x); poolG.add(x); }
      poolG.add(poolCore, poolRim, poolRings);
      group.add(sink, portal, fun, poolG);
      group.visible = false;
      scene.add(group);
      this.slots.push({ group, sink, portal, funnel: fun, pool: poolG, sinkCore, sinkRing, sinkHalo, portalRing, portalDisc, funnelMesh, poolCore, poolRim, poolRings, bubbles });
    }
  }

  /** Draws every zone that has a thing of its own (fx.ts hides its generic ring for those); hides the rest. */
  sync(zones: readonly AreaZone[], dt: number): void {
    this.time += dt;
    let k = 0;
    for (let i = 0; i < zones.length && k < this.slots.length; i++) {
      const z = zones[i]!;
      const st = areaThingStyle(z.thing);
      if (!st) continue;
      this.draw(this.slots[k]!, st, z, i);
      k++;
    }
    for (; k < this.slots.length; k++) this.slots[k]!.group.visible = false;
  }

  private draw(s: AreaSlot, st: AreaStyle, z: AreaZone, id: number): void {
    const f = areaFade(z.secondsLeft);
    const r = Math.max(0.4, z.radius);
    const t = this.time;
    s.group.visible = f > 0;
    s.group.position.set(z.pos[0]!, 0.03, z.pos[2]!);
    s.sink.visible = st.shape === 'sink';
    s.portal.visible = st.shape === 'portal';
    s.funnel.visible = st.shape === 'funnel';
    s.pool.visible = st.shape === 'pool';
    const set = (mesh: THREE.Mesh, colour: string, opacity: number): void => {
      const m = mesh.material as THREE.MeshBasicMaterial;
      m.color.set(colour);
      m.opacity = opacity;
    };
    switch (st.shape) {
      case 'sink': {
        // Kept small enough to see past: the core is a third of the pull's reach, the ring under it.
        const core = Math.min(1.2, r * 0.18);
        const y = core + 0.3;
        s.sinkCore.scale.setScalar(core * f);
        s.sinkCore.position.y = y;
        s.sinkRing.scale.setScalar(core * 2.6);
        s.sinkRing.position.y = y;
        s.sinkRing.rotation.set(0.25, t * st.spin, 0);
        set(s.sinkRing, st.rim, 0.85 * f);
        s.sinkHalo.scale.setScalar(r);
        set(s.sinkHalo, st.rim, 0.1 * f);
        break;
      }
      case 'portal': {
        const h = Math.min(1.6, r * 0.4);
        s.portalRing.scale.setScalar(h);
        s.portalDisc.scale.setScalar(h);
        s.portalRing.position.y = s.portalDisc.position.y = h + 0.1;
        s.portal.rotation.y = t * st.spin + id;
        set(s.portalRing, st.rim, 0.95 * f);
        set(s.portalDisc, st.core, (0.4 + 0.15 * Math.sin(t * 5 + id)) * f);
        break;
      }
      case 'funnel': {
        s.funnelMesh.scale.set(r * 0.6, Math.min(3, r * 0.8), r * 0.6);
        s.funnelMesh.rotation.y = t * st.spin + id;
        set(s.funnelMesh, st.core, 0.6 * f);
        break;
      }
      case 'pool': {
        s.poolCore.scale.setScalar(r * 0.95);
        s.poolRim.scale.setScalar(r * 0.95);
        s.poolRings.scale.setScalar(r * (1.3 + 0.6 * ((t * 0.4 + id * 0.3) % 1)));
        s.poolRings.position.y = 0.012;
        s.poolRim.position.y = 0.006;
        const pulse = st.glow ? 0.85 + 0.15 * Math.sin(t * 3 + id) : 1;
        set(s.poolCore, st.core, 0.85 * f * pulse);
        set(s.poolRim, st.rim, 0.95 * f);
        set(s.poolRings, st.rim, (st.spin > 0 ? 0.45 : 0) * f);
        for (let b = 0; b < s.bubbles.length; b++) {
          const bub = s.bubbles[b]!;
          bub.visible = st.bubbles;
          if (!st.bubbles) continue;
          const ph = (t * 0.8 + b / BUBBLES + id * 0.17) % 1;
          const a = b * 2.4 + id;
          const d = r * 0.6 * ((b * 0.37 + id * 0.11) % 1);
          bub.position.set(Math.cos(a) * d, 0.02 + ph * 0.12, Math.sin(a) * d);
          bub.scale.setScalar(0.04 + 0.07 * ph);
          set(bub, st.core, (1 - ph) * 0.9 * f);
        }
        break;
      }
    }
  }
}
