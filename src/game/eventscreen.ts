// The Event screen, drawn in the screen layer's own style (screens.ts): a
// title, the scene, the run's pips and scrap, and one button per option
// (number keys pick; a blocked option is greyed with its reason). It borrows
// the layer's panel, heading, stats row and button helpers so it looks, keys
// and pauses exactly like the Rest and Cache screens.

import type { Screens } from './screens';
import type { EventView } from './eventview';

/** The screen layer's building blocks this screen uses (screens.ts; private there, the same object here). */
interface Layer {
  open_(name: string, wide?: boolean): HTMLDivElement;
  head(panel: HTMLElement, title: string, sub?: string): void;
  stats(panel: HTMLElement, pips: number, maxPips: number, scrap: number, extra?: string): void;
  button(label: string, f: () => void, opts?: { key?: string; cls?: string; disabled?: string | null; back?: boolean }): HTMLButtonElement;
}

function layerOf(screens: Screens): Layer {
  const l = screens as unknown as Partial<Layer>;
  if (typeof l.open_ !== 'function' || typeof l.head !== 'function' || typeof l.stats !== 'function' || typeof l.button !== 'function') {
    throw new Error('eventscreen: the screen layer no longer has open_/head/stats/button');
  }
  return l as Layer;
}

/** Shows the event; `choose(i)` takes option i (the last is always "Walk away"). */
export function showEvent(screens: Screens, v: EventView, choose: (i: number) => void): void {
  const s = layerOf(screens);
  const panel = s.open_('event');
  s.head(panel, v.title, v.text);
  s.stats(panel, v.pips, v.maxPips, v.scrap, v.curses);
  const row = document.createElement('div');
  row.className = 'scr-row big';
  v.options.forEach((o, i) => {
    row.appendChild(s.button(o.label, () => choose(i), { key: String(i + 1), disabled: o.why, back: i === v.options.length - 1 }));
  });
  panel.appendChild(row);
}
