// The screens over the arena, plain DOM in the HUD's style (styles in index.html,
// `.scr-*`): the hangar between runs, and between rooms the act map, the perk draft
// (shown while a change builds), the workshop, the rest and the cache; the pause
// panel with the volume sliders; the run-end sequence and the victory screen. Plus
// three small HUD lines: the challenge objective, the tutorial prompt and a toast.
//
// Every screen works with the mouse and the keyboard: number keys pick the
// numbered options, letters are shown on their buttons, Escape goes back where
// that means something. What each screen shows comes from screenmodel.ts; what a
// choice does is the caller's (main.ts) handler.

import type { ChallengeView, DraftView, HangarView, MapNodeView, MapView, PerkCard, RunEndView, ShopItem, WorkshopView } from './screenmodel';
import { cacheReveal, countUp, depthText } from './screenmodel';
import type { EventView } from './eventview';
import type { BudgetPanel } from './hudmodel';
import { budgetNodes } from './hud';
import { lockReason, tierDetails, type DailyBoardView } from './progress/index';

const ROMAN_ACT = ['', 'I', 'II', 'III'] as const;
import type { LockerEntry } from './progress/index';

export interface ScreenSound { click(): void; back(): void; perk(): void; levelUp(): void }

type Keys = Record<string, () => void>;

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
  return blurb.replace(/^Challenge:\s*/, '').split(' · ')[0]!.trim();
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
  daily: { date: string; twist: string; blurb: string; board: { score: number; depth: string; gun: string }[]; ranked?: DailyBoardView | null } | null;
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
      if (t && (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text')) return;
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
  }

  /** One line over the HUD: the room's objective and its progress (null hides it). */
  objective(text: string | null, status: 'active' | 'won' | 'failed' = 'active'): void {
    this.objectiveEl.hidden = text === null;
    if (text !== null && this.objectiveEl.textContent !== text) this.objectiveEl.textContent = text;
    this.objectiveEl.className = `scr-objective ${status}`;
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

  private open_(name: string, wide = false): HTMLDivElement {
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
    if (opts.key) b.appendChild(el('span', 'scr-key', opts.key.length === 1 ? opts.key.toUpperCase() : opts.key));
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
    b.appendChild(el('div', 'scr-card-rarity', c.rarity.toUpperCase() + (c.defining ? ' · BUILD' : '')));
    b.appendChild(el('div', 'scr-card-name', c.name));
    b.appendChild(el('div', 'scr-card-blurb', c.blurb));
    const meta = [c.category, c.stacks ? `owned ${c.stacks}` : '', c.feeds ? `feeds ${c.feeds}` : ''].filter(Boolean).join(' · ');
    b.appendChild(el('div', 'scr-card-meta', meta));
    if (foot) b.appendChild(el('div', 'scr-card-foot', foot));
    const go = () => { if (!b.disabled) f(); };
    if (disabled) { b.disabled = true; b.title = disabled; b.appendChild(el('div', 'scr-card-why', disabled)); }
    b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    this.keys[key] = go;
    return b;
  }

  private head(panel: HTMLElement, title: string, sub?: string): void {
    panel.appendChild(el('div', 'scr-title', title));
    if (sub) panel.appendChild(el('div', 'scr-sub', sub));
  }

  private stats(panel: HTMLElement, pips: number, maxPips: number, scrap: number, extra = ''): void {
    const row = el('div', 'scr-stats');
    const p = el('span', 'scr-pips');
    for (let i = 0; i < maxPips; i++) p.appendChild(el('i', i < pips ? 'on' : ''));
    row.append(p, el('span', 'scr-scrap', `${scrap} scrap`));
    if (extra) row.appendChild(el('span', 'scr-extra', extra));
    panel.appendChild(row);
  }

  // ---------------------------------------------------------------- between rooms

  map(v: MapView, h: { pick(id: string): void; boss(): void }, tip: string | null): void {
    const panel = this.open_('map', true);
    this.head(panel, v.title, v.biomeBlurb);
    this.stats(panel, v.pips, v.maxPips, v.scrap, v.perks);
    const grid = el('div', 'scr-map');
    let n = 0;
    v.steps.forEach((row, i) => {
      const col = el('div', 'scr-map-col');
      col.appendChild(el('div', 'scr-map-step', `${i + 1}`));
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
        } else b.disabled = true;
        b.append(el('div', 'scr-node-glyph', node.glyph), el('div', 'scr-node-label', node.label));
        b.title = [node.blurb, ...node.mods].join(' · ');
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
        // The room's modifiers, on the card (choices and the open road ahead).
        if (node.mods.length && live) b.appendChild(el('div', 'scr-node-mods', node.mods.join(' · ')));
        col.appendChild(b);
      }
      grid.appendChild(col);
    });
    const bossCol = el('div', 'scr-map-col boss');
    bossCol.appendChild(el('div', 'scr-map-step', 'BOSS'));
    const bb = el('button', `scr-node boss ${v.boss.next ? 'choice' : 'open'}`);
    bb.type = 'button';
    bb.append(el('div', 'scr-node-glyph', '♛'), el('div', 'scr-node-label', v.boss.name), el('div', 'scr-node-blurb', v.boss.title));
    if (v.boss.next) {
      bb.prepend(el('span', 'scr-key', 'Enter'));
      const go = () => { this.sound.click(); h.boss(); };
      bb.addEventListener('click', (e) => { e.stopPropagation(); go(); });
      this.keys.Enter = go;
      this.keys['1'] = go;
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
    panel.appendChild(el('div', 'scr-hint', v.boss.next ? 'The boss is next.' : 'Pick the next room (number keys or click).'));
    if (tip) panel.appendChild(el('div', 'scr-tip', tip));
  }

  /** An event (eventview.ts EventView): its scene, the run's pips and scrap, one button per option (number keys; the last walks away). */
  event(v: EventView, choose: (i: number) => void): void {
    const panel = this.open_('event');
    this.head(panel, v.title, v.text);
    this.stats(panel, v.pips, v.maxPips, v.scrap, v.curses);
    const row = el('div', 'scr-row big');
    v.options.forEach((o, i) => {
      row.appendChild(this.button(o.label, () => choose(i), { key: String(i + 1), disabled: o.why, back: i === v.options.length - 1 }));
    });
    panel.appendChild(row);
  }

  /**
   * The perk draft. `readback` (the gun's budget panel, hud.lastBudget) shows what the game read from the words
   * typed, what each idea cost and what an edit changed, next to the cards: null while a change still builds.
   */
  draft(v: DraftView, h: { pick(id: string): void; reroll(): void; skip(): void }, building: boolean, tip: string | null, readback: BudgetPanel | null = null): void {
    const panel = this.open_('draft', true);
    this.head(panel, v.header, 'It lasts the whole run.');
    if (building || readback) {
      const rb = el('div', 'scr-readback');
      rb.appendChild(el('div', 'scr-box-title', building ? 'Your change is building…' : 'Your gun, as the game read it'));
      if (readback && !building) {
        const body = el('div', 'hud-budget open');
        body.append(...budgetNodes(readback, 4));
        rb.appendChild(body);
      } else rb.appendChild(el('div', 'scr-hint', 'Pick a perk meanwhile: the readback shows here when it is built.'));
      panel.appendChild(rb);
    }
    const row = el('div', 'scr-cards scr-cards-3');
    v.cards.forEach((c, i) => row.appendChild(this.card(c, `${i + 1}`, () => { this.sound.perk(); h.pick(c.id); })));
    panel.appendChild(row);
    if (tip) panel.appendChild(el('div', 'scr-tip', tip));
    const btns = el('div', 'scr-row scr-actions');
    btns.appendChild(this.button(`Reroll (${v.rerolls} free)`, h.reroll, { key: 'r', disabled: v.rerolls > 0 ? null : 'No free rerolls' }));
    btns.appendChild(this.button(`Skip (+${v.skipScrap} scrap)`, h.skip, { key: 's', back: true }));
    panel.appendChild(btns);
  }

  workshop(v: WorkshopView, h: { buy(i: ShopItem): void; leave(): void }, tip: string | null): void {
    const panel = this.open_('workshop', true);
    this.head(panel, 'Workshop', 'Spend scrap. Prices rise each act.');
    this.stats(panel, v.pips, v.maxPips, v.scrap);
    const shelf = el('div', v.items.filter((it) => it.card).length === 3 ? 'scr-cards scr-cards-3' : 'scr-cards');
    let n = 0;
    for (const it of v.items) if (it.card) shelf.appendChild(this.card(it.card, `${++n}`, () => h.buy(it), `${it.price} scrap`, it.why));
    panel.appendChild(shelf);
    const svc = el('div', 'scr-row');
    for (const it of v.items) {
      if (it.card) continue;
      svc.appendChild(this.button(`${it.label} · ${it.price}`, () => h.buy(it), { key: `${++n}`, disabled: it.why, cls: 'svc' }));
    }
    panel.appendChild(svc);
    // The tip above the way out: the Leave row is the panel's last child, so it stays in view (sticky) on a short window.
    if (tip) panel.appendChild(el('div', 'scr-tip', tip));
    const out = el('div', 'scr-row scr-actions');
    out.appendChild(this.button('Leave', h.leave, { key: 'Escape', back: true, cls: 'go' }));
    this.keys.Enter = this.keys.Escape!;
    panel.appendChild(out);
  }

  rest(v: { heal: number; pips: number; maxPips: number; scrap: number }, h: { heal(): void; fortify(): void }): void {
    const panel = this.open_('rest');
    this.head(panel, 'Rest', 'A quiet room. Take one.');
    this.stats(panel, v.pips, v.maxPips, v.scrap);
    const row = el('div', 'scr-row big');
    row.appendChild(this.button(`Patch up · +${v.heal} pips`, h.heal, { key: '1', disabled: v.pips >= v.maxPips ? 'Already full' : null }));
    row.appendChild(this.button('Reinforce · +1 max pip', h.fortify, { key: '2' }));
    panel.appendChild(row);
  }

  /** The cache: the crate opens, its scrap counts up, then the perk inside shows (screenmodel.cacheReveal); the button goes on to the pick. */
  cache(v: { scrap: number; perk: string | null }, h: { leave(): void }): void {
    const r = cacheReveal(v);
    const panel = this.open_('cache');
    this.head(panel, 'Cache', 'A locked crate, no guards.');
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
    const row = el('div', 'scr-row');
    row.appendChild(this.button(r.button, h.leave, { key: 'Enter', cls: r.perk ? 'go' : '' }));
    this.keys['1'] = this.keys.Enter!;
    panel.appendChild(row);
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

  pause(d: {
    depth: string; scrap: number; perks: string; prompts: readonly string[]; objective: string | null;
    volume: { master: number; music: number; sfx: number; muted: boolean };
  }, h: { resume(): void; abandon(): void; volume(ch: 'master' | 'music' | 'sfx', v: number): void; mute(): void; range(): void }): void {
    const panel = this.open_('pause');
    this.head(panel, 'Paused', `${d.depth} · ${d.scrap} scrap`);
    if (d.objective) panel.appendChild(el('div', 'scr-sub', d.objective));
    const perks = el('div', 'scr-perks', d.perks ? `Perks: ${d.perks}` : 'No perks yet');
    panel.appendChild(perks);
    if (d.prompts.length) {
      const list = el('div', 'scr-prompts');
      d.prompts.forEach((p, i) => list.appendChild(el('div', '', i === 0 ? `“${p}”` : `+ ${p}`)));
      panel.appendChild(list);
    }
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
    const row = el('div', 'scr-row');
    row.appendChild(this.button('Resume', h.resume, { key: 'Enter', quiet: true }));
    row.appendChild(this.button(d.volume.muted ? 'Unmute' : 'Mute', h.mute, { key: 'm' }));
    row.appendChild(this.button('Practice range', h.range, { key: '`', quiet: true }));
    row.appendChild(this.button('Abandon run', h.abandon, { key: 'q', back: true }));
    panel.appendChild(row);
    panel.appendChild(el('div', 'scr-hint', 'Click the arena or press Enter to play'));
  }

  // ---------------------------------------------------------------- run end

  runEnd(v: RunEndView, card: HTMLElement | null, h: { again(): void; hangar(): void }): void {
    const panel = this.open_(v.title === 'Victory' ? 'victory' : 'runend', true);
    this.head(panel, v.title, `${v.depth} · ${v.score} points · ${v.kills} kills`);
    if (card) { const c = el('div', 'scr-cardimg'); c.appendChild(card); panel.appendChild(c); }
    const cols = el('div', 'scr-cols');
    if (v.record) panel.appendChild(el('div', 'scr-record', v.record));
    const xp = el('div', 'scr-box');
    xp.appendChild(el('div', 'scr-box-title', `+${v.xp.total + v.xp.challengeXp} XP`));
    const bar = el('div', 'scr-level');
    const label = el('div', 'scr-level-label', `Level ${v.level.after}`);
    bar.appendChild(label);
    const track = el('div', 'scr-bar');
    const fill = el('div', 'scr-bar-fill');
    const pctOf = (into: number, need: number) => `${need > 0 ? Math.round((100 * into) / need) : 100}%`;
    track.appendChild(fill);
    bar.appendChild(track);
    const next = el('div', 'scr-next', v.nextUnlock ? `Next: ${v.nextUnlock}` : '');
    if (v.reveal.length === 0) {
      for (const l of v.xp.lines) xp.appendChild(el('div', 'scr-line', `${l.label} · +${l.xp}`));
      if (v.xp.challengeXp) xp.appendChild(el('div', 'scr-line', `Challenges · +${v.xp.challengeXp}`));
      fill.style.width = pctOf(v.level.into, v.level.need);
      xp.append(bar, next);
    } else {
      // The level-up reveal: each XP line appears and moves the bar; a level crossed fills it, pops the level and starts it again.
      const lines = v.reveal.map((st) => {
        const d = el('div', 'scr-line scr-reveal', `${st.label} · +${st.xp}`);
        xp.appendChild(d);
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
    const news = el('div', 'scr-box');
    const items: string[] = [];
    for (const u of v.levelUps) items.push(`LEVEL ${u.level}${u.unlocks.length ? ` — ${u.unlocks.join(', ')}` : ''}`);
    for (const c of v.challenges) items.push(`Challenge: ${c.name} (+${c.xp} XP${c.reward ? `, ${c.reward}` : ''})`);
    if (v.newTier) items.push(v.newTier);
    if (v.dailyRank) items.push(v.dailyRank);
    if (items.length) {
      news.appendChild(el('div', 'scr-box-title', 'Unlocked'));
      for (const t of items) news.appendChild(el('div', 'scr-line hot', t));
      cols.appendChild(news);
    }
    panel.appendChild(cols);
    const row = el('div', 'scr-row');
    row.appendChild(this.button('New run', h.again, { key: 'Enter' }));
    row.appendChild(this.button('Hangar', h.hangar, { key: 'h', back: true }));
    panel.appendChild(row);
    if (v.levelUps.length && v.reveal.length === 0) this.sound.levelUp();
  }

  // ---------------------------------------------------------------- hangar

  hangar(v: HangarView, x: HangarExtras, h: HangarHandlers, tip: string | null): void {
    if (v.newPilot) { this.hero(h); return; }
    const panel = this.open_('hangar', true);
    const top = el('div', 'scr-hangar-top');
    top.appendChild(el('div', 'scr-title', 'TYPE ANY GUN'));
    const lv = el('div', 'scr-level');
    lv.appendChild(el('div', 'scr-level-label', `Pilot level ${v.level}${v.nextUnlock ? ` · next: ${v.nextUnlock}` : ''}`));
    const track = el('div', 'scr-bar');
    const fill = el('div', 'scr-bar-fill');
    fill.style.width = `${v.need > 0 ? Math.round((100 * v.into) / v.need) : 100}%`;
    track.appendChild(fill);
    lv.appendChild(track);
    lv.appendChild(el('div', 'scr-hint', v.need > 0 ? `${v.into} / ${v.need} XP` : 'Max level'));
    top.appendChild(lv);
    const go = el('div', 'scr-go');
    go.appendChild(this.button('Start run', h.start, { key: 'Enter', cls: 'go' }));
    top.appendChild(go);
    panel.appendChild(top);

    const tabs = el('div', 'scr-tabs');
    const tabList: [HangarTab, string, boolean][] = [
      ['loadout', 'Loadout', true], ['locker', 'Locker', v.features.locker], ['challenges', 'Challenges', v.features.challenges],
      ['stats', 'Stats', true], ['daily', 'Daily', v.features.daily],
    ];
    tabList.forEach(([t, label, ok], i) => {
      const why = ok ? null : lockReason(t, v.level) ?? 'Unlocks with pilot level';
      const b = this.button(label + (x.newBadges[t] ? ' •' : ''), () => h.tab(t), { key: `F${i + 1}`, cls: `tab${x.tab === t ? ' on' : ''}`, disabled: why });
      if (why) b.appendChild(el('span', 'scr-tab-lock', '🔒'));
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
    } else if (x.tab === 'daily' && x.daily) {
      body.appendChild(el('div', 'scr-box-title', `Daily ${x.daily.date} · ${x.daily.twist}`));
      body.appendChild(el('div', 'scr-sub', `${x.daily.blurb}. Tier 0, the same seed for everyone today.`));
      const list = el('div', 'scr-board');
      const rb = x.daily.ranked;
      if (rb) {
        // The ranked board: today's runs with their times, then the bests to chase.
        if (!rb.today.length) list.appendChild(el('div', 'scr-hint', 'No runs today yet.'));
        for (const e of rb.today) list.appendChild(el('div', 'scr-line', `${e.rank}. ${e.score} · Act ${ROMAN_ACT[e.act] ?? e.act} · ${e.time} · ${e.gun}`));
        const meta: string[] = [];
        if (rb.target) meta.push(`Beat ${rb.target.label.toLowerCase()}: ${rb.target.score}`);
        if (rb.personalBest) meta.push(`Personal best ${rb.personalBest.score} (${rb.personalBest.date})`);
        if (rb.yesterdayBest) meta.push(`Yesterday ${rb.yesterdayBest.score}`);
        meta.push(`${rb.daysPlayed} day${rb.daysPlayed === 1 ? '' : 's'} played`);
        list.appendChild(el('div', 'scr-hint', meta.join(' · ')));
      } else {
        if (!x.daily.board.length) list.appendChild(el('div', 'scr-hint', 'No runs today yet.'));
        x.daily.board.forEach((e, i) => list.appendChild(el('div', 'scr-line', `${i + 1}. ${e.score} · ${e.depth} · ${e.gun}`)));
      }
      body.appendChild(list);
      body.appendChild(this.button('Play the daily', h.daily, { key: 'd' }));
    }
    panel.appendChild(body);
    if (x.error) panel.insertBefore(el('div', 'scr-error', x.error), tabs);
    if (tip) panel.appendChild(el('div', 'scr-tip', tip));
  }

  /**
   * The first thing a new pilot sees: the title, one sentence of what this is, and one big
   * call to action. Chips, tiers and tabs wait until the first run is over.
   */
  private hero(h: HangarHandlers): void {
    const panel = this.open_('hero');
    panel.appendChild(el('div', 'scr-hero-kicker', 'A first-person roguelike'));
    panel.appendChild(el('div', 'scr-title scr-hero-title', 'Type Any Gun'));
    panel.appendChild(el('div', 'scr-hero-line', 'Describe any gun in your own words and fight with it. Between rooms, type one change and watch it rebuild.'));
    const eg = el('div', 'scr-hero-eg');
    for (const t of ['“a shotgun that fires bees”', '“bouncy freezing minigun”', '“sniper that swaps places with what it hits”']) eg.appendChild(el('span', '', t));
    panel.appendChild(eg);
    const row = el('div', 'scr-row big scr-hero-go');
    row.appendChild(this.button('Type a gun and start', h.start, { key: 'Enter', cls: 'go' }));
    panel.appendChild(row);
    panel.appendChild(el('div', 'scr-hint scr-hero-keys', 'WASD move · mouse aim · Space jump · Shift dash · Enter to start'));
  }

  private loadoutTab(body: HTMLElement, v: HangarView, x: HangarExtras, h: HangarHandlers): void {
    const meter = el('div', 'scr-slots');
    meter.appendChild(el('span', '', 'Chips '));
    for (let i = 0; i < Math.max(v.slots, v.used); i++) meter.appendChild(el('i', `${i < v.used ? 'on' : ''}${i >= v.slots ? ' over' : ''}`));
    meter.appendChild(el('span', '', ` ${v.used} / ${v.slots} slots`));
    if (v.overclock.available) meter.appendChild(this.button(v.overclock.on ? 'Overclock ON' : 'Overclock', h.overclock, { key: 'o', cls: 'small' }));
    body.appendChild(meter);
    const grid = el('div', 'scr-chips');
    for (const c of v.chips) {
      const b = el('button', `scr-chip${c.equipped ? ' on' : ''}${c.lockedUntil !== null ? ' locked' : ''}`);
      b.type = 'button';
      b.append(el('div', 'scr-chip-name', c.name), el('div', 'scr-chip-cost', '▮'.repeat(c.cost)), el('div', 'scr-chip-blurb', c.lockedUntil === null ? c.blurb : c.lockedUntil === 0 ? 'A challenge reward' : `Level ${c.lockedUntil}`));
      if (c.lockedUntil !== null) b.disabled = true;
      b.addEventListener('click', (e) => { e.stopPropagation(); if (c.equipped) this.sound.back(); else this.sound.click(); h.chip(c.id); });
      grid.appendChild(b);
    }
    body.appendChild(grid);
    const cols = el('div', 'scr-cols');
    const bonus = el('div', 'scr-box');
    bonus.appendChild(el('div', 'scr-box-title', 'Start bonus'));
    for (const b of v.bonuses) {
      const btn = this.button(b.name, () => h.bonus(b.id), { cls: `opt${b.on ? ' on' : ''}` });
      btn.title = b.blurb;
      bonus.appendChild(btn);
    }
    const tiers = el('div', 'scr-box');
    tiers.appendChild(el('div', 'scr-box-title', 'Tier'));
    for (const t of v.tiers) {
      const d = tierDetails(t.level);
      const btn = this.button(`${t.level} · ${t.name}`, () => h.tier(t.level), { cls: `opt${t.on ? ' on' : ''}`, disabled: t.locked ? d.unlock || 'Win the tier below first' : null });
      btn.appendChild(el('span', 'scr-tier-pay', t.locked ? d.unlock : d.payLine));
      btn.title = [d.twist, ...d.keeps].join('\n');
      tiers.appendChild(btn);
    }
    const on = v.tiers.find((t) => t.on);
    if (on) {
      // The picked tier, in full: its twist, what it keeps from below, what it pays.
      const d = tierDetails(on.level);
      const box = el('div', 'scr-tier-detail');
      if (on.level > 0) box.appendChild(el('div', 'scr-line', `${d.name}: ${d.twist}`));
      for (const k of d.keeps) box.appendChild(el('div', 'scr-line dim', `+ ${k}`));
      box.appendChild(el('div', 'scr-line hot', d.payLine));
      tiers.appendChild(box);
    }
    cols.append(bonus, tiers);
    body.appendChild(cols);
    void x;
  }

  private lockerTab(body: HTMLElement, locker: readonly LockerEntry[], h: HangarHandlers): void {
    if (!locker.length) { body.appendChild(el('div', 'scr-hint', 'Guns you finish a run with are kept here.')); return; }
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
    const list = el('div', 'scr-challenges');
    for (const c of cs) {
      const row = el('div', `scr-challenge${c.done ? ' done' : ''}`);
      row.append(el('div', 'name', `${c.done ? '✓ ' : ''}${c.name}`), el('div', 'desc', c.desc),
        el('div', 'meta', [`${c.xp} XP`, c.reward ? `unlocks ${c.reward}` : '', c.progress ?? ''].filter(Boolean).join(' · ')));
      list.appendChild(row);
    }
    body.appendChild(list);
  }
}
