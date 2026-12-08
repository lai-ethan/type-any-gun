// The room's extras that the sim keeps beside itself (sim/world.ts, worldOf);
// floor hazards are hazards.ts (HazardLayer):
//   drops       pickups that bob and spin over a soft glow on the floor (pip: a red
//               cross, overcharge: an amber diamond), lit, with an emissive floor
//   telegraphs  warnings, each its own shape so none can be mistaken for another:
//               spawn     a floor ring round a filled disc and a short post of light (a ground marker)
//               sniper    a red laser with a wide glow that thickens as it charges,
//                         white and blinking once it has locked
//               charge    a lane on the floor: fill, two bright edge rails and chevrons
//                         racing down it the way the charger will dash
//               lunge     a yellow ring under the chaser
//               bomb      a landing zone on the floor (a mortar, a bomber's shell, the Warden's STOMP): amber
//                         caution stripes, unlike any bullet, filling from the centre as the wind-up runs
//                         out, inside a fixed white rim and a dark edge
//               fuse      a sphere pulsing faster over a red ring
//               heal      a thick green beam with beads flowing to the healed enemy
//               boss      a boss winding up: a flaring floor ring and a ring closing on it
//               aim       a boss attack's path: a floor line brightening as it nears
// Everything is pooled.

import * as THREE from 'three';
import { PickupLayer } from './pickups3d';
import type { Telegraph, World } from '../../sim/world';

/** Height of the light post a spawn marker raises (metres): low enough to stay a ground marker. */
export const SPAWN_POST_M = 2.2;
const DROPS = 24;
const RINGS = 48;
const LINES = 48;
const FUSES = 16;
const DISCS = 32;
const CHEVRONS = 96;
const BEADS = 48;
const ZONES = 24;

/**
 * The one warning colour: everything about to hurt the player is marked in it (an aim line, a landing circle, a fuse,
 * a wind-up ring, the Foundry Mind's lattice), the same hot magenta as the enemies' orbs, never the orange and yellow
 * of the gun's own sparks and blasts. Arrivals are cyan, heals green.
 */
export const WARN_COLOR = 0xff2a6a;
/**
 * A landing zone on the floor (bomb telegraphs: mortars, shells, the Warden's STOMP) is drawn in caution amber
 * stripes over a dark ground, never in the bullets' magenta: a floor tell must not read as more bullets.
 */
export const FLOOR_TELL_COLOR = 0xffb01e;
/** How far a floor landing zone has filled (0 → 1) with `leftS` of a `spanS` wind-up to go. */
export function floorTellFill(leftS: number, spanS = 1.2): number {
  if (!(spanS > 0)) return 1;
  return Math.max(0, Math.min(1, 1 - leftS / spanS));
}
const TELL_COLOR: Record<Telegraph['kind'], number> = {
  spawn: 0x9ff0ff, sniper: WARN_COLOR, charge: WARN_COLOR, lunge: WARN_COLOR, bomb: WARN_COLOR, fuse: WARN_COLOR, heal: 0x5aff9a, boss: WARN_COLOR, aim: WARN_COLOR,
};

const BOX = new THREE.BoxGeometry(1, 1, 1);

/** A wind-up's eye-facing ring is left out within this distance (m) of the eye. */
export const RING_NEAR_M = 4;

