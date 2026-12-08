// The death card (Task 15): what a player screenshots when a run ends. The gun's
// name, the prompts that made it (the first in quotes, each change after a "+",
// as the HUD corner shows them), its one-line description, the room reached,
// kills and fight time, the score with the best kill combo, and in the bottom panel the gun drawn flat with its
// key numbers (gunFacts). cardLines is the text alone (pure, for tests); renderCard
// draws it on a 1200 × 675 canvas in the game's flat style, in the gun's
// colours; cardElement wraps that canvas with the restart hint and a button
// that saves it as a PNG on this machine (no network).

import { statLine } from '../recipe/statline';
import type { Recipe } from '../recipe/schema';
import { KEEP_LAST_PROMPTS, clipPrompts, depthLabel, promptLines, type RunState } from './run';

export const CARD_W = 1200;
export const CARD_H = 675;
/** Prompt lists longer than this + 1 show the first, a "+N more" line and the last CARD_MAX_PROMPTS − 1. */
export const CARD_MAX_PROMPTS = KEEP_LAST_PROMPTS + 1;
export const CARD_FOOTER = 'Type Any Gun';
export const RESTART_HINT = 'ENTER · NEW GUN';

/** m:ss of `ms` milliseconds (minutes are not wrapped into hours), never negative. */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface CardParts { name: string; prompts: string[]; description: string; stats: string; score: string; footer: string }

/** 12345 → "12,345" (no locale: the card reads the same everywhere). */
export function formatScore(n: number): string {
  const s = String(Math.max(0, Math.round(n)));
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The score line: "Score 12,345 · best combo ×7" (the combo part only once a kill chained). */
export function scoreLine(score: number, bestCombo: number): string {
  return bestCombo >= 2 ? `SCORE ${formatScore(score)} · COMBO ×${bestCombo}` : `SCORE ${formatScore(score)}`;
}

/** The card's text, by part. The time is fight time (sim seconds in rooms), not wall-clock. */
export function cardParts(s: RunState): CardParts {
  const prompts = clipPrompts(promptLines(s.prompts, []), CARD_MAX_PROMPTS - 1);
  const room = s.phase === 'won' ? 'VICTORY' : depthLabel(s.act ?? 1, s.step ?? 0).toUpperCase();
  const kills = `${s.kills} ${s.kills === 1 ? 'KILL' : 'KILLS'}`;
  return {
    name: s.recipe.look.name,
    prompts,
    description: statLine(s.recipe, 110),
    stats: `${room} · ${kills} · ${formatTime(s.fightS * 1000)}`,
    score: scoreLine(s.score ?? 0, s.bestCombo ?? 0),
    footer: CARD_FOOTER,
  };
}

/** The gun's key numbers for the card's side column: damage, fire rate, magazine and reload, what it does. */
export function gunFacts(r: Recipe): string[] {
  const e = r.emitter;
  const n = (x: number) => (x >= 10 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, ''));
  const shots = e.count > 1 ? ` × ${e.count}` : '';
  const out = [`DAMAGE ${n(r.projectile.damage)}${shots}`];
  out.push(e.kind === 'beam' || e.kind === 'stream' ? e.kind.toUpperCase() : `${n(e.rate)} SHOTS/S`);
  if (e.kind === 'charge' && e.chargeS > 0) out.push(`CHARGE ${n(e.chargeS)}S`);
  if (e.kind !== 'melee') out.push(`AMMO ${e.magazine} · RELOAD ${n(e.reloadS)}S`);
  const does = [...new Set([...r.projectile.flight.filter((f) => f !== 'straight'), ...r.rules.map((x) => x.effect.kind)])].slice(0, 3);
  if (does.length > 0) out.push(does.map((d) => d.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()).join(' · '));
  return out;
}

/** The card's text, top to bottom: name, prompts, description, room · kills · time, score, footer. */
export function cardLines(s: RunState): string[] {
  const p = cardParts(s);
  return [p.name, ...p.prompts, p.description, p.stats, p.score, p.footer];
}

// ---------------------------------------------------------------- drawing

const BG = '#1d2230';
const PANEL = '#161a24';
const TEXT = '#f2f2f2';
const CHANGE = '#9fe3a8';
const MUTED = '#9aa3b5';
const FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';

