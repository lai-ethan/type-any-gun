// The HUD, plain DOM (styles in index.html), laid out like a fast arena shooter:
//   top left      room, enemies left and the wave, model status
//   top centre    a banner (room cleared, death), the boss bar with its phase pips
//   top right     score, combo multiplier with its draining timer, the kill feed
//   centre        a crosshair shaped by the gun (dot and ticks; a ring the size of a
//                 spread gun's cone; brackets that close as a charge gun charges; a
//                 small ring and a landing mark for thrown guns) that opens with
//                 spread, fire and movement; a hit marker that grows with damage and
//                 snaps into a red X on a kill (gold on a crit); multi-kill and combo
//                 callouts; damage-direction wedges; arrows to the last few enemies;
//                 pickup toasts; the room's modifier banner; the pause notice, the
//                 text box, the card
//   bottom left   health pips (with shield and overcharge chips) above the gun: in a fight
//                 one line (name · stat line); the typed prompts and the budget panel only
//                 for a few seconds after a build or change, and while paused or typing
//   bottom centre the dash bar (its key on it)
//   bottom right  ammo, big, with the reload bar
// The screen edge reddens at low health. Score pops at the enemy are fx.ts's (in 3D).
//
// `Hud` is what the run and the range write (each only while its mode is active);
// `ArenaHud` (hud.arena) is what main.ts writes every frame from the active mode.
// Every write happens only when the shown value changes (rounded to what can be seen).

import { desperationPulse } from './render/flightfx';
import { changeRows } from './gundiff';
import {
  BUDGET_OPEN_S, FEEL_OPEN_S, BOX_TYPE, BOX_LAST_LINES, BOX_MAX_LINES, PROMPT_MAX, boxStep, promptCounter, describedWithNoun, BannerQueue, CALLOUT_HOLD_S, FEED_LIFE_S, KillFeed, calloutAction, calloutPriority, feedText, hudLayout, pickExamples, roomModsLine, boxHelp, extrasShown, plainWords, powerSum, roomLine, POWER_TITLE, boxHeight, briefRows, cornerMode, threatMark,
  type BudgetPanel, type ShownCallout, type CrossShape, type FeedTone, type ScreenPoint, type ToastTone,
} from './hudmodel';

/** An arrow's x kept off the dash bar (bottom centre, DASH_CLEAR_PX either side, DASH_BAND_PX up from the bottom). */
export const DASH_CLEAR_PX = 120;
export const DASH_BAND_PX = 110;
export function arrowClearOfDash(x: number, y: number, w: number, h: number): number {
  if (y < h - DASH_BAND_PX || Math.abs(x - w / 2) >= DASH_CLEAR_PX) return x;
  return Math.round(w / 2 + (x < w / 2 ? -1 : 1) * DASH_CLEAR_PX);
}

export interface Hud {
  /** Opens the text box with `label` and resolves with what was typed, trimmed ('' for an empty Enter; null when cancelled with Escape). */
  askForGun(label: string): Promise<string | null>;
  /** Closes an open text box as if cancelled (its promise resolves with null). No-op when closed. */
  cancelAsk(): void;
  /** True while the text box is open. */
  readonly asking: boolean;
  setPrompts(lines: string[]): void;
  setPips(n: number): void;
  setRoom(text: string): void;
  /** Enemies left in the room (null hides the counter). */
  setEnemies(n: number | null): void;
  /** A short line across the top (room cleared, death); null hides it. */
  setBanner(text: string | null): void;
  setAmmo(a: number, mag: number): void;
  setDescription(s: string): void;
  /**
   * The gun card's budget panel (hudmodel.budgetPanel): the typed sentence underlined by what each span
   * became, the segmented budget bar, its line items and, for an edit, the before → after numbers. Open for
   * BUDGET_OPEN_S after it is set and whenever the game is paused or the text box is open; otherwise hidden
   * (the fight shows the gun's one line). `mode`: 'fresh' (default) opens it for BUDGET_OPEN_S; 'hold' keeps it open until the
   * next call (the workshop); 'quiet' redraws it without opening it (a new room's budget). Null hides it.
   */
  setBudget(p: BudgetPanel | null, mode?: 'fresh' | 'hold' | 'quiet'): void;
  setModelStatus(s: string): void;
  /** One muted row of running buffs with seconds left ("magnet 13s · speed 4s", hudmodel.buffLine); empty hides it. */
  setBuffs(line: string): void;
  /** Shows or hides the pause notice (null hides it). */
  setPaused(message: string | null): void;
  /** Shows `el` in a centred card; replaces any card shown before. */
  showCard(el: HTMLElement): void;
  /** Hides the card (no-op when none is shown). */
  hideCard(): void;
}

/** What main.ts hands the arena HUD each frame (one object, reused). */
export interface HudFrame {
  /** The run's own widgets (score, combo, wave, boss) show; false in the range. */
  run: boolean;
  /** A first run (hudmodel.extrasShown): the score and the combo chain stay hidden until the basics are met. */
  simple?: boolean;
  score: number;
  /** Kills chained, the multiplier they give and 0..1 of the chain's timer left. */
  combo: number;
  comboMult: number;
  combo01: number;
  /** Wave entries arrived so far and in all (0 of 0 hides it). */
  wave: number;
  waves: number;
  /** A boss is alive: its hp 0..1 and phase 1–3. */
  boss: boolean;
  /** The boss's name on its bar (upper-cased there). */
  bossName: string;
  bossHp01: number;
  bossPhase: number;
  ammo: number;
  mag: number;
  /** A melee gun spends no ammo: the magazine count is hidden. */
  melee?: boolean;
  /** 0..1 through a reload; -1 when not reloading. */
  reload01: number;
  /** Charge gun held, 0..1. */
  charge01: number;
  /** Dash ready 0..1 (1 = ready). */
  dash01: number;
  /** Horizontal speed, m/s. */
  speed: number;
  /** Crosshair gap, px. */
  gap: number;
  /** Crosshair shape for the gun in hand. */
  shape: CrossShape;
  /** Spread ring radius, px (circle). */
  ringPx: number;
  /** Lob landing mark, px below the centre (lob; NaN hides it). */
  landPx: number;
  pips: number;
  /** Most pips the player can have (bars drawn: at least 5, more with max-pip perks); 0 = just `pips`. */
  maxPips?: number;
  shieldS: number;
  /** The grace after a hit (sim invulnS): the health bar flashes, no further hit can land. */
  grace?: boolean;
  boostS: number;
  /** Desperation gun: 0..1 of health missing (0 for any other gun); the screen edge pulses red with it. */
  desp01: number;
  /** Standing in a floor tell that is about to go off (hudmodel.floorTellTag: "STOMP · MOVE"); empty for none. */
  floorTell?: string;
}

export function emptyFrame(): HudFrame {
  return {
    run: false, score: 0, combo: 0, comboMult: 1, combo01: 0, wave: 0, waves: 0, boss: false, bossName: 'The Warden', bossHp01: 0, bossPhase: 1,
    ammo: 0, mag: 0, reload01: -1, charge01: 0, dash01: 1, speed: 0, gap: 4, shape: 'lines', ringPx: 0, landPx: Number.NaN,
    pips: 5, shieldS: 0, boostS: 0, desp01: 0,
  };
}

