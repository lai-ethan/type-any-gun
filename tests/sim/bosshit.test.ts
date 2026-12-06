// Boss hit volumes match the art: points sampled inside every sizeable box of each boss
// rig (render/bossrigs.ts, rest pose) lie inside the boss's body sphere or one of its
// hit shapes (sim/bosses.ts BOSS_HIT_SHAPES); a shot at the Foundry Mind's arm or the
// Warden's pauldron, outside the old 1.5 m sphere, lands.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOSSES } from '../../src/game/progress/acts';
import { BOSS_LOOK_IDS, buildBossRig, type BossLook } from '../../src/game/render/bossrigs';
import { STARTER, normalize } from '../../src/recipe/schema';
import { BOSS_HIT_SHAPES, BOSS_SHAPE_RADIUS } from '../../src/sim/bosses';
import { ENEMY_STATS, HEAD_ZONES, spawnEnemy } from '../../src/sim/enemies';
import { Sim } from '../../src/sim/sim';
import { worldOf } from '../../src/sim/world';

function rigBoxes(look: BossLook): THREE.Box3[] {
  const pose = new THREE.Group();
  const mat = () => new THREE.MeshLambertMaterial();
  const basic = () => new THREE.MeshBasicMaterial();
  buildBossRig(look, pose, { body: mat(), dark: mat(), accent: mat(), eye: basic(), glow: basic(), hot: basic(), ember: basic(), flame: basic(), cone: new THREE.ConeGeometry(0.5, 1, 6) });
  pose.updateMatrixWorld(true);
  const out: THREE.Box3[] = [];
  pose.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.material === undefined || (m.geometry as THREE.BufferGeometry).type === 'ConeGeometry') return;
    const b = new THREE.Box3().setFromObject(m);
    const s = b.getSize(new THREE.Vector3());
    // Armour, not trim: parts of real size (small studs, lines and antennae may stick out).
    if (s.x * s.y * s.z >= 0.12) out.push(b);
  });
  return out;
}

describe('boss hit shapes cover what is drawn', () => {
  expect(ENEMY_STATS.boss.radius).toBe(BOSS_SHAPE_RADIUS);
  for (const look of BOSS_LOOK_IDS) {
    it(`${look}: at least 92% of points inside its armour are hittable (and the old sphere alone covered far less)`, () => {
      const shapes = BOSS_HIT_SHAPES[look]!;
      const inBody = (p: THREE.Vector3) => p.length() <= BOSS_SHAPE_RADIUS + 0.1;
      const inShape = (p: THREE.Vector3) => shapes.some(([x, y, z, r]) => Math.hypot(p.x - x, p.y - y, p.z - z) <= r + 0.1);
      let n = 0, hit = 0, old = 0;
      for (const b of rigBoxes(look)) {
        for (let i = 0; i <= 3; i++) for (let j = 0; j <= 3; j++) for (let k = 0; k <= 3; k++) {
          const p = new THREE.Vector3(b.min.x + ((b.max.x - b.min.x) * (i + 0.5)) / 4.5, b.min.y + ((b.max.y - b.min.y) * (j + 0.5)) / 4.5, b.min.z + ((b.max.z - b.min.z) * (k + 0.5)) / 4.5);
          n++;
          if (inBody(p)) { hit++; old++; } else if (inShape(p)) hit++;
        }
      }
      expect(hit / n).toBeGreaterThanOrEqual(0.92);
      expect(old / n).toBeLessThan(0.85);
    });
  }

  it('the weak point is one of the shapes or inside the body (crit zone where the art glows)', () => {
    const hz = HEAD_ZONES.boss;
    expect(Math.hypot(hz.up, hz.fwd)).toBeLessThan(BOSS_SHAPE_RADIUS);
  });

  for (const [id, x] of [['foundry-mind', 2.6], ['warden', 1.9]] as const) {
    it(`${id}: a shot at its ${id === 'foundry-mind' ? 'arm' : 'pauldron'}, outside the body sphere, hits`, () => {
      const sim = new Sim({ seed: 2, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
      sim.setRecipe(normalize(STARTER));
      worldOf(sim).bossProgram = BOSSES.find((b) => b.id === id)!;
      const tid = spawnEnemy(sim, 'boss', [0, 0, -12], 1);
      const t = sim.targets.find((q) => q.id === tid)!;
      t.radius = BOSSES.find((b) => b.id === id)!.radius;
      t.facing = [0, 0, 1];
      const k = t.radius / BOSS_SHAPE_RADIUS;
      const shape = BOSS_HIT_SHAPES[id]!.find((s) => Math.abs(Math.abs(s[0]) - x) < 0.5 && s[0] > 0)!;
      const wx = shape[0] * k, wy = t.pos[1] + shape[1] * k;
      expect(Math.hypot(wx, wy - t.pos[1])).toBeGreaterThan(t.radius + 0.1);
      const hp = t.hp;
      sim.player.pos = [wx, wy - 1.6, 0];
      sim.player.pips = 99;
      sim.player.invulnS = 1e9;
      const events = [];
      for (let i = 0; i < 120 && t.hp === hp; i++) {
        t.pos[0] = 0; t.pos[2] = -12; t.vel = [0, 0, 0]; t.facing = [0, 0, 1];
        events.push(...sim.step({ held: true, pressed: i === 0, reload: false, aim: [0, 0, -1] } as never));
      }
      expect(t.hp).toBeLessThan(hp);
    });
  }
});
