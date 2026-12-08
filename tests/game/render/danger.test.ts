// Enemy fire readable at range: hostile orbs never under a few pixels, a growing glint at a shooter's muzzle for the
// wind-up the sim already has, a screen-edge marker for one off screen; hits that read (damage numbers a fixed size
// on screen, capped; a big hit staggers); the player's own giant shots and effects never cover the view.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  GLINT_FULL_PX, GLINT_MIN_PX, ORB_MIN_PX, ORB_TRAIL_MAX_M, ORB_TRAIL_MIN_M, glintMinPx, glintRadius, minPxScale, orbTrailLength, pxPerMetre,
  windups, type Windup,
} from '../../../src/game/render/danger';
import { NUMBER_CRIT_MIN_PX, NUMBER_GLYPH_SHARE, NUMBER_MIN_PX, NUMBERS_SHOWN_MAX, numberScale } from '../../../src/game/render/feel';
import { BIG_HIT_FLASH_S, BIG_HIT_FRAC, HIT_FLASH_S, bigHit } from '../../../src/game/render/rigmotion';
import { SELF_TINT_MAX, selfTint } from '../../../src/game/render/fx';
import { OWN_MAX_ANG, ownShotRadius } from '../../../src/game/render/shots';
import { THREAT_INSET, threatMark, type ScreenPoint } from '../../../src/game/hudmodel';
import { AIM_HEIGHT, ORB_RADIUS, SHOOTER_TELL_S, SNIPER_RADIUS, SNIPER_TELL_S } from '../../../src/sim/enemies';
import type { Target, Vec3 } from '../../../src/sim/types';
import type { Telegraph } from '../../../src/sim/world';

const FOV = 80, H = 576;
const target = (id: number, kind: Target['kind'], pos: Vec3, variant?: Target['variant'], alive = true): Target => ({
  id, kind, pos, vel: [0, 0, 0], radius: 0.6, hp: 10, maxHp: 10, alive, status: {}, facing: [0, 0, 1], statusPower: {}, ...(variant ? { variant } : {}),
} as Target);

describe('hostile orbs at range', () => {
  it('an orb 10–25 m off is never drawn under ORB_MIN_PX on screen, and is its own size close up', () => {
    for (const d of [10, 15, 20, 25, 40]) {
      const r = ORB_RADIUS * 1.15;
      const g = minPxScale(r, d, FOV, H, ORB_MIN_PX);
      expect(r * g * pxPerMetre(d, FOV, H)).toBeGreaterThanOrEqual(ORB_MIN_PX - 1e-6);
    }
    expect(minPxScale(ORB_RADIUS, 3, FOV, H, ORB_MIN_PX)).toBe(1);
    // A sniper's smaller, faster round too.
    const g = minPxScale(SNIPER_RADIUS * 1.15, 30, FOV, H, ORB_MIN_PX);
    expect(SNIPER_RADIUS * 1.15 * g * pxPerMetre(30, FOV, H)).toBeGreaterThanOrEqual(ORB_MIN_PX - 1e-6);
  });

  it('pixels per metre fall with distance and narrow with zoom', () => {
    expect(pxPerMetre(10, FOV, H)).toBeGreaterThan(pxPerMetre(20, FOV, H));
    expect(pxPerMetre(10, 20, H)).toBeGreaterThan(pxPerMetre(10, FOV, H));
  });

  it('the trail is short: a stretch of the flight, clamped', () => {
    expect(orbTrailLength(0)).toBe(ORB_TRAIL_MIN_M);
    expect(orbTrailLength(9.5)).toBeGreaterThanOrEqual(ORB_TRAIL_MIN_M);
    expect(orbTrailLength(40)).toBeLessThanOrEqual(ORB_TRAIL_MAX_M);
    expect(orbTrailLength(1000)).toBe(ORB_TRAIL_MAX_M);
  });
});