/** How long the crosshair's hit marker shows: a plain hit, a weak-point hit, a kill X, a headshot kill X (seconds). */
export const HIT_MARK_S = 0.22;
export const HIT_MARK_CRIT_S = 0.3;
export const KILL_MARK_S = 0.4;
export const KILL_MARK_HEAD_S = 0.5;

export interface ArenaHud {
  /** Draws what changed in `f`; ages the kill feed by `dt`. */
  frame(f: HudFrame, dt: number): void;
  /** A kill feed line. */
  kill(text: string, tone: FeedTone): void;
  /** A short notice that rises and fades (pickups, hazards, boss phases). */
  toast(text: string, tone: ToastTone): void;
  /**
   * A hit landed: the marker flashes, sized by `scale` (feel.hitMarkerScale); thick gold
   * bars when `crit` (a weak-point hit), magenta when the target is `marked` (both can show).
   */
  hit(scale: number, crit: boolean, marked?: boolean): void;
  /** A kill: the marker snaps into a red X (gold-hot for a `head`shot) and the crosshair flashes. */
  killMark(head?: boolean): void;
  /** A big callout above the crosshair (multi-kills, combo milestones); `tier` 1–3 sets its heat; 'head' is the headshot look. */
  callout(text: string, tier: number | 'head'): void;
  /** True while a boss banner (defeated, phase, intro) holds the centre: hints and lesser notices wait. */
  centreBusy(): boolean;
  /** A hit came from `angle` (radians, 0 ahead, π/2 right; hudmodel.hurtAngle; null: from nowhere to point at), and was `tag` ("HIT · LASER"). */
  hurt(angle: number | null, tag?: string): void;
  /** Arrows for the first `n` of `points` (off-screen ones only); screen size in px. `pad`: the challenge pad's point, its own cyan arrow. */
  arrows(points: readonly ScreenPoint[], n: number, w: number, h: number, boss?: boolean, pad?: ScreenPoint | null): void;
  /**
   * Screen-edge markers for shots being wound up at the player off screen (danger.ts windups): the first `n` of
   * `points` (only the off-screen ones show), `u[i]` 0..1 how far along each wind-up is (it grows and brightens).
   */
  threats(points: readonly ScreenPoint[], u: readonly number[], n: number, w: number, h: number): void;
  /**
   * The room's banner cards (the boss's intro, its modifiers, elite mutators) one at a time, each for a moment
   * (hudmodel.BannerQueue), under the boss bar; the modifiers then stay as a small line in the top-left block.
   * Nothing for none.
   */
  modifiers(items: readonly { label: string; blurb: string; boss?: boolean }[]): void;
  /** Clears the feed, toasts, arrows and wedges (a new room, switching modes). */
  reset(): void;
}

export interface GameHud extends Hud {
  readonly arena: ArenaHud;
  /** The run's curses ("Dull Rounds (2 rooms)", run.curseText) under the top-left block; empty hides it. */
  setCurses(s: string): void;
  /** The note under the gun's description (hudmodel.gunNote): "no change: already homing", "hold to charge"; empty hides it. */
  setGunNote(s: string): void;
  /**
   * How the gun plays (feelline.ts: "HEAVY · SLOW · 5 SHOTS · LOBBED · HITS HARD"), large under its name: shown while
   * the build panel is open and for FEEL_OPEN_S after the line changes (a new gun, a card that changed it); '' hides it.
   */
  setFeel(line: string): void;
  /**
   * The start gun's typed thing (hudmodel.gunNoun) and what the gun fires now: the corner's gun name always says the
   * thing ("Fridge Grenade Launcher", never a bare "Grenade Launcher" after a frame card).
   */
  setGunNoun(noun: string | undefined, thing?: string): void;
  /** The first fight's controls card (key, what it does), left of centre; null hides it. */
  setControls(rows: readonly (readonly [string, string])[] | null): void;
  /** The boss died: a big BOSS DEFEATED banner that punches in and fades (Fx.onBossDown; presentation only). */
  bossDefeated(): void;
  /** The budget panel last set (null when none): the perk draft shows it as the gun's readback. */
  readonly lastBudget: BudgetPanel | null;
  /** The build panel as the player sees it: 'open' (the full readback), 'folded' (the one-line bar), 'none'. */
  readonly budgetShown: 'open' | 'folded' | 'none';
}

const MAX_PIPS = 5;
const ARROWS = 4;
/** Screen-edge markers for wind-ups off screen. */
const THREATS = 4;
const WEDGES = 4;

/** The spread ring dims this long after the last shot. */
const RING_IDLE_S = 0.8;
/** A boss phase toast and the BOSS DEFEATED banner hold the centre this long (centreBusy). */
const PHASE_HOLD_S = 1.6;
const DEFEATED_HOLD_S = 3;
/** Callouts at or above this priority are boss banners (hudmodel.calloutPriority). */
const BANNER_PRIO = 20;

function div(parent: HTMLElement, cls: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = cls;
  parent.appendChild(el);
  return el;
}

/** Sets textContent only when it differs. */
function text(el: HTMLElement, s: string): void {
  if (el.textContent !== s) el.textContent = s;
}

/** The top-left line in a boss fight: its phase and what is left of it (not the adds still to come). */
export function bossStateLine(phase: number, hp01: number): string {
  const p = Math.max(1, Math.min(3, Math.round(phase) || 1));
  const hp = Math.max(0, Math.min(100, Math.ceil(hp01 * 100)));
  return hp <= 0 ? 'BOSS DOWN' : `BOSS · PHASE ${p}/3 · ${hp}%`;
}

/**
 * The budget panel's contents (hudmodel.budgetPanel), for the HUD's corner and the perk draft's readback:
 * the POWER bar, the typed sentence with each idea's cost after its words, the line items with a bar for
 * their share of the budget, what was not understood, and an edit's before → after.
 */
/**
 * The budget panel's nodes. `changesFirst` (the perk screen's YOUR GUN box): what the change did leads, right
 * under the title, before the word rows.
 */
