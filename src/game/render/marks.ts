// The room's extras that the sim keeps beside itself (sim/world.ts, worldOf):
//   hazards     glowing lava tiles; spike beds whose spikes rise while `spikesUp`
//   drops       pickups that bob and spin (pip: a red cross, overcharge: a yellow diamond)
//   telegraphs  warnings, each its own shape so none can be mistaken for another:
//               spawn     a floor ring round a filled disc and a beam of light rising
//               sniper    a red laser with a wide glow that thickens as it charges,
//                         white and blinking once it has locked
//               charge    a lane on the floor: fill, two bright edge rails and chevrons
//                         racing down it the way the charger will dash
//               lunge     a yellow ring under the chaser
//               bomb      a filled blast disc with a fixed rim and a ring closing in
//               fuse      a sphere pulsing faster over a red ring
//               heal      a thick green beam with beads flowing to the healed enemy
// Everything is pooled; hazards are rebuilt only when the hazard list changes (the
// old meshes and their geometry are disposed; materials are shared fields).

import * as THREE from 'three';
import type { Hazard, Telegraph, World } from '../../sim/world';

const DROPS = 24;
const RINGS = 48;
const LINES = 32;
const FUSES = 16;
const DISCS = 32;
const CHEVRONS = 96;
const BEADS = 48;

const TELL_COLOR: Record<Telegraph['kind'], number> = {
  spawn: 0x9ff0ff, sniper: 0xff2a2a, charge: 0xff7a1a, lunge: 0xffd02a, bomb: 0xff3a1a, fuse: 0xffa020, heal: 0x5aff9a,
};

const BOX = new THREE.BoxGeometry(1, 1, 1);

export class MarksLayer {
  private readonly hazardGroup = new THREE.Group();
  private hazardsOf: readonly Hazard[] | null = null;
  private spikes: THREE.InstancedMesh | null = null;
  private spikeCount = 0;
  private readonly lavaMat: THREE.MeshBasicMaterial;
  private readonly lavaTex: THREE.CanvasTexture;
  private spikeLift = 0;

