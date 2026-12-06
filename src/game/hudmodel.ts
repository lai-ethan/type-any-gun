// The arena HUD's pure half: what the kill feed says, how far the crosshair
// opens, where off-screen enemy arrows and damage-direction markers point, which
// combo counts are milestones and what a pickup toast reads. No DOM, no
// three.js, no clock: hud.ts draws what this works out, main.ts feeds it.
//
// Screen conventions: the camera looks down -z at yaw 0 (yaw turns left, pitch
// up), as render/scene.ts places it. Screen x is right, screen y is up, both in
// normalised device coordinates (-1..1).

import type { SpawnKind } from '../sim/enemies';
import type { EnemyRank, Vec3 } from '../sim/types';
import type { FeedItem } from '../sim/world';
import { CHARGE_AUTO_S } from '../recipe/schema';

// ---------------------------------------------------------------- kill feed

/** The name each kind goes by on the HUD (the robots' names in render/robots.ts). */
export const ENEMY_NAMES: Record<SpawnKind, string> = {
  chaser: 'Hound', shooter: 'Spotter', shield: 'Bulwark', swarm: 'Mite', boss: 'Warden',
  bomber: 'Mortar', sniper: 'Longshot', splitter: 'Splitter', splitling: 'Shard', charger: 'Ram', healer: 'Mender',
};

export type FeedTone = 'plain' | 'elite' | 'miniboss' | 'boss';

/** One kill feed line: "ELITE SPOTTER", "MINIBOSS RAM", "WARDEN". */
export function killLine(kind: SpawnKind, rank?: EnemyRank): { text: string; tone: FeedTone } {
  const name = ENEMY_NAMES[kind].toUpperCase();
  if (kind === 'boss') return { text: name, tone: 'boss' };
  if (rank === 'miniboss') return { text: `MINIBOSS ${name}`, tone: 'miniboss' };
  if (rank === 'elite') return { text: `ELITE ${name}`, tone: 'elite' };
  return { text: name, tone: 'plain' };
}

/** Lines the kill feed shows at most, and how long each stays. */
export const FEED_MAX = 5;
export const FEED_LIFE_S = 4;

export interface FeedLine { text: string; tone: FeedTone; ageS: number; count: number }

/**
 * The last few kills, newest first. A kill of the same line as the newest within
 * a second stacks onto it ("MITE ×4") instead of flooding the feed with a swarm.
 * `version` changes whenever what is shown changes, so the DOM is redrawn only then.
 */
export class KillFeed {
  readonly lines: FeedLine[] = [];
  version = 0;

  push(text: string, tone: FeedTone): void {
    const top = this.lines[0];
    if (top && top.text === text && top.ageS < 1) {
      top.count++;
      top.ageS = 0;
    } else {
      this.lines.unshift({ text, tone, ageS: 0, count: 1 });
      if (this.lines.length > FEED_MAX) this.lines.length = FEED_MAX;
    }
    this.version++;
  }

  /** Ages every line by `dt`; lines past FEED_LIFE_S leave. */
  step(dt: number): void {
    let n = this.lines.length;
    for (const l of this.lines) l.ageS += dt;
    while (n > 0 && this.lines[n - 1]!.ageS >= FEED_LIFE_S) n--;
    if (n !== this.lines.length) { this.lines.length = n; this.version++; }
  }

  clear(): void {
    if (this.lines.length === 0) return;
    this.lines.length = 0;
    this.version++;
  }
}

/** The text a line shows: its name, and "×n" once kills stacked. */
export function feedText(l: FeedLine): string {
  return l.count > 1 ? `${l.text} ×${l.count}` : l.text;
}

// ---------------------------------------------------------------- crosshair

/** Crosshair gap in px: at rest, the most it opens, and what each part adds. */
export const CROSS_MIN_PX = 4;
export const CROSS_MAX_PX = 44;
/** Fire heat falls by this much per second. */
export const HEAT_DECAY = 3.2;

/** Heat after one shot: more for hard kickers and wide spreads, less per shot for fast guns. */
export function fireHeat(heat: number, kick: number, rate: number): number {
  const per = 0.12 + 0.5 * kick / Math.max(1, Math.sqrt(rate));
  return Math.min(1, heat + per);
}