export class MarksLayer {
  private readonly drops: { g: THREE.Group; pip: THREE.Object3D; over: THREE.Object3D; glow: THREE.Mesh }[] = [];
  private readonly pipGlow: THREE.MeshBasicMaterial;
  /** The pickups themselves, as part models by kind (pickups3d.ts); the glow discs stay here. */
  private readonly pickups: PickupLayer;
  private readonly overGlow: THREE.MeshBasicMaterial;
  private readonly rings: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly lines: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly fuses: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly discs: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly chevrons: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly beads: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  /** Landing zones: a striped fill (normal blending, so its dark stripes show) and its dark edge. */
  private readonly zones: { fill: THREE.Mesh; fillMat: THREE.MeshBasicMaterial; base: THREE.Mesh; baseMat: THREE.MeshBasicMaterial; edge: THREE.Mesh }[] = [];
  private readonly q = new THREE.Quaternion();
  private time = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly z = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    // Pickups: lit (so they have shading and sit in the room's light) with an
    // emissive floor so they still read in shadow; a soft glow pooled on the
    // floor under each, which stays put while the pickup bobs.
    const pipMat = new THREE.MeshLambertMaterial({ color: 0xe8414f, emissive: 0x6a0c16, flatShading: true });
    const overMat = new THREE.MeshLambertMaterial({ color: 0xf2c23a, emissive: 0x5a3c06, flatShading: true });
    const glowGeo = new THREE.PlaneGeometry(1.5, 1.5).rotateX(-Math.PI / 2);
    const glowTex = radialGlow();
    const glowMat = (c: number) => new THREE.MeshBasicMaterial({
      color: c, map: glowTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.pipGlow = glowMat(0xff3a4a);
    this.pickups = new PickupLayer(scene, DROPS);
    this.overGlow = glowMat(0xffc030);
    const ringGeo = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
    for (let i = 0; i < DROPS; i++) {
      const g = new THREE.Group();
      const pip = new THREE.Group();
      const h = new THREE.Mesh(BOX, pipMat); h.scale.set(0.46, 0.15, 0.15); pip.add(h);
      const v = new THREE.Mesh(BOX, pipMat); v.scale.set(0.15, 0.46, 0.15); pip.add(v);
      const over = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), overMat);
      over.scale.y = 1.25;
      g.add(pip, over);
      g.visible = false;
      scene.add(g);
      const glow = new THREE.Mesh(glowGeo, this.pipGlow);
      glow.visible = false;
      glow.renderOrder = 1;
      scene.add(glow);
      this.drops.push({ g, pip, over, glow });
    }
    for (let i = 0; i < RINGS; i++) {
      // Unfogged, as every warning: a dark room's fog never dims a wind-up ring or an aim line out of sight.
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.rings.push({ m, mat });
    }
    for (let i = 0; i < LINES; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0, 0.5), mat);
      m.visible = false;
      m.renderOrder = 6;
      scene.add(m);
      this.lines.push({ m, mat });
    }
    const pool = (n: number, geo: THREE.BufferGeometry, into: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[], order: number) => {
      for (let i = 0; i < n; i++) {
        const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
        const m = new THREE.Mesh(geo, mat);
        m.visible = false;
        m.renderOrder = order;
        scene.add(m);
        into.push({ m, mat });
      }
    };
    pool(DISCS, new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2), this.discs, 1);
    // A flat chevron pointing +z.
    const chev = new THREE.BufferGeometry();
    chev.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.5, 0, -0.25, 0, 0, 0.25, 0, 0, 0.05, -0.5, 0, -0.25, 0, 0, 0.05, -0.5, 0, -0.45,
      0.5, 0, -0.25, 0, 0, 0.05, 0, 0, 0.25, 0.5, 0, -0.25, 0.5, 0, -0.45, 0, 0, 0.05,
    ], 3));
    pool(CHEVRONS, chev, this.chevrons, 3);
    pool(BEADS, new THREE.IcosahedronGeometry(1, 0), this.beads, 6);
    // Landing zones: caution stripes (amber on near-black), a faint whole-zone ground from the start, the stripes
    // filling from the centre, and a dark edge so the zone's line holds on a bright floor.
    const stripes = cautionStripes();
    const zoneGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
    const edgeGeo = new THREE.RingGeometry(1, 1.08, 40).rotateX(-Math.PI / 2);
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x120800, transparent: true, opacity: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (let i = 0; i < ZONES; i++) {
      const zm = (op: number, map: THREE.Texture) => new THREE.MeshBasicMaterial({
        map, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      });
      // The fill's stripes stay put on the floor as it grows (its own repeat and offset follow its size).
      const fillMap = stripes.clone();
      const baseMat = zm(0.3, stripes), fillMat = zm(0.85, fillMap);
      const base = new THREE.Mesh(zoneGeo, baseMat), fill = new THREE.Mesh(zoneGeo, fillMat), edge = new THREE.Mesh(edgeGeo, edgeMat);
      base.renderOrder = 1; fill.renderOrder = 2; edge.renderOrder = 2;
      for (const m of [base, fill, edge]) { m.visible = false; scene.add(m); }
      this.zones.push({ fill, fillMat, base, baseMat, edge });
    }
    for (let i = 0; i < FUSES; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), mat);
      m.visible = false;
      scene.add(m);
      this.fuses.push({ m, mat });
    }
  }

  /**
   * A challenge room's world markers (the run sets them each frame): the holdPad's pad (cyan ring, a
   * disc filling with progress, brighter while stood on) and the carrier (a gold ring and a beam of light).
   */
  objective: { pad: readonly number[] | null; padRadius: number; on: boolean; progress01: number; carrier: readonly number[] | null } = {
    pad: null, padRadius: 3, on: false, progress01: 0, carrier: null,
  };

  /** The eye (set by the scene each frame), for rings turned to face it. */
  readonly eye = new THREE.Vector3();

  sync(world: World | null, dt: number): void {
    this.time += dt;

    // Pickups.
    const drops = world?.drops ?? [];
    for (let i = 0; i < DROPS; i++) {
      const d = this.drops[i]!;
      const dr = i < drops.length ? drops[i]! : null;
      // The old cross / gem meshes stay hidden: PickupLayer draws the pickup by its kind.
      d.g.visible = false;
      d.glow.visible = !!dr;
      if (!dr) continue;
      const bob = Math.sin(this.time * 3 + dr.id);
      d.g.position.set(dr.pos[0], dr.pos[1] + 0.6 + bob * 0.12, dr.pos[2]);
      d.g.rotation.y = this.time * 2.5 + dr.id;
      d.glow.material = dr.kind === 'pip' ? this.pipGlow : this.overGlow;
      d.glow.position.set(dr.pos[0], dr.pos[1] + 0.01, dr.pos[2]);
      d.glow.scale.setScalar(1 - bob * 0.08); // a touch wider as the pickup dips
      // Blink in the last 3 s of its life (DROP_LIFE_S is 15).
      if (dr.ageS > 12) d.glow.visible = Math.sin(this.time * 20) > 0;
    }
    this.pickups.sync(drops, dt);

    // Warnings.
    this.ri = 0; this.li = 0; this.di = 0;
    let f = 0, cI = 0, bI = 0, zI = 0;
    const tells = world?.telegraphs ?? [];
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 18);
    for (const t of tells) {
      const col = TELL_COLOR[t.kind] ?? 0xffffff;
      switch (t.kind) {
        case 'spawn': {
          const rad = Math.max(0.6, t.radius || 1);
          const u = 1 - Math.min(1, t.leftS); // 0 → 1 as it arrives
          const y = Math.max(0.05, t.pos[1] + 0.05);
          this.ring(t.pos[0], y, t.pos[2], rad * (1 + 0.15 * Math.sin(this.time * 10)), col, 0.9 * pulse);
          this.disc(t.pos[0], y - 0.01, t.pos[2], rad * u, col, 0.35);
          if (this.li < LINES) {
            // A short post of light where the enemy will appear (SPAWN_POST_M: a marker on the ground, never a
            // tall translucent column across the view), widening a little as it comes.
            this.a.set(t.pos[0], t.pos[1], t.pos[2]);
            this.b.set(0, 1, 0);
            const w = Math.max(0.06, Math.min(0.3, rad * 0.3 * u));
            this.line(SPAWN_POST_M, w, w, col, 0.2 + 0.3 * u);
          }
          break;
        }
        case 'lunge': {
          // A chaser's lunge or a shooter's wind-up: the floor ring, and a ring at the body's own height closing
          // in on it as the moment nears (a hovering shooter's floor ring alone sits far below what the player watches).
          const rad = Math.max(0.6, t.radius || 1);
          this.ring(t.pos[0], 0.05, t.pos[2], rad, col, 0.9 * pulse);
          const k = 1 + Math.min(1, t.leftS / 0.45) * 1.4;
          // Close in (RING_NEAR_M), the body-height ring would sit across the view: the body's own wind-up flicker
          // (robots.ts) and the floor ring carry the tell there.
          if (Math.hypot(t.pos[0] - this.eye.x, t.pos[2] - this.eye.z) > RING_NEAR_M) this.ring(t.pos[0], Math.max(0.3, t.pos[1]) + rad * 0.5, t.pos[2], rad * k, 0xffffff, 0.7, true);
          break;
        }
        case 'boss': {
          // A boss winding up: a floor ring flaring and a second ring closing in on it as the attack nears.
          const rad = Math.max(1, t.radius);
          const k = 1 + Math.min(1, t.leftS) * 1.5;
          this.ring(t.pos[0], 0.06, t.pos[2], rad, col, 0.95 * pulse);
          this.ring(t.pos[0], 0.07, t.pos[2], rad * k, 0xffffff, 0.8);
          this.disc(t.pos[0], 0.05, t.pos[2], rad, col, 0.18 + 0.15 * pulse);
          break;
        }
        case 'aim': {
          // A boss attack's path on the floor: thin, brightening as it nears.
          if (!t.to) break;
          this.a.set(t.pos[0], 0.06, t.pos[2]);
          this.b.set(t.to[0], 0.06, t.to[2]).sub(this.a);
          const len = this.b.length();
          if (len < 1e-3) break;
          this.b.divideScalar(len);
          const u = 1 - Math.min(1, t.leftS);
          this.line(len, Math.max(0.06, t.radius * 2), 0.02, col, 0.35 + 0.5 * u * pulse);
          break;
        }
        case 'bomb': {
          // A landing zone: caution stripes on the floor, filling from the centre (full when it lands), a white
          // rim at the blast's edge and an amber ring closing on it. Nothing magenta: the bullets keep that colour.
          const rad = Math.max(0.6, t.radius || 1);
          const k = 1 + Math.min(1, t.leftS) * 1.2;
          const y = Math.max(0.05, t.pos[1] + 0.05);
          const fill = floorTellFill(t.leftS);
          if (zI < ZONES) {
            const z = this.zones[zI++]!;
            // Turning slowly, so the zone reads as live, not as a floor decal.
            const spin = this.time * 0.6;
            z.base.visible = true; z.base.position.set(t.pos[0], y, t.pos[2]); z.base.scale.set(rad, 1, rad); z.base.rotation.y = spin;
            z.baseMat.opacity = 0.28 + 0.12 * pulse;
            z.edge.visible = true; z.edge.position.set(t.pos[0], y + 0.004, t.pos[2]); z.edge.scale.set(rad, 1, rad);
            z.fill.visible = fill > 0.02;
            z.fill.position.set(t.pos[0], y + 0.006, t.pos[2]); z.fill.scale.set(rad * Math.max(0.02, fill), 1, rad * Math.max(0.02, fill)); z.fill.rotation.y = spin;
            z.fillMat.opacity = 0.55 + 0.35 * fill;
            const f = Math.max(0.02, fill), map = z.fillMat.map!;
            map.repeat.set(2 * f, 2 * f); map.offset.set(1 - f, 1 - f);
          }
          this.ring(t.pos[0], y + 0.01, t.pos[2], rad, 0xffffff, 0.9);
          this.ring(t.pos[0], y + 0.02, t.pos[2], rad * k, FLOOR_TELL_COLOR, 0.95);
          break;
        }
        case 'sniper':
        case 'heal': {
          if (!t.to) break;
          this.a.set(t.pos[0], t.pos[1], t.pos[2]);
          this.b.set(t.to[0], t.to[1], t.to[2]).sub(this.a);
          const len = this.b.length();
          if (len < 1e-3) break;
          this.b.divideScalar(len);
          if (t.kind === 'sniper') {
            // Thickens as the shot nears; locked: white and blinking.
            const u = 1 - Math.min(1, t.leftS / 1.5);
            const blink = t.locked && Math.sin(this.time * 40) > 0;
            this.line(len, 0.03 + 0.04 * u, 0.03 + 0.04 * u, t.locked ? 0xffffff : col, t.locked ? (blink ? 1 : 0.6) : 0.6 + 0.3 * pulse);
            this.line(len, 0.18 + 0.2 * u, 0.18 + 0.2 * u, col, 0.12 + 0.12 * u);
          } else {
            this.line(len, 0.1, 0.1, col, 0.55 + 0.25 * pulse);
            // Beads flowing toward the healed enemy.
            for (let i = 0; i < 3 && bI < BEADS; i++) {
              const g = this.beads[bI++]!;
              const s = ((this.time * 1.5 + i / 3) % 1) * len;
              g.m.visible = true;
              g.m.position.set(this.a.x + this.b.x * s, this.a.y + this.b.y * s, this.a.z + this.b.z * s);
              g.m.scale.setScalar(0.14);
              g.mat.color.setHex(0xb0ffd0);
              g.mat.opacity = 0.9;
            }
          }
          break;
        }
        case 'charge': {
          if (!t.to) break;
          // The lane lies on the floor.
          this.a.set(t.pos[0], 0.06, t.pos[2]);
          this.b.set(t.to[0], 0.06, t.to[2]).sub(this.a);
          const len = this.b.length();
          if (len < 1e-3) break;
          this.b.divideScalar(len);
          const half = Math.max(0.5, t.radius);
          const nx = -this.b.z * half, nz = this.b.x * half; // sideways
          this.line(len, half * 2, 0.02, col, 0.22 + 0.15 * pulse);
          this.line(len, 0.12, 0.05, 0xffd02a, 0.95, nx, nz);
          this.line(len, 0.12, 0.05, 0xffd02a, 0.95, -nx, -nz);
          this.q.setFromUnitVectors(this.z, this.b);
          const gap = 1.6;
          const off = (this.time * 6) % gap;
          for (let s = off; s < len && cI < CHEVRONS; s += gap) {
            const g = this.chevrons[cI++]!;
            g.m.visible = true;
            g.m.position.set(this.a.x + this.b.x * s, 0.08, this.a.z + this.b.z * s);
            g.m.quaternion.copy(this.q);
            g.m.scale.set(half * 1.5, 1, half * 1.5);
            g.mat.color.setHex(col);
            g.mat.opacity = 0.9;
          }
          break;
        }
        case 'fuse': {
          if (f >= FUSES) break;
          const fu = this.fuses[f++]!;
          fu.m.visible = true;
          fu.m.position.set(t.pos[0], t.pos[1], t.pos[2]);
          const rate = 8 + 30 * (1 - Math.min(1, t.leftS));
          const sc = Math.max(0.3, t.radius) * (0.35 + 0.1 * Math.sin(this.time * rate));
          fu.m.scale.setScalar(sc);
          fu.mat.color.setHex(col);
          fu.mat.opacity = 0.35 + 0.25 * Math.sin(this.time * rate);
          this.ring(t.pos[0], 0.05, t.pos[2], Math.max(0.3, t.radius), 0xff3a1a, 0.8 * pulse);
          break;
        }
      }
    }
    // Objective markers.
    const ob = this.objective;
    if (ob.pad) {
      const [x, y, z] = ob.pad as [number, number, number];
      const py = Math.max(0.05, y + 0.05);
      this.ring(x, py, z, ob.padRadius, 0x4af0ff, ob.on ? 1 : 0.6 + 0.3 * pulse);
      this.disc(x, py - 0.01, z, ob.padRadius * Math.max(0.05, ob.progress01), 0x4af0ff, ob.on ? 0.4 : 0.22);
    }
    if (ob.carrier && this.li < LINES) {
      const [x, y, z] = ob.carrier as [number, number, number];
      this.ring(x, 0.06, z, 1.3, 0xffd02a, 0.95 * pulse);
      this.a.set(x, y + 1.2, z);
      this.b.set(0, 1, 0);
      this.line(10, 0.25, 0.25, 0xffd02a, 0.35 + 0.2 * pulse);
    }
    for (let i = this.di; i < DISCS; i++) this.discs[i]!.m.visible = false;
    for (; cI < CHEVRONS; cI++) this.chevrons[cI]!.m.visible = false;
    for (; bI < BEADS; bI++) this.beads[bI]!.m.visible = false;
    for (let i = this.ri; i < RINGS; i++) this.rings[i]!.m.visible = false;
    for (let i = this.li; i < LINES; i++) this.lines[i]!.m.visible = false;
    for (; f < FUSES; f++) this.fuses[f]!.m.visible = false;
    for (; zI < ZONES; zI++) { const z = this.zones[zI]!; z.fill.visible = z.base.visible = z.edge.visible = false; }
  }

  /** Pool cursors for one sync. */
  private ri = 0;
  private li = 0;
  private di = 0;

  private ring(x: number, y: number, z: number, rad: number, col: number, op: number, face = false): void {
    if (this.ri >= RINGS) return;
    const g = this.rings[this.ri++]!;
    g.m.visible = true;
    g.m.position.set(x, y, z);
    // Flat on the floor, or (face) turned to the eye so it reads round in the air.
    if (face) { g.m.lookAt(this.eye); g.m.rotateX(Math.PI / 2); } else g.m.rotation.set(0, 0, 0);
    g.m.scale.set(rad, 1, rad);
    g.mat.color.setHex(col);
    g.mat.opacity = op;
  }

  private disc(x: number, y: number, z: number, rad: number, col: number, op: number): void {
    if (this.di >= DISCS) return;
    const g = this.discs[this.di++]!;
    g.m.visible = true;
    g.m.position.set(x, y, z);
    g.m.scale.set(rad, 1, rad);
    g.mat.color.setHex(col);
    g.mat.opacity = op;
  }

  /** A box from this.a along the unit direction this.b, `len` long, w wide, h high, shifted (ox, oz). */
  private line(len: number, w: number, h: number, col: number, op: number, ox = 0, oz = 0): void {
    if (this.li >= LINES) return;
    const ln = this.lines[this.li++]!;
    ln.m.visible = true;
    ln.m.position.set(this.a.x + ox, this.a.y, this.a.z + oz);
    ln.m.quaternion.setFromUnitVectors(this.z, this.b);
    ln.m.scale.set(w, h, len);
    ln.mat.color.setHex(col);
    ln.mat.opacity = op;
  }
}

/** Caution stripes: amber and near-black diagonal bands with a bright border, pixel-crisp (a landing zone's fill). */
function cautionStripes(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#1a0f00';
  c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#ffb01e';
  for (let i = -64; i < 128; i += 16) {
    c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 8, 0); c.lineTo(i + 8 - 64, 64); c.lineTo(i - 64, 64); c.closePath(); c.fill();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/** A soft round glow (white centre fading to nothing), for additive floor pools. */
function radialGlow(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const c = canvas.getContext('2d')!;
  const g = c.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
