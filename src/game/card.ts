// The death card (Task 15): what a player screenshots when a run ends. The gun's
// name, the prompts that made it (the first in quotes, each change after a "+",
// as the HUD corner shows them), its one-line description, the room reached,
// kills and time. cardLines is the text alone (pure, for tests); renderCard
// draws it on a 1200 × 675 canvas in the game's flat style, in the gun's
// colours; cardElement wraps that canvas with the restart hint and a button
// that saves it as a PNG on this machine (no network).

import { describe } from '../recipe/describe';
import { isBossRoom } from './rooms';
import { promptLines, type RunState } from './run';

export const CARD_W = 1200;
export const CARD_H = 675;
/** Prompt lists longer than this show the first, a "+N more" line and the last CARD_MAX_PROMPTS − 1. */
export const CARD_MAX_PROMPTS = 5;
export const CARD_FOOTER = 'Type Any Gun';
export const RESTART_HINT = 'Enter — type a new gun';

/** m:ss of `ms` milliseconds (minutes are not wrapped into hours), never negative. */
export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface CardParts { name: string; prompts: string[]; description: string; stats: string; footer: string }

function parts(s: RunState, now: number): CardParts {
  const all = promptLines(s.prompts, []);
  const keep = CARD_MAX_PROMPTS - 1;
  const prompts = all.length > CARD_MAX_PROMPTS
    ? [all[0]!, `+${all.length - 1 - keep} more`, ...all.slice(-keep)]
    : all;
  const room = isBossRoom(s.room) ? `Room ${s.room} (boss)` : `Room ${s.room}`;
  const kills = `${s.kills} ${s.kills === 1 ? 'kill' : 'kills'}`;
  return {
    name: s.recipe.look.name,
    prompts,
    description: describe(s.recipe),
    stats: `${room} · ${kills} · ${formatTime(now - s.startedAt)}`,
    footer: CARD_FOOTER,
  };
}

/** The card's text, top to bottom: name, prompts, description, room · kills · time, footer. */
export function cardLines(s: RunState, now: number): string[] {
  const p = parts(s, now);
  return [p.name, ...p.prompts, p.description, p.stats, p.footer];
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

/** Words of `text` in lines no wider than `max` px; a line that still overflows is cut with an ellipsis. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width <= max || !line) line = next;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  const out = lines.slice(0, maxLines);
  if (lines.length > maxLines) out[maxLines - 1] = `${out[maxLines - 1]}…`;
  return out.map((l) => {
    if (ctx.measureText(l).width <= max) return l;
    let t = l;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
    return `${t}…`;
  });
}

/** The card drawn on a new 1200 × 675 canvas. */
export function renderCard(s: RunState, now: number): HTMLCanvasElement {
  const p = parts(s, now);
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const primary = readable(s.recipe.look.primary);
  const secondary = readable(s.recipe.look.secondary);

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  // Flat colour bands in the gun's colours down the left edge.
  ctx.fillStyle = s.recipe.look.primary;
  ctx.fillRect(0, 0, 28, CARD_H);
  ctx.fillStyle = s.recipe.look.secondary;
  ctx.fillRect(28, 0, 10, CARD_H);

  const left = 90;
  const width = CARD_W - left - 70;
  ctx.textBaseline = 'alphabetic';

  let y = 120;
  ctx.font = `bold 64px ${FONT}`;
  ctx.fillStyle = primary;
  for (const l of wrap(ctx, p.name, width, 1)) { ctx.fillText(l, left, y); y += 70; }

  y += 18;
  ctx.font = `30px ${FONT}`;
  p.prompts.forEach((prompt, i) => {
    ctx.fillStyle = i === 0 ? TEXT : CHANGE;
    for (const l of wrap(ctx, prompt, width, i === 0 ? 2 : 1)) { ctx.fillText(l, left, y); y += 40; }
  });

  y += 14;
  ctx.font = `22px ${FONT}`;
  ctx.fillStyle = MUTED;
  for (const l of wrap(ctx, p.description, width, 2)) { ctx.fillText(l, left, y); y += 30; }

  // Stats panel along the bottom.
  const panelY = CARD_H - 150;
  ctx.fillStyle = PANEL;
  ctx.fillRect(left - 20, panelY, width + 40, 80);
  ctx.font = `bold 38px ${FONT}`;
  ctx.fillStyle = secondary;
  ctx.fillText(wrap(ctx, p.stats, width, 1)[0] ?? '', left, panelY + 54);

  ctx.font = `20px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(p.footer, left, CARD_H - 30);
  return canvas;
}

/**
 * The card as shown on death: the canvas (scaled to fit the window), the restart
 * hint and a "Save card" button that downloads the canvas as a PNG.
 */
export function cardElement(s: RunState, now: number): HTMLElement {
  const root = document.createElement('div');
  root.className = 'death-card';
  const canvas = renderCard(s, now);
  canvas.className = 'death-card-image';
  root.appendChild(canvas);

  const row = document.createElement('div');
  row.className = 'death-card-row';
  const hint = document.createElement('span');
  hint.textContent = RESTART_HINT;
  const save = document.createElement('button');
  save.type = 'button';
  save.textContent = 'Save card';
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