describe('wind-ups', () => {
  const player: Vec3 = [0, 0, 0];
  const out: Windup[] = [];

  it("a shooter's wind-up ring is a glint at its muzzle (its edge toward the player's chest), growing to the shot", () => {
    const shooter = target(1, 'shooter', [0, 1.5, -15]);
    const tells: Telegraph[] = [{ kind: 'lunge', pos: [...shooter.pos], radius: 0.6, leftS: SHOOTER_TELL_S, source: 1 }];
    expect(windups(tells, [shooter], player, out)).toBe(1);
    const w = out[0]!;
    expect(w.sniper).toBe(false);
    expect(w.u).toBeCloseTo(0);
    // On the body's edge, toward the chest.
    expect(Math.hypot(w.pos[0] - shooter.pos[0], w.pos[1] - shooter.pos[1], w.pos[2] - shooter.pos[2])).toBeCloseTo(shooter.radius);
    expect(w.pos[2]).toBeGreaterThan(shooter.pos[2]);
    expect(w.pos[1]).toBeLessThan(shooter.pos[1]); // the chest (AIM_HEIGHT) is below a hovering shooter
    expect(AIM_HEIGHT).toBeLessThan(shooter.pos[1]);
    tells[0]!.leftS = SHOOTER_TELL_S * 0.25;
    windups(tells, [shooter], player, out);
    expect(out[0]!.u).toBeCloseTo(0.75);
  });

  it("a sniper's charge line glints toward its aim point; locked, it says so", () => {
    const sniper = target(2, 'shooter', [10, 1.5, -20], 'sniper');
    const tells: Telegraph[] = [{ kind: 'sniper', pos: [...sniper.pos], to: [0, 1, 0], radius: 0.22, leftS: SNIPER_TELL_S / 2, source: 2, locked: true }];
    expect(windups(tells, [sniper], player, out)).toBe(1);
    expect(out[0]!.sniper).toBe(true);
    expect(out[0]!.locked).toBe(true);
    expect(out[0]!.u).toBeCloseTo(0.5);
  });

  it("a chaser's lunge ring, a dead shooter and tells with no source are not shots", () => {
    const chaser = target(3, 'chaser', [0, 0.5, -4]);
    const dead = target(4, 'shooter', [0, 1.5, -8], undefined, false);
    const tells: Telegraph[] = [
      { kind: 'lunge', pos: [...chaser.pos], radius: 0.6, leftS: 0.2, source: 3 },
      { kind: 'lunge', pos: [...dead.pos], radius: 0.6, leftS: 0.2, source: 4 },
      { kind: 'bomb', pos: [0, 0, 0], radius: 2, leftS: 0.5 },
      { kind: 'spawn', pos: [0, 0, 0], radius: 1, leftS: 0.5 },
    ];
    expect(windups(tells, [chaser, dead], player, out)).toBe(0);
    expect(out.length).toBe(0);
  });

  it('a glint grows from GLINT_MIN_PX to GLINT_FULL_PX on screen as the wind-up runs', () => {
    expect(glintMinPx(0)).toBe(GLINT_MIN_PX);
    expect(glintMinPx(1)).toBe(GLINT_FULL_PX);
    expect(glintRadius(1)).toBeGreaterThan(glintRadius(0.5));
    expect(glintRadius(0.5)).toBeGreaterThan(glintRadius(0));
    // Across the room it is still that big.
    const r = glintRadius(1);
    expect(r * minPxScale(r, 25, FOV, H, glintMinPx(1)) * pxPerMetre(25, FOV, H)).toBeGreaterThanOrEqual(GLINT_FULL_PX - 1e-6);
  });

  it('an off-screen wind-up is marked on the screen edge, pointing at it, growing as the shot nears', () => {
    const p: ScreenPoint = { onScreen: false, x: 0, y: 0, angle: Math.PI, dist: 10 }; // straight left
    const m0 = threatMark(p, 0, 1024, 576), m1 = threatMark(p, 1, 1024, 576);
    expect(m0.x).toBe(Math.round((1 - (1 - THREAT_INSET)) * 0.5 * 1024));
    expect(m0.y).toBe(288);
    expect(m1.scale).toBeGreaterThan(m0.scale);
    expect(m1.opacity).toBeGreaterThan(m0.opacity);
    const up = threatMark({ onScreen: false, x: 0, y: 0, angle: Math.PI / 2, dist: 5 }, 0.5, 1024, 576);
    expect(up.y).toBeLessThan(576 * THREAT_INSET);
    // Corners stay on screen.
    const c = threatMark({ onScreen: false, x: 0, y: 0, angle: -Math.PI / 4, dist: 5 }, 0.5, 1024, 576);
    expect(c.x).toBeLessThanOrEqual(1024); expect(c.y).toBeLessThanOrEqual(576);
  });
});