export function budgetNodes(p: BudgetPanel, maxRows = 6, changesFirst = false): HTMLElement[] {
  const el = (tag: string, cls: string, txt?: string): HTMLElement => {
    const e = document.createElement(tag);
    e.className = cls;
    if (txt !== undefined) e.textContent = txt;
    return e;
  };
  const head = el('div', 'hud-budget-head');
  head.append(el('span', 'hud-budget-title', POWER_TITLE), el('span', 'hud-budget-sum', powerSum(p.room)));
  const bar = el('div', 'hud-budget-bar');
  for (const sg of p.segments) {
    const seg = el('div', `hud-seg k-${sg.kind}${sg.refund ? ' refund' : ''}`);
    seg.style.flexGrow = String(Math.max(0.02, sg.w));
    seg.title = sg.words;
    bar.appendChild(seg);
  }
  head.appendChild(bar);
  const said = el('div', 'hud-budget-said');
  for (const part of p.sentence) {
    if (part.status === null) { said.appendChild(document.createTextNode(part.text)); continue; }
    const sp = el('span', `rb rb-${part.status}${part.quiet ? ' rb-quiet' : ''}`, part.text);
    if (part.became) sp.title = part.became;
    said.appendChild(sp);
  }
  const list = el('div', 'hud-budget-items');
  // In a fight the panel is brief (hud-corner.brief): only the key rows (briefRows) show, the typed words once above.
  const brief = briefRows(p.items);
  for (const [i, it] of p.items.slice(0, maxRows).entries()) {
    const row = el('div', `hud-budget-row k-${it.kind}${it.guess ? ' guess' : ''}${it.base ? ' base' : ''}${brief[i] ? '' : ' brief-out'}`);
    row.title = it.became;
    // Its share of the whole budget, as a bar in its colour.
    const share = el('span', 's');
    const fill = el('i', '');
    fill.style.width = `${Math.round(it.share * 100)}%`;
    share.appendChild(fill);
    row.append(el('span', 'w', it.words), share, el('span', 'c', it.said));
    list.appendChild(row);
  }
  // Rows past the panel's room fold onto one line, each still said by its words ("+ RAINBOW · FIRES RAINBOW"): never dropped.
  if (p.items.length > maxRows) list.appendChild(el('div', 'hud-budget-row more', foldedRows(p.items.slice(maxRows))));
  const change: HTMLElement[] = [];
  if (p.diff.length > 0) {
    const diff = el('div', 'hud-budget-diff');
    // What the change did, in stats, biggest first (gundiff.changeRows).
    for (const d of changeRows(p.diff)) diff.appendChild(el('span', `d ${d.better ? 'good' : 'bad'}`, d.text));
    change.push(diff);
  }
  if (p.trade) change.push(el('div', 'hud-budget-trade', p.trade));
  const parts: HTMLElement[] = changesFirst ? [head, ...change, said] : [head, said];
  if (p.unknown.length > 0) parts.push(el('div', 'hud-budget-unknown', `NOT BUILT · ${p.unknown.join(' · ').toUpperCase()}`));
  // Held back by the start gun's cap: a row each, offered again at the picks.
  // The typed words held back, said plainly first: "HELD FOR LATER · FREEZING · ICE".
  // The LATER rows say the same words again ("LATER · FREEZE" under "HELD FOR LATER · FREEZING"): said once, by that line.
  const held = p.heldWords && p.heldWords.length > 0;
  if (held) parts.push(el('div', 'hud-budget-later', heldLine(p.heldWords!)));
  else for (const l of p.later) parts.push(el('div', 'hud-budget-later', l));
  // Built free, or a count the gun already fires: said, so nothing typed goes missing.
  for (const n of p.notes) parts.push(el('div', 'hud-budget-note', n.said));
  parts.push(list);
  if (!changesFirst) parts.push(...change);
  return parts;
}

/** The start gun's held-back typed words in one line ("HELD FOR LATER · FREEZING · ICE"). */
export function heldLine(words: readonly string[]): string {
  return ['HELD FOR LATER', ...words].join(' · ');
}

/** The build panel's rows past its room, on one line: "+ RAINBOW · FIRES RAINBOW ; DRAGON · BURN 3 S". */
export function foldedRows(items: readonly { words: string; said: string }[]): string {
  return `+ ${items.map((i) => `${i.words.replace(/ \(base\)$/, '').toUpperCase()} · ${i.said.split(' · ').slice(0, 2).join(' · ')}`).join(' ; ')}`;
}

/** How often the open build panel counts down its time on screen (ms). */
const BUDGET_STEP_MS = 100;

