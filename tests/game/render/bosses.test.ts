import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../../src/game/progress/acts';
import { BOSS_ATTACK_FX, BOSS_TELL_FX, BossFx } from '../../../src/game/render/bossfx';
import {
  BOSS_ACT_POSES, BOSS_LOOK_IDS, BOSS_PALETTES, BOSS_TELL_POSES, PHASE_BURST_ID, buildBossRig, newBossAnim, poseBoss, poseBossDeath,
  type BossLook, type BossRig, type PoseOut,
} from '../../../src/game/render/bossrigs';
import { HEAD_ZONES } from '../../../src/sim/enemies';
import type { SimEvent } from '../../../src/sim/types';

function rig(look: BossLook): { b: BossRig; P: THREE.Group } {
  const P = new THREE.Group();
  const pal = BOSS_PALETTES[look];
  const lam = (c: number) => new THREE.MeshLambertMaterial({ color: c });
  const bas = (c: number) => new THREE.MeshBasicMaterial({ color: c });
  const b = buildBossRig(look, P, {
    body: lam(pal.body), dark: lam(pal.dark), accent: lam(pal.accent), eye: bas(pal.eye), glow: bas(pal.glow), hot: bas(pal.hot),
    ember: bas(pal.ember), flame: bas(0xffffff), cone: new THREE.ConeGeometry(1, 1, 4),
  });
  P.updateMatrixWorld(true);
  return { b, P };
}

const ALL_IDS = [...new Set(BOSSES.flatMap((s) => s.patterns.map((p) => p.id))), PHASE_BURST_ID];

describe('boss visuals cover every pattern', () => {
  it('every boss pattern in acts.ts has a tell pose, an attack pose, a tell visual and an attack visual', () => {
    expect(ALL_IDS.length).toBeGreaterThan(10);
    for (const id of ALL_IDS) {
      expect(BOSS_TELL_POSES[id], `tell pose ${id}`).toBeTypeOf('function');
      expect(BOSS_ACT_POSES[id], `act pose ${id}`).toBeTypeOf('function');
      expect(BOSS_TELL_FX[id], `tell fx ${id}`).toBeTruthy();
      expect(BOSS_ATTACK_FX[id], `attack fx ${id}`).toBeTruthy();
    }
  });

  it('every act boss has a look of its own', () => {
    for (const s of BOSSES) expect(BOSS_LOOK_IDS).toContain(s.id);
  });
});

