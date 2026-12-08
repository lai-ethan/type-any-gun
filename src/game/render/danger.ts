// Enemy fire made readable at range (presentation only; the sim's timings are read, never changed):
//   - pxPerMetre / minPxScale: how big something is on screen, and how much to grow it so a hostile orb (or a
//     shooter's glint) is never drawn under a few pixels however far away it is;
//   - windups: the shooters and snipers winding up a shot this step, read from the sim's own telegraphs
//     (world.telegraphs: a shooter's 'lunge' ring the last SHOOTER_TELL_S before its orb, a sniper's 'sniper' line),
//     each with its muzzle point (where the orb will leave: the body's edge toward the aim) and how far along it is;
//   - WindupGlints: a growing four-point glint at each of those muzzles, drawn over the room, never under
//     GLINT_MIN_PX, so a shot about to come reads from across the room.
// The HUD's screen-edge markers for wind-ups off screen read the same windups() (main.ts, hud.ts threats).

import * as THREE from 'three';
import { AIM_HEIGHT, SHOOTER_TELL_S, SNIPER_TELL_S, kindOf } from '../../sim/enemies';
import type { Target, Vec3 } from '../../sim/types';
import type { Telegraph } from '../../sim/world';

/** Screen pixels per metre at `dist` m for a vertical field of view `fovDeg` and a view `viewH` px tall. */
export function pxPerMetre(dist: number, fovDeg: number, viewH: number): number {
  const t = Math.tan((Math.max(1, Math.min(170, fovDeg)) * Math.PI) / 360);
  return Math.max(1, viewH) / (2 * t * Math.max(0.05, dist));
}

/** How much to grow something `radiusM` m round, `dist` m away, so its radius is at least `minPx` on screen (≥ 1). */
export function minPxScale(radiusM: number, dist: number, fovDeg: number, viewH: number, minPx: number): number {
  const px = Math.max(1e-6, radiusM) * pxPerMetre(dist, fovDeg, viewH);
  return px >= minPx ? 1 : minPx / px;
}

/** A hostile orb's danger-coloured shell is never drawn under this radius on screen (px). */
export const ORB_MIN_PX = 5;
/** Its trail: this many seconds of its flight behind it, between ORB_TRAIL_MIN_M and ORB_TRAIL_MAX_M long (before growth). */
export const ORB_TRAIL_S = 0.07;
export const ORB_TRAIL_MIN_M = 0.5;
export const ORB_TRAIL_MAX_M = 2.4;
/** The trail behind an orb flying at `speed` m/s (m, before the far growth). */
export function orbTrailLength(speed: number): number {
  return Math.max(ORB_TRAIL_MIN_M, Math.min(ORB_TRAIL_MAX_M, Math.max(0, speed) * ORB_TRAIL_S));
}

/** A shot being wound up at the player: its muzzle point, 0..1 how far along, a sniper's (locked: its aim is fixed). */
export interface Windup { source: number; pos: Vec3; u: number; sniper: boolean; locked: boolean }

/**
 * The shooters' and snipers' wind-ups in `tells` (the sim's telegraphs this step), into `out` (reused; returns its
 * length). A shooter's muzzle is its body's edge toward the player's chest (where enemies.ts fireAt lets the orb go),
 * a sniper's the edge toward its aim point. Chasers' lunge rings and every other tell are left out.
 */