/** `hex` (#rgb or #rrggbb) mixed toward white until it reads on the dark background. */
function readable(hex: string): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);
  if (!m) return TEXT;
  const h = m[1]!.length === 3 ? m[1]!.replace(/./g, (c) => c + c) : m[1]!;
  let rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c: number[]) => (0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!) / 255;
  for (let k = 0; k < 6 && lum(rgb) < 0.45; k++) rgb = rgb.map((c) => Math.round(c + (255 - c) * 0.3));
  return `rgb(${rgb.join(', ')})`;
}

/** Width in px of `text` drawn at `px` (bold or not) in the card's font. */
export type Measure = (text: string, px: number, bold: boolean) => number;

export type CardRole = 'name' | 'first' | 'change' | 'more' | 'description' | 'stats' | 'score' | 'footer';
/** One line of text on the card: `top` is the top of its slot, `lineH` its height; the baseline is top + 0.8 × size. */
export interface CardBox { role: CardRole; text: string; x: number; top: number; size: number; lineH: number; bold: boolean }

const LEFT = 90;
const WIDTH = CARD_W - LEFT - 70;

const TOP = 50;
/** The stats panel (room · kills · time over the score): the text above it must end GAP px before its top. */
export const CARD_PANEL_TOP = CARD_H - 170;
export const CARD_PANEL_H = 104;
const PANEL_H = CARD_PANEL_H;
const GAP = 16;
const LINE = 1.3;

/**
 * Words of `text` in lines no wider than `max`; past `maxLines` the last line
 * ends in an ellipsis, and a single word wider than `max` is cut to fit.
 */
function wrap(text: string, max: number, maxLines: number, fit: (t: string) => number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (fit(next) <= max || !line) line = next;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  const out = lines.slice(0, maxLines);
  if (lines.length > maxLines) out[maxLines - 1] = `${out[maxLines - 1]}…`;
  return out.map((l) => {
    if (fit(l) <= max) return l;
    let t = l.endsWith('…') ? l.slice(0, -1) : l;
    while (t.length > 1 && fit(`${t}…`) > max) t = t.slice(0, -1);
    return `${t}…`;
  });
}

/** Lines of `text` at `px` if it fits in `maxLines` without cutting, else null. */
function wrapWhole(text: string, px: number, bold: boolean, maxLines: number, measure: Measure): string[] | null {
  const lines = wrap(text, WIDTH, Number.MAX_SAFE_INTEGER, (t) => measure(t, px, bold));
  return lines.length <= maxLines && !lines.some((l) => l.endsWith('…') && !text.endsWith('…')) ? lines : null;
}

/** Title sizes tried, largest first: one line, then two lines, before ever cutting. */
const TITLE_ONE = [64, 58, 52, 46];
const TITLE_TWO = [52, 46, 40, 36];
/** Lines the typed gun may take on the card: enough for anything the gun box takes, so it is never cut. */
export const FIRST_PROMPT_LINES = 8;
/** Body scales tried, largest first (prompts 30 px and description 22 px at 1). */
const BODY_SCALES = [1, 0.9, 0.8, 0.72, 0.65, 0.58, 0.52, 0.46, 0.41];

/**
 * Where every line of the card goes, without a canvas. The title shrinks to fit
 * one line, then two, and is cut only if it cannot fit two lines at 36 px. The
 * prompts (the typed gun whole, up to FIRST_PROMPT_LINES; each change up to 2) and the description
 * (up to 2) shrink together until they end above the stats panel; at the
 * smallest scale anything still too long is cut with an ellipsis, so the text
 * never reaches the panel.
 */