describe('boss rigs', () => {
  for (const look of BOSS_LOOK_IDS) {
    it(`${look}: a boss-sized, many-part rig with its weak point on the sim's zone`, () => {
      const { b, P } = rig(look);
      let meshes = 0;
      P.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes++; });
      expect(meshes).toBeGreaterThan(60);
      expect(meshes).toBeLessThan(400);
      const box = new THREE.Box3().setFromObject(P);
      const size = box.getSize(new THREE.Vector3());
      // A chaser stands about 1.2 m: a boss is 3–5× that.
      expect(size.y).toBeGreaterThan(3.2);
      expect(size.y).toBeLessThan(7.5);
      expect(Math.max(size.x, size.z)).toBeGreaterThan(2);
      // Pose space floor is at -1.8 (it hovers there); nothing sinks far through it.
      expect(box.min.y).toBeGreaterThan(-2.1);
      const z = HEAD_ZONES.boss;
      const w = b.p.weak!.getWorldPosition(new THREE.Vector3());
      expect(w.y).toBeCloseTo(z.up, 1);
      expect(w.z).toBeCloseTo(z.fwd, 1);
      expect(Math.abs(w.x)).toBeLessThan(0.05);
      // Armour that comes off at the phase changes.
      expect(b.plates.some((p) => p.phase === 2)).toBe(true);
      for (const p of b.plates) expect(p.pieces.length).toBeGreaterThan(0);
    });

    it(`${look}: every tell and attack moves the rig away from idle, and the death runs`, () => {
      const { b, P } = rig(look);
      const a = newBossAnim();
      a.introT = 10;
      poseBoss(b, a, 1, 1 / 60);
      const snap = (): number[] => {
        const v: number[] = [];
        P.traverse((o) => { v.push(o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z, o.scale.x); });
        return v;
      };
      const idle = snap();
      const ids = ALL_IDS.filter((id) => id === PHASE_BURST_ID || BOSSES.find((s) => s.id === look)!.patterns.some((p) => p.id === id));
      for (const id of ids) {
        for (const kind of ['tell', 'act'] as const) {
          const s = newBossAnim();
          s.introT = 10;
          if (kind === 'tell') { s.tellId = id; s.tellS = 1; s.tellT = 0.8; } else { s.actId = id; s.actS = 1; s.actT = 0.2; }
          const o = poseBoss(b, s, 1, 1 / 60);
          const moved = snap().some((x, i) => Math.abs(x - idle[i]!) > 1e-3) || Math.abs(o.y) + Math.abs(o.pitch) + Math.abs(o.roll) + o.heat > 1e-3;
          expect(moved, `${look} ${kind} ${id}`).toBe(true);
        }
      }
      const out: PoseOut = { y: 0, pitch: 0, roll: 0, yaw: 0, heat: 0, shake: 0 };
      for (const u of [0, 0.3, 0.6, 1]) poseBossDeath(b, a, u, 1, out);
      expect(Number.isFinite(out.y)).toBe(true);
    });
  }
});

describe('boss attack visuals are pooled', () => {
  const count = (s: THREE.Scene) => { let n = 0; s.traverse(() => n++); return n; };
  const anchor = (_: string, out: THREE.Vector3) => { out.set(0, 3, 0); return true; };

  it('recycles rings, flashes and burn patches instead of growing', () => {
    const scene = new THREE.Scene();
    const fx = new BossFx(scene);
    const before = count(scene);
    const shown = () => { let v = 0; scene.traverse((o) => { if (o.visible && ((o as THREE.Mesh).isMesh || (o as THREE.Sprite).isSprite)) v++; }); return v; };
    fx.update(1 / 60, anchor, new THREE.Vector3());
    const idle = shown();
    for (let i = 0; i < 200; i++) {
      fx.ring(i, 0, 0, 1, 5, 1, 0xffffff, i % 2 ? 30 : 0, i);
      fx.flash(i, 1, 0, 0.5, 2, 0.5, 0xffffff);
      fx.patch(i, 0, 1.5, 2, 0xff6020);
    }
    fx.update(1 / 60, anchor, new THREE.Vector3());
    expect(count(scene)).toBe(before);
    // At most the pools: 12 rings, 6 flashes, 40 patches (200 of each were asked for).
    expect(shown() - idle).toBeLessThanOrEqual(12 + 6 + 40);
    expect(shown() - idle).toBeGreaterThan(20);
  });

  it('plays every pattern tell and attack without adding objects to the scene', () => {
    const scene = new THREE.Scene();
    const fx = new BossFx(scene);
    const before = count(scene);
    for (const look of BOSS_LOOK_IDS) {
      fx.look = look;
      for (const id of ALL_IDS) {
        const tell: SimEvent = { t: 'bossTell', target: 1, pattern: id, shape: 'ring', leftS: 1, pos: [0, 1.8, 0], aim: 0.3, points: [3, 4, -2, 5, 6, -1] };
        fx.onEvent(tell);
        for (let i = 0; i < 40; i++) fx.update(1 / 40, anchor, new THREE.Vector3(0, 1.8, 0));
        fx.onEvent({ t: 'bossAttack', target: 1, pattern: id });
        for (let i = 0; i < 80; i++) fx.update(1 / 40, anchor, new THREE.Vector3(0, 1.8, 0));
      }
    }
    expect(count(scene)).toBe(before);
    fx.clear();
  });
});