  private readonly drops: { g: THREE.Group; pip: THREE.Object3D; over: THREE.Object3D }[] = [];
  private readonly rings: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly lines: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly fuses: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly discs: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly chevrons: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly beads: { m: THREE.Mesh; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly hazardBaseMat = new THREE.MeshLambertMaterial({ color: 0x3a3a44 });
  private readonly spikeMat = new THREE.MeshLambertMaterial({ color: 0xd8dce4, flatShading: true });
  private readonly spikeGeo = new THREE.ConeGeometry(0.15, 0.6, 4).translate(0, 0.3, 0);
  private readonly q = new THREE.Quaternion();
  private time = 0;
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly z = new THREE.Vector3(0, 0, 1);

  constructor(scene: THREE.Scene) {
    scene.add(this.hazardGroup);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const c = canvas.getContext('2d')!;
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const v = Math.sin(x * 0.5) + Math.sin(y * 0.4 + x * 0.2) + Math.sin((x + y) * 0.3);
      c.fillStyle = v > 1 ? '#fff2a0' : v > 0 ? '#ffa020' : v > -1 ? '#ff5a10' : '#c02008';
      c.fillRect(x, y, 1, 1);
    }
    this.lavaTex = new THREE.CanvasTexture(canvas);
    this.lavaTex.colorSpace = THREE.SRGBColorSpace;
    this.lavaTex.wrapS = this.lavaTex.wrapT = THREE.RepeatWrapping;
    this.lavaTex.magFilter = THREE.NearestFilter;
    this.lavaMat = new THREE.MeshBasicMaterial({ map: this.lavaTex });

    const pipMat = new THREE.MeshBasicMaterial({ color: 0xff3a4a });
    const overMat = new THREE.MeshBasicMaterial({ color: 0xffe03a });
    const ringGeo = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
    for (let i = 0; i < DROPS; i++) {
      const g = new THREE.Group();
      const pip = new THREE.Group();
      const h = new THREE.Mesh(BOX, pipMat); h.scale.set(0.5, 0.16, 0.16); pip.add(h);
      const v = new THREE.Mesh(BOX, pipMat); v.scale.set(0.16, 0.5, 0.16); pip.add(v);
      const over = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), overMat);
      const halo = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, depthWrite: false }));
      halo.scale.setScalar(0.5);
      halo.position.y = -0.55;
      g.add(pip, over, halo);
      g.visible = false;
      scene.add(g);
      this.drops.push({ g, pip, over });
    }
    for (let i = 0; i < RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false;
      m.renderOrder = 2;
      scene.add(m);
      this.rings.push({ m, mat });
    }
    for (let i = 0; i < LINES; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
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
    for (let i = 0; i < FUSES; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 1), mat);
      m.visible = false;
      scene.add(m);
      this.fuses.push({ m, mat });
    }
  }

  /** Drops the hazard meshes (a new room). */
  clear(): void {
    this.buildHazards([]);
  }

  private buildHazards(list: readonly Hazard[]): void {
    this.hazardsOf = list;
    for (const c of [...this.hazardGroup.children]) {
      this.hazardGroup.remove(c);
      const mesh = c as THREE.Mesh;
      // Lava planes own their geometry; boxes and spikes share theirs; materials are fields.
      if (mesh.geometry && mesh.geometry !== BOX && mesh.geometry !== this.spikeGeo) mesh.geometry.dispose();
    }
    this.spikes?.dispose();
    this.spikes = null;
    const spikeSpots: [number, number][] = [];
    const baseMat = this.hazardBaseMat;
    for (const h of list) {
      const w = h.max[0] - h.min[0], d = h.max[1] - h.min[1];
      const cx = (h.min[0] + h.max[0]) / 2, cz = (h.min[1] + h.max[1]) / 2;
      if (h.kind === 'lava') {
        const geo = new THREE.PlaneGeometry(w, d, 1, 1).rotateX(-Math.PI / 2);
        const uv = geo.getAttribute('uv');
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 2, uv.getY(i) * d / 2);
        const m = new THREE.Mesh(geo, this.lavaMat);
        m.position.set(cx, 0.02, cz);
        this.hazardGroup.add(m);
        // A dark rim.
        const rim = new THREE.Mesh(BOX, baseMat);
        rim.scale.set(w + 0.3, 0.03, d + 0.3);
        rim.position.set(cx, 0.005, cz);
        this.hazardGroup.add(rim);
      } else {
        const plate = new THREE.Mesh(BOX, baseMat);
        plate.scale.set(w, 0.05, d);
        plate.position.set(cx, 0.025, cz);
        this.hazardGroup.add(plate);
        for (let x = h.min[0] + 0.35; x < h.max[0]; x += 0.7) for (let z = h.min[1] + 0.35; z < h.max[1]; z += 0.7) spikeSpots.push([x, z]);
      }
    }
    if (spikeSpots.length > 0) {
      const spikes = new THREE.InstancedMesh(this.spikeGeo, this.spikeMat, spikeSpots.length);
      const m = new THREE.Matrix4();
      spikeSpots.forEach(([x, z], i) => spikes.setMatrixAt(i, m.makeTranslation(x, 0, z)));
      this.spikes = spikes;
      this.spikeCount = spikeSpots.length;
      this.hazardGroup.add(spikes);
    }
  }

  sync(world: World | null, dt: number): void {
    this.time += dt;
    const hazards = world?.hazards ?? [];
    if (hazards !== this.hazardsOf && (hazards.length > 0 || (this.hazardsOf?.length ?? 0) > 0)) this.buildHazards(hazards);
    this.lavaTex.offset.set(Math.sin(this.time * 0.3) * 0.3, this.time * 0.08);
    if (this.spikes) {
      const target = world?.spikesUp ? 0 : -0.55;
      this.spikeLift += (target - this.spikeLift) * Math.min(1, dt * (world?.spikesUp ? 25 : 6));
      this.spikes.position.y = this.spikeLift;
      this.spikes.visible = this.spikeCount > 0;
    }

    // Pickups.
    const drops = world?.drops ?? [];
    for (let i = 0; i < DROPS; i++) {
      const d = this.drops[i]!;
      const dr = i < drops.length ? drops[i]! : null;
      d.g.visible = !!dr;
      if (!dr) continue;
      d.pip.visible = dr.kind === 'pip';
      d.over.visible = dr.kind !== 'pip';
      d.g.position.set(dr.pos[0], dr.pos[1] + 0.6 + Math.sin(this.time * 3 + dr.id) * 0.12, dr.pos[2]);
      d.g.rotation.y = this.time * 2.5 + dr.id;
      // Blink in the last 3 s of its life (DROP_LIFE_S is 15).
      if (dr.ageS > 12) d.g.visible = Math.sin(this.time * 20) > 0;
    }

    // Warnings.
    this.ri = 0; this.li = 0; this.di = 0;
    let f = 0, cI = 0, bI = 0;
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
            // A beam of light where the enemy will appear, widening as it comes.
            this.a.set(t.pos[0], t.pos[1], t.pos[2]);
            this.b.set(0, 1, 0);
            const w = Math.max(0.08, rad * 0.6 * u);
            this.line(14, w, w, col, 0.25 + 0.35 * u);
          }
          break;
        }
        case 'lunge':
          this.ring(t.pos[0], 0.05, t.pos[2], Math.max(0.6, t.radius || 1), col, 0.9 * pulse);
          break;
        case 'bomb': {
          const rad = Math.max(0.6, t.radius || 1);
          const k = 1 + Math.min(1, t.leftS) * 1.2; // the ring closes on the blast's edge as the shell falls
          const y = Math.max(0.05, t.pos[1] + 0.05);
          this.disc(t.pos[0], y, t.pos[2], rad, col, 0.22 + 0.18 * pulse);
          this.ring(t.pos[0], y + 0.01, t.pos[2], rad, 0xffffff, 0.9);
          this.ring(t.pos[0], y + 0.02, t.pos[2], rad * k, col, 0.95);
          this.ring(t.pos[0], y + 0.02, t.pos[2], 0.35, 0xffffff, pulse);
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
    for (let i = this.di; i < DISCS; i++) this.discs[i]!.m.visible = false;
    for (; cI < CHEVRONS; cI++) this.chevrons[cI]!.m.visible = false;
    for (; bI < BEADS; bI++) this.beads[bI]!.m.visible = false;
    for (let i = this.ri; i < RINGS; i++) this.rings[i]!.m.visible = false;
    for (let i = this.li; i < LINES; i++) this.lines[i]!.m.visible = false;
    for (; f < FUSES; f++) this.fuses[f]!.m.visible = false;
  }

  /** Pool cursors for one sync. */
  private ri = 0;
  private li = 0;
  private di = 0;

  private ring(x: number, y: number, z: number, rad: number, col: number, op: number): void {
    if (this.ri >= RINGS) return;
    const g = this.rings[this.ri++]!;
    g.m.visible = true;
    g.m.position.set(x, y, z);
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