export function coolHeat(heat: number, dt: number): number {
  return Math.max(0, heat - HEAT_DECAY * dt);
}

/**
 * The crosshair's gap from the centre to each tick, px: the gun's own spread,
 * recent fire (heat 0..1), running speed (0..1, more past walking speed) and
 * being in the air. Never below CROSS_MIN_PX or above CROSS_MAX_PX.
 */
export function crosshairGap(spreadDeg: number, heat: number, speed01: number, airborne: boolean): number {
  const g = CROSS_MIN_PX + spreadDeg * 0.45 + heat * 16 + Math.max(0, speed01) * 7 + (airborne ? 6 : 0);
  return Math.max(CROSS_MIN_PX, Math.min(CROSS_MAX_PX, g));
}

// ---------------------------------------------------------------- screen positions

export interface ScreenPoint {
  /** In front of the camera and inside the view. */
  onScreen: boolean;
  /** NDC, -1..1 (clamped to the edge inset when off screen). */
  x: number;
  y: number;
  /** Direction from the centre, radians: 0 = right, π/2 = up. */
  angle: number;
  /** Distance from the eye, metres. */
  dist: number;
}

/** The point `p` relative to the eye in the camera's own axes: right, up, forward. */
export function viewSpace(out: Vec3, eye: Vec3, yaw: number, pitch: number, p: Vec3): Vec3 {
  const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2];
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const right = dx * cy - dz * sy;
  const fwdH = -dx * sy - dz * cy;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  out[0] = right;
  out[1] = dy * cp - fwdH * sp;
  out[2] = fwdH * cp + dy * sp;
  return out;
}

const tmp: Vec3 = [0, 0, 0];

/**
 * Where `p` lands on screen for a camera at `eye` (vertical field of view `fovDeg`,
 * width / height `aspect`). Off screen (or behind), the point is pushed out to an
 * ellipse `inset` NDC inside the edge, along the direction it lies in, for an arrow.
 */
export function screenPoint(out: ScreenPoint, eye: Vec3, yaw: number, pitch: number, p: Vec3, fovDeg: number, aspect: number, inset = 0.12): ScreenPoint {
  const v = viewSpace(tmp, eye, yaw, pitch, p);
  const t = Math.tan((fovDeg * Math.PI) / 360);
  out.dist = Math.hypot(v[0], v[1], v[2]);
  if (v[2] > 1e-3) {
    const x = v[0] / (v[2] * t * aspect);
    const y = v[1] / (v[2] * t);
    if (Math.abs(x) <= 1 && Math.abs(y) <= 1) {
      out.onScreen = true;
      out.x = x; out.y = y;
      out.angle = Math.atan2(y, x);
      return out;
    }
  }
  out.onScreen = false;
  // Straight behind with no sideways part: point down.
  const ax = v[0] / aspect, ay = v[1];
  const angle = Math.abs(ax) < 1e-6 && Math.abs(ay) < 1e-6 ? -Math.PI / 2 : Math.atan2(ay, ax);
  out.angle = angle;
  out.x = Math.cos(angle) * (1 - inset);
  out.y = Math.sin(angle) * (1 - inset);
  return out;
}

/** Off-screen arrows show when this few enemies (or fewer) are left alive. */
export const ARROW_ENEMIES = 4;

/**
 * Where an incoming hit came from, relative to where the player faces, in the
 * horizontal plane: 0 ahead, π/2 to the right, ±π behind.
 */
export function hurtAngle(px: number, pz: number, yaw: number, sx: number, sz: number): number {
  const dx = sx - px, dz = sz - pz;
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
  const fwd = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  return Math.atan2(right, fwd);
}

// ---------------------------------------------------------------- combo, toasts

/** Combo counts that get a fanfare. */
export const COMBO_MILESTONES: readonly number[] = [5, 10, 15, 20, 30, 50];

/** The milestone crossed going from combo `prev` to `now` (0 if none). */
export function comboMilestone(prev: number, now: number): number {
  let hit = 0;
  for (const m of COMBO_MILESTONES) if (prev < m && now >= m) hit = m;
  return hit;
}

