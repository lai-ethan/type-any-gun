// The screens over the arena, plain DOM in the HUD's style (styles in index.html,
// `.scr-*`): the hangar between runs, and between rooms PICK A CHANGE, the act map, a perk
// draft (a cache's, an event's), the workshop, the rest and the cache; the pause
// panel with the volume sliders; the run-end sequence and the victory screen. Plus
// three small HUD lines: the challenge objective, the tutorial prompt and a toast.
//
// Every screen works with the mouse and the keyboard: number keys pick the
// numbered options, letters are shown on their buttons. Every between-rooms screen
// is laid out the same way: where the run is, the title and one line of what the
// screen is, a first-time note (until dismissed), the choices, and a bottom row with
// the keys it takes, the way back (Esc) and the main button (Enter). What each
// screen shows comes from screenmodel.ts; what a choice does is the caller's
// (main.ts) handler.

import type { ChallengeView, DraftView, HangarView, MapNodeView, MapView, PerkCard, RestView, RunEndView, ShopItem, WorkshopView } from './screenmodel';
import { CONTROLS, HOW_TO_PLAY, MAP_LEGEND, cacheReveal, countUp, depthText, perkCardMeta, runNews } from './screenmodel';
import type { EventView } from './eventview';
import type { BudgetPanel } from './hudmodel';
import { budgetNodes } from './hud';
import { DAILY_EMPTY, HEAT_SAY, dailyMetaLine, heatRunLine, lockLabel, lockReason, tierDetails, type DailyBoardView } from './progress/index';

const ROMAN_ACT = ['', 'I', 'II', 'III'] as const;
import type { LockerEntry } from './progress/index';

export interface ScreenSound { click(): void; back(): void; perk(): void; levelUp(): void }

type Keys = Record<string, () => void>;

/** A screen's first-time note: its text, and what closing it does (main.ts remembers it in the save). */
export interface ScreenHint { text: string; dismiss?: () => void }

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A road on the act map: from a stop to the next, and how it is drawn (walked, open to take, still ahead, or no longer reachable). */
export interface MapLink { from: string; to: string; kind: 'walked' | 'open' | 'ahead' | 'closed' }

/** The roads between connected stops (the last step's stops lead to the boss). */
export function mapLinks(v: Pick<MapView, 'steps' | 'boss'>): MapLink[] {
  const state = new Map<string, MapNodeView['state']>();
  for (const row of v.steps) for (const n of row) state.set(n.id, n.state);
  const out: MapLink[] = [];
  const last = v.steps.length - 1;
  v.steps.forEach((row, i) => {
    for (const n of row) {
      const to = n.next.length > 0 ? n.next : i === last ? ['boss'] : [];
      for (const t of to) {
        const ts = t === 'boss' ? (v.boss.next ? 'choice' : 'open') : state.get(t);
        if (!ts) continue;
        const kind: MapLink['kind'] = n.state === 'done' && ts === 'done' ? 'walked'
          : n.state === 'done' && ts === 'choice' ? 'open'
          : n.state === 'closed' || ts === 'closed' ? 'closed' : 'ahead';
        out.push({ from: n.id, to: t, kind });
      }
    }
  });
  return out;
}

/** A challenge card's objective from its risk line ("Challenge: Intercept the carrier · +9 scrap if done" → "Intercept the carrier"). */
export function challengeBrief(blurb: string): string {
  return blurb.replace(/^Challenge:\s*/, '').replace(/\s*·\s*\+\d+ scrap.*$/i, '').trim();
}

