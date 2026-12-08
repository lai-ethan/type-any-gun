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
import type { FeedItem, Telegraph } from '../sim/world';
import { CHARGE_AUTO_S, normalize, type Recipe } from '../recipe/schema';
import { statDiff, type Budget, type BudgetItem, type BudgetKind } from '../balance/ledger';
import { sustainedDps } from '../balance/budget';
import { lostFlights, payLine, roomLeft, shownLabels, withDps, type RoomLeft } from './gundiff';
import type { ReadSpan, ReadStatus } from '../interpret/readback';
import { powerfulIdeas } from '../interpret/startcap';
import { unitSaid, unitsOf } from '../interpret/trace';

// ---------------------------------------------------------------- kill feed

/** The name each kind goes by on the HUD (the robots' names in render/robots.ts). */
export const ENEMY_NAMES: Record<SpawnKind, string> = {
  chaser: 'Hound', shooter: 'Spotter', shield: 'Bulwark', swarm: 'Mite', boss: 'Warden',
  bomber: 'Mortar', sniper: 'Longshot', splitter: 'Splitter', splitling: 'Shard', charger: 'Ram', healer: 'Mender',
};

export type FeedTone = 'plain' | 'elite' | 'miniboss' | 'boss';

/** A boss's HUD name: "The Lamplighter" → "LAMPLIGHTER" (the Warden when the run names none). */
export function bossLabel(name?: string): string {
  return (name ?? 'The Warden').replace(/^The\s+/i, '').toUpperCase();
}