export type ToastTone = 'pip' | 'overcharge' | 'hazard' | 'phase' | 'info';

/** The toast a room notice shows, or null for notices that are only heard (blasts, splits, heals). */
export function toastFor(f: FeedItem): { text: string; tone: ToastTone } | null {
  switch (f.t) {
    case 'pickup':
      return f.kind === 'pip' ? { text: '+1 HEALTH', tone: 'pip' } : { text: 'OVERCHARGE', tone: 'overcharge' };
    case 'hazard':
      return { text: f.kind === 'lava' ? 'LAVA!' : 'SPIKES!', tone: 'hazard' };
    case 'phase':
      return { text: `WARDEN · PHASE ${f.value ?? 2}`, tone: 'phase' };
    default:
      return null;
  }
}

/** 0..1 of the way through a reload (`left` seconds of `total` to go); -1 when not reloading. */
export function reloadProgress(left: number, total: number): number {
  if (left <= 0) return -1;
  return total > 0 ? Math.max(0, Math.min(1, 1 - left / total)) : 0;
}

// ---------------------------------------------------------------- crosshair shapes

/**
 * The crosshair's shape for a gun: `lines` (dot and four ticks) for single shots,
 * bursts and beams; `circle` (a ring the size of the cone) for spread guns;
 * `bracket` (two brackets that close as it charges) for charge guns; `lob` (a
 * small ring, plus a marker where the throw lands) for thrown guns.
 */
export type CrossShape = 'lines' | 'circle' | 'bracket' | 'lob';

export function crosshairShape(kind: string): CrossShape {
  switch (kind) {
    case 'spread': return 'circle';
    case 'charge': return 'bracket';
    case 'thrown': return 'lob';
    default: return 'lines';
  }
}

/**
 * Radius in px of a spread gun's cone on screen: the cone's half-angle against
 * the vertical field of view `fovDeg` on a view `heightPx` tall, plus the
 * movement/fire `gap` (px) beyond the resting gap, kept on screen.
 */
/** The spread ring's largest radius: this share of the screen height, and never more than RING_MAX_PX. */
export const RING_MAX_FRAC = 0.16;
export const RING_MAX_PX = 120;

export function coneRadiusPx(spreadDeg: number, fovDeg: number, heightPx: number, gap = CROSS_MIN_PX): number {
  const half = (Math.max(0, spreadDeg) * Math.PI) / 360;
  const t = Math.tan((fovDeg * Math.PI) / 360);
  const r = t > 0 ? (Math.tan(half) / t) * (heightPx / 2) : 0;
  // Capped: a wide cone's ring would fence half the screen; past the cap it only says "wide".
  return Math.max(8, Math.min(RING_MAX_FRAC * heightPx, RING_MAX_PX, r + Math.max(0, gap - CROSS_MIN_PX)));
}

/**
 * Where a thrown shot lands on flat floor, as NDC y below the crosshair's own
 * screen y (always ≤ 0; NaN when it does not come down within `lifeS` or 80 m).
 * The shot leaves `muzzle` m along the aim from an eye `eyeH` m above the floor at
 * `speed` m/s plus `up` m/s straight up, falling at `g` m/s²; `pitch` is the aim
 * (up positive) and `fovDeg` the vertical field of view.
 */
export function lobLandingNdcY(speed: number, up: number, g: number, pitch: number, eyeH: number, fovDeg: number, lifeS: number, muzzle = 0.5): number {
  if (!(g > 0) || !(speed >= 0)) return NaN;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const h = eyeH + sp * muzzle;
  const vy = speed * sp + up;
  const vx = speed * cp;
  // h + vy t − g t² / 2 = 0, the later root.
  const t = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, h))) / g;
  if (!(t > 0) || t > lifeS) return NaN;
  const dist = cp * muzzle + vx * t;
  if (!(dist > 0.3) || dist > 80) return NaN;
  // The landing point in view space (eye at origin, looking along pitch).
  const fwd = dist * cp - eyeH * sp;
  const upv = -eyeH * cp - dist * sp;
  if (!(fwd > 0.05)) return NaN;
  return Math.min(0, upv / (fwd * Math.tan((fovDeg * Math.PI) / 360)));
}