export function layoutCard(p: CardParts, measure: Measure): CardBox[] {
  const boxes: CardBox[] = [];
  let y = TOP;

  let title: { lines: string[]; size: number } | null = null;
  for (const size of TITLE_ONE) {
    const l = wrapWhole(p.name, size, true, 1, measure);
    if (l) { title = { lines: l, size }; break; }
  }
  if (!title) {
    for (const size of TITLE_TWO) {
      const l = wrapWhole(p.name, size, true, 2, measure);
      if (l) { title = { lines: l, size }; break; }
    }
  }
  if (!title) {
    const size = TITLE_TWO[TITLE_TWO.length - 1]!;
    title = { lines: wrap(p.name, WIDTH, 2, (t) => measure(t, size, true)), size };
  }
  for (const text of title.lines) {
    const lineH = Math.round(title.size * 1.15);
    boxes.push({ role: 'name', text, x: LEFT, top: y, size: title.size, lineH, bold: true });
    y += lineH;
  }
  y += 16;

  const limit = CARD_PANEL_TOP - GAP;
  let body: CardBox[] = [];
  for (const k of BODY_SCALES) {
    body = bodyBoxes(p, k, y, measure);
    const last = body[body.length - 1];
    if (!last || last.top + last.lineH <= limit) break;
  }
  boxes.push(...body);

  const statsSize = 34;
  const scoreSize = 24;
  const statsH = Math.round(statsSize * LINE);
  const scoreH = Math.round(scoreSize * LINE);
  const pad = (PANEL_H - statsH - scoreH) / 2;
  boxes.push({ role: 'stats', text: wrap(p.stats, WIDTH, 1, (t) => measure(t, statsSize, true))[0] ?? '', x: LEFT, top: CARD_PANEL_TOP + pad, size: statsSize, lineH: statsH, bold: true });
  boxes.push({ role: 'score', text: wrap(p.score, WIDTH, 1, (t) => measure(t, scoreSize, true))[0] ?? '', x: LEFT, top: CARD_PANEL_TOP + pad + statsH, size: scoreSize, lineH: scoreH, bold: true });
  boxes.push({ role: 'footer', text: p.footer, x: LEFT, top: CARD_H - 52, size: 20, lineH: 26, bold: false });
  return boxes;
}

function bodyBoxes(p: CardParts, k: number, top: number, measure: Measure): CardBox[] {
  const out: CardBox[] = [];
  let y = top;
  const promptSize = Math.round(30 * k);
  const descSize = Math.round(22 * k);
  const add = (role: CardRole, text: string, size: number, maxLines: number) => {
    const lineH = Math.round(size * LINE);
    for (const l of wrap(text, WIDTH, maxLines, (t) => measure(t, size, false))) {
      out.push({ role, text: l, x: LEFT, top: y, size, lineH, bold: false });
      y += lineH;
    }
  };
  p.prompts.forEach((prompt, i) => {
    const role: CardRole = i === 0 ? 'first' : /^\+\d+ more$/.test(prompt) ? 'more' : 'change';
    // The typed gun is said whole (wrapped, the body shrinking for it); a change keeps to two lines.
    add(role, prompt, promptSize, i === 0 ? FIRST_PROMPT_LINES : role === 'more' ? 1 : 2);
  });
  y += Math.round(12 * k);
  add('description', p.description, descSize, 2);
  return out;
}

/** The card drawn on a new 1200 × 675 canvas. */
export function renderCard(s: RunState): HTMLCanvasElement {
  const p = cardParts(s);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const font = (px: number, bold: boolean) => `${bold ? 'bold ' : ''}${px}px ${FONT}`;
  const measure: Measure = (t, px, bold) => { ctx.font = font(px, bold); return ctx.measureText(t).width; };
  const colours: Record<CardRole, string> = {
    name: readable(s.recipe.look.primary), first: TEXT, change: CHANGE, more: CHANGE,
    description: MUTED, stats: readable(s.recipe.look.secondary), score: TEXT, footer: MUTED,
  };

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // Flat colour bands in the gun's colours down the left edge.
  ctx.fillStyle = s.recipe.look.primary;
  ctx.fillRect(0, 0, 28, CARD_H);
  ctx.fillStyle = s.recipe.look.secondary;
  ctx.fillRect(28, 0, 10, CARD_H);
  // Stats panel along the bottom.
  ctx.fillStyle = PANEL;
  ctx.fillRect(LEFT - 20, CARD_PANEL_TOP, WIDTH + 40, PANEL_H);

  ctx.textBaseline = 'alphabetic';
  let leftEnd = LEFT;
  let bodyEnd = TOP;
  for (const b of layoutCard(p, measure)) {
    if (b.role !== 'stats' && b.role !== 'score' && b.role !== 'footer') bodyEnd = Math.max(bodyEnd, b.top + b.lineH);
    ctx.font = font(b.size, b.bold);
    ctx.fillStyle = colours[b.role];
    ctx.fillText(b.text, b.x, b.top + (b.lineH + b.size * 0.7) / 2);
    if (b.role === 'stats' || b.role === 'score') leftEnd = Math.max(leftEnd, b.x + measure(b.text, b.size, b.bold));
  }
  drawSide(ctx, s.recipe, font, leftEnd, bodyEnd);
  return canvas;
}

/**
 * In the bottom panel: the gun's key numbers right-aligned (up to three lines), and a flat silhouette of
 * the gun in its colours with its shot in the room left between them and the room and score lines.
 */
