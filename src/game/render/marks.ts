// The room's extras that the sim keeps beside itself (sim/world.ts, worldOf):
//   hazards     glowing lava tiles; spike beds whose spikes rise while `spikesUp`
//   drops       pickups that bob and spin (pip: a red cross, overcharge: a yellow diamond)
//   telegraphs  warnings: spawn rings with a rising beam, sniper laser lines (white once
//               locked), charge lanes, lunge rings, bomb landing rings that close in,
//               fuse spheres that pulse faster, heal beams
// Everything is pooled; hazards are rebuilt only when the hazard list changes.

import * as THREE from 'three';
import type { Hazard, Telegraph, World } from '../../sim/world';

const DROPS = 24;
const RINGS = 48;
const LINES = 32;
const FUSES = 16;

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
      if (mesh.geometry && mesh.geometry !== BOX) mesh.geometry.dispose();
    }
    this.spikes = null;
    const spikeSpots: [number, number][] = [];
    const baseMat = new THREE.MeshLambertMaterial({ color: 0x3a3a44 });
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
      const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.15, 0.6, 4).translate(0, 0.3, 0),
        new THREE.MeshLambertMaterial({ color: 0xd8dce4, flatShading: true }), spikeSpots.length);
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
    let r = 0, l = 0, f = 0;
    const tells = world?.telegraphs ?? [];
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 18);
    for (const t of tells) {
      const col = TELL_COLOR[t.kind] ?? 0xffffff;
      switch (t.kind) {
        case 'spawn':
        case 'lunge':
        case 'bomb': {
          if (r >= RINGS) break;
          const ring = this.rings[r++]!;
          ring.m.visible = true;
          const rad = Math.max(0.4, t.radius || 1);
          // A bomb's ring closes in on the landing point as it falls.
          const k = t.kind === 'bomb' ? 1 + Math.min(1, t.leftS) * 0.6 : t.kind === 'spawn' ? 1 + 0.15 * Math.sin(this.time * 10) : 1;
          ring.m.scale.set(rad * k, 1, rad * k);
          const floorY = t.kind === 'lunge' ? 0.05 : t.pos[1] + 0.05;
          ring.m.position.set(t.pos[0], t.kind === 'lunge' ? floorY : Math.max(0.05, floorY), t.pos[2]);
          ring.mat.color.setHex(col);
          ring.mat.opacity = 0.9 * pulse;
          if (t.kind === 'spawn' && l < LINES) {
            // A beam of light where the enemy will appear.
            const ln = this.lines[l++]!;
            ln.m.visible = true;
            ln.m.position.set(t.pos[0], t.pos[1], t.pos[2]);
            ln.m.quaternion.setFromUnitVectors(this.z, this.a.set(0, 1, 0));
            const w = rad * 0.5 * (1 - Math.min(1, t.leftS));
            ln.m.scale.set(Math.max(0.05, w), Math.max(0.05, w), 12);
            ln.mat.color.setHex(col);
            ln.mat.opacity = 0.35;
          }
          break;
        }
        case 'sniper':
        case 'charge':
        case 'heal': {
          if (l >= LINES || !t.to) break;
          const ln = this.lines[l++]!;
          this.a.set(t.pos[0], t.pos[1], t.pos[2]);
          this.b.set(t.to[0], t.to[1], t.to[2]).sub(this.a);
          const len = this.b.length();
          if (len < 1e-3) { ln.m.visible = false; break; }
          ln.m.visible = true;
          ln.m.position.copy(this.a);
          ln.m.quaternion.setFromUnitVectors(this.z, this.b.divideScalar(len));
          const w = t.kind === 'charge' ? Math.max(0.4, t.radius * 2) : t.kind === 'heal' ? 0.06 : t.locked ? 0.06 : 0.03;
          ln.m.scale.set(w, t.kind === 'charge' ? 0.04 : w, len);
          ln.mat.color.setHex(t.kind === 'sniper' && t.locked ? 0xffffff : col);
          ln.mat.opacity = t.kind === 'charge' ? 0.35 * pulse : t.kind === 'sniper' ? (t.locked ? 1 : 0.5 + 0.3 * pulse) : 0.6;
          break;
        }
        case 'fuse': {
          if (f >= FUSES) break;
          const fu = this.fuses[f++]!;
          fu.m.visible = true;
          fu.m.position.set(t.pos[0], t.pos[1], t.pos[2]);
          const rate = 8 + 30 * (1 - Math.min(1, t.leftS));
          const s = Math.max(0.3, t.radius) * (0.35 + 0.1 * Math.sin(this.time * rate));
          fu.m.scale.setScalar(s);
          fu.mat.color.setHex(col);
          fu.mat.opacity = 0.35 + 0.25 * Math.sin(this.time * rate);
          if (r < RINGS) {
            const ring = this.rings[r++]!;
            ring.m.visible = true;
            ring.m.position.set(t.pos[0], 0.05, t.pos[2]);
            ring.m.scale.set(Math.max(0.3, t.radius), 1, Math.max(0.3, t.radius));
            ring.mat.color.setHex(0xff3a1a);
            ring.mat.opacity = 0.8 * pulse;
          }
          break;
        }
      }
    }
    for (; r < RINGS; r++) this.rings[r]!.m.visible = false;
    for (; l < LINES; l++) this.lines[l]!.m.visible = false;
    for (; f < FUSES; f++) this.fuses[f]!.m.visible = false;
  }
}