export function createHud(root: HTMLElement): GameHud {
  root.classList.add('hud');
  const vignette = div(root, 'hud-vignette');
  const dashBurst = div(root, 'hud-dashburst');

  // Top left.
  const topLeft = div(root, 'hud-tl');
  const room = div(topLeft, 'hud-room');
  const enemies = div(topLeft, 'hud-enemies');
  let enemiesText = '';
  const wave = div(topLeft, 'hud-wave');
  const model = div(topLeft, 'hud-model');
  const buffs = div(topLeft, 'hud-buffs');
  const roomMods = div(topLeft, 'hud-roommods');
  const curses = div(topLeft, 'hud-curses');
  curses.hidden = true;
  buffs.hidden = true;
  roomMods.hidden = true;

  // The HUD's scale and the top-centre stack (hudmodel.hudLayout), as CSS variables index.html sizes by.
  let bossOnNow = false;
  let layoutKey = '';
  function relayout(): void {
    const L = hudLayout(window.innerWidth, window.innerHeight, bossOnNow);
    const key = `${L.k}|${L.bossTop}|${L.objTop}|${L.modsTop}|${L.bannerTop}|${L.below}`;
    if (key === layoutKey) return;
    layoutKey = key;
    root.style.setProperty('--k', String(L.k));
    root.style.setProperty('--boss-top', `${L.bossTop}px`);
    root.style.setProperty('--obj-top', `${L.objTop}px`);
    root.style.setProperty('--mods-top', `${L.modsTop}px`);
    root.style.setProperty('--banner-top', `${L.bannerTop}px`);
    root.classList.toggle('hud-narrow', L.below);
  }
  relayout();
  window.addEventListener('resize', relayout);

  // Top centre.
  const banner = div(root, 'hud-banner');
  banner.hidden = true;
  const boss = div(root, 'hud-boss');
  boss.hidden = true;
  const defeated = div(root, 'hud-defeated');
  defeated.hidden = true;
  div(defeated, 'hud-defeated-title').textContent = 'BOSS DEFEATED';
  const defeatedName = div(defeated, 'hud-defeated-name');
  let defeatedAnim: Animation | null = null;
  const bossName = div(boss, 'hud-boss-name');
  bossName.textContent = 'WARDEN';
  const bossBar = div(boss, 'hud-boss-bar');
  const bossFill = div(bossBar, 'hud-boss-fill');
  const bossPips = div(boss, 'hud-boss-pips');
  const phasePips = [1, 2, 3].map(() => div(bossPips, 'hud-boss-pip'));

  // Top right.
  const topRight = div(root, 'hud-tr');
  const score = div(topRight, 'hud-score');
  const combo = div(topRight, 'hud-combo');
  combo.hidden = true;
  const comboText = div(combo, 'hud-combo-text');
  const comboBar = div(combo, 'hud-combo-bar');
  const comboFill = div(comboBar, 'hud-combo-fill');
  const feedEl = div(topRight, 'hud-feed');

  // Centre.
  const cross = div(root, 'hud-crosshair lines');
  for (const c of ['t', 'b', 'l', 'r']) div(cross, `hud-cross-tick hud-cross-${c}`);
  div(cross, 'hud-cross-dot');
  const ring = div(cross, 'hud-cross-ring');
  div(cross, 'hud-cross-brk hud-cross-brk-l');
  div(cross, 'hud-cross-brk hud-cross-brk-r');
  const chargeBar = div(cross, 'hud-cross-charge');
  const chargeFill = div(chargeBar, 'hud-cross-charge-fill');
  const land = div(cross, 'hud-cross-land');
  // Hit marker: four diagonal bars round the centre.
  // Desperation edge: a red inset glow, pulsing (CSS) faster and brighter as health goes.
  const despEl = div(root, 'hud-desp');
  despEl.hidden = true;
  // A kill's own mark, apart from any hit's X: a diamond that opens out round the crosshair (red; gold for a weak-point kill).
  const killRingEl = div(root, 'hud-killring');
  killRingEl.hidden = true;
  const hitEl = div(root, 'hud-hit');
  for (let i = 0; i < 4; i++) div(hitEl, `hud-hit-bar hud-hit-${i}`);
  hitEl.style.opacity = '0';
  const hitState = { t: 0, dur: 0.12, scale: 1, kill: false, crit: false, marked: false, head: false, cls: '' };
  const calloutEl = div(root, 'hud-callout');
  calloutEl.hidden = true;
  let calloutAnim: Animation | null = null;
  // One centre callout at a time (hudmodel.calloutAction): by priority, repeats counted, not replayed.
  let calloutShown: ShownCallout | null = null;
  let hudClock = 0;
  // Seconds since the magazine last went down: the spread ring fades while the gun is not firing.
  let sinceShot = 99;
  let lastAmmo = -1;
  // Until when a boss banner holds the centre (hudClock seconds).
  let busyUntil = -1;
  const wedgeRing = div(root, 'hud-wedges');
  const wedges = Array.from({ length: WEDGES }, () => div(wedgeRing, 'hud-wedge'));
  let nextWedge = 0;
  // What hurt the player ("HIT · LASER"), under the crosshair for a moment after each health lost.
  const hurtTagEl = div(root, 'hud-hurttag');
  hurtTagEl.hidden = true;
  let hurtTagAnim: Animation | null = null;
  // Standing in a landing zone ("STOMP · MOVE"): held while the player is in it, under the hurt tag, the hazard look.
  const floorTellEl = div(root, 'hud-floortell');
  floorTellEl.hidden = true;
  let floorTellShown = '';
  const arrowLayer = div(root, 'hud-arrows');
  const arrowEls = Array.from({ length: ARROWS }, () => { const a = div(arrowLayer, 'hud-arrow'); a.hidden = true; return a; });
  const arrowShown = Array.from({ length: ARROWS }, () => ({ on: false, x: NaN, y: NaN, a: NaN }));
  const threatEls = Array.from({ length: THREATS }, () => { const a = div(arrowLayer, 'hud-threat'); a.hidden = true; return a; });
  const threatShown = Array.from({ length: THREATS }, () => ({ on: false, key: '' }));
  const padArrowEl = div(arrowLayer, 'hud-arrow pad');
  padArrowEl.hidden = true;
  const padArrowShown = { on: false, x: NaN, y: NaN, a: NaN };
  const toasts = div(root, 'hud-toasts');
  const mods = div(root, 'hud-mods');
  mods.hidden = true;

  // Bottom left: health above the prompts.
  const corner = div(root, 'hud-corner');
  const prompts = div(corner, 'hud-prompts');
  const description = div(corner, 'hud-description');
  // How the gun plays (feelline.ts), large under its name: on while the panel is open, and for FEEL_OPEN_S after it changes.
  const feelEl = div(corner, 'hud-feel');
  feelEl.hidden = true;
  let feelShown = '';
  let feelFresh = false;
  let feelTimer: ReturnType<typeof setTimeout> | undefined;
  let descShown = '';
  let nounKept: { noun: string | undefined; thing: string | undefined } = { noun: undefined, thing: undefined };
  const gunNoteEl = div(corner, 'hud-gunnote');
  gunNoteEl.hidden = true;
  const budgetEl = div(corner, 'hud-budget');
  budgetEl.hidden = true;
  let budgetTimer: ReturnType<typeof setTimeout> | undefined;
  let budgetFresh = false;
  let budgetHeld = false;
  /** Open while fresh, held (the workshop), paused or typing; folded to the bar otherwise. */
  function syncBudget(): void {
    // Full (paused, typing, the workshop): every row and the typed sentence. Brief (just built or changed, in a fight):
    // the typed words once (two lines), the gun's name and its key rows. Quiet (fighting on): the gun's one line.
    const m = cornerMode({ fresh: budgetFresh, held: budgetHeld, paused: !paused.hidden, typing: !box.hidden });
    const open = m !== 'quiet';
    budgetEl.classList.toggle('open', open);
    corner.classList.toggle('brief', m === 'brief');
    corner.classList.toggle('quiet', !open);
    topLeft.classList.toggle('quiet', !open);
    feelEl.hidden = feelShown === '' || (!open && !feelFresh);
  }
  function drawBudget(p: BudgetPanel): void {
    budgetEl.replaceChildren(...budgetNodes(p));
  }
  const health = div(root, 'hud-health');
  // Its name, said once on the bars (the game's word for them everywhere is "health").
  div(health, 'hud-label').textContent = 'HEALTH';
  const pipEls = Array.from({ length: MAX_PIPS }, () => div(health, 'hud-pip'));
  const firstChip = (): Element | null => health.querySelector('.hud-chip');
  /** Grows the bars to `n` (6 or 7 pips with max-pip perks); never shrinks within a run. */
  function pipBars(n: number): void {
    while (pipEls.length < Math.min(12, n)) {
      const p = document.createElement('div');
      p.className = 'hud-pip';
      health.insertBefore(p, firstChip());
      pipEls.push(p);
      shownPips = -1;
    }
  }
  const shieldChip = div(health, 'hud-chip hud-chip-shield');
  shieldChip.textContent = 'SHIELD';
  shieldChip.hidden = true;
  const boostChip = div(health, 'hud-chip hud-chip-boost');
  boostChip.textContent = 'OVERCHARGE';
  boostChip.hidden = true;

  // Bottom centre.
  // The dash bar says its key; the speed readout was a number nobody needed and is gone.
  const move = div(root, 'hud-move');
  const dash = div(move, 'hud-dash');
  const dashFill = div(dash, 'hud-dash-fill');
  const dashLabel = div(dash, 'hud-dash-label');
  dashLabel.textContent = 'DASH · SHIFT';

  // Bottom right.
  const ammoBox = div(root, 'hud-ammo');
  const ammoNow = document.createElement('span');
  ammoNow.className = 'hud-ammo-now';
  const ammoMag = document.createElement('span');
  ammoMag.className = 'hud-ammo-mag';
  const ammoLabel = document.createElement('span');
  ammoLabel.className = 'hud-label';
  ammoLabel.textContent = 'AMMO · R';
  ammoBox.append(ammoLabel, ammoNow, ammoMag);
  const reloadBar = div(ammoBox, 'hud-reload');
  const reloadFill = div(reloadBar, 'hud-reload-fill');
  reloadBar.hidden = true;

  const controls = div(root, 'hud-controls');
  controls.hidden = true;
  let controlsShown: readonly (readonly [string, string])[] | null = null;

  const paused = div(root, 'hud-paused');
  paused.hidden = true;
  const card = div(root, 'hud-card');
  card.hidden = true;

  const box = div(root, 'hud-box');
  box.hidden = true;
  const label = document.createElement('label');
  // A text area that grows to wrap (BOX_MAX_LINES), then steps its type down (BOX_TYPE), so a prompt of up to PROMPT_MAX
  // characters stays whole while it is typed; Enter builds.
  const input = document.createElement('textarea');
  input.rows = 1;
  input.maxLength = PROMPT_MAX;
  input.wrap = 'soft';
  input.autocomplete = 'off';
  input.spellcheck = false;
  label.appendChild(document.createElement('span'));
  label.appendChild(input);
  box.appendChild(label);
  const hintRow = div(box, 'hud-box-hintrow');
  const hint = div(hintRow, 'hud-box-hint');
  hint.textContent = 'ENTER BUILDS · ESC CANCELS';
  // How much of PROMPT_MAX a long prompt has used ("214/300"), right of the hint.
  const counter = div(hintRow, 'hud-box-count');
  // Three examples under the box (a gun, or a change after a fight: hudmodel.boxHelp); clicking one fills the box.
  const chips = div(box, 'hud-chips');
  chips.hidden = true;
  function showChips(from: readonly string[] | null): void {
    chips.hidden = from === null;
    if (from === null) return;
    chips.replaceChildren(...pickExamples(Math.random, undefined, from).map((ex) => {
      const c = document.createElement('button');
      c.type = 'button';
      c.className = 'hud-chip-ex';
      c.textContent = ex;
      c.addEventListener('mousedown', (e) => e.preventDefault());
      c.addEventListener('click', () => { input.value = ex; fitBox(); input.focus(); });
      return c;
    }));
  }

  let resolveAsk: ((text: string | null) => void) | null = null;
  // The banner repeats the box's label (e.g. "Room 2 cleared — type one change"): it is
  // only shown while the box is closed, as the reminder to press Enter.
  let bannerText: string | null = null;
  function syncBanner(): void {
    banner.hidden = bannerText === null || !box.hidden;
  }

  function closeBox(t: string | null): void {
    const r = resolveAsk;
    if (!r) return;
    resolveAsk = null;
    box.hidden = true;
    syncBanner();
    syncBudget();
    input.blur();
    r(t);
  }

  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); closeBox(input.value.trim()); }
    else if (e.key === 'Escape') { e.preventDefault(); closeBox(null); }
  });
  input.addEventListener('keyup', (e) => e.stopPropagation());
  // One line of text: a pasted newline is a space; the box grows with what is typed, up to BOX_MAX_LINES.
  function fitBox(): void {
    if (/[\r\n]/.test(input.value)) input.value = input.value.replace(/[\r\n]+/g, ' ');
    input.style.height = 'auto';
    const cs = getComputedStyle(input);
    const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
    const border = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    // The largest type at which the text wraps to BOX_MAX_LINES or fewer; past the smallest, the box grows instead.
    const setType = (i: number) => {
      const t = BOX_TYPE[i]!;
      input.style.fontSize = `${t.font}px`;
      input.style.lineHeight = `${t.line}px`;
    };
    const linesAt: number[] = [];
    for (let i = 0; i < BOX_TYPE.length; i++) {
      setType(i);
      const n = Math.round((input.scrollHeight - pad) / BOX_TYPE[i]!.line);
      linesAt.push(n);
      if (n <= BOX_MAX_LINES) break;
    }
    const step = boxStep(linesAt);
    setType(step);
    const last = step === BOX_TYPE.length - 1;
    const h = boxHeight(input.scrollHeight, BOX_TYPE[step]!.line, pad, border, last ? BOX_LAST_LINES : BOX_MAX_LINES);
    input.style.height = `${h.px}px`;
    input.style.overflowY = h.scroll ? 'auto' : 'hidden';
    const c = promptCounter(input.value.length);
    text(counter, c);
    counter.classList.toggle('full', input.value.length >= PROMPT_MAX - 20);
  }
  input.addEventListener('input', fitBox);

  let shownPips = -1;
  function pips(n: number): void {
    pipBars(Math.round(n));
    const k = Math.max(0, Math.min(pipEls.length, Math.round(n)));
    if (k === shownPips) return;
    const lost = shownPips > k;
    shownPips = k;
    pipEls.forEach((el, i) => el.classList.toggle('on', i < k));
    health.classList.toggle('low', k <= 2);
    if (lost) health.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], { duration: 180 });
    // The screen edge reddens at 2 pips and pulses at 1.
    vignette.className = k <= 1 ? 'hud-vignette crit' : k === 2 ? 'hud-vignette low' : 'hud-vignette';
  }

  // ------------------------------------------------------------ the arena HUD

  const feed = new KillFeed();
  let feedVersion = -1;
  /** What each widget shows now (NaN / '' forces the first write). */
  const shown = {
    despOpacity: -1, despPeriod: -1,
    run: null as boolean | null, extras: null as boolean | null, score: '', combo: '', combo01: NaN, wave: '', boss: null as boolean | null, bossHp: NaN, bossPhase: -1,
    ammo: '', mag: '', reload: NaN, charge: NaN, dash: NaN, dashReady: null as boolean | null, speed: '', gap: NaN,
    shield: null as boolean | null, boost: null as boolean | null, grace: null as boolean | null,
    shape: '' as string, ring: NaN, land: NaN, chargeFill: NaN, chargeFull: null as boolean | null,
  };
  const banners = new BannerQueue();
  let bannerVersion = banners.version;
  /** Draws the banner card showing now (or hides the banner when the queue is done). */
  function showBannerCard(): void {
    const m = banners.current;
    if (!m) { mods.hidden = true; return; }
    const el = document.createElement('div');
    el.className = `hud-mod${m.boss ? ' boss' : ''}`;
    const l = document.createElement('div');
    l.className = 'hud-mod-label';
    l.textContent = m.label;
    const b = document.createElement('div');
    b.className = 'hud-mod-blurb';
    b.textContent = m.blurb;
    el.append(l, b);
    mods.replaceChildren(el);
    mods.hidden = false;
    // In from just above (a translate only: the HUD's scale property stays the box's own).
    mods.animate([{ transform: 'translate(-50%, -8px)', opacity: 0 }, { transform: 'translate(-50%, 0)', opacity: 1 }], { duration: 200, easing: 'ease-out' });
  }

  const arena: ArenaHud = {
    frame(f, dt) {
      hudClock += dt;
      sinceShot = f.ammo < lastAmmo ? 0 : sinceShot + dt;
      lastAmmo = f.ammo;
      cross.classList.toggle('idle', sinceShot > RING_IDLE_S);
      if (f.maxPips) pipBars(f.maxPips);
      pips(f.pips);
      const ft = f.floorTell ?? '';
      if (ft !== floorTellShown) { floorTellShown = ft; floorTellEl.textContent = ft; floorTellEl.hidden = ft === ''; }
      const grace = f.grace === true;
      if (grace !== shown.grace) { shown.grace = grace; health.classList.toggle('grace', grace); }
      const extras = extrasShown(f.simple === true);
      if (f.run !== shown.run || extras.score !== shown.extras) {
        shown.run = f.run;
        shown.extras = extras.score;
        score.hidden = !f.run || !extras.score;
        if (!extras.combo) { combo.hidden = true; shown.combo = ''; }
        wave.hidden = !f.run;
        if (!f.run) { combo.hidden = true; shown.combo = ''; }
      }
      if (f.run) {
        const sc = String(Math.round(f.score)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        if (sc !== shown.score) {
          const up = shown.score !== '';
          shown.score = sc;
          score.textContent = sc;
          if (up) score.animate([{ transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 160 });
        }
        const cs = extras.combo && f.combo >= 2 ? `×${f.comboMult.toFixed(1)} · ${f.combo} chain` : '';
        if (cs !== shown.combo) {
          const grew = cs !== '' && shown.combo !== '';
          shown.combo = cs;
          combo.hidden = cs === '';
          comboText.textContent = cs;
          combo.classList.toggle('hot', f.combo >= 10);
          if (grew) comboText.animate([{ transform: 'scale(1.3)' }, { transform: 'none' }], { duration: 140 });
        }
        const c01 = Math.round(f.combo01 * 60) / 60;
        if (cs !== '' && c01 !== shown.combo01) { shown.combo01 = c01; comboFill.style.transform = `scaleX(${c01})`; }
        const wv = f.waves > 0 ? `WAVE ${Math.min(f.wave, f.waves)}/${f.waves}` : '';
        if (wv !== shown.wave) { shown.wave = wv; wave.textContent = wv; }
      }
      const showBoss = f.run && f.boss;
      if (showBoss !== shown.boss) {
        shown.boss = showBoss; boss.hidden = !showBoss; shown.bossPhase = -1;
        root.classList.toggle('hud-boss-on', showBoss);
        bossOnNow = showBoss;
        relayout();
        if (!showBoss) text(enemies, enemiesText);
      }
      if (showBoss) {
        const nm = f.bossName.replace(/^The /, '').toUpperCase();
        if (bossName.textContent !== nm) bossName.textContent = nm;
        const hp = Math.round(f.bossHp01 * 400) / 400;
        // In a boss fight the counter would count adds still to come: the boss's own state instead.
        if (hp !== shown.bossHp || f.bossPhase !== shown.bossPhase) text(enemies, bossStateLine(f.bossPhase, f.bossHp01));
        if (hp !== shown.bossHp) { shown.bossHp = hp; bossFill.style.transform = `scaleX(${hp})`; }
        if (f.bossPhase !== shown.bossPhase) {
          shown.bossPhase = f.bossPhase;
          phasePips.forEach((p, i) => { p.classList.toggle('on', i < f.bossPhase); });
          boss.className = `hud-boss phase-${Math.max(1, Math.min(3, f.bossPhase))}`;
        }
      }

      // Ammo and reload (none shown for a melee gun, which spends no ammo).
      const melee = f.melee === true;
      if (ammoBox.hidden !== melee) ammoBox.hidden = melee;
      const reloading = f.reload01 >= 0;
      const an = String(Math.max(0, f.ammo));
      if (an !== shown.ammo) { shown.ammo = an; ammoNow.textContent = an; }
      ammoBox.classList.toggle('empty', !reloading && f.ammo === 0);
      ammoBox.classList.toggle('reloading', reloading);
      const mg = `/${f.mag}`;
      if (mg !== shown.mag) { shown.mag = mg; ammoMag.textContent = mg; }
      const bar = reloading ? Math.round(f.reload01 * 60) / 60 : f.charge01 > 0 ? -1 - Math.round(f.charge01 * 60) / 60 : NaN;
      if (bar !== shown.reload && !(Number.isNaN(bar) && Number.isNaN(shown.reload))) {
        shown.reload = bar;
        reloadBar.hidden = Number.isNaN(bar);
        if (!Number.isNaN(bar)) {
          const v = bar >= 0 ? bar : -1 - bar;
          reloadFill.style.transform = `scaleX(${v})`;
          reloadBar.classList.toggle('charge', bar < 0);
        }
      }

      // Movement.
      const d01 = Math.round(f.dash01 * 40) / 40;
      if (d01 !== shown.dash) { shown.dash = d01; dashFill.style.transform = `scaleX(${d01})`; }
      const ready = f.dash01 >= 1;
      if (ready !== shown.dashReady) {
        const was = shown.dashReady;
        shown.dashReady = ready;
        dash.classList.toggle('ready', ready);
        if (was === true && !ready) {
          // A dash: speed streaks flare at the screen edges and the bar empties with a kick.
          dashBurst.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration: 320, easing: 'ease-out' });
          dash.animate([{ transform: 'scaleX(1.12)' }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
        } else if (was === false && ready) {
          // Ready again: the bar flashes white and pops.
          dash.animate([
            { boxShadow: '0 0 0 2px #fff, 0 0 18px #4ad8ff', transform: 'scale(1.18)' },
            { boxShadow: '0 0 0 0 transparent, 0 0 0 transparent', transform: 'none' },
          ], { duration: 420, easing: 'ease-out' });
          dashLabel.animate([{ color: '#ffffff', letterSpacing: '0.45em' }, { color: 'inherit', letterSpacing: '0.2em' }], { duration: 420 });
        }
      }

      const gap = Math.round(f.gap);
      if (gap !== shown.gap) { shown.gap = gap; cross.style.setProperty('--gap', `${gap}px`); }
      if (f.shape !== shown.shape) { shown.shape = f.shape; cross.className = `hud-crosshair ${f.shape}`; }
      if (f.shape === 'circle') {
        const r = Math.round(f.ringPx);
        if (r !== shown.ring) { shown.ring = r; ring.style.setProperty('--ring', `${r}px`); }
      }
      if (f.shape === 'bracket') {
        const c = Math.round(f.charge01 * 40) / 40;
        if (c !== shown.chargeFill) {
          shown.chargeFill = c;
          cross.style.setProperty('--charge', String(c));
          chargeFill.style.transform = `scaleX(${c})`;
        }
        const full = f.charge01 >= 0.999;
        if (full !== shown.chargeFull) { shown.chargeFull = full; cross.classList.toggle('full', full); }
      }
      if (f.shape === 'lob') {
        const l = Number.isFinite(f.landPx) ? Math.round(f.landPx) : NaN;
        if (l !== shown.land && !(Number.isNaN(l) && Number.isNaN(shown.land))) {
          shown.land = l;
          land.hidden = Number.isNaN(l);
          if (!Number.isNaN(l)) land.style.transform = `translateY(${l}px)`;
        }
      }
      const dp = desperationPulse(f.desp01);
      if (dp.opacity !== shown.despOpacity || dp.periodS !== shown.despPeriod) {
        shown.despOpacity = dp.opacity;
        shown.despPeriod = dp.periodS;
        despEl.hidden = dp.opacity <= 0;
        despEl.style.opacity = String(dp.opacity);
        if (dp.periodS > 0) despEl.style.animationDuration = `${dp.periodS}s`;
      }
      // Hit marker: a quick pop, held, then gone; the kill X snaps big and shrinks into place.
      if (hitState.t > 0) {
        hitState.t = Math.max(0, hitState.t - dt);
        const u = 1 - hitState.t / hitState.dur;
        const pop = hitState.kill ? 1.7 - 0.55 * Math.min(1, u * 4) : hitState.crit ? 1.55 - 0.45 * Math.min(1, u * 4) : 1.25 - 0.25 * Math.min(1, u * 5);
        const cls = hitState.kill ? (hitState.head ? 'hud-hit kill head' : 'hud-hit kill')
          : `hud-hit${hitState.crit ? ' crit' : ''}${hitState.marked ? ' marked' : ''}`;
        if (cls !== hitState.cls) { hitState.cls = cls; hitEl.className = cls; }
        hitEl.style.transform = `translate(-50%, -50%) scale(${(hitState.scale * pop).toFixed(3)})`;
        hitEl.style.opacity = hitState.t > 0 ? Math.min(1, (hitState.t / hitState.dur) * 2.5).toFixed(2) : '0';
        if (hitState.t <= 0) { hitState.kill = false; hitState.crit = false; hitState.marked = false; hitState.head = false; }
      }

      const sh = f.shieldS > 0;
      if (sh !== shown.shield) { shown.shield = sh; shieldChip.hidden = !sh; }
      const bo = f.boostS > 0;
      if (bo !== shown.boost) { shown.boost = bo; boostChip.hidden = !bo; }

      // Kill feed.
      feed.step(dt);
      if (feed.version !== feedVersion) {
        feedVersion = feed.version;
        feedEl.replaceChildren(...feed.lines.map((l) => {
          const el = document.createElement('div');
          el.className = `hud-feed-line ${l.tone}`;
          el.textContent = feedText(l);
          el.style.opacity = String(Math.min(1, (FEED_LIFE_S - l.ageS) / 0.6));
          return el;
        }));
      } else if (feed.lines.length > 0) {
        // Fade the oldest line in its last 0.6 s (one write per frame while it fades).
        const last = feed.lines[feed.lines.length - 1]!;
        const left = FEED_LIFE_S - last.ageS;
        if (left < 0.6) (feedEl.lastElementChild as HTMLElement | null)?.style.setProperty('opacity', (left / 0.6).toFixed(2));
      }

      // The room's banner cards, one at a time.
      banners.step(dt);
      if (banners.version !== bannerVersion) {
        bannerVersion = banners.version;
        showBannerCard();
      }
    },
    kill(t, tone) { feed.push(t, tone); },
    hit(scale, crit, marked = false) {
      if (hitState.kill && hitState.t > 0) return; // a kill X is showing: let it finish
      // A crit holds over plain hits that follow it within its time (a shotgun's other pellets).
      if (!crit && hitState.crit && hitState.t > 0) { hitState.scale = Math.max(hitState.scale, scale); return; }
      // Long enough to be seen at a glance (a plain hit was 0.13 s and easily missed).
      hitState.t = hitState.dur = crit ? HIT_MARK_CRIT_S : HIT_MARK_S;
      hitState.scale = crit ? scale * 1.15 : scale;
      hitState.crit = crit;
      hitState.marked = marked;
    },
    killMark(head = false) {
      hitState.t = hitState.dur = head ? KILL_MARK_HEAD_S : KILL_MARK_S;
      hitState.scale = head ? 1.3 : 1.15;
      hitState.kill = true;
      hitState.head = head;
      cross.classList.remove('flash');
      void cross.offsetWidth; // restart the flash
      cross.classList.add('flash');
      killRingEl.hidden = false;
      killRingEl.className = head ? 'hud-killring head' : 'hud-killring';
      killRingEl.getAnimations().forEach((a) => a.cancel());
      killRingEl.animate([
        { transform: 'translate(-50%, -50%) rotate(45deg) scale(0.7)', opacity: 1 },
        { transform: 'translate(-50%, -50%) rotate(45deg) scale(1)', opacity: 1, offset: 0.35 },
        { transform: 'translate(-50%, -50%) rotate(45deg) scale(1.2)', opacity: 0 },
      ], { duration: (head ? KILL_MARK_HEAD_S : KILL_MARK_S) * 1000 + 150, easing: 'ease-out' }).onfinish = () => { killRingEl.hidden = true; };
    },
    callout(t, tier) {
      const act = calloutAction(calloutShown, t, calloutPriority(t, tier), hudClock);
      calloutShown = act.show;
      if (!act.replay) { if (act.show && !calloutEl.hidden) calloutEl.textContent = act.show.text; return; }
      calloutEl.textContent = t;
      calloutEl.className = tier === 'head' ? 'hud-callout head' : `hud-callout tier-${Math.max(1, Math.min(3, tier))}`;
      calloutEl.hidden = false;
      calloutAnim?.cancel();
      calloutAnim = calloutEl.animate([
        { transform: 'translate(-50%, 0) scale(1.8)', opacity: 0 },
        { transform: 'translate(-50%, 0) scale(0.94)', opacity: 1, offset: 0.08 },
        { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.14 },
        { transform: 'translate(-50%, 0) scale(1)', opacity: 1, offset: 0.75 },
        { transform: 'translate(-50%, -10px) scale(1)', opacity: 0 },
      ], { duration: 1300, easing: 'ease-out' });
      calloutAnim.onfinish = () => { calloutEl.hidden = true; };
    },
    centreBusy() {
      return hudClock < busyUntil || (calloutShown !== null && calloutShown.prio >= BANNER_PRIO && hudClock - calloutShown.at < CALLOUT_HOLD_S);
    },
    toast(t, tone) {
      if (tone === 'phase') busyUntil = Math.max(busyUntil, hudClock + PHASE_HOLD_S);
      const el = div(toasts, `hud-toast ${tone}`);
      el.textContent = t;
      while (toasts.childElementCount > 4) toasts.firstElementChild!.remove();
      const a = el.animate([
        { transform: 'translateY(8px) scale(0.9)', opacity: 0 },
        { transform: 'translateY(0) scale(1.05)', opacity: 1, offset: 0.12 },
        { transform: 'translateY(0)', opacity: 1, offset: 0.75 },
        { transform: 'translateY(-16px)', opacity: 0 },
      ], { duration: 1600, easing: 'ease-out' });
      a.onfinish = () => el.remove();
    },
    hurt(angle, tag) {
      if (angle !== null) {
        const w = wedges[nextWedge]!;
        nextWedge = (nextWedge + 1) % WEDGES;
        w.style.transform = `rotate(${angle.toFixed(3)}rad)`;
        w.animate([{ opacity: 1 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], { duration: 900, easing: 'ease-in' });
      }
      if (tag) {
        hurtTagEl.textContent = tag;
        hurtTagEl.hidden = false;
        hurtTagAnim?.cancel();
        hurtTagAnim = hurtTagEl.animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], { duration: 1400, easing: 'ease-in' });
        hurtTagAnim.onfinish = () => { hurtTagEl.hidden = true; };
      }
    },
    arrows(points, n, w, h, boss = false, pad = null) {
      // The first arrow is the boss's when there is one: bigger and brighter (index.html .hud-arrow.boss).
      arrowEls[0]!.classList.toggle('boss', boss);
      for (let i = 0; i <= ARROWS; i++) {
        // The last element is the challenge pad's arrow (cyan), shown while the pad is off screen.
        const el = i < ARROWS ? arrowEls[i]! : padArrowEl;
        const s = i < ARROWS ? arrowShown[i]! : padArrowShown;
        const p = i < ARROWS ? (i < n ? points[i] : undefined) : pad ?? undefined;
        const on = !!p && !p.onScreen;
        if (on !== s.on) { s.on = on; el.hidden = !on; }
        if (!on || !p) continue;
        let x = Math.round((p.x * 0.5 + 0.5) * w);
        const y = Math.round((0.5 - p.y * 0.5) * h);
        // Behind the player the arrow would sit on the dash bar (bottom centre): it moves out to the bar's side.
        const clear = arrowClearOfDash(x, y, w, h);
        x = clear;
        const a = Math.round(-p.angle * 50) / 50;
        if (x === s.x && y === s.y && a === s.a) continue;
        s.x = x; s.y = y; s.a = a;
        el.style.transform = `translate(${x}px, ${y}px) rotate(${a}rad)`;
      }
    },
    threats(points, u, n, w, h) {
      for (let i = 0; i < THREATS; i++) {
        const el = threatEls[i]!, s = threatShown[i]!;
        const p = i < n ? points[i] : undefined;
        const on = !!p && !p.onScreen;
        if (on !== s.on) { s.on = on; el.hidden = !on; }
        if (!on || !p) continue;
        const m = threatMark(p, u[i] ?? 0, w, h);
        const key = `${m.x}|${m.y}|${m.angle}|${m.scale}`;
        if (key === s.key) continue;
        s.key = key;
        el.style.transform = `translate(${m.x}px, ${m.y}px) rotate(${m.angle}rad) scale(${m.scale})`;
        el.style.opacity = String(m.opacity);
      }
    },
    modifiers(items) {
      banners.set(items);
      const line = roomModsLine(items);
      text(roomMods, line);
      roomMods.hidden = line === '';
    },
    reset() {
      feed.clear();
      toasts.replaceChildren();
      calloutAnim?.cancel();
      calloutEl.hidden = true;
      banners.clear();
      text(roomMods, '');
      roomMods.hidden = true;
      for (let i = 0; i < ARROWS; i++) { arrowEls[i]!.hidden = true; arrowShown[i]!.on = false; }
      padArrowEl.hidden = true; padArrowShown.on = false;
      for (let i = 0; i < THREATS; i++) { threatEls[i]!.hidden = true; threatShown[i]!.on = false; }
      for (const w of wedges) w.getAnimations().forEach((a) => a.cancel());
    },
  };

  let lastBudget: BudgetPanel | null = null;
  const hud: GameHud = {
    get lastBudget() { return lastBudget; },
    get budgetShown() { return budgetEl.hidden || !lastBudget ? 'none' : budgetEl.classList.contains('open') ? 'open' : 'folded'; },
    bossDefeated() {
      // The banner holds the centre: combo callouts under it wait their turn (dropped while it shows).
      calloutShown = { text: 'BOSS DEFEATED', base: 'BOSS DEFEATED', count: 1, prio: calloutPriority('BOSS DEFEATED', 3), at: hudClock + 1.7 };
      calloutAnim?.cancel();
      calloutEl.hidden = true;
      busyUntil = Math.max(busyUntil, hudClock + DEFEATED_HOLD_S);
      defeatedName.textContent = bossName.textContent ?? '';
      defeated.hidden = false;
      defeatedAnim?.cancel();
      defeatedAnim = defeated.animate([
        { transform: 'translate(-50%, -50%) scale(1.6)', opacity: 0 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.08 },
        { transform: 'translate(-50%, -50%) scale(1.03)', opacity: 1, offset: 0.8 },
        { transform: 'translate(-50%, -50%) scale(1.08)', opacity: 0 },
      ], { duration: 3000, easing: 'ease-out' });
      defeatedAnim.onfinish = () => { defeated.hidden = true; };
    },
    arena,
    get asking() { return resolveAsk !== null; },
    askForGun(t) {
      closeBox(null);
      (label.firstChild as HTMLElement).textContent = t;
      input.value = '';
      box.hidden = false;
      fitBox();
      const help = boxHelp(t);
      hint.textContent = help.hint;
      box.classList.toggle('change', help.kind === 'change');
      showChips(help.examples);
      syncBanner();
      syncBudget();
      input.focus();
      return new Promise<string | null>((resolve) => { resolveAsk = resolve; });
    },
    cancelAsk() { closeBox(null); },
    setPrompts(lines) {
      prompts.replaceChildren(...lines.map((l) => {
        const el = document.createElement('div');
        el.textContent = l;
        return el;
      }));
    },
    setPips: pips,
    setRoom(t) { text(room, roomLine(t)); },
    setEnemies(n) {
      enemiesText = n === null ? '' : `${n} ${n === 1 ? 'ENEMY' : 'ENEMIES'} LEFT`;
      if (!shown.boss) text(enemies, enemiesText);
    },
    setBanner(t) {
      bannerText = t;
      syncBanner();
      text(banner, t === null ? '' : plainWords(t));
    },
    setAmmo(a, mag) { text(ammoNow, String(a)); text(ammoMag, `/${mag}`); },
    setDescription(s) {
      descShown = s;
      text(description, describedWithNoun(s, nounKept.noun, nounKept.thing));
    },
    setGunNoun(noun, thing) {
      nounKept = { noun, thing };
      text(description, describedWithNoun(descShown, noun, thing));
    },
    setFeel(line) {
      if (line === feelShown) return;
      const was = feelShown;
      feelShown = line;
      text(feelEl, line);
      clearTimeout(feelTimer);
      feelFresh = line !== '';
      if (feelFresh) feelTimer = setTimeout(() => { feelFresh = false; syncBudget(); }, FEEL_OPEN_S * 1000);
      syncBudget();
      if (feelFresh && was !== '' && !feelEl.hidden) feelEl.animate([{ color: '#ffffff', transform: 'translateX(-6px)' }, { transform: 'none' }], { duration: 400, easing: 'ease-out' });
    },
    setCurses(s) { text(curses, s ? `☠ ${s}` : ''); curses.hidden = s === ''; },
    setGunNote(s) {
      text(gunNoteEl, s);
      gunNoteEl.hidden = s === '';
      const same = /^no change/i.test(s);
      gunNoteEl.classList.toggle('same', same);
      if (same) gunNoteEl.animate([{ opacity: 0, transform: 'translateX(-6px)' }, { opacity: 1, transform: 'none' }], { duration: 220 });
    },
    setControls(rows) {
      if (rows === controlsShown) return;
      controlsShown = rows;
      controls.hidden = rows === null;
      if (!rows) return;
      const kids: HTMLElement[] = [];
      for (const [k, what] of rows) {
        const key = document.createElement('span');
        key.className = 'k';
        key.textContent = k;
        const w = document.createElement('span');
        w.textContent = what;
        kids.push(key, w);
      }
      controls.replaceChildren(...kids);
    },
    setModelStatus(s) {
      model.hidden = s === '';
      text(model, s);
    },
    setBuffs(line) {
      buffs.hidden = line === '';
      text(buffs, line);
    },
    setPaused(message) {
      paused.hidden = message === null;
      text(paused, message ?? '');
      syncBudget();
    },
    setBudget(p, mode = 'fresh') {
      budgetHeld = mode === 'hold' && p !== null;
      lastBudget = p;
      if (!p) { clearTimeout(budgetTimer); budgetEl.hidden = true; budgetFresh = false; syncBudget(); return; }
      drawBudget(p);
      budgetEl.hidden = false;
      if (mode === 'fresh') {
        clearTimeout(budgetTimer);
        budgetFresh = true;
        // Open for BUDGET_OPEN_S of time the page could show it: a long stall right after a build (a new gun's
        // models compiling) counts as one short step, so the panel is never gone before anyone saw it.
        let left = BUDGET_OPEN_S * 1000;
        let last = performance.now();
        const step = () => {
          const now = performance.now();
          left -= Math.min(BUDGET_STEP_MS * 1.5, now - last);
          last = now;
          if (left > 0) { budgetTimer = setTimeout(step, BUDGET_STEP_MS); return; }
          budgetFresh = false;
          syncBudget();
        };
        budgetTimer = setTimeout(step, BUDGET_STEP_MS);
      }
      syncBudget();
    },
    showCard(el) {
      card.replaceChildren(el);
      card.hidden = false;
    },
    hideCard() {
      card.hidden = true;
      card.replaceChildren();
    },
  };
  return hud;
}