describe('hits that read', () => {
  it('a damage number is never under NUMBER_MIN_PX tall on screen (a crit under NUMBER_CRIT_MIN_PX); close, its world size', () => {
    for (const d of [8, 15, 25]) {
      const px = (s: number) => s * NUMBER_GLYPH_SHARE * pxPerMetre(d, FOV, H);
      expect(px(numberScale(0.55, d, FOV, H, NUMBER_MIN_PX))).toBeGreaterThanOrEqual(NUMBER_MIN_PX - 1e-6);
      expect(px(numberScale(0.95, d, FOV, H, NUMBER_CRIT_MIN_PX))).toBeGreaterThanOrEqual(NUMBER_CRIT_MIN_PX - 1e-6);
    }
    expect(numberScale(0.55, 1.5, FOV, H, NUMBER_MIN_PX)).toBe(0.55);
    expect(NUMBER_CRIT_MIN_PX).toBeGreaterThan(NUMBER_MIN_PX);
    expect(NUMBERS_SHOWN_MAX).toBeLessThanOrEqual(10);
  });

  it('a big hit (a quarter of its health, or the weak point) staggers and flashes longer', () => {
    expect(bigHit(BIG_HIT_FRAC * 100, 100, false)).toBe(true);
    expect(bigHit(5, 100, false)).toBe(false);
    expect(bigHit(1, 100, true)).toBe(true);
    expect(BIG_HIT_FLASH_S).toBeGreaterThan(HIT_FLASH_S);
  });
});

describe("the player's own effects never cover the view", () => {
  it('a self effect tints the screen edge faintly at most', () => {
    expect(selfTint(0.5)).toBeLessThanOrEqual(SELF_TINT_MAX);
    expect(selfTint(0.1)).toBe(0.1);
    expect(SELF_TINT_MAX).toBeLessThanOrEqual(0.15);
  });

  it("a giant own shot near the eye is capped to OWN_MAX_ANG of the view; far off it is its own size", () => {
    expect(ownShotRadius(1.2, 3)).toBeCloseTo(3 * OWN_MAX_ANG);
    expect(ownShotRadius(1.2, 20)).toBe(1.2);
    expect(ownShotRadius(0.05, 1)).toBe(0.05);
    // Never more than ~40 px of radius in a 576 px view.
    expect(ownShotRadius(5, 4) * pxPerMetre(4, FOV, H)).toBeLessThan(45);
  });
});

describe('sprites near-fade by their own depth', () => {
  it("nearFade gives a sprite's vertex shader its depth (it has no <project_vertex>), so damage numbers and glints draw", async () => {
    const { nearFade } = await import('../../../src/game/render/glare');
    for (const [mat, lib] of [[new THREE.SpriteMaterial(), THREE.ShaderLib.sprite], [new THREE.MeshBasicMaterial({ transparent: true }), THREE.ShaderLib.basic]] as const) {
      nearFade(mat);
      const sh = { vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader, uniforms: {} } as unknown as Parameters<THREE.Material['onBeforeCompile']>[0];
      mat.onBeforeCompile(sh, {} as THREE.WebGLRenderer);
      expect(sh.vertexShader).toMatch(/vNearDepth = -mvPosition\.z;/);
      expect(sh.fragmentShader).toMatch(/nearK/);
    }
  });
});