function drawSide(ctx: CanvasRenderingContext2D, r: Recipe, font: (px: number, bold: boolean) => string, leftEnd: number, bodyEnd: number): void {
  const facts = gunFacts(r).slice(0, 3);
  let factsW = 0;
  facts.forEach((l, i) => { ctx.font = font(18, i === 0); factsW = Math.max(factsW, ctx.measureText(l).width); });
  ctx.textAlign = 'right';
  facts.forEach((l, i) => {
    ctx.font = font(18, i === 0);
    ctx.fillStyle = i === 0 ? readable(r.look.primary) : TEXT;
    ctx.fillText(l, CARD_W - 70, CARD_PANEL_TOP + 30 + i * 28);
  });
  ctx.textAlign = 'left';
  // The silhouette: big in the open space above the panel when the text leaves it, else in the panel's gap.
  const body = r.look.body;
  const long = body === 'long' ? 1.15 : body === 'wide' ? 1 : body === 'pistol' ? 0.7 : 0.9;
  const above = CARD_PANEL_TOP - GAP - (bodyEnd + 20);
  if (above >= SILHOUETTE_MIN_H) {
    const k = Math.min(SILHOUETTE_MAX_K, above / 70, 420 / (150 * long));
    silhouette(ctx, r, font, CARD_W - 90 - 150 * long * k, bodyEnd + 20 + (above - 60 * k) / 2, k, long);
    return;
  }
  const x0 = leftEnd + 30;
  const room = CARD_W - 70 - factsW - 30 - x0;
  if (room < 70) return;
  silhouette(ctx, r, font, x0, CARD_PANEL_TOP + 32, Math.min(1, room / (150 * long)), long);
}

/** The space above the panel a large silhouette needs, and its largest scale. */
const SILHOUETTE_MIN_H = 110;
const SILHOUETTE_MAX_K = 3;

/** A flat side view of the gun at scale `k` (1 ≈ 150 × 60 px), its shot in front of the muzzle, outlined so dark colours read. */
function silhouette(ctx: CanvasRenderingContext2D, r: Recipe, font: (px: number, bold: boolean) => string, bx: number, by: number, k: number, long: number): void {
  const body = r.look.body;
  const bl = 110 * long * k;
  const bh = 20 * (body === 'wide' ? 1.3 : 1) * k;
  const parts: [number, number, number, number, string][] = [
    [bx, by, bl, bh, r.look.primary],                                          // body
    [bx + bl, by + bh * 0.25, bl * 0.16, bh * 0.4, r.look.primary],            // muzzle
    [bx + 10 * k, by + bh, 18 * k, 34 * k, r.look.secondary],                  // grip
    [bx + bl * 0.45, by - 7 * k, bl * 0.3, 7 * k, r.look.secondary],           // top rail
  ];
  if (r.emitter.magazine > 1 && r.emitter.kind !== 'melee') parts.push([bx + 36 * k, by + bh, 14 * k, (16 + Math.min(16, r.emitter.magazine / 6)) * k, r.look.secondary]);
  ctx.lineWidth = Math.max(1.5, k);
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  for (const [x, y, w, h, c] of parts) { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); }
  ctx.fillStyle = r.look.primary;
  const sx = bx + bl * 1.16 + 18 * k;
  if (r.projectile.shape === 'glyph' && r.projectile.glyph) {
    ctx.font = font(Math.round(24 * k), false);
    ctx.fillText(r.projectile.glyph, sx - 12 * k, by + bh * 0.45 + 8 * k);
  } else {
    ctx.beginPath();
    ctx.arc(sx, by + bh * 0.45, 6 * k, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * The card as shown on death: the canvas (scaled to fit the window), the restart
 * hint and a "Save card" button that downloads the canvas as a PNG.
 */
export function cardElement(s: RunState, withHint = true): HTMLElement {
  const root = document.createElement('div');
  root.className = 'death-card';
  const canvas = renderCard(s);
  canvas.className = 'death-card-image';
  root.appendChild(canvas);

  const row = document.createElement('div');
  row.className = 'death-card-row';
  const hint = document.createElement('span');
  hint.textContent = withHint ? RESTART_HINT : '';
  const save = document.createElement('button');
  save.type = 'button';
  save.textContent = 'SAVE CARD';
  save.addEventListener('click', (e) => {
    e.stopPropagation();
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `type-any-gun-room-${s.room}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
  });
  row.append(hint, save);
  root.appendChild(row);
  return root;
}