/** One kill feed line: "ELITE SPOTTER", "MINIBOSS RAM", "LAMPLIGHTER" (a boss by the run's own boss name). */
export function killLine(kind: SpawnKind, rank?: EnemyRank, bossName?: string): { text: string; tone: FeedTone } {
  const name = kind === 'boss' ? bossLabel(bossName) : ENEMY_NAMES[kind].toUpperCase();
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

/** A wind-up marker sits this far in from the screen's edge (a share of half the screen), outside the enemy arrows. */
export const THREAT_INSET = 0.05;
/**
 * Where a screen-edge wind-up marker goes for an off-screen point (screenPoint, any inset), in px for a w × h view:
 * on the edge's band THREAT_INSET in, turned to point at it, growing (0.8 → 1.3) and brightening as the shot nears.
 */
export function threatMark(p: ScreenPoint, u: number, w: number, h: number): { x: number; y: number; angle: number; scale: number; opacity: number } {
  const k = Math.max(0, Math.min(1, u));
  const c = Math.cos(p.angle), s = Math.sin(p.angle);
  // Out to the edge of the box [-1, 1]², then THREAT_INSET back in.
  const reach = (1 - THREAT_INSET) / Math.max(Math.abs(c), Math.abs(s), 1e-6);
  const x = Math.round((c * reach * 0.5 + 0.5) * w);
  const y = Math.round((0.5 - s * reach * 0.5) * h);
  return { x, y, angle: Math.round(-p.angle * 50) / 50, scale: Math.round((0.8 + 0.5 * k) * 20) / 20, opacity: Math.round((0.55 + 0.45 * k) * 20) / 20 };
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

/** The caps tag a health loss shows under the crosshair: what hit ("HIT · LASER"), or "HIT" when unknown. */
export function hurtTag(cause: string | undefined): string {
  const c = (cause ?? '').trim().toUpperCase();
  return c ? `HIT · ${c}` : 'HIT';
}

/** A floor tell counts the player as standing in it this far (m) past its edge (the body is not a point). */
export const FLOOR_TELL_MARGIN_M = 0.4;

/**
 * The caps label held near the crosshair while the player stands in a landing zone about to go off ("STOMP · MOVE"),
 * in the LAVA · MOVE style: `cause` names it (the boss pattern's hit name, sim/bosses.causeFor), BLAST when unknown.
 * Null when the player stands in none.
 */
export function floorTellTag(tells: readonly Pick<Telegraph, 'kind' | 'pos' | 'radius' | 'leftS'>[], px: number, pz: number, cause?: string): string | null {
  for (const t of tells) {
    if (t.kind !== 'bomb' || !(t.leftS > 0)) continue;
    const r = Math.max(0.6, t.radius || 1) + FLOOR_TELL_MARGIN_M;
    if ((t.pos[0] - px) ** 2 + (t.pos[2] - pz) ** 2 <= r * r) return `${(cause ?? '').trim().toUpperCase() || 'BLAST'} · MOVE`;
  }
  return null;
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
export function toastFor(f: FeedItem, bossName?: string): { text: string; tone: ToastTone } | null {
  switch (f.t) {
    case 'pickup':
      return f.kind === 'pip' ? { text: '+1 HEALTH', tone: 'pip' } : { text: 'OVERCHARGE', tone: 'overcharge' };
    case 'hazard':
      return { text: f.kind === 'lava' ? 'LAVA · MOVE' : 'SPIKES · MOVE', tone: 'hazard' };
    case 'phase':
      return { text: `${bossLabel(bossName)} · PHASE ${f.value ?? 2}`, tone: 'phase' };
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
/** About 90 px across at most (round-3 feel: a shotgun's idle ring drew ~250 px and fenced the target). */
export const RING_MAX_PX = 45;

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
  if (m.kind === 'loading') return `MODEL ${Math.round(m.f * 100)}%`;
  return m.kind === 'ready' ? 'MODEL READY' : 'MODEL OFF';
}

/** Names the buff row uses where the sim's differs ("infiniteAmmo" → "infinite ammo"). */
const BUFF_LABELS: Record<string, string> = {
  infiniteAmmo: 'infinite ammo', lowGrav: 'low gravity', gravityWorld: 'low gravity', freezeTime: 'time stop', invis: 'invisible',
  damage: 'damage up', rapid: 'rapid fire',
};
/**
 * A damage or rate boost this short shows no seconds: a gun's own on-hit boost refreshes every hit (a "damage 2s / 1s"
 * flicker said nothing). A pickup's boost (8 s and more) still counts down.
 */
export const BUFF_SECONDS_FROM = 3;
const BOOSTS = new Set(['damage', 'rapid']);

/** One muted row of running buffs: "magnet 13s · speed 4s · damage up", longest first, seconds rounded up (none when short). */
export function buffLine(buffs: readonly { name: string; s: number }[]): string {
  return [...buffs].sort((a, b) => b.s - a.s)
    .map((b) => `${BUFF_LABELS[b.name] ?? b.name}${!BOOSTS.has(b.name) || b.s > BUFF_SECONDS_FROM + 1e-6 ? ` ${Math.ceil(b.s - 1e-6)}s` : ''}`).join(' · ');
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

/**
 * The overlay aiming down sights shows: 'sniper' (a sniper's full scope: dark outside a clear circle),
 * 'ring' (a bolt-action rifle, or any gun with a typed scope: a light ring and reticle ticks that leave the
 * whole view readable), or 'none'.
 */
export function scopeOverlay(r: Pick<Recipe, 'look'>, family: string): 'sniper' | 'ring' | 'none' {
  if (family === 'sniper') return 'sniper';
  if (r.look.frame === 'bolt' || r.look.frame === 'sniper' || (r.look.attach ?? []).includes('scope')) return 'ring';
  return 'none';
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
    const key = (r: NoteRecipe) => JSON.stringify([r.emitter, r.projectile, r.rules, r.look]);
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
  if (edited && typeof reason === 'string' && reason.trim() !== '') {
    const why = reason.replace(/^no change:?\s*/i, '').trim();
    return why ? `NO CHANGE · ${why.toUpperCase()}` : 'NO CHANGE';
  }
  const said = next.noChange === true || next.changed === false || (typeof next.noChange === 'string' && next.noChange !== '');
  if (edited && (said || (prev && sameGun(prev, next)))) return 'NO CHANGE';
  if (next.emitter?.kind === 'charge') {
    const s = (next.emitter as { chargeS?: unknown }).chargeS;
    return typeof s === 'number' && s > CHARGE_AUTO_S + 1e-6 ? 'HOLD TO CHARGE · RELEASE' : 'HOLD TO CHARGE';
  }
  return '';
}

// ------------------------------------------------------------------ the budget panel

/** What the gun card's budget panel shows (hud.ts setBudget draws it). */
export interface BudgetPanel {
  total: number; spent: number;
  /** Budget this edit earned (gunbudget.ts tuning), in the panel's points; 0 for a new gun. */
  tuning: number;
  /** One bar segment per line item, in order; `w` is its share of the bar (0-1, summing to 1). */
  segments: { kind: BudgetKind; w: number; words: string; refund: boolean }[];
  /** "big magazine  +18" rows; a guessed word says what it was guessed as. */
  items: { words: string; cost: string; /** |cost| as a share of the whole budget, 0-1. */ share: number; kind: BudgetKind; became: string; base: boolean; guess?: boolean;
    /** What the words became in one to three caps words ("DUCK SHOT", "HOMING"), for the row's last column. */
    said: string }[];
  /** The typed sentence in pieces: spans with their status, and the text between them (status null). */
  sentence: {
    text: string; status: ReadStatus | null; became: string; /** What these words cost ("+78"), when a line item is theirs. */ cost?: string;
    /** Heard but built as nothing and free ("flavour only: ...", "not built: ..."): drawn quietly (dim, italic). */
    quiet?: boolean;
  }[];
  /** Content words nothing read ("not understood: sings opera"). */
  unknown: string[];
  /** Ideas the start gun's cap held back for a pick, one row each ("LATER · BOUNCES"), in typed order. */
  later: string[];
  /** The typed words the start gun's cap held back, as typed ("freezing", "bounce off walls"), for the HELD FOR LATER line. */
  heldWords?: string[];
  /**
   * Typed ideas built (or already there) with no priced row of their own, so nothing typed goes unsaid: a free
   * extra ("HELD SHIELD"), a count the gun already fires ("5 BARRELS · ALREADY ×8").
   */
  notes: { words: string; said: string }[];
  /** Before → after (edits only), from the guns as equipped: damage, rate, mag, reload, charge, effect power. */
  diff: { label: string; from: string; to: string; arrow: '▲' | '▼'; better: boolean }[];
  /** "DAMAGE 18 → 12 FOR HOMING", or a stat at its limit and the word that holds it (empty when nothing). */
  trade: string;
  /** How much more the words can take before they weaken the gun (gundiff.roomLeft), never a number. */
  room: RoomLeft;
}

/**
 * The first thing a row's words became, in one to three caps words ("CAT SHOT · LANDS · CHASES" → "CAT SHOT",
 * "BASE GUN · SHOTGUN" → "SHOTGUN", "RELOAD 1.2 S → 0.8 S" → "RELOAD 0.8 S").
 */
export function terseResult(became: string): string {
  const frags = became.replace(/ \(guess\)$/i, '').split(' · ').map((f) => f.trim()).filter(Boolean);
  const f = (frags[0] === 'BASE GUN' && frags.length > 1 ? frags[1]! : frags[0] ?? '').toUpperCase();
  const stat = /^(.*?)\s+\S+(?:\s+[A-Z%/]+)?\s+→\s+(.+)$/.exec(f);
  const out = stat ? `${stat[1]} ${stat[2]}` : f;
  return out.split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
}

/** A row's few words, keeping a capped count's "7 BARRELS · ×3 NOW · ×7 LATER" whole (the rest comes as a pick). */
function laterSaid(became: string, r?: Recipe | null, words = ''): string {
  const up = became.toUpperCase();
  const capped = /((?:\d+ [A-Z]+(?: [A-Z]+)? · )?(?:×\d+|SHOTS \d+ → \d+) NOW) · (×\d+(?: MAX)?|MORE) LATER/.exec(up);
  if (!capped) return didSaid(became, r, words);
  const head = /^\d+ [A-Z]+(?: [A-Z]+)? · /.test(capped[1]!) ? capped[1]! : capped[1]!.replace(/^SHOTS \d+ → (\d+) NOW$/, '×$1 NOW');
  // An effect the same words built (5 arrows: PIERCING) is said too: nothing in the gun goes unnamed.
  const must = r ? unitsOf(normalize(r)).map((u) => unitSaid(u).re) : [];
  const also = up.split(' · ').filter((f) => must.some((re) => re.test(f)) && !head.includes(f));
  return [`${head} · ${capped[2]} LATER`, ...also].join(' · ');
}

/** A plain base row of a gun that IS a thing ("guitar"), or a companion's caller, says the thing: "BASE · GUITAR". */
function baseSaid(said: string, base: boolean, r?: Recipe | null): string {
  if (!base || !r || !/^BASE · PLAIN GUN\b/.test(said)) return said;
  const thing = r.look.object ?? r.look.companion;
  if (thing) return said.replace('PLAIN GUN', thing.toUpperCase());
  // A plain gun that fires a thing says so ("BASE · FIRES BEE").
  return r.projectile.thing ? said.replace('PLAIN GUN', `FIRES ${r.projectile.thing.toUpperCase()}`) : said;
}

/** How long a status lasts, said after its name ("BURN 3 S"), for the effects whose time is what they are. */
const TIMED = new Set(['burn', 'freeze', 'poison', 'slowEnemies', 'stunDance', 'fear', 'charm', 'blind', 'glue', 'shrink', 'polymorph', 'zone', 'gasCloud', 'puddle', 'critter']);
/** Finishes a metal is drawn in: "GOLD · GOLD FINISH". */
const METALS = /^(?:GOLD|GOLDEN|SILVER|CHROME|BRONZE|COPPER|BRASS|STEEL|IRON|PLATINUM|NICKEL)$/;
const SAID_MAX = 38;

/**
 * What a row's words did, in a few caps fragments with their numbers ("FIRES TOASTER · BURN 3 S", "GOLD FINISH",
 * "GUN ×1.5 · BIGGER SHOTS", "REFILLS ITSELF · MAG 200"): the readback's fragments, each said as what it is,
 * the gun `r` giving the numbers. At most three fragments and about 34 letters.
 */
export function didSaid(became: string, r?: Recipe | null, words = ''): string {
  const n = r ? normalize(r) : null;
  const W = words.toUpperCase().replace(/\s+/g, ' ').trim();
  const raw = became.toUpperCase().replace(/ \(GUESS\)$/, '').split(' · ').map((f) => f.trim()).filter(Boolean);
  const out: string[] = [];
  const stats: string[] = [];
  const push = (f: string) => { if (f !== '' && !out.includes(f) && f !== 'STRAIGHT') out.push(f); };
  for (let i = 0; i < raw.length; i++) {
    let f = raw[i]!;
    if (f === 'BASE GUN' && raw.length > 1) {
      // "BASE GUN · HAMMER" is the base hammer ("BASE · HAMMER"); "BASE GUN · THE THING" the thing as typed
      // ("BASE · TOASTER"); "BASE GUN · TOASTER SHOT" says what it fires next.
      const next = raw[i + 1]!;
      if (next === 'THE THING') { push(`BASE · ${W.replace(/\s*\(BASE\)$/, '') || 'THE THING'}`); i++; continue; }
      if (!/ SHOT$|^(?:SINGLE SHOTS|STREAM|SPREAD|BEAM|THROWN|MELEE)$/.test(next) && !/→/.test(next)) { push(`BASE · ${next}`); i++; }
      continue;
    }
    // A plain gun with nothing of its own: said so.
    if (f === 'BASE GUN') { push('BASE · PLAIN GUN'); continue; }
    if (/^READ AS\b/.test(f) || f === 'THE GUN ITSELF') continue;
    if (/^SAYS WHAT IT FIRES$/.test(f)) continue;
    const stat = /^(.*?)\s+(\S+(?:\s?[A-Z%/]+)?)\s+→\s+(.+)$/.exec(f);
    if (stat && !/^SHOTS$/.test(stat[1]!)) { stats.push(`${stat[1]} ${stat[3]}`.replace(/(\d)S$/, '$1 S')); continue; }
    if (f === 'QUIET SHOT') { push('QUIET SHOT'); push('NO MUZZLE BANG'); continue; }
    const shot = /^(.+) SHOT$/.exec(f);
    if (shot) { push(shot[1] === 'SHOT' ? 'NEW SHOT' : `FIRES ${shot[1]}`); continue; }
    if (f === 'COLOUR' || f === `${W} LOOK` && /^[A-Z]+$/.test(W) && METALS.test(W)) { push(METALS.test(W) ? `${W} FINISH` : W ? `${W} PAINT` : 'COLOUR'); continue; }
    if (f === 'AMMO REFILL' && n && n.rules.some((x) => x.effect.kind === 'ammoRefill' && x.trigger === 'always')) { push('NEVER RELOADS'); continue; }
    if (f === 'DRAWN BIGGER' && n?.look.scale) { push(`GUN ×${Math.round(n.look.scale * 10) / 10}`); continue; }
    // An effect with a time: "BURN 3 S".
    if (n) {
      const rule = n.rules.find((x) => String(x.effect.kind).replace(/[A-Z]/g, (c) => ` ${c}`).toUpperCase() === f.replace(/ (?:ON|WHEN|EVERY|WHERE|AT|IN|WHILE|STANDING|WHEN) .*$/, ''));
      if (rule && TIMED.has(rule.effect.kind) && rule.effect.durationS && !/\d/.test(f)) { push(`${f} ${Math.round(rule.effect.durationS * 10) / 10} S`); continue; }
    }
    push(f);
  }
  // A short line; the first always stays, and so does every effect the gun has (a row names what it does).
  // What it does comes before its numbers.
  const must = n ? unitsOf(n).map((u) => unitSaid(u).re) : [];
  const needed = (f: string) => must.some((re) => re.test(f));
  const keep: string[] = [];
  for (const f of [...out, ...stats]) {
    if (keep.length > 0 && !needed(f) && (keep.length >= 3 || [...keep, f].join(' · ').length > SAID_MAX)) continue;
    keep.push(f);
  }
  return keep.join(' · ') || terseResult(became);
}

/** Words of a likeness note that say nothing of their own ("feel like a ... used by ..."). */
const NOTE_STOP = /^(?:feel|feels|like|a|an|the|used|by|on|only|but|when|it|to|i|want|of|some|that)$/i;

/**
 * The NOT BUILT line: every phrase that built nothing (not understood, flavour only, a condition the game cannot
 * know, a made-up word past the first), each said once in a few words, folded into one line ("RAINY TUESDAYS ·
 * MEDIEVAL SIEGE WEAPON · BLORP"), at most `max` letters with "+N MORE" for the rest.
 */
export function notBuiltLine(spans: readonly ReadSpan[], max = 64): string[] {
  const phrases: string[] = [];
  let last: { became: string; end: number } | undefined;
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const dropped = s.status === 'unknown' || (s.status === 'merged' && /^(?:FLAVOUR ONLY|NOT BUILT)\b/i.test(s.became));
    if (!dropped) { if (s.status !== 'filler') last = undefined; continue; }
    const words = s.text.trim().split(/\s+/).filter((w) => !NOTE_STOP.test(w)).join(' ');
    if (words === '') continue;
    // The next span of the same note is the same phrase ("rainy" + "Tuesdays").
    if (last && last.became === s.became && phrases.length > 0) {
      const prev = phrases[phrases.length - 1]!;
      if (prev.split(' ').length < 4) phrases[phrases.length - 1] = `${prev} ${words}`;
      last.end = s.end;
      continue;
    }
    phrases.push(words);
    last = { became: s.became, end: s.end };
  }
  const out: string[] = [];
  let len = 0;
  for (let i = 0; i < phrases.length; i++) {
    const p = phrases[i]!;
    if (out.length > 0 && len + p.length + 3 > max) { out.push(`+${phrases.length - i} MORE`); break; }
    out.push(p);
    len += p.length + 3;
  }
  return out;
}

/** A stat span whose ask the fitted gun does not show. */
const NO_CHANGE = 'AT ITS LIMIT';

const signed = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** statDiff's label for the stat a stat-edit span names ("fire rate 2/s → 4/s" → rate). */
function diffLabel(became: string): string | null {
  const head = became.replace(/\s*[\d.—−-].*$/, '').trim().toLowerCase();
  if (head === '') return null;
  if (/magazine|\bmag\b|clip|ammo/.test(head)) return 'mag';
  if (/rate|fire|speed of fire/.test(head)) return 'rate';
  if (/reload/.test(head)) return 'reload';
  if (/charge/.test(head)) return 'charge';
  if (/damage/.test(head)) return 'damage';
  if (/spread/.test(head)) return 'spread';
  if (/range/.test(head)) return 'range';
  return null;
}

/** The first number in a stat span ("damage 7.7 → 15" → 15, the number it said it went to). */
const saidTo = (became: string): string | null => /→\s*([\d.]+)/.exec(became)?.[1] ?? null;

/**
 * Words that were heard but built as nothing and cost nothing: "flavour only: ...", "not built: ..." (a
 * condition or drawback the gun cannot do) and "LATER · ..." (an idea the start gun's cap held back for a pick).
 * Words nothing understood are not quiet: they are "not understood".
 */
export function quietSaid(became: string): boolean {
  return /^(?:flavour only|not built|later\b)/i.test(became) && !/not understood/i.test(became);
}

/**
 * The panel for a typed gun or change: `result` is interpret()'s (readback, budget: the composed ledger at the
 * room's total), `text` what was typed, `before`/`after` the guns as equipped around an edit (calibrated: the
 * before → after numbers and every stat span's "became" are read from them, never from what the words intended;
 * a stat the fit clipped says "capped"). Null when there is nothing to show.
 */
export function budgetPanel(result: { readback?: readonly ReadSpan[]; budget?: Budget } | null | undefined, text: string,
  before: Recipe | null | undefined, after: Recipe | null | undefined, opts: { tuning?: number } = {}): BudgetPanel | null {
  if (!result || !result.budget || !result.readback) return null;
  const b = result.budget;
  const items = b.items.filter((it) => it.cost !== 0 || it.base);
  const pos = items.reduce((a, it) => a + Math.abs(it.cost), 0) || 1;
  const segments = items.map((it) => ({ kind: it.base ? 'damage' as BudgetKind : it.kind, w: Math.abs(it.cost) / pos, words: it.words, refund: it.cost < 0 }));
  const rawLines = before && after ? [...statDiff(before, after), ...lostFlights(normalize(before), normalize(after)).map((d) => ({ ...d, dir: 'down' as const }))] : [];
  // A lower shot damage with no lower damage a second is folded under a DAMAGE/S row (gundiff.withDps).
  const statLines = before && after ? withDps(normalize(before), normalize(after), rawLines)
    .map((d) => ({ ...d, dir: 'dir' in d ? d.dir : 'up' as const })) : [];
  // A stat span says what the gun as equipped got, not what the words asked.
  const truth = (s: ReadSpan): string => {
    if (!before || !after || (s.status !== 'applied' && s.status !== 'guess')) return s.became;
    const label = diffLabel(s.became);
    if (!label || !/→/.test(s.became)) return s.became;
    const line = rawLines.find((d) => d.label === label);
    const head = s.became.replace(/\s*[\d.].*$/, '').trim();
    if (line) {
      const asked = saidTo(s.became);
      const clipped = asked !== null && Math.abs(Number(asked) - Number(line.to.replace(/[^\d.]/g, ''))) > 0.1 * Math.max(1, Number(asked));
      // A clipped ask says what it got: the number and MAX (never "capped", which reads as a loss).
      return `${head} ${line.from} → ${line.to}`.toUpperCase() + (clipped ? ' · MAX' : '');
    }
    if (/already at its limit/i.test(s.became)) return s.became;
    // The stat was at its limit: say what the change gave instead (its damage a second), else that it is maxed.
    const a = sustainedDps(normalize(before)), b = sustainedDps(normalize(after));
    return b > a * 1.02 ? `${head.toUpperCase()} MAX · DAMAGE/S ${Math.round(a)} → ${Math.round(b)}` : `${head.toUpperCase()} · ${NO_CHANGE}`;
  };
  const spans = result.readback.map((s) => ({ ...s, became: truth(s) }));
  const diff = statLines.map((d) => ({ ...d, arrow: d.dir === 'up' ? '▲' as const : '▼' as const }));
  // A word whose ask the fitted gun does not show (a capped stat) gets nothing: its points stay with the base gun.
  const capped = new Set(spans.filter((x) => x.became.endsWith(NO_CHANGE)).map((x) => x.text));
  const freed = items.filter((it) => !it.base && capped.has(it.words)).reduce((a, it) => a + it.cost, 0);
  const costOf = (it: BudgetItem): number => (it.base ? it.cost + freed : capped.has(it.words) ? 0 : it.cost);
  // Each typed idea carries what it cost, right in the sentence ("bees +78"): the row of the same words.
  const sentence: BudgetPanel['sentence'] = [];
  const priced = new Set<BudgetItem>();
  let at = 0;
  for (const s of spans) {
    if (s.start > at) sentence.push({ text: text.slice(at, s.start), status: null, became: '' });
    const words = text.slice(s.start, s.end);
    const it = s.status === 'applied' || s.status === 'guess' || s.status === 'merged'
      ? items.find((x) => !priced.has(x) && x.words.toLowerCase() === words.toLowerCase()) : undefined;
    if (it) priced.add(it);
    sentence.push({ text: words, status: s.status, became: s.became, ...(it ? { cost: signed(costOf(it)) } : {}), ...(quietSaid(s.became) ? { quiet: true } : {}) });
    at = s.end;
  }
  if (at < text.length) sentence.push({ text: text.slice(at), status: null, became: '' });
  const rows = items.map((it) => {
    const sp = spans.find((x) => x.text === it.words && (x.status === 'guess' || x.status === 'applied'));
    const guess = sp?.status === 'guess' || it.guess === true;
    // The base row says what its own words built too ("BASE HAMMER · PUSH"), when they have a row of their own.
    // (A row that is the base's too says only this item's own part: "bouncy balls" BOUNCING, the base row LAUNCHER.)
    const shared = it.base && items.some((o) => !o.base && o.words.toLowerCase() === it.words.toLowerCase());
    const became0 = sp && !shared && (it.base ? /^BASE GUN · /.test(sp.became) : !/^BASE GUN\b/.test(sp.became)) ? sp.became : it.became;
    // An item's own row never says the base's part ("3 rockets": SHOTS 1 → 3, not BASE · ROCKET LAUNCHER as well).
    const became = it.base ? became0 : became0.split(' · ').filter((f, i, all) => f !== 'BASE GUN' && !(i > 0 && all[i - 1] === 'BASE GUN')).join(' · ') || became0;
    const c = costOf(it);
    return {
      words: it.base ? (/\(base\)$/.test(it.words) ? it.words : `${it.words} (base)`) : guess ? `${it.words} → ${became.replace(/ \(guess\)$/i, '')} (guess)` : capped.has(it.words) ? `${it.words} (capped)` : it.words,
      cost: signed(c), share: b.total > 0 ? Math.min(1, Math.abs(c) / b.total) : 0,
      kind: it.base ? 'damage' as BudgetKind : it.kind, became, base: it.base === true, ...(guess ? { guess: true } : {}),
      // A base row whose words also have their own count row says only what the base is ("7 barrels": BASE PISTOL).
      said: baseSaid(it.base && /LATER\b/.test(became) && items.some((o) => !o.base && /LATER\b/.test(o.became)) ? `BASE · ${(after?.look.frame ?? 'plain gun').toUpperCase()}` : laterSaid(became, after, it.base ? (/THE THING/.test(became) ? it.words : '') : it.words), it.base === true, after),
    };
  });
  return {
    total: b.total, spent: b.spent, tuning: Math.max(0, Math.round(opts.tuning ?? 0)), segments,
    items: rows,
    sentence,
    unknown: notBuiltLine(spans),
    later: [...new Set(spans.filter((s) => /^later\b/i.test(s.became)).map((s) => s.became.toUpperCase()))],
    heldWords: [...new Set(spans.filter((s) => /^later\b/i.test(s.became) || / · LATER · /.test(s.became)).map((s) => text.slice(s.start, s.end).trim().toUpperCase()).filter((w) => w !== ''))],
    notes: notOnRows(ideaNotes(spans, sentence, after ?? null), rows),
    diff,
    trade: [limitTrade(spans, items), before && after ? payLine(statLines, shownLabels(statLines)) : ''].filter((x) => x !== '').join(' · '),
    room: roomLeft(items),
  };
}

/**
 * Notes whose words already have a priced row ("twin" and "one in each hand" under the row "twin + one in each hand ·
 * TWIN GUN"): the row says the idea, so the note would only say it again.
 */
function notOnRows(notes: BudgetPanel['notes'], rows: readonly { words: string; base: boolean }[]): BudgetPanel['notes'] {
  const onRows = new Set(rows.filter((r) => !r.base).flatMap((r) => r.words.replace(/\s*\((?:guess|capped)\)$/, '').split(' + ').map((w) => w.trim().toLowerCase())));
  return notes.filter((n) => !onRows.has(n.words.trim().toLowerCase()));
}

/**
 * The panel's notes: each typed idea (startcap.powerfulIdeas, and a count the gun already fires) that has no
 * priced row and is not held back LATER, said in a few caps words.
 */
function ideaNotes(spans: readonly ReadSpan[], sentence: BudgetPanel['sentence'], after: Recipe | null): BudgetPanel['notes'] {
  const priced = new Set(sentence.filter((x) => x.cost !== undefined).map((x) => x.text.toLowerCase()));
  const out: BudgetPanel['notes'] = [];
  const add = (words: string, said: string) => { if (!out.some((n) => n.said === said)) out.push({ words, said }); };
  for (const s of spans) if (/ALREADY ×\d+/.test(s.became) && !priced.has(s.text.toLowerCase())) add(s.text, s.became.toUpperCase());
  // A negated word is said as what was not built ("NO EXPLODE · NOT BUILT", "NOT PISTOL · NOT BUILT").
  for (const s of spans) if (/^NOT? .+ · NOT BUILT$/.test(s.became)) add(s.text, s.became);
  if (!after) return out;
  for (const idea of powerfulIdeas(normalize(after), spans)) {
    if (idea.rows.some((r) => priced.has(r.text.toLowerCase()) || /^LATER\b/i.test(r.became))) continue;
    const row = idea.rows[0]!;
    const words = idea.rows.map((r) => r.text).join(' ');
    if (namedTwin(words, row.became, after)) continue;
    const did = laterSaid(row.became, after, words);
    add(words, did.startsWith(words.toUpperCase()) ? did : `${words.toUpperCase()} · ${did}`);
  }
  // Every other word that built something free ("silent", "no recoil", "giant"): said with what it did.
  for (const s of spans) {
    if ((s.status !== 'applied' && s.status !== 'guess') || priced.has(s.text.toLowerCase()) || quietSaid(s.became) || /^BASE GUN\b/.test(s.became)) continue;
    if (out.some((n) => n.words.toLowerCase().split(/\s+/).includes(s.text.toLowerCase()))) continue;
    // The same idea said by another row already shown ("fires" beside "5 shots", "cats" beside a held "5 cats").
    // A look word is its own idea, whatever is beside it ("teleporting wooden": the wood is still said).
    const look = /\b(?:LOOK|COLOUR|FINISH|PAINT|HARD TO SEE|BARRELS?|SHOT)\b/.test(s.became.toUpperCase());
    // A count the start cap keeps part of ("10 ROCKETS · ×3 NOW · ×10 LATER") is said here when nothing prices it.
    const capped = /×\d+ NOW · ×\d+(?: MAX)? LATER/.test(s.became.toUpperCase());
    if (capped) { add(s.text, laterSaid(s.became, after, s.text)); continue; }
    if (/\bLATER\b/i.test(s.became) || spans.some((o) => o !== s && (o.became === s.became || (/^LATER\b/i.test(o.became) && !look)) && (priced.has(o.text.toLowerCase()) || /^LATER\b/i.test(o.became))
      && (o.became === s.became || Math.abs(o.start - s.end) <= 1 || Math.abs(s.start - o.end) <= 1))) continue;
    if (namedTwin(s.text, s.became, after)) continue;
    add(s.text, freeSaid(s.text, s.became, after));
  }
  return out;
}

/** A second gun's word ("twin", "akimbo") the gun's name already says: said once, by the name, with no note of its own. */
function namedTwin(words: string, became: string, after: Recipe): boolean {
  const w = words.replace(/[^a-z0-9 ]/gi, '').trim();
  return (after.emitter.hands ?? 1) > 1 && /\bAKIMBO\b/i.test(became) && w !== '' && new RegExp(`\\b${w}\\b`, 'i').test(after.look.name ?? '');
}

/** A free word's note: its words and what it did, in a few caps ("SILENT · QUIET SHOT", "NO RECOIL · STEADY"). */
export function freeSaid(words: string, became: string, r?: Recipe | null): string {
  const up = became.toUpperCase().replace(/ \(GUESS\)$/, '');
  const did = /^RECOIL [\d.]+ → 0$/.test(up) || /^RECOIL .* → 0\b/.test(up) ? 'STEADY' : didSaid(up, r, words);
  const w = words.toUpperCase().replace(/\s+/g, ' ').trim();
  return did === '' || did === w ? w : (did.startsWith(`${w} `) && /\d/.test(w)) || did.startsWith(`${w} · `) ? did : `${w} · ${did}`;
}

/**
 * For a stat the words asked for that is already at its limit: what the player could drop to get power back
 * ("magazine already at its limit — drop 'infinite ammo' to free 22"): the costly earlier word that set it, else
 * nothing to trade for it. Empty when no span hit a limit.
 */
export function limitTrade(spans: readonly ReadSpan[], items: readonly BudgetItem[]): string {
  const groups: { k: string; heads: string[] }[] = [];
  for (const s of spans) {
    if (!/already at its limit/i.test(s.became)) continue;
    const head = s.became.replace(/\s*[\d.].*$/, '').trim() || s.text;
    const key = diffLabel(s.became);
    const stem = key === 'mag' ? /\b(?:mag|magazine|ammo)/i : key ? new RegExp(`\\b${key}`, 'i') : null;
    const by = items.filter((it) => !it.base && it.cost > 0 && it.words !== s.text && stem !== null && (stem.test(it.became) || stem.test(it.words)))
      .sort((x, y) => y.cost - x.cost)[0];
    const k = by ? `DROP '${by.words.toUpperCase()}' FOR MORE` : 'NO MORE ROOM';
    const g = groups.find((x) => x.k === k);
    if (g) { if (!g.heads.includes(head)) g.heads.push(head); } else groups.push({ k, heads: [head] });
  }
  return groups.slice(0, 2).map((g) => `${g.heads.join(' + ').toUpperCase()} MAXED · ${g.k}`).join(' · ');
}

/** Seconds the panel stays open after a build or an edit, before the fight's corner folds to the gun's one line. */
export const BUDGET_OPEN_S = 4;
/** The fight corner's feel line (feelline.ts) stays this long after it changes (a new gun, a card that changed how it plays). */
export const FEEL_OPEN_S = 9;

/** Key rows the brief in-fight panel keeps. */
export const BRIEF_ROWS = 3;
/**
 * Which build-panel rows the brief in-fight panel keeps: the first BRIEF_ROWS that are not the base gun. The base row
 * only repeats the typed words (said once above it) and the gun's name (the line under them): never in a fight.
 */
export function briefRows(items: readonly { base: boolean }[], n = BRIEF_ROWS): boolean[] {
  const out = items.map(() => false);
  let k = 0;
  items.forEach((it, i) => { if (!it.base && k < n) { out[i] = true; k++; } });
  return out;
}

/**
 * The gun corner's state: 'full' (the whole build panel and the typed sentence) only off the fight, paused, typing,
 * or held open on a screen (the workshop); 'brief' (the typed words once, clamped to two lines, the gun's name and its
 * key rows) for BUDGET_OPEN_S after a build or change while fighting; 'quiet' (the gun's one line) otherwise.
 */
export function cornerMode(s: { fresh: boolean; held: boolean; paused: boolean; typing: boolean }): 'full' | 'brief' | 'quiet' {
  if (s.held || s.paused || s.typing) return 'full';
  return s.fresh ? 'brief' : 'quiet';
}

/** The gun text box grows to wrap a long prompt up to this many lines at its largest type, then the type shrinks (BOX_TYPE). */
export const BOX_MAX_LINES = 4;
/** The longest prompt the box takes (characters); its counter shows from PROMPT_COUNT_FROM on. */
export const PROMPT_MAX = 300;
export const PROMPT_COUNT_FROM = 120;
/**
 * The box's type sizes, largest first (px font / px line): a longer prompt steps down until it fits BOX_MAX_LINES, and
 * at the smallest the box grows to BOX_LAST_LINES, enough for PROMPT_MAX characters, so nothing typed is ever hidden.
 */
export const BOX_TYPE: readonly { font: number; line: number }[] = [
  { font: 18, line: 24 }, { font: 16, line: 21 }, { font: 14, line: 19 }, { font: 12, line: 16 },
];
export const BOX_LAST_LINES = 7;
/** Which BOX_TYPE step to use, given how many lines the text wraps to at each step: the largest within BOX_MAX_LINES, else the last. */
export function boxStep(linesAt: readonly number[]): number {
  const i = linesAt.findIndex((n) => n <= BOX_MAX_LINES);
  return i < 0 ? Math.max(0, linesAt.length - 1) : i;
}
/** The box's character counter ("214/300"), '' while the prompt is short. */
export function promptCounter(n: number, max = PROMPT_MAX): string {
  return n >= PROMPT_COUNT_FROM ? `${n}/${max}` : '';
}
/**
 * The text box's height (px, border-box) for content `scrollPx` tall (its scrollHeight: text and padding): one line at
 * least, BOX_MAX_LINES at most, past which it scrolls. `padPx` is the vertical padding, `borderPx` the borders.
 */
export function boxHeight(scrollPx: number, linePx: number, padPx: number, borderPx = 0, maxLines = BOX_MAX_LINES): { px: number; scroll: boolean } {
  const line = linePx > 0 ? linePx : 24;
  const min = line + padPx + borderPx, max = line * maxLines + padPx + borderPx;
  const want = Number.isFinite(scrollPx) ? Math.ceil(scrollPx + borderPx) : min;
  return { px: Math.max(min, Math.min(max, want)), scroll: want > max + 1 };
}

/**
 * Example prompts for the "Describe your gun" box: three are shown at random under it (PROMPT_CHIPS_SHOWN),
 * and clicking one fills the box. Original, from silly to serious.
 */
export const PROMPT_EXAMPLES: readonly string[] = [
  'a shotgun that fires smaller shotguns',
  'freezing bouncy minigun',
  'a goose that honks and stuns',
  'banana boomerang that returns and explodes',
  'sniper with a slow reload and huge damage',
  'pistol with faster reload and a bigger magazine',
  'a fish made of bees',
  'confetti cannon that heals me',
  'lightning bow that chains between enemies',
  'a toaster that launches flaming bread',
  'crossbow whose bolts split into three',
  'rapid fire laser with a tiny magazine',
  'grenade launcher that hurts me too but hits harder',
  'a black hole gun that pulls enemies in',
  'homing poison darts',
  'flamethrower that leaves burning puddles',
  'a revolver with 6 shots and high damage',
  'a jar of angry wasps',
  'snowball launcher that slows enemies',
  'a rubber duck that bounces off walls',
  'railgun that pierces everything with a long charge',
  'smg with less recoil and tighter spread',
  'a cactus that shoots its spikes',
  'a disco ball that blinds enemies',
  'magic wand that turns enemies into sheep',
  'a fridge that freezes what it hits',
  'burst rifle with explosive rounds',
  'a pet drone that zaps enemies',
  'mines that explode when enemies step on them',
  'a guitar that plays sound waves that knock enemies back',
];
export const PROMPT_CHIPS_SHOWN = 3;

/** `n` distinct examples picked with `rand` (0-1; the caller's own randomness: the HUD uses Math.random). */
export function pickExamples(rand: () => number, n = PROMPT_CHIPS_SHOWN, from: readonly string[] = PROMPT_EXAMPLES): string[] {
  const pool = [...from];
  const out: string[] = [];
  while (out.length < n && pool.length > 0) {
    const i = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
    out.push(pool.splice(i, 1)[0]!);
  }
  return out;
}

/** Example changes for the room-cleared box (three shown, like the gun box's). */
export const CHANGE_EXAMPLES: readonly string[] = [
  'bigger magazine', 'make it explode', 'fire faster', 'bullets bounce off walls', 'freeze what it hits', 'shoot three at once',
  'faster reload', 'homing shots', 'set enemies on fire', 'more damage, slower fire', 'shots pierce through enemies', 'add a scope',
];

/** What the text box says under its line, by what it asks: a new gun, or a change to the one in hand. */
export interface BoxHelp { hint: string; examples: readonly string[] | null; kind: 'gun' | 'change' | 'other' }
export function boxHelp(label: string): BoxHelp {
  if (/^type any gun/i.test(label)) return { kind: 'gun', hint: 'ENTER BUILDS IT', examples: PROMPT_EXAMPLES };
  if (/change/i.test(label)) {
    return { kind: 'change', hint: 'ENTER BUILDS · EMPTY KEEPS GUN', examples: CHANGE_EXAMPLES };
  }
  return { kind: 'other', hint: 'ENTER BUILDS · ESC CANCELS', examples: null };
}

/**
 * The top-left room line in the game's words: "ACT I · 2/5 · 37 scrap" (run.roomLabel) reads
 * "ACT I · ROOM 2 OF 5 · 37 SCRAP", and any "step" is a room.
 */
export function roomLine(label: string): string {
  return plainWords(label).replace(/\b(\d+)\/(\d+)\b/, 'ROOM $1 OF $2').replace(/\bscrap\b/, 'SCRAP');
}

/** One word per thing in text the game shows: a map "step" is a room; health is never counted in "pips". */
export function plainWords(text: string): string {
  return text.replace(/\bstep (\d+)/g, 'room $1').replace(/\bpips?\b/g, 'health');
}

/**
 * What the run shows beyond the basics (health, ammo, enemies left, the gun). On a first run (no run finished yet)
 * all of it waits: the score, the combo chain and its callouts, the score popping out of kills. A room's twists are
 * never held back: what can hurt you is on its map card from the first run.
 */
export interface Extras { score: boolean; combo: boolean; scorePops: boolean; comboCallouts: boolean }
export function extrasShown(firstRun: boolean): Extras {
  const on = !firstRun;
  return { score: on, combo: on, scorePops: on, comboCallouts: on };
}

/** The first fight's controls card: shown this long (seconds of fighting), then it gets out of the way. */
export const CONTROLS_CARD_S = 14;
/** The fight's tutorial line (CLEAR THE ROOM) shows for the fight's first seconds only. */
export const FIGHT_HINT_S = 3;

/** The budget panel's own words: its title, its sum, and the one line that says why an edit took power from somewhere. */
export const POWER_TITLE = 'UPGRADE ROOM';
/** The panel's room word: "LOTS", "SOME", "LOW" (no budget numbers on screen). */
export function powerSum(room: RoomLeft): string {
  return `· ${room}`;
}

// ---------------------------------------------------------------- callouts and the spread ring (round-3 feel)


// ---------------------------------------------------------------- HUD scale and the top-centre stack

/** The viewport the HUD's pixel sizes were drawn for: at this size the scale is 1. */
export const HUD_BASE_W = 1280;
export const HUD_BASE_H = 720;
export const HUD_SCALE_MIN = 0.8;
export const HUD_SCALE_MAX = 1.6;

/**
 * The HUD's scale for a `w` × `h` viewport: the smaller of the width and height ratios to 1280 × 720, so a
 * 16:9 window of any size shows the same HUD in proportion (1600 × 900 → 1.25, 1920 × 1080 → 1.5), and a wide
 * or tall one is held to its short side. Clamped to [0.8, 1.6], to two decimals.
 */
export function hudScale(w: number, h: number): number {
  if (!(w > 0) || !(h > 0)) return 1;
  const k = Math.min(w / HUD_BASE_W, h / HUD_BASE_H);
  return Math.round(Math.max(HUD_SCALE_MIN, Math.min(HUD_SCALE_MAX, k)) * 100) / 100;
}

/** Base sizes (px at scale 1) the top-centre stack is laid out with (index.html draws them at these sizes × the scale). */
export const HUD_TL_W = 400;
export const HUD_TL_H = 96;
export const HUD_BOSS_W = 420;
export const HUD_BOSS_H = 56;
export const HUD_OBJ_H = 30;
const EDGE = 12;
const GAP = 10;

/** Where the top-centre stack goes, px from the top of the window: the boss bar, the objective chip, the modifier banner, the banner line. */
export interface HudLayout {
  k: number;
  /** The centre column starts below the top-left block (a narrow window) instead of beside it. */
  below: boolean;
  bossTop: number;
  objTop: number;
  modsTop: number;
  bannerTop: number;
}

/**
 * The top-centre stack for a `w` × `h` window: the boss bar (when `bossOn`), then the objective chip, then the
 * modifier banner and the banner line, each below the one before (never over it), all at the HUD's scale. The
 * column sits beside the top-left block when both fit side by side, else below it.
 */
export function hudLayout(w: number, h: number, bossOn: boolean): HudLayout {
  const k = hudScale(w, h);
  const tlRight = EDGE + HUD_TL_W * k;
  const below = w / 2 - (HUD_BOSS_W * k) / 2 < tlRight + 16;
  const top = below ? Math.round(EDGE + HUD_TL_H * k + 8) : Math.round(EDGE * k);
  const bossTop = top;
  const objTop = bossOn ? Math.round(bossTop + HUD_BOSS_H * k + GAP * k) : top;
  const objBottom = objTop + HUD_OBJ_H * k;
  const modsTop = Math.round(Math.max(below ? 0 : 0.13 * h, objBottom + GAP * k));
  return { k, below, bossTop, objTop, modsTop, bannerTop: Math.round(objBottom + GAP * k) };
}

// ---------------------------------------------------------------- the modifier banner queue

/** One card of the room's banner: the boss's intro, an arena modifier or an elite mutator. */
export interface BannerItem { label: string; blurb: string; boss?: boolean }

/** How long each banner card holds: the boss's intro longer, the rest shorter the more there are. */
export function bannerHoldS(item: BannerItem, count: number): number {
  if (item.boss) return 2.8;
  return Math.max(1.6, 2.5 - 0.3 * Math.max(0, count - 1));
}

/**
 * The room's banner cards, one on screen at a time: `set` queues a room's cards (replacing any left), `step`
 * moves through them, `current` is the one showing (null when done). `version` changes whenever `current` does.
 */
export class BannerQueue {
  private queue: BannerItem[] = [];
  private left = 0;
  private count = 0;
  current: BannerItem | null = null;
  version = 0;

  set(items: readonly BannerItem[]): void {
    this.queue = items.slice(1);
    this.count = items.length;
    this.show(items[0] ?? null);
  }

  step(dt: number): void {
    if (!this.current) return;
    this.left -= dt;
    if (this.left <= 0) this.show(this.queue.shift() ?? null);
  }

  clear(): void {
    this.queue = [];
    this.show(null);
  }

  /** Cards still to come after the one showing. */
  get waiting(): number { return this.queue.length; }

  private show(item: BannerItem | null): void {
    if (item === this.current && item === null) return;
    this.current = item;
    this.left = item ? bannerHoldS(item, this.count) : 0;
    this.version++;
  }
}

/** The small line that keeps a room's modifiers on screen after their banners: "OVERCLOCKED · PLATED" (the boss's intro left out). */
export function roomModsLine(items: readonly BannerItem[]): string {
  return items.filter((i) => !i.boss).map((i) => i.label).join(' · ');
}

/** A callout on screen: its text (with a ×n count), its priority and when it was put up (seconds). */
export interface ShownCallout { text: string; base: string; count: number; prio: number; at: number }
/** A callout holds the centre this long before a lower one may take it. */
export const CALLOUT_HOLD_S = 1.3;
/** Boss defeated > boss phase > boss intro > room events > combos and multi-kills (tier 1–3 order them among themselves). */
export function calloutPriority(text: string, tier: number | 'head'): number {
  if (/BOSS\s+DEFEATED/i.test(text)) return 40;
  if (/PHASE/i.test(text)) return 30;
  if (/\bBOSS\b|WARDEN|APPEARS|INCOMING/i.test(text)) return 20;
  return tier === 'head' ? 2 : Math.max(1, Math.min(3, tier));
}
/**
 * What a new callout does to the one on screen: the same words bump its count ("LAVA! ×4") and do not
 * replay; a lower one while a higher one holds is dropped; anything else replaces it.
 */
export function calloutAction(cur: ShownCallout | null, text: string, prio: number, now: number): { show: ShownCallout | null; replay: boolean } {
  const live = cur !== null && now - cur.at < CALLOUT_HOLD_S;
  if (cur !== null && live && cur.base === text) {
    const count = cur.count + 1;
    return { show: { ...cur, count, text: `${text} ×${count}` }, replay: false };
  }
  if (cur !== null && live && prio < cur.prio) return { show: cur, replay: false };
  return { show: { text, base: text, count: 1, prio, at: now }, replay: true };
}

// ------------------------------------------------------------------ the gun's name kept whole

/** Words that say what a gun does with its payload rather than what it is ("Fridge LAUNCHER"). */
const ROLE_WORD = /^(?:launcher|blaster|gun|shooter|thrower)$/i;

/**
 * The typed thing's noun the gun's name must keep all run ("fridge" for the Fridge Launcher, "rubber chicken" for the
 * Rubber Chicken), from the start gun: what its shot is, else the object it is drawn as, else its name less its role
 * word ("Bowling Ball Launcher" → "bowling ball"). Undefined for a plain gun (a pistol keeps no thing's noun).
 */
export function gunNoun(r: { look: { name: string; object?: string }; projectile: { thing?: string } }): string | undefined {
  const thing = r.projectile.thing ?? r.look.object;
  if (thing) return thing.toLowerCase();
  const ws = (r.look.name ?? '').split(/\s+/).filter(Boolean);
  if (ws.length >= 2 && ROLE_WORD.test(ws[ws.length - 1]!)) return ws.slice(0, -1).join(' ').toLowerCase();
  return undefined;
}

/** True when `name` says `noun` (any of its words' stems: "Bee" says "bees", "Chicken" says "rubber chicken"). */
function says(name: string, noun: string): boolean {
  const words = noun.toLowerCase().split(/\s+/).filter((w) => w.length > 2).map((w) => w.replace(/(?:es|s)$/, ''));
  const last = words[words.length - 1];
  return last !== undefined && new RegExp(`\\b${last.replace(/[^a-z0-9]/g, '')}`, 'i').test(name);
}
const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * The gun's name as shown, never losing the typed thing: a role word left mid-name by a frame card goes ("Fridge
 * Launcher Shotgun" → "Fridge Shotgun", "Launcher Grenade Launcher" → "Grenade Launcher"), and the start gun's
 * noun leads it again when a card dropped it ("Fridge Grenade Launcher"). `thing` is what the gun fires now: a
 * creature that grew ("Tarantula Launcher") keeps its new name.
 */
export function shownGunName(name: string, noun: string | undefined, thing?: string): string {
  const ws = name.split(/\s+/).filter(Boolean);
  const out = ws.length < 3 ? name : ws.filter((w, i) => i === ws.length - 1 || !ROLE_WORD.test(w)).join(' ');
  if (noun && !says(out, noun) && !(thing && says(out, thing))) return `${titleCase(noun)} ${out}`;
  return out;
}

/** The fight corner's line ("Fridge Launcher · SINGLE") with its name shown whole (shownGunName). */
export function describedWithNoun(desc: string, noun: string | undefined, thing?: string): string {
  if (/^BUILDING\b/.test(desc)) return desc;
  const at = desc.indexOf(' · ');
  const name = at < 0 ? desc : desc.slice(0, at);
  return `${shownGunName(name, noun, thing)}${at < 0 ? '' : desc.slice(at)}`;
}