export function windups(tells: readonly Telegraph[], targets: readonly Target[], player: Vec3, out: Windup[]): number {
  let n = 0;
  for (const t of tells) {
    if (t.source === undefined || (t.kind !== 'lunge' && t.kind !== 'sniper')) continue;
    const tg = findTarget(targets, t.source);
    if (!tg || !tg.alive) continue;
    const real = kindOf(tg);
    let ax: number, ay: number, az: number, u: number;
    if (t.kind === 'sniper' && real === 'sniper') {
      if (!t.to) continue;
      ax = t.to[0]; ay = t.to[1]; az = t.to[2];
      u = 1 - t.leftS / SNIPER_TELL_S;
    } else if (t.kind === 'lunge' && real === 'shooter') {
      ax = player[0]; ay = player[1] + AIM_HEIGHT; az = player[2];
      u = 1 - t.leftS / SHOOTER_TELL_S;
    } else continue;
    const dx = ax - tg.pos[0], dy = ay - tg.pos[1], dz = az - tg.pos[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    const w = out[n] ?? (out[n] = { source: 0, pos: [0, 0, 0], u: 0, sniper: false, locked: false });
    w.source = tg.id;
    w.pos[0] = tg.pos[0] + (dx / l) * tg.radius;
    w.pos[1] = tg.pos[1] + (dy / l) * tg.radius;
    w.pos[2] = tg.pos[2] + (dz / l) * tg.radius;
    w.u = Math.max(0, Math.min(1, u));
    w.sniper = real === 'sniper';
    w.locked = t.locked === true;
    n++;
  }
  out.length = n;
  return n;
}

function findTarget(targets: readonly Target[], id: number): Target | undefined {
  for (const t of targets) if (t.id === id) return t;
  return undefined;
}

/** A wind-up glint's radius on screen (px): from GLINT_MIN_PX as it starts to GLINT_FULL_PX as the shot leaves. */
export const GLINT_MIN_PX = 6;
export const GLINT_FULL_PX = 16;
/** Its radius in the world (m) before the on-screen floor: grows with the wind-up. */
export function glintRadius(u: number): number {
  const k = Math.max(0, Math.min(1, u));
  return 0.18 + 0.42 * k * k;
}
/** The on-screen floor (px) of a glint `u` of the way through its wind-up. */
export function glintMinPx(u: number): number {
  const k = Math.max(0, Math.min(1, u));
  return GLINT_MIN_PX + (GLINT_FULL_PX - GLINT_MIN_PX) * k;
}

/** The danger colour of every enemy shot and its tells (marks.ts WARN_COLOR), and the glint's hot white core. */
const GLINT_COLOR = 0xff2a6a;
const GLINTS = 16;
/** Drawn with the orbs, over the room's effects (scene.ts ORB_RENDER_ORDER). */
const GLINT_ORDER = 24;

function starTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,255,255,0.95)');
  r.addColorStop(0.4, 'rgba(255,255,255,0.35)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  // Four thin spikes.
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.moveTo(32, 0); g.lineTo(35, 32); g.lineTo(32, 64); g.lineTo(29, 32); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(0, 32); g.lineTo(32, 29); g.lineTo(64, 32); g.lineTo(32, 35); g.closePath(); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** The glints at wind-up muzzles: a danger-coloured halo round a white star, growing and turning as the shot nears. */
export class WindupGlints {
  private readonly halos: THREE.Sprite[] = [];
  private readonly stars: THREE.Sprite[] = [];
  private readonly list: Windup[] = [];
  private time = 0;

  constructor(scene: THREE.Scene) {
    const tex = starTexture();
    for (let i = 0; i < GLINTS; i++) {
      // The danger-coloured halo (normal blending: it reads on a bright sky too) and the white star over it, drawn
      // over everything: a far robot is drawn grown (robots.ts ENEMY_MIN_PX), and its body must not swallow the glint.
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: GLINT_COLOR, transparent: true, depthTest: false, depthWrite: false, fog: false }));
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffffff, transparent: true, depthTest: false, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
      halo.renderOrder = GLINT_ORDER;
      star.renderOrder = GLINT_ORDER + 1;
      for (const s of [halo, star]) { s.visible = false; s.frustumCulled = false; s.userData.glareFill = 0.25; scene.add(s); }
      this.halos.push(halo);
      this.stars.push(star);
    }
  }

  sync(tells: readonly Telegraph[], targets: readonly Target[], player: Vec3, eye: THREE.Vector3, fovDeg: number, viewH: number, dt: number): void {
    this.time += dt;
    const n = Math.min(GLINTS, windups(tells, targets, player, this.list));
    for (let i = 0; i < GLINTS; i++) {
      const halo = this.halos[i]!, star = this.stars[i]!;
      const w = i < n ? this.list[i]! : null;
      halo.visible = star.visible = w !== null;
      if (!w) continue;
      // Nudged toward the eye so the body never cuts it in half.
      const dx = eye.x - w.pos[0], dy = eye.y - w.pos[1], dz = eye.z - w.pos[2];
      const d = Math.hypot(dx, dy, dz) || 1;
      const pull = Math.min(0.35, d * 0.5) / d;
      halo.position.set(w.pos[0] + dx * pull, w.pos[1] + dy * pull, w.pos[2] + dz * pull);
      star.position.copy(halo.position);
      const r0 = glintRadius(w.u);
      const r = r0 * minPxScale(r0, d, fovDeg, viewH, glintMinPx(w.u));
      // A locked sniper blinks; the rest flicker a little faster as the shot nears.
      const flick = w.locked ? (Math.sin(this.time * 40) > 0 ? 1 : 0.55) : 0.85 + 0.15 * Math.sin(this.time * (18 + 22 * w.u) + w.source);
      halo.scale.setScalar(r * 2.6);
      star.scale.setScalar(r * 1.8 * flick);
      (halo.material as THREE.SpriteMaterial).opacity = 0.55 + 0.4 * w.u;
      (star.material as THREE.SpriteMaterial).opacity = 0.7 + 0.3 * w.u;
      (star.material as THREE.SpriteMaterial).rotation = this.time * 2.5 + w.source;
    }
  }
}