/** Draws `links` into `svg` between the map's node buttons (by data-node), in the grid's own coordinates. */
function drawMapLinks(grid: HTMLElement, svg: SVGSVGElement, links: readonly MapLink[]): void {
  const g = grid.getBoundingClientRect();
  svg.setAttribute('width', `${g.width}`);
  svg.setAttribute('height', `${g.height}`);
  svg.replaceChildren();
  const at = new Map<string, DOMRect>();
  grid.querySelectorAll<HTMLElement>('[data-node]').forEach((b) => at.set(b.dataset.node!, b.getBoundingClientRect()));
  // Closed roads first, walked ones last, so the path reads on top.
  const order = { closed: 0, ahead: 1, open: 2, walked: 3 } as const;
  for (const l of [...links].sort((a, b) => order[a.kind] - order[b.kind])) {
    const a = at.get(l.from), b = at.get(l.to);
    if (!a || !b) continue;
    const x1 = a.right - g.left, y1 = a.top + a.height / 2 - g.top;
    const x2 = b.left - g.left, y2 = b.top + b.height / 2 - g.top;
    const mx = (x1 + x2) / 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`);
    path.setAttribute('class', `scr-link ${l.kind}`);
    svg.appendChild(path);
  }
}

export type HangarTab = 'loadout' | 'locker' | 'challenges' | 'stats' | 'daily';

export interface HangarHandlers {
  start(): void; daily(): void; tab(t: HangarTab): void; chip(id: string): void; overclock(): void; bonus(id: string | null): void; tier(n: number): void;
  play(entry: LockerEntry): void; pin(entry: LockerEntry): void;
}
export interface HangarExtras {
  tab: HangarTab; error: string | null; locker: readonly LockerEntry[]; challenges: readonly ChallengeView[]; stats: readonly [string, string][];
  /** The records board's last runs, one terse line each (screenmodel recentLines). */
  recent?: string[];
  /** The records board in one line, on the hangar's front whatever the tab (screenmodel recordsLine); null before a run ends. */
  records?: string | null;
  daily: { date: string; twist: string; blurb: string; gun?: string; best?: number | null; board: { score: number; depth: string; gun: string }[]; ranked?: DailyBoardView | null } | null;
  newBadges: Partial<Record<HangarTab, boolean>>;
}

export class Screens {
  private readonly layer: HTMLDivElement;
  private readonly objectiveEl: HTMLDivElement;
  private readonly tutorialEl: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private keys: Keys = {};
  private toastT = 0;
  /** What is shown ('' when nothing). */
  shown = '';

  constructor(root: HTMLElement, private readonly sound: ScreenSound) {
    this.layer = el('div', 'scr');
    this.layer.hidden = true;
    this.objectiveEl = el('div', 'scr-objective');
    this.objectiveEl.hidden = true;
    this.tutorialEl = el('div', 'scr-tutorial');
    this.tutorialEl.hidden = true;
    this.toastEl = el('div', 'scr-toast');
    this.toastEl.hidden = true;
    root.append(this.layer, this.objectiveEl, this.tutorialEl, this.toastEl);
    // Keys while a screen is up (the text box stops its own key events first).
    window.addEventListener('keydown', (e) => {
      if (this.layer.hidden || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && ((t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text') || t.tagName === 'TEXTAREA')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const f = this.keys[k];
      if (f) { e.preventDefault(); e.stopPropagation(); f(); }
    }, { capture: true });
  }

  get open(): boolean { return !this.layer.hidden; }

  /** True for a click on the dim backdrop around a panel (the pause panel resumes on it). */
  isBackdrop(t: EventTarget | null): boolean { return t === this.layer; }

  hide(): void {
    this.layer.hidden = true;
    this.layer.replaceChildren();
    this.keys = {};
    this.shown = '';
    this.pendingPick = null;
  }

  /** One line over the HUD: the room's objective and its progress (null hides it). */
  objective(text: string | null, status: 'active' | 'won' | 'failed' = 'active', progress01: number | null = null): void {
    this.objectiveEl.hidden = text === null;
    if (text !== null && this.objectiveEl.textContent !== text) this.objectiveEl.textContent = text;
    const bar = progress01 !== null && status === 'active';
    this.objectiveEl.className = `scr-objective ${status}${bar ? ' bar' : ''}`;
    if (bar) this.objectiveEl.style.setProperty('--prog', (Math.round(Math.max(0, Math.min(1, progress01)) * 50) / 50).toString());
  }

  /** The tutorial line under the crosshair (null hides it). */
  tutorial(text: string | null): void {
    this.tutorialEl.hidden = text === null;
    if (text !== null && this.tutorialEl.textContent !== text) this.tutorialEl.textContent = text;
  }

  /** A short notice at the top (a save problem), for a few seconds. */
  toast(text: string, seconds = 5): void {
    this.toastEl.textContent = text;
    this.toastEl.hidden = false;
    clearTimeout(this.toastT);
    this.toastT = window.setTimeout(() => { this.toastEl.hidden = true; }, seconds * 1000);
  }

  // ---------------------------------------------------------------- building blocks

  private mapObserver: ResizeObserver | null = null;

  private revealTimer: ReturnType<typeof setTimeout> | null = null;
  /** A card number pressed on PICK A CHANGE before its cards were drawn. */
  private pendingPick: number | null = null;

  private open_(name: string, wide = false): HTMLDivElement {
    if (name !== 'pick') this.pendingPick = null;
    if (this.revealTimer !== null) { clearTimeout(this.revealTimer); this.revealTimer = null; }
    this.mapObserver?.disconnect();
    this.mapObserver = null;
    this.layer.replaceChildren();
    this.keys = {};
    this.layer.hidden = false;
    this.shown = name;
    const panel = el('div', `scr-panel scr-p-${name}${wide ? ' wide' : ''}`);
    this.layer.appendChild(panel);
    return panel;
  }

  /** A button with an optional key (shown on it); `back` plays the back cue instead of the click. */
  private button(label: string, f: () => void, opts: { key?: string; cls?: string; disabled?: string | null; back?: boolean; quiet?: boolean } = {}): HTMLButtonElement {
    const b = el('button', `scr-btn ${opts.cls ?? ''}`);
    b.type = 'button';
    if (opts.key) b.appendChild(el('span', 'scr-key', opts.key.length === 1 ? opts.key.toUpperCase() : opts.key === 'Escape' ? 'Esc' : opts.key));
    b.appendChild(document.createTextNode(label));
    const go = () => {
      if (b.disabled) return;
      if (!opts.quiet) { if (opts.back) this.sound.back(); else this.sound.click(); }
      f();
    };
    if (opts.disabled) { b.disabled = true; b.title = opts.disabled; }
    b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    if (opts.key) this.keys[opts.key.length === 1 ? opts.key.toLowerCase() : opts.key] = go;
    return b;
  }

  private card(c: PerkCard, key: string, f: () => void, foot?: string, disabled?: string | null): HTMLElement {
    const b = el('button', `scr-card${c.defining ? ' defining' : ''}`);
    b.type = 'button';
    b.style.setProperty('--rarity', c.color);
    b.appendChild(el('span', 'scr-key', key));
    b.appendChild(el('div', 'scr-card-rarity', c.rarity.toUpperCase()));
    if (c.defining) b.title = 'Run-changing';
    b.appendChild(el('div', 'scr-card-name', c.name));
    b.appendChild(el('div', 'scr-card-blurb', c.blurb));
    const meta = perkCardMeta(c);
    if (meta) b.appendChild(el('div', 'scr-card-meta', meta));
    if (foot) b.appendChild(el('div', 'scr-card-foot', foot));
    const go = () => { if (!b.disabled) f(); };
    if (disabled) { b.disabled = true; b.title = disabled; b.appendChild(el('div', 'scr-card-why', disabled)); }
    b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    this.keys[key] = go;
    return b;
  }

  /** The panel's top: where the run is (small), the title, and one line of what this screen is. */
  private head(panel: HTMLElement, title: string, sub?: string, where?: string): void {
    if (where) panel.appendChild(el('div', 'scr-where', where));
    panel.appendChild(el('div', 'scr-title', title));
    if (sub) panel.appendChild(el('div', 'scr-sub', sub));
  }

  /** The first-time note for this screen ("what this is"), with its close button; null draws nothing. */
  private hintBox(panel: HTMLElement, hint: ScreenHint | null): void {
    if (!hint) return;
    const box = el('div', 'scr-tip scr-first');
    box.appendChild(el('span', '', hint.text));
    if (hint.dismiss) {
      const x = el('button', 'scr-tip-x', 'OK');
      x.type = 'button';
      x.addEventListener('click', (e) => { e.stopPropagation(); box.remove(); hint.dismiss!(); });
      box.appendChild(x);
    }
    panel.appendChild(box);
  }

  /** The run's health and scrap, said in words next to the bars. */
  private stats(panel: HTMLElement, pips: number, maxPips: number, scrap: number, extra = ''): void {
    const row = el('div', 'scr-stats');
    const health = el('span', 'scr-health');
    health.appendChild(el('span', 'scr-stat-k', 'Health'));
    const p = el('span', 'scr-pips');
    for (let i = 0; i < maxPips; i++) p.appendChild(el('i', i < pips ? 'on' : ''));
    health.appendChild(p);
    health.title = `${pips}/${maxPips} health`;
    const sc = el('span', 'scr-scrap', `${scrap} scrap`);
    sc.title = 'Spend at the Workshop';
    row.append(health, sc);
    if (extra) row.appendChild(el('span', 'scr-extra', extra));
    panel.appendChild(row);
  }

  /**
   * Every screen ends the same way: the keys it takes on the left, then the way back (Esc) and the main
   * button (Enter) on the right, in that order.
   */
  private footer(panel: HTMLElement, keys: string, back: { label: string; f: () => void } | null, primary: { label: string; f: () => void } | null): void {
    const row = el('div', 'scr-row scr-actions');
    row.appendChild(el('div', 'scr-keys', keys));
    if (back) row.appendChild(this.button(back.label, back.f, { key: 'Escape', back: true }));
    if (primary) row.appendChild(this.button(primary.label, primary.f, { key: 'Enter', cls: 'go' }));
    panel.appendChild(row);
  }

  // ---------------------------------------------------------------- between rooms

  /** The act map. `simple` (a first run): the cards leave out the room twists (each room announces its own). */
  map(v: MapView, h: { pick(id: string): void; boss(): void }, hint: ScreenHint | null, simple = false): void {
    const panel = this.open_('map', true);
    this.head(panel, v.title, v.biomeBlurb, v.where);
    if (v.heat) panel.appendChild(el('div', 'scr-heat', v.heat));
    this.hintBox(panel, hint);
    this.stats(panel, v.pips, v.maxPips, v.scrap, [v.shop ?? '', v.curses ? `☠ ${v.curses}` : '', v.perks ? `Perks: ${v.perks}` : ''].filter(Boolean).join(' · '));
    const grid = el('div', 'scr-map');
    let n = 0;
    const picks: (() => void)[] = [];
    v.steps.forEach((row, i) => {
      const col = el('div', 'scr-map-col');
      col.appendChild(el('div', 'scr-map-step', `ROOM ${i + 1}`));
      for (const node of row) {
        const b = el('button', `scr-node ${node.type} ${node.state}`);
        b.type = 'button';
        b.dataset.node = node.id;
        if (node.state === 'choice') {
          const key = `${++n}`;
          b.appendChild(el('span', 'scr-key', key));
          const go = () => { this.sound.click(); h.pick(node.id); };
          b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
          this.keys[key] = go;
          picks.push(go);
        } else b.disabled = true;
        b.append(el('div', 'scr-node-glyph', node.glyph), el('div', 'scr-node-label', node.label));
        b.title = [node.blurb, ...(simple ? [] : node.mods)].join(' · ');
        // The face: its risk and key numbers (short lines that fit the card at any width), on every stop still ahead.
        const live = node.state === 'choice' || node.state === 'open';
        if (node.face && live) {
          b.appendChild(el('div', `scr-node-risk ${node.face.risk}`, node.face.riskText));
          const face = el('div', 'scr-node-face');
          for (const l of node.face.lines) face.appendChild(el('div', '', l));
          b.appendChild(face);
        }
        // A challenge's objective (the one thing the numbers do not say), on a pickable card.
        if (node.state === 'choice' && node.type === 'challenge') b.appendChild(el('div', 'scr-node-blurb', challengeBrief(node.blurb)));
        else if (node.state === 'choice' && !node.face) b.appendChild(el('div', 'scr-node-blurb', node.blurb));
        // The room's twists, on the card (choices and the open road ahead), once the basics are met.
        if (!simple && node.mods.length && live) b.appendChild(el('div', 'scr-node-mods', node.mods.join(' · ')));
        col.appendChild(b);
      }
      grid.appendChild(col);
    });
    const bossCol = el('div', 'scr-map-col boss');
    bossCol.appendChild(el('div', 'scr-map-step', 'BOSS'));
    const bb = el('button', `scr-node boss ${v.boss.next ? 'choice' : 'open'}`);
    bb.type = 'button';
    bb.append(el('div', 'scr-node-glyph', '♛'), el('div', 'scr-node-label', v.boss.name), el('div', 'scr-node-blurb', v.boss.title));
    let bossGo: (() => void) | null = null;
    if (v.boss.next) {
      bb.prepend(el('span', 'scr-key', '1'));
      bossGo = () => { this.sound.click(); h.boss(); };
      bb.addEventListener('click', (e) => { e.stopPropagation(); bossGo!(); });
      this.keys['1'] = bossGo;
    } else bb.disabled = true;
    bb.dataset.node = 'boss';
    bossCol.appendChild(bb);
    grid.appendChild(bossCol);
    panel.appendChild(grid);
    // The roads between stops: drawn under the nodes, again whenever the map changes size.
    const links = mapLinks(v);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'scr-map-links');
    grid.prepend(svg);
    const draw = () => drawMapLinks(grid, svg, links);
    draw();
    this.mapObserver?.disconnect();
    if (typeof ResizeObserver !== 'undefined') {
      this.mapObserver = new ResizeObserver(draw);
      this.mapObserver.observe(grid);
    }
    // What each kind of room is, in plain words.
    const legend = el('div', 'scr-legend');
    for (const k of MAP_LEGEND) {
      const item = el('span', '');
      item.append(el('b', '', k.glyph), document.createTextNode(` ${k.label}`));
      legend.appendChild(item);
    }
    panel.appendChild(legend);
    // Enter takes the only way on (the boss, or a single open room).
    const only = bossGo ?? (picks.length === 1 ? picks[0]! : null);
    const keys = bossGo ? '' : picks.length > 1 ? `1–${picks.length} · pick a glowing room` : '1 · pick the glowing room';
    this.footer(panel, keys, null, only ? { label: bossGo ? 'Fight boss' : 'Go', f: only } : null);
  }

  /** An event (eventview.ts EventView): its scene, the run's health and scrap, one button per option (number keys; the last, Esc, walks away). */
  event(v: EventView, choose: (i: number) => void, hint: ScreenHint | null = null): void {
    const panel = this.open_('event');
    this.head(panel, v.title, v.text, v.where);
    this.hintBox(panel, hint);
    this.stats(panel, v.pips, v.maxPips, v.scrap, v.curses);
    const row = el('div', 'scr-row big');
    v.options.forEach((o, i) => {
      const last = i === v.options.length - 1;
      // What it gives (the button's words), then what it takes, each cost on its own line in the cost colour.
      const b = this.button(o.gets.length ? o.gets.join(' · ') : o.label.toUpperCase(), () => choose(i), { key: String(i + 1), disabled: o.why, back: last, cls: 'scr-trade' });
      for (const c of o.costs) b.appendChild(el('div', 'scr-trade-cost', c));
      if (o.why) b.appendChild(el('span', 'scr-why', ` (${o.why})`));
      row.appendChild(b);
      if (last) this.keys.Escape = () => { this.sound.back(); choose(i); };
    });
    panel.appendChild(row);
    this.footer(panel, `1–${v.options.length} · Esc leaves`, null, null);
  }

  /**
   * A perk draft (a cache's, an event's, a start bonus's). `readback` (the gun's budget panel, hud.lastBudget)
   * shows what the game read from the words typed and what each idea cost, next to the cards.
   */
  draft(v: DraftView, h: { pick(id: string): void; reroll(): void; skip(): void }, building: boolean, hint: ScreenHint | null, readback: BudgetPanel | null = null): void {
    const panel = this.open_('draft', true);
    this.head(panel, v.header, v.sub, v.where);
    this.hintBox(panel, hint);
    if (building || readback) {
      const rb = el('div', 'scr-readback');
      rb.appendChild(el('div', 'scr-box-title', building ? 'BUILDING…' : 'YOUR GUN'));
      if (readback && !building) {
        const body = el('div', 'hud-budget open');
        // The change rows lead (what the edit just did), then the word rows.
        body.append(...budgetNodes(readback, 4, true));
        rb.appendChild(body);
      }
      panel.appendChild(rb);
    }
    const row = el('div', 'scr-cards scr-cards-3');
    v.cards.forEach((c, i) => row.appendChild(this.card(c, `${i + 1}`, () => { this.sound.perk(); h.pick(c.id); })));
    panel.appendChild(row);
    this.footer(panel, `1–${v.cards.length} · pick`, { label: `Skip · +${v.skipScrap} scrap`, f: h.skip }, null);
    // The reroll sits in the footer row beside Skip (a row of its own pushed the footer off a short window).
    const foot = panel.lastElementChild!;
    foot.insertBefore(this.button(v.rerolls > 0 ? `Reroll (${v.rerolls})` : 'No rerolls', h.reroll, { key: 'r', disabled: v.rerolls > 0 ? null : 'None left' }), foot.children[1] ?? null);
  }

  /**
   * PICK A CHANGE: three (or four) cards, each a caps title, a small tag (EFFECT, WILD, YOU TYPED…), a caps line of what it does and before → after
   * rows. Number keys or a click take one; R rerolls when `reroll` is offered. `cards` null: still being drawn.
   */
  pick(v: { where: string; health?: string | null; cards: readonly { cat: string; title: string; say: string; cost?: string; rows: readonly { text: string; better: boolean }[]; trade: boolean }[] | null; reroll: string | null },
    h: { pick(i: number): void; reroll(): void }, hint: ScreenHint | null): void {
    const panel = this.open_('pick', true);
    this.head(panel, 'PICK A CHANGE', undefined, v.where);
    // Every clear mends one health: said here, the same way every time.
    if (v.health) panel.appendChild(el('div', 'scr-pick-health', `ROOM CLEAR · ${v.health}`));
    this.hintBox(panel, hint);
    const cards = v.cards;
    const row = el('div', `scr-cards${cards && cards.length === 3 ? ' scr-cards-3' : ''}`);
    // A number pressed while the cards are still being drawn is kept and taken once they are up.
    if (!cards) {
      row.appendChild(el('div', 'scr-sub', '…'));
      for (let i = 0; i < 4; i++) this.keys[`${i + 1}`] = () => { this.pendingPick = i; };
    } else cards.forEach((c, i) => {
      // Only a card that costs something looks like a trade (its cost row in amber); one with no cost here reads plain.
      const b = el('button', `scr-card scr-pick${c.cost ? ' trade' : ''}`);
      b.type = 'button';
      b.appendChild(el('span', 'scr-key', `${i + 1}`));
      b.appendChild(el('div', 'scr-card-rarity', c.cat));
      b.appendChild(el('div', 'scr-card-name', c.title));
      b.appendChild(el('div', 'scr-pick-say', c.say));
      if (c.cost) b.appendChild(el('div', 'scr-pick-cost', c.cost));
      for (const r of c.rows) b.appendChild(el('div', `scr-pick-row ${r.better ? 'up' : 'down'}`, r.text));
      const go = () => { this.sound.perk(); h.pick(i); };
      b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
      this.keys[`${i + 1}`] = go;
      row.appendChild(b);
    });
    panel.appendChild(row);
    if (v.reroll !== null) {
      const more = el('div', 'scr-row');
      more.appendChild(this.button(v.reroll, h.reroll, { key: 'r' }));
      panel.appendChild(more);
    }
    this.footer(panel, cards ? `1–${cards.length} · pick` : '', null, null);
    const early = this.pendingPick;
    this.pendingPick = null;
    if (cards && early !== null && early < cards.length) {
      const go = this.keys[`${early + 1}`];
      if (go) queueMicrotask(() => { if (this.shown === 'pick') go(); });
    }
  }

  workshop(v: WorkshopView, h: { buy(i: ShopItem): void; leave(): void }, hint: ScreenHint | null): void {
    const panel = this.open_('workshop', true);
    this.head(panel, 'Workshop', v.sub, v.where);
    this.hintBox(panel, hint);
    this.stats(panel, v.pips, v.maxPips, v.scrap);
    const shelf = el('div', v.items.filter((it) => it.card).length === 3 ? 'scr-cards scr-cards-3' : 'scr-cards');
    let n = 0;
    // Keys 1–9 then 0 (a tenth item).
    const keyOf = (i: number) => `${i % 10}`;
    for (const it of v.items) if (it.card) shelf.appendChild(this.card(it.card, keyOf(++n), () => h.buy(it), `${it.price} scrap`, it.why));
    panel.appendChild(shelf);
    const svc = el('div', 'scr-svcs');
    for (const it of v.items) {
      if (it.card) continue;
      const b = this.button(`${it.label} · ${it.price} scrap`, () => h.buy(it), { key: keyOf(++n), disabled: it.why, cls: 'svc' });
      b.appendChild(el('span', 'scr-svc-blurb', it.why ? `${it.blurb} · ${it.why}` : it.blurb));
      svc.appendChild(b);
    }
    panel.appendChild(svc);
    // Leaving with scrap enough for something useful: the first Leave says what is left (the keys line, in amber), the
    // second leaves.
    let warned = false;
    const leave = () => {
      if (v.leaveNote && !warned) {
        warned = true;
        const keys = panel.querySelector('.scr-actions .scr-keys');
        if (keys) { keys.textContent = v.leaveNote; keys.classList.add('scr-leave-note'); }
        return;
      }
      h.leave();
    };
    this.footer(panel, n >= 10 ? '1–9, 0 · buy' : `1–${n} · buy`, null, { label: 'Leave', f: leave });
    this.keys.Escape = this.keys.Enter!;
  }

  rest(v: RestView, h: { heal(): void; fortify(): void; both?(): void }, hint: ScreenHint | null = null): void {
    const panel = this.open_('rest');
    this.head(panel, 'Rest', 'No fight', v.where);
    this.hintBox(panel, hint);
    this.stats(panel, v.pips, v.maxPips, v.scrap);
    const row = el('div', 'scr-row big');
    // At full health the heal says so and cannot be taken (it would do nothing).
    const heal = this.button(v.healWhy ?? `+${v.heal} health`, h.heal, { key: '1', disabled: v.healWhy, cls: v.primary === 'heal' ? 'go' : '' });
    row.appendChild(heal);
    row.appendChild(this.button('+1 max health', h.fortify, { key: '2', cls: v.primary === 'fortify' ? 'go' : '' }));
    const both = !!h.both && v.healWhy === null;
    if (both) {
      const b = this.button(`Both · ${v.bothPrice} scrap`, h.both!, { key: '3', disabled: v.bothWhy });
      b.appendChild(el('span', 'scr-why', ` (+${v.heal} health and +1 max${v.bothWhy ? ` · ${v.bothWhy.toLowerCase()}` : ''})`));
      row.appendChild(b);
    }
    panel.appendChild(row);
    this.keys.Enter = v.primary === 'heal' ? this.keys['1']! : this.keys['2']!;
    this.footer(panel, both ? '1, 2 or 3' : '1 or 2', null, null);
  }

  /** The cache: the crate opens, its scrap counts up, then the perk inside shows (screenmodel.cacheReveal); the button goes on to the pick. */
  cache(v: { scrap: number; perk: string | null; where?: string }, h: { leave(): void }, hint: ScreenHint | null = null): void {
    const r = cacheReveal(v);
    const panel = this.open_('cache');
    this.head(panel, 'Cache', 'No fight', v.where);
    this.hintBox(panel, hint);
    const box = el('div', 'scr-loot');
    const crate = el('div', 'scr-loot-crate', '▣');
    const scrap = el('div', 'scr-loot-scrap', '+0');
    scrap.appendChild(el('span', '', ' scrap'));
    const perk = el('div', 'scr-loot-perk', r.perk ? r.perk.label : '');
    if (r.perk) perk.style.setProperty('--rarity', r.perk.color);
    perk.hidden = true;
    box.append(crate, scrap, perk);
    panel.appendChild(box);
    const note = el('div', 'scr-hint', r.note);
    note.style.opacity = '0';
    panel.appendChild(note);
    this.footer(panel, '', null, { label: r.button, f: h.leave });
    this.keys['1'] = this.keys.Enter!;
    // The reveal: the crate pops open, the scrap counts up, the perk lands.
    crate.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.25) rotate(-6deg)', offset: 0.5 }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' });
    const t0 = performance.now();
    const COUNT_MS = 650;
    const tick = () => {
      if (!scrap.isConnected) return;
      const u = (performance.now() - t0 - 200) / COUNT_MS;
      scrap.firstChild!.textContent = `+${countUp(r.scrap, u)}`;
      if (u < 1) { requestAnimationFrame(tick); return; }
      crate.classList.add('open');
      note.style.opacity = '1';
      if (r.perk) {
        perk.hidden = false;
        perk.animate([{ transform: 'translateY(8px) scale(0.9)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'ease-out' });
      }
    };
    requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- pause

  /** The rules and the controls in a few lines (the pause screen's How to play). */
  private howToPlay(panel: HTMLElement, resetTips: (() => void) | null): void {
    const box = el('div', 'scr-howto');
    for (const g of HOW_TO_PLAY) {
      const line = el('div', 'scr-howto-line');
      line.append(el('b', '', g.term), document.createTextNode(` ${g.text}`));
      box.appendChild(line);
    }
    const keys = el('div', 'scr-howto-keys');
    for (const [k, what] of CONTROLS) keys.append(el('span', 'k', k), el('span', '', what));
    box.appendChild(keys);
    if (resetTips) box.appendChild(this.button('Show tips again', resetTips, { cls: 'small' }));
    panel.appendChild(box);
  }

  pause(d: {
    depth: string; scrap: number; perks: string; prompts: readonly string[]; objective: string | null;
    /** The gun's name now (cards can change its frame): shown with the typed words under it, so neither is lost. */
    gun?: string;
    /** How the gun plays now (feelline.ts), under its name. */
    feel?: string;
    /** The cards taken, grouped (screenmodel.cardGroups): the gun's own (YOUR FRIDGE) first. Absent: listed in order. */
    cards?: readonly { head: string; titles: readonly string[] }[];
    volume: { master: number; music: number; sfx: number; muted: boolean };
    /** The How to play section is open. */
    howTo?: boolean;
  }, h: {
    resume(): void; abandon(): void; volume(ch: 'master' | 'music' | 'sfx', v: number): void; mute(): void; range(): void;
    restart?(): void; howTo?(): void; resetTips?(): void;
  }): void {
    const panel = this.open_('pause', d.howTo === true);
    this.head(panel, 'Paused', undefined, `${d.depth} · ${d.scrap} scrap`);
    if (d.objective) panel.appendChild(el('div', 'scr-sub', d.objective));
    const perks = el('div', 'scr-perks', d.perks ? `Perks: ${d.perks}` : 'No perks yet');
    panel.appendChild(perks);
    if (d.prompts.length) {
      const list = el('div', 'scr-prompts');
      list.appendChild(el('div', 'scr-stat-k', 'Gun'));
      if (d.gun) list.appendChild(el('div', 'scr-gun-now', d.gun.toUpperCase()));
      if (d.feel) list.appendChild(el('div', 'scr-feel', d.feel));
      const grouped = d.cards && d.cards.some((g) => g.head !== '');
      d.prompts.forEach((p, i) => { if (i === 0 || !grouped) list.appendChild(el('div', i === 0 ? 'scr-typed' : '', i === 0 ? `TYPED · “${p}”` : `+ ${p}`)); });
      if (grouped) for (const g of d.cards!) {
        if (g.head) list.appendChild(el('div', `scr-card-group${/^YOUR\b/.test(g.head) ? ' own' : ''}`, g.head));
        for (const t of g.titles) list.appendChild(el('div', '', `+ ${t}`));
      }
      panel.appendChild(list);
    }
    if (d.howTo) this.howToPlay(panel, h.resetTips ?? null);
    const vol = el('div', 'scr-volume');
    for (const ch of ['master', 'music', 'sfx'] as const) {
      const lab = el('label', 'scr-slider');
      lab.appendChild(el('span', '', ch === 'sfx' ? 'Effects' : ch[0]!.toUpperCase() + ch.slice(1)));
      const r = el('input');
      r.type = 'range'; r.min = '0'; r.max = '100'; r.value = `${Math.round(d.volume[ch] * 100)}`;
      r.addEventListener('input', () => h.volume(ch, Number(r.value) / 100));
      r.addEventListener('pointerdown', (e) => e.stopPropagation());
      r.addEventListener('mousedown', (e) => e.stopPropagation());
      lab.appendChild(r);
      vol.appendChild(lab);
    }
    panel.appendChild(vol);
    const more = el('div', 'scr-row');
    if (h.howTo) more.appendChild(this.button(d.howTo ? 'Hide help' : 'Help', h.howTo, { key: 'h' }));
    if (h.restart) more.appendChild(this.button('Restart', h.restart, { key: 'n' }));
    more.appendChild(this.button(d.volume.muted ? 'Unmute' : 'Mute', h.mute, { key: 'm' }));
    more.appendChild(this.button('Range', h.range, { key: '`', quiet: true }));
    more.appendChild(this.button('Quit', h.abandon, { key: 'q', back: true }));
    panel.appendChild(more);
    const row = el('div', 'scr-row scr-actions');
    row.appendChild(el('div', 'scr-keys', ''));
    row.appendChild(this.button('Resume', h.resume, { key: 'Enter', quiet: true, cls: 'go' }));
    panel.appendChild(row);
    // Esc again resumes, as it paused.
    this.keys.Escape = this.keys.Enter!;
  }

  // ---------------------------------------------------------------- run end

  runEnd(v: RunEndView, card: HTMLElement | null, h: { again(): void; hangar(): void }): void {
    const panel = this.open_(v.title === 'Victory' ? 'victory' : 'runend', true);
    this.head(panel, v.title, `${v.depth} · ${v.score} pts · ${v.kills} kills`);
    if (card) { const c = el('div', 'scr-cardimg'); c.appendChild(card); panel.appendChild(c); }
    // Beside the card: the records, the XP and what the run unlocked (scr-endside); the build recap under both.
    const side = el('div', 'scr-endside');
    panel.appendChild(side);
    // The build recap, worth a screenshot: the gun, every pick as a chip, kills, time, score.
    if (v.recap) {
      const rc = el('div', 'scr-box scr-recap');
      rc.appendChild(el('div', 'scr-recap-gun', v.recap.gun));
      if (v.recap.feel) rc.appendChild(el('div', 'scr-feel', v.recap.feel));
      // The words the player typed, whole, under the gun's name now (picks may have changed its frame).
      rc.appendChild(el('div', 'scr-typed', `TYPED · ${v.recap.typed}`));
      const chips = el('div', 'scr-news-chips');
      // The gun's own cards (YOUR FRIDGE) lead, under their tag; the rest follow.
      if (v.recap.groups) for (const g of v.recap.groups) {
        if (g.head) chips.appendChild(el('span', `scr-chip-head${/^YOUR\b/.test(g.head) ? ' own' : ''}`, g.head));
        for (const p of g.titles) chips.appendChild(el('span', `scr-news-chip${/^YOUR\b/.test(g.head) ? ' own' : ''}`, p));
      } else for (const p of v.recap.picks) chips.appendChild(el('span', 'scr-news-chip', p));
      rc.appendChild(chips);
      rc.appendChild(el('div', 'scr-recap-nums', v.recap.line));
      panel.appendChild(rc);
    }
    const cols = el('div', 'scr-cols');
    if (v.record) side.appendChild(el('div', 'scr-record', v.record));
    if (v.beat && v.beat.length) side.appendChild(el('div', 'scr-record', v.beat.join(' · ')));
    const xp = el('div', 'scr-box');
    xp.appendChild(el('div', 'scr-box-title', `+${v.xp.total + v.xp.challengeXp} XP`));
    xp.appendChild(el('div', 'scr-hint', 'Levels unlock chips'));
    const bar = el('div', 'scr-level');
    const label = el('div', 'scr-level-label', `Level ${v.level.after}`);
    bar.appendChild(label);
    const track = el('div', 'scr-bar');
    const fill = el('div', 'scr-bar-fill');
    const pctOf = (into: number, need: number) => `${need > 0 ? Math.round((100 * into) / need) : 100}%`;
    track.appendChild(fill);
    bar.appendChild(track);
    const next = el('div', 'scr-next', v.nextUnlock ? `Next · ${v.nextUnlock}` : '');
    // The XP lines side by side (wrapping), so the unlocks below still fit a short window.
    const xl = el('div', 'scr-xplines');
    xp.appendChild(xl);
    if (v.reveal.length === 0) {
      for (const l of v.xp.lines) xl.appendChild(el('div', 'scr-line', `${l.label} · +${l.xp}`));
      if (v.xp.challengeXp) xl.appendChild(el('div', 'scr-line', `Achievements · +${v.xp.challengeXp}`));
      fill.style.width = pctOf(v.level.into, v.level.need);
      xp.append(bar, next);
    } else {
      // The level-up reveal: each XP line appears and moves the bar; a level crossed fills it, pops the level and starts it again.
      const lines = v.reveal.map((st) => {
        const d = el('div', 'scr-line scr-reveal', `${st.label} · +${st.xp}`);
        xl.appendChild(d);
        return d;
      });
      xp.append(bar, next);
      next.style.opacity = '0';
      const first = v.reveal[0]!;
      label.textContent = `Level ${first.from.level}`;
      fill.style.transition = 'none';
      fill.style.width = pctOf(first.from.into, first.from.need);
      void fill.offsetWidth;
      fill.style.transition = '';
      let i = 0;
      let stung = false;
      const step = () => {
        const st = v.reveal[i];
        // The end: the bar settles on the career's level after the run (never the stale one from before it).
        if (!st) { label.textContent = `Level ${v.level.after}`; fill.style.width = pctOf(v.level.into, v.level.need); next.style.opacity = '1'; return; }
        lines[i]!.classList.add('on');
        if (st.levelUps.length > 0) {
          fill.style.width = '100%';
          this.revealTimer = setTimeout(() => {
            label.textContent = `Level ${st.to.level}`;
            label.classList.add('up');
            label.animate([{ transform: 'scale(1.35)', color: '#7aff8a' }, { transform: 'none' }], { duration: 500, easing: 'ease-out' });
            // One quiet sting for the whole reveal, however many levels it crosses.
            if (!stung) { stung = true; this.sound.levelUp(); }
            fill.style.transition = 'none';
            fill.style.width = '0%';
            void fill.offsetWidth;
            fill.style.transition = '';
            fill.style.width = pctOf(st.to.into, st.to.need);
            i++;
            this.revealTimer = setTimeout(step, 700);
          }, 650);
        } else {
          fill.style.width = pctOf(st.to.into, st.to.need);
          i++;
          this.revealTimer = setTimeout(step, 450);
        }
      };
      this.revealTimer = setTimeout(step, 350);
    }
    cols.appendChild(xp);
    // What the run opened, kept to a few lines that fit: the levels crossed, the things unlocked as chips, the rest counted.
    const nv = runNews(v);
    if (nv.lines.length || nv.unlocks.length) {
      const news = el('div', 'scr-box scr-news');
      news.appendChild(el('div', 'scr-box-title', 'Unlocked'));
      for (const t of nv.lines) news.appendChild(el('div', 'scr-line hot', t));
      if (nv.unlocks.length) {
        const chips = el('div', 'scr-news-chips');
        for (const u of nv.unlocks) chips.appendChild(el('span', 'scr-news-chip', u));
        news.appendChild(chips);
      }
      if (nv.more > 0) news.appendChild(el('div', 'scr-line dim', `+${nv.more} MORE · IN THE HANGAR`));
      cols.appendChild(news);
    }
    side.appendChild(cols);
    this.footer(panel, '', { label: 'Hangar', f: h.hangar }, { label: 'New run', f: h.again });
    this.keys.h = this.keys.Escape!;
    if (v.levelUps.length && v.reveal.length === 0) this.sound.levelUp();
  }

  // ---------------------------------------------------------------- hangar

  hangar(v: HangarView, x: HangarExtras, h: HangarHandlers, tip: ScreenHint | null): void {
    if (v.newPilot) { this.hero(h); return; }
    const panel = this.open_('hangar', true);
    const top = el('div', 'scr-hangar-top');
    top.appendChild(el('div', 'scr-title', 'TYPE ANY GUN'));
    const lv = el('div', 'scr-level');
    lv.appendChild(el('div', 'scr-level-label', `Level ${v.level}${v.nextUnlock ? ` · next ${v.nextUnlock}` : ''}`));
    const track = el('div', 'scr-bar');
    const fill = el('div', 'scr-bar-fill');
    fill.style.width = `${v.need > 0 ? Math.round((100 * v.into) / v.need) : 100}%`;
    track.appendChild(fill);
    lv.appendChild(track);
    lv.appendChild(el('div', 'scr-hint', v.need > 0 ? `${v.into} / ${v.need} XP` : 'Max level'));
    top.appendChild(lv);
    const go = el('div', 'scr-go');
    go.appendChild(this.button('Start', h.start, { key: 'Enter', cls: 'go' }));
    top.appendChild(go);
    panel.appendChild(top);
    if (x.records) panel.appendChild(el('div', 'scr-records', x.records));

    const tabs = el('div', 'scr-tabs');
    const tabList: [HangarTab, string, boolean][] = [
      ['loadout', 'Loadout', true], ['locker', 'Locker', v.features.locker], ['challenges', 'Achievements', v.features.challenges],
      ['stats', 'Stats', true], ['daily', 'Daily', v.features.daily],
    ];
    tabList.forEach(([t, label, ok], i) => {
      const why = ok ? null : lockReason(t, v.level) ?? 'LOCKED';
      const b = this.button(label + (x.newBadges[t] ? ' •' : ''), () => h.tab(t), { key: `F${i + 1}`, cls: `tab${x.tab === t ? ' on' : ''}`, disabled: why });
      // A locked tab says on itself when it opens (LV 2), not with a padlock and a hidden tooltip.
      const at = ok ? null : lockLabel(t, v.level);
      if (at) b.appendChild(el('span', 'scr-tab-lock', at));
      tabs.appendChild(b);
    });
    // Why the locked tabs are locked, said once under the tabs (a tooltip alone is never seen).
    const reasons = tabList.filter(([, , ok]) => !ok).map(([t]) => lockReason(t, v.level)).filter((r): r is string => !!r);
    if (reasons.length) tabs.appendChild(el('div', 'scr-tab-why', reasons[0]!));
    // Tabs also cycle with Tab.
    const open = tabList.filter(([, , ok]) => ok).map(([t]) => t);
    this.keys.Tab = () => { this.sound.click(); h.tab(open[(open.indexOf(x.tab) + 1) % open.length]!); };
    panel.appendChild(tabs);

    const body = el('div', 'scr-tab-body');
    if (x.tab === 'loadout') this.loadoutTab(body, v, x, h);
    else if (x.tab === 'locker') this.lockerTab(body, x.locker, h);
    else if (x.tab === 'challenges') this.challengesTab(body, x.challenges);
    else if (x.tab === 'stats') {
      const g = el('div', 'scr-statgrid');
      for (const [k, val] of x.stats) g.append(el('div', 'k', k), el('div', 'v', val));
      body.appendChild(g);
      // The records board's last runs, newest first.
      if (x.recent && x.recent.length) {
        body.appendChild(el('div', 'scr-box-title', 'LAST RUNS'));
        const list = el('div', 'scr-board scr-lastruns');
        for (const l of x.recent) list.appendChild(el('div', 'scr-line', l));
        body.appendChild(list);
      }
    } else if (x.tab === 'daily' && x.daily) {
      // The day's gun and map are the same for everyone, offline: the date picks them.
      body.appendChild(el('div', 'scr-box-title', x.daily.gun ? `DAILY · ${x.daily.gun.toUpperCase()}` : `Daily ${x.daily.date}`));
      body.appendChild(el('div', 'scr-sub', `${x.daily.date} · ${x.daily.twist.toUpperCase()} · ${x.daily.blurb.toUpperCase()}${typeof x.daily.best === 'number' ? ` · BEST ${x.daily.best}` : ''}`));
      const list = el('div', 'scr-board');
      const rb = x.daily.ranked;
      if (rb) {
        // The ranked board: today's runs with their times, then the bests to chase.
        if (!rb.today.length) list.appendChild(el('div', 'scr-hint', DAILY_EMPTY));
        for (const e of rb.today) list.appendChild(el('div', 'scr-line', `${e.rank}. ${e.score} · Act ${ROMAN_ACT[e.act] ?? e.act} · ${e.time} · ${e.gun}`));
        const meta = dailyMetaLine(rb);
        if (meta) list.appendChild(el('div', 'scr-hint', meta));
      } else {
        if (!x.daily.board.length) list.appendChild(el('div', 'scr-hint', DAILY_EMPTY));
        x.daily.board.forEach((e, i) => list.appendChild(el('div', 'scr-line', `${i + 1}. ${e.score} · ${e.depth} · ${e.gun}`)));
      }
      body.appendChild(list);
      body.appendChild(this.button('Play daily', h.daily, { key: 'd' }));
    }
    panel.appendChild(body);
    if (x.error) panel.insertBefore(el('div', 'scr-error', x.error), tabs);
    // The first-time note sits under the top row, before the tabs.
    if (tip) { const holder = el('div', ''); this.hintBox(holder, tip); panel.insertBefore(holder, tabs); }
  }

  /**
   * The first thing a new pilot sees: the title, one sentence of what this is, and one big
   * call to action. Chips, tiers and tabs wait until the first run is over.
   */
  private hero(h: HangarHandlers): void {
    const panel = this.open_('hero');
    panel.appendChild(el('div', 'scr-title scr-hero-title', 'Type Any Gun'));
    panel.appendChild(el('div', 'scr-hero-line', 'Type any gun · fight with it · pick a change after each fight'));
    const eg = el('div', 'scr-hero-eg');
    for (const t of ['“a shotgun that fires bees”', '“bouncy freezing minigun”', '“sniper that swaps places with what it hits”']) eg.appendChild(el('span', '', t));
    panel.appendChild(eg);
    const row = el('div', 'scr-row big scr-hero-go');
    row.appendChild(this.button('Start', h.start, { key: 'Enter', cls: 'go' }));
    panel.appendChild(row);
  }

  private loadoutTab(body: HTMLElement, v: HangarView, x: HangarExtras, h: HangarHandlers): void {
    // Chips on the left; the start bonus and the difficulty beside them, so the whole tab fits a 1024×576 window.
    const wrap = el('div', 'scr-loadout');
    const left = el('div', 'scr-loadout-chips');
    wrap.appendChild(left);
    body.appendChild(wrap);
    body = left;
    body.appendChild(el('div', 'scr-hint', 'Chips · bonuses for every run · click to equip'));
    const meter = el('div', 'scr-slots');
    meter.appendChild(el('span', '', 'Chips '));
    for (let i = 0; i < Math.max(v.slots, v.used); i++) meter.appendChild(el('i', `${i < v.used ? 'on' : ''}${i >= v.slots ? ' over' : ''}`));
    meter.appendChild(el('span', '', ` ${v.used}/${v.slots}`));
    if (v.overclock.available) meter.appendChild(this.button(v.overclock.on ? 'Overclock ON' : 'Overclock', h.overclock, { key: 'o', cls: 'small' }));
    body.appendChild(meter);
    const grid = el('div', 'scr-chips');
    for (const c of v.chips) {
      const b = el('button', `scr-chip${c.equipped ? ' on' : ''}${c.lockedUntil !== null ? ' locked' : ''}`);
      b.type = 'button';
      b.append(el('div', 'scr-chip-name', c.name), el('div', 'scr-chip-cost', '▮'.repeat(c.cost)), el('div', 'scr-chip-blurb', c.lockedUntil === null ? c.blurb : c.lockedUntil === 0 ? 'Achievement reward' : `Level ${c.lockedUntil}`));
      b.title = `${c.name} · ${c.blurb}`;
      if (c.lockedUntil !== null) b.disabled = true;
      b.addEventListener('click', (e) => { e.stopPropagation(); if (c.equipped) this.sound.back(); else this.sound.click(); h.chip(c.id); });
      grid.appendChild(b);
    }
    body.appendChild(grid);
    const cols = el('div', 'scr-cols scr-loadout-side');
    const bonus = el('div', 'scr-box');
    bonus.appendChild(el('div', 'scr-box-title', 'Start bonus'));
    const bonusGrid = el('div', 'scr-optgrid');
    bonus.appendChild(bonusGrid);
    for (const b of v.bonuses) {
      const btn = this.button(b.name, () => h.bonus(b.id), { cls: `opt${b.on ? ' on' : ''}` });
      btn.title = b.blurb;
      bonusGrid.appendChild(btn);
    }
    const onBonus = v.bonuses.find((b) => b.on);
    if (onBonus && onBonus.blurb && onBonus.id !== null) bonus.appendChild(el('div', 'scr-line dim scr-opt-note', onBonus.blurb));
    const tiers = el('div', 'scr-box');
    tiers.appendChild(el('div', 'scr-box-title', 'Heat · win to raise it'));
    const tierGrid = el('div', 'scr-optgrid scr-tiers');
    tiers.appendChild(tierGrid);
    for (const t of v.tiers) {
      const d = tierDetails(t.level);
      const btn = this.button(`HEAT ${t.level}`, () => h.tier(t.level), { cls: `opt scr-tier${t.on ? ' on' : ''}`, disabled: t.locked ? `WIN ON HEAT ${t.level - 1}` : null });
      // Exactly what this tier adds, in caps, on the same line (a locked one is dimmed; the pay line under the list says how the next opens).
      btn.appendChild(el('span', 'scr-tier-pay', HEAT_SAY[t.level] ?? ''));
      btn.title = [t.locked ? d.unlock : d.payLine, d.twist, ...d.keeps].filter(Boolean).join('\n');
      tierGrid.appendChild(btn);
    }
    const on = v.tiers.find((t) => t.on);
    if (on) {
      // The picked tier, in full: its twist, what it keeps from below, what it pays.
      const d = tierDetails(on.level);
      const box = el('div', 'scr-tier-detail');
      // The whole run on this tier: every tier below folded in, exact numbers.
      if (on.level > 0) box.appendChild(el('div', 'scr-line', heatRunLine(on.level)));
      box.appendChild(el('div', 'scr-line hot', `${d.payLine.toUpperCase()} · WIN TO OPEN HEAT ${on.level + 1}`));
      tiers.appendChild(box);
    }
    cols.append(bonus, tiers);
    wrap.appendChild(cols);
    void x;
  }

  private lockerTab(body: HTMLElement, locker: readonly LockerEntry[], h: HangarHandlers): void {
    if (!locker.length) { body.appendChild(el('div', 'scr-hint', 'Empty · finish a run to keep its gun')); return; }
    const list = el('div', 'scr-locker');
    for (const e of locker) {
      const row = el('div', `scr-locker-row${e.pinned ? ' pinned' : ''}`);
      row.append(el('div', 'name', e.name), el('div', 'prompts', e.prompts.join(' → ')),
        el('div', 'meta', `best ${e.bestScore} · ${depthText(e.bestDepth)} · ${e.runs} runs${e.wins ? ` · ${e.wins} wins` : ''}`));
      row.appendChild(this.button(e.pinned ? 'Unpin' : 'Pin', () => h.pin(e), { cls: 'small' }));
      row.appendChild(this.button('Play', () => h.play(e), { cls: 'small' }));
      list.appendChild(row);
    }
    body.appendChild(list);
  }

  private challengesTab(body: HTMLElement, cs: readonly ChallengeView[]): void {
    const list = el('div', 'scr-challenges scr-scrollbox');
    for (const c of cs) {
      const row = el('div', `scr-challenge${c.done ? ' done' : ''}`);
      row.append(el('div', 'name', `${c.done ? '✓ ' : ''}${c.name}`), el('div', 'desc', c.desc),
        el('div', 'meta', [`${c.xp} XP`, c.reward ?? '', c.progress ?? ''].filter(Boolean).join(' · ')));
      list.appendChild(row);
    }
    body.appendChild(list);
  }
}