// ---------------------------------------------------------------- model status, buff timers

export type ModelState = { kind: 'loading'; f: number } | { kind: 'ready' } | { kind: 'failed' };

/**
 * The top-left model line: loading progress (or ready / matcher only) only until the first gun is
 * in hand; after that nothing, so it is never stuck on screen all session.
 */
export function modelStatusLine(m: ModelState, gunIn: boolean): string {
  if (gunIn) return '';
  if (m.kind === 'loading') return `model: loading ${Math.round(m.f * 100)}%`;
  return m.kind === 'ready' ? 'model ready' : 'matcher only';
}

/** Names the buff row uses where the sim's differs ("infiniteAmmo" → "infinite ammo"). */
const BUFF_LABELS: Record<string, string> = {
  infiniteAmmo: 'infinite ammo', lowGrav: 'low gravity', gravityWorld: 'low gravity', freezeTime: 'time stop', invis: 'invisible',
};

/** One muted row of running buffs: "magnet 13s · speed 4s", longest first, seconds rounded up. */
export function buffLine(buffs: readonly { name: string; s: number }[]): string {
  return [...buffs].sort((a, b) => b.s - a.s).map((b) => `${BUFF_LABELS[b.name] ?? b.name} ${Math.ceil(b.s - 1e-6)}s`).join(' · ');
}

// ---------------------------------------------------------------- aiming down sights

/** How fast the view eases toward its zoom, per second (about 0.25 s to settle). */
export const ADS_EASE = 14;

/** The view's zoom after one frame: toward the gun's `zoom` (Emitter.zoom, 1-4) while ADS is held, else toward 1. */
export function adsZoomStep(cur: number, ads: boolean, zoom: number | undefined, dt: number): number {
  const target = ads && zoom !== undefined && zoom > 1 ? zoom : 1;
  const next = cur + (target - cur) * (1 - Math.exp(-ADS_EASE * dt));
  return Math.abs(next - target) < 1e-3 ? target : next;
}

/** The camera's field of view for a base, a speed kick (degrees) and a zoom. */
export function zoomedFov(base: number, kick: number, zoom: number): number {
  return (base + kick) / Math.max(1, zoom);
}

// ------------------------------------------------------------------ the gun's note

/** What the gun card's note line reads of a recipe (defensively: any field may be missing or of another shape). */
type NoteRecipe = { emitter?: { kind?: unknown }; projectile?: unknown; rules?: unknown; look?: { name?: unknown }; noChange?: unknown; changed?: unknown };

function sameGun(a: NoteRecipe, b: NoteRecipe): boolean {
  try {
    const key = (r: NoteRecipe) => JSON.stringify([r.emitter, r.projectile, r.rules, r.look?.name]);
    return key(a) === key(b);
  } catch {
    return false;
  }
}

/**
 * The note under the gun's description: after an edit that changed nothing, the reader's
 * reason (`reason`, InterpretResult.noChange: "no change: already homing") or plain
 * "no change" (the recipe says so itself, `noChange: true` or `changed: false`, or it equals
 * the gun before); else how a charge gun fires: "hold to charge" (a short charge fires by
 * itself when full, sim CHARGE_AUTO_S), "hold to charge · release to fire" for a long typed
 * one; else none.
 */
export function gunNote(prevIn: unknown, nextIn: unknown, edited: boolean, reason?: string): string {
  if (!nextIn || typeof nextIn !== 'object') return '';
  const next = nextIn as NoteRecipe;
  const prev = prevIn && typeof prevIn === 'object' ? prevIn as NoteRecipe : null;
  if (edited && typeof reason === 'string' && reason.trim() !== '') return /^no change/i.test(reason) ? reason : `no change: ${reason}`;
  const said = next.noChange === true || next.changed === false || (typeof next.noChange === 'string' && next.noChange !== '');
  if (edited && (said || (prev && sameGun(prev, next)))) return 'no change';
  if (next.emitter?.kind === 'charge') {
    const s = (next.emitter as { chargeS?: unknown }).chargeS;
    return typeof s === 'number' && s > CHARGE_AUTO_S + 1e-6 ? 'hold to charge · release to fire' : 'hold to charge';
  }
  return '';
}
