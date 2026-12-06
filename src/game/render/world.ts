// The arena as a place: textured floor and walls, glowing trim strips, cover
// blocks dressed as crates or metal towers, props along the walls and on tall
// blocks, wall signs, and a far backdrop of blocky hills and clouds. Built from
// the layout's own bounds and solids (never a fixed arena size), painted with
// the room's theme. Lights and the sky live in GameScene so their count never
// changes (no shader recompiles); `lampSpots` tells it where the lamps go.

import * as THREE from 'three';
import type { AABB } from '../../sim/types';
import { boxFaceUV, seeded, wallSpots, type RoomTheme } from './theme';
import { worldTextures } from './textures';
import { floorRects, type Rect } from './pits';

export interface WorldBuild {
  group: THREE.Group;
  /** The floor's mesh (its geometry is swapped when the room's hazard pits are known). */
  floor: THREE.Mesh;
  /** The floor sheet's extent (x, z), including the strip under the walls. */
  floorMin: [number, number];
  floorMax: [number, number];
  /** Positions for the scene's lamp lights (four, near the arena corners, high up). */
  lampSpots: THREE.Vector3[];
}

type V3 = [number, number, number];

/** A box from min to max with world-space UVs (`tile` metres per texture repeat). */
function worldBox(min: V3, max: V3, mat: THREE.Material, tile: number): THREE.Mesh {
  const sx = max[0] - min[0], sy = max[1] - min[1], sz = max[2] - min[2];
  const geo = new THREE.BoxGeometry(sx, sy, sz);
  geo.translate((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const [u, v] = boxFaceUV([nor.getX(i), nor.getY(i), nor.getZ(i)], [pos.getX(i), pos.getY(i), pos.getZ(i)], tile);
    uv.setXY(i, u, v);
  }
  return new THREE.Mesh(geo, mat);
}

/** A plain box centred at (x, y, z). */
function plainBox(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

/**
 * The floor's top face at height `y`, from `min` to `max` (x, z), with
 * rectangular holes cut out of it (hazard pits: hazards.ts draws what is in
 * them). World-space UVs at `tile` metres a repeat, so the pieces join seamlessly.
 */
export function floorGeometry(min: [number, number], max: [number, number], y: number, holes: readonly Rect[], tile: number): THREE.BufferGeometry {
  const rects = floorRects({ min, max }, holes);
  const pos: number[] = [], uv: number[] = [], nor: number[] = [], idx: number[] = [];
  for (const r of rects) {
    const i = pos.length / 3;
    const [x0, z0] = r.min, [x1, z1] = r.max;
    pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x1, y, z0);
    uv.push(x0 / tile, z0 / tile, x0 / tile, z1 / tile, x1 / tile, z1 / tile, x1 / tile, z0 / tile);
    nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

/** Floor texture repeat, metres. */
export const FLOOR_TILE = 4;

const tmpColor = new THREE.Color();
/** `hex` lightened (f > 0) or darkened (f < 0) by |f|. */
function shade(hex: number, f: number): THREE.Color {
  tmpColor.setHex(hex);
  return f >= 0 ? tmpColor.clone().lerp(new THREE.Color(0xffffff), f) : tmpColor.clone().multiplyScalar(1 + f);
}

export function buildWorld(bounds: AABB, wallHeight: number, solids: readonly AABB[], theme: RoomTheme, seed: number): WorldBuild {
  const group = new THREE.Group();
  const tex = worldTextures();
  const rnd = seeded(seed);
  const b = bounds;
  const y0 = b.min[1];
  const h = wallHeight;
  const t = 0.6;

  const lambert = (color: THREE.Color | number, map?: THREE.Texture) => new THREE.MeshLambertMaterial({ color, map: map ?? null });
  const glow = (color: number, k = 1.6) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });

  const floorMat = lambert(theme.floor, tex.floor);
  const wallMat = lambert(theme.wall, tex.wall);
  const trimMat = lambert(theme.wallTrim, tex.metal);
  const crateMat = lambert(theme.block, tex.crate);
  // Crate variety (per theme, from its own colours): braced, slatted, steel cargo, supply. Picked by position, so
  // a room always dresses the same and the room's random stream is untouched.
  const crateMats = [
    crateMat,
    lambert(shade(theme.block, -0.12), tex.crates[1]),
    lambert(shade(theme.wallTrim, 0.25), tex.crates[2]),
    lambert(shade(theme.block, 0.08), tex.crates[3]),
  ];
  const crateAt = (x: number, z: number) => crateMats[Math.abs(Math.floor(x * 7.3 + z * 13.1)) % crateMats.length]!;
  const towerMat = lambert(shade(theme.wall, 0.25), tex.metal);
  const plinthMat = lambert(shade(theme.wallTrim, 0.1), tex.metal);
  const accentMat = glow(theme.accent, 1.3);
  const darkMat = lambert(shade(theme.wallTrim, -0.2));

  // Floor, a big tile sheet (its top face only: GameScene recuts it round hazard pits).
  const floor = new THREE.Mesh(floorGeometry([b.min[0] - t, b.min[2] - t], [b.max[0] + t, b.max[2] + t], y0, [], FLOOR_TILE), floorMat);
  floor.userData.floor = true;
  group.add(floor);
  // A painted centre ring and lane lines, flat on the floor.
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
  const span = Math.min(b.max[0] - b.min[0], b.max[2] - b.min[2]);
  const paint = new THREE.MeshBasicMaterial({ color: shade(theme.floorAlt, -0.15), transparent: true, opacity: 0.55, depthWrite: false });
  const ring = new THREE.Mesh(new THREE.RingGeometry(span * 0.12, span * 0.12 + 0.25, 8).rotateX(-Math.PI / 2), paint);
  ring.position.set(cx, y0 + 0.01, cz);
  ring.rotation.y = Math.PI / 8;
  group.add(ring);

  // Walls, each with a dark baseboard, a glowing strip and a ledge on top.
  const sides: [V3, V3][] = [
    [[b.min[0] - t, y0, b.min[2] - t], [b.max[0] + t, y0 + h, b.min[2]]],
    [[b.min[0] - t, y0, b.max[2]], [b.max[0] + t, y0 + h, b.max[2] + t]],
    [[b.min[0] - t, y0, b.min[2]], [b.min[0], y0 + h, b.max[2]]],
    [[b.max[0], y0, b.min[2]], [b.max[0] + t, y0 + h, b.max[2]]],
  ];
  const e = 0.08; // how far trims stand off the wall face
  for (const [mn, mx] of sides) {
    group.add(worldBox(mn, mx, wallMat, 3));
    const grow = (a: V3, c: V3, ylo: number, yhi: number, out: number): [V3, V3] => [
      [a[0] - (a[0] < b.min[0] + 0.01 ? 0 : out), ylo, a[2] - (a[2] < b.min[2] + 0.01 ? 0 : out)],
      [c[0] + (c[0] > b.max[0] - 0.01 ? 0 : out), yhi, c[2] + (c[2] > b.max[2] - 0.01 ? 0 : out)],
    ];
    const [bmn, bmx] = grow(mn, mx, y0, y0 + 0.5, e);
    group.add(worldBox(bmn, bmx, trimMat, 2));
    const [smn, smx] = grow(mn, mx, y0 + 0.55, y0 + 0.65, e * 0.5);
    group.add(worldBox(smn, smx, accentMat, 1));
    const [lmn, lmx] = grow(mn, mx, y0 + h, y0 + h + 0.3, 0.25);
    group.add(worldBox(lmn, lmx, trimMat, 2));
  }

  // Cover: low blocks are crates, tall ones metal towers on a steel plinth with glowing top edges.
  for (const s of solids) {
    const sh = s.max[1] - s.min[1];
    const sx = s.max[0] - s.min[0], sz = s.max[2] - s.min[2];
    const mx = (s.min[0] + s.max[0]) / 2, mz = (s.min[2] + s.max[2]) / 2;
    if (s.min[1] > y0 + 0.05) {
      // A raised platform or bridge: metal deck with glowing edges underneath.
      group.add(worldBox(s.min as V3, s.max as V3, towerMat, 2));
      group.add(plainBox(sx + 0.06, 0.06, 0.08, mx, s.min[1] + 0.03, s.min[2], accentMat));
      group.add(plainBox(sx + 0.06, 0.06, 0.08, mx, s.min[1] + 0.03, s.max[2], accentMat));
      continue;
    }
    if (sh <= 1.2) {
      group.add(worldBox(s.min as V3, s.max as V3, crateAt(mx, mz), Math.max(0.7, Math.min(1.5, sh))));
      continue;
    }
    group.add(worldBox(s.min as V3, s.max as V3, towerMat, 2));
    const o = 0.04;
    // A dark steel plinth round the foot (was a yellow-and-black stripe on every tower: toy-like, and it read as a hazard).
    group.add(worldBox([s.min[0] - o, s.min[1], s.min[2] - o], [s.max[0] + o, s.min[1] + 0.35, s.max[2] + o], plinthMat, 1));
    // Glowing edge strips round the top.
    const top = s.max[1];
    group.add(plainBox(sx + 0.1, 0.08, 0.1, mx, top - 0.04, s.min[2] - 0.0, accentMat));
    group.add(plainBox(sx + 0.1, 0.08, 0.1, mx, top - 0.04, s.max[2] + 0.0, accentMat));
    group.add(plainBox(0.1, 0.08, sz + 0.1, s.min[0], top - 0.04, mz, accentMat));
    group.add(plainBox(0.1, 0.08, sz + 0.1, s.max[0], top - 0.04, mz, accentMat));
    // Props on top (out of reach, so they never mislead a jump): vents, a beacon, an antenna.
    if (sh >= 4) {
      const vent = plainBox(Math.min(0.8, sx * 0.4), 0.3, Math.min(0.8, sz * 0.4), mx - sx * 0.2, top + 0.15, mz - sz * 0.2, darkMat);
      group.add(vent);
      const beacon = plainBox(0.22, 0.22, 0.22, mx + sx * 0.25, top + 0.15, mz + sz * 0.25, accentMat);
      group.add(beacon);
      if (rnd() < 0.6) group.add(plainBox(0.05, 1.2, 0.05, mx + sx * 0.3, top + 0.6, mz - sz * 0.3, darkMat));
    }
    // A glowing stripe running up the tallest faces.
    if (sh >= 3 && sx >= 1.2) {
      group.add(plainBox(0.16, sh * 0.6, 0.04, mx, s.min[1] + sh * 0.5, s.max[2] + 0.02, accentMat));
      group.add(plainBox(0.16, sh * 0.6, 0.04, mx, s.min[1] + sh * 0.5, s.min[2] - 0.02, accentMat));
    }
  }

  // Props hugging the walls: barrels, small crate stacks and lamp posts. Decoration only (not solid), kept small.
  const barrelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.8, 8);
  const barrelMat = lambert(shade(theme.accent, -0.35));
  const barrelBand = lambert(shade(theme.wallTrim, 0));
  const spots = wallSpots(bounds, solids, 5, 0.42, 1.5);
  for (const [x, z] of spots) {
    const r = rnd();
    if (r < 0.4) {
      const barrel = new THREE.Mesh(barrelGeo, barrelMat);
      barrel.position.set(x, y0 + 0.4, z);
      group.add(barrel);
      group.add(plainBox(0.58, 0.06, 0.58, x, y0 + 0.6, z, barrelBand));
      // Every other barrel by position carries a second band low down (fuel drum rather than plain keg).
      if (Math.floor(x * 3 + z * 5) % 2 === 0) group.add(plainBox(0.58, 0.06, 0.58, x, y0 + 0.2, z, barrelBand));
    } else if (r < 0.75) {
      group.add(worldBox([x - 0.35, y0, z - 0.35], [x + 0.35, y0 + 0.7, z + 0.35], crateAt(x, z), 0.7));
      if (rnd() < 0.5) group.add(worldBox([x - 0.22, y0 + 0.7, z - 0.22], [x + 0.22, y0 + 1.14, z + 0.22], crateAt(z, x), 0.44));
    }
  }

  // Wall signs: glowing panels with a dark inset and an arrow-ish chevron, high on each wall.
  const signMat = glow(theme.accent, 1.1);
  const signBack = lambert(shade(theme.wallTrim, -0.3));
  const addSign = (x: number, z: number, ry: number) => {
    const sign = new THREE.Group();
    sign.add(plainBox(2.6, 1.1, 0.12, 0, 0, 0, signBack));
    sign.add(plainBox(2.3, 0.1, 0.14, 0, 0.38, 0, signMat));
    sign.add(plainBox(2.3, 0.1, 0.14, 0, -0.38, 0, signMat));
    for (let i = 0; i < 3; i++) {
      const c = plainBox(0.36, 0.1, 0.14, -0.6 + i * 0.6, 0.06, 0, signMat);
      c.rotation.z = 0.6;
      sign.add(c);
      const d = plainBox(0.36, 0.1, 0.14, -0.6 + i * 0.6, -0.14, 0, signMat);
      d.rotation.z = -0.6;
      sign.add(d);
    }
    sign.position.set(x, y0 + h * 0.66, z);
    sign.rotation.y = ry;
    group.add(sign);
  };
  addSign(cx, b.min[2] + 0.07, 0);
  addSign(cx, b.max[2] - 0.07, Math.PI);
  addSign(b.min[0] + 0.07, cz, Math.PI / 2);
  addSign(b.max[0] - 0.07, cz, -Math.PI / 2);

  // Corner lamp housings on the wall tops; the scene's lamp lights sit just inside them.
  const lampSpots: THREE.Vector3[] = [];
  const lampMat = glow(theme.lamp, 1.5);
  for (const [x, z] of [[b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.min[0], b.max[2]], [b.max[0], b.max[2]]] as const) {
    group.add(plainBox(1.1, 1.4, 1.1, x, y0 + h + 0.7, z, trimMat));
    group.add(plainBox(0.7, 0.3, 0.7, x, y0 + h + 1.55, z, lampMat));
    const ix = x + Math.sign(cx - x) * 2.5, iz = z + Math.sign(cz - z) * 2.5;
    lampSpots.push(new THREE.Vector3(ix, y0 + h - 0.5, iz));
  }

  // Backdrop: blocky hills and towers on a ring outside, fading into the fog; puffy box clouds above.
  const far = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) * 0.5;
  const hillGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const HILLS = 48;
  const hills = new THREE.InstancedMesh(hillGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), HILLS);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const near = shade(theme.wall, -0.1);
  const farC = new THREE.Color(theme.fog);
  for (let i = 0; i < HILLS; i++) {
    const a = (i / HILLS) * Math.PI * 2 + rnd() * 0.1;
    const d = far + 25 + rnd() * 45;
    const tall = rnd() < 0.25;
    p.set(cx + Math.cos(a) * d, y0 - 1, cz + Math.sin(a) * d);
    sc.set(8 + rnd() * 14, tall ? 18 + rnd() * 22 : 5 + rnd() * 12, 8 + rnd() * 14);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI);
    m.compose(p, q, sc);
    hills.setMatrixAt(i, m);
    hills.setColorAt(i, near.clone().lerp(farC, 0.35 + 0.4 * ((d - far - 25) / 45)));
  }
  group.add(hills);

  // Clouds: flat slabs, unlit but shaded by hand (bright top, mid sides, a darker
  // underside) and tinted toward the horizon so they sit in the sky instead of
  // glaring pure white. The material stays white: darkness (scene.ts) dims it.
  const CLOUDS = 26;
  const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
  {
    const n = cloudGeo.getAttribute('normal');
    const col: number[] = [];
    for (let i = 0; i < n.count; i++) {
      const ny = n.getY(i);
      const k = ny > 0.5 ? 1 : ny < -0.5 ? 0.74 : 0.88 + 0.04 * n.getX(i);
      col.push(k, k, k);
    }
    cloudGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const clouds = new THREE.InstancedMesh(cloudGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, fog: false }), CLOUDS);
  const cloudTint = new THREE.Color(0xffffff).lerp(new THREE.Color(theme.skyHorizon), 0.3);
  const cloudC = new THREE.Color();
  for (let i = 0; i < CLOUDS; i++) {
    const a = rnd() * Math.PI * 2;
    const d = 40 + rnd() * 90;
    const cluster = i % 3;
    p.set(cx + Math.cos(a) * d + cluster * 3, 45 + rnd() * 25, cz + Math.sin(a) * d);
    sc.set(10 + rnd() * 14, 1.6 + rnd() * 1.8, 6 + rnd() * 8);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (rnd() - 0.5) * 0.5);
    m.compose(p, q, sc);
    clouds.setMatrixAt(i, m);
    clouds.setColorAt(i, cloudC.copy(cloudTint).multiplyScalar(0.9 + rnd() * 0.1));
  }
  clouds.userData.drift = true;
  group.add(clouds);

  return { group, lampSpots, floor, floorMin: [b.min[0] - t, b.min[2] - t], floorMax: [b.max[0] + t, b.max[2] + t] };
}
