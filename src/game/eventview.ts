// What the Event screen shows, as plain data (eventscreen.ts draws it): the
// event's title and scene, each option with the reason it is blocked (if it
// is), and the run's health, scrap and curses. Pure.

import { CONFIRM_SAY, curseLine, eventBlocked, needsConfirm, openEvent, optionLabel, optionTerms, type RunProgress } from './progress/index';
import { whereLine } from './screenmodel';

/**
 * An option: its label, what it gives and takes (caps, from its data: progress/events.ts optionTerms), why it is blocked.
 * `confirm`: a permanent cost armed by a first press (its button leads with CONFIRM_SAY; a second press takes it).
 */
export interface EventOptionView { label: string; gets: string[]; costs: string[]; why: string | null; confirm: boolean }
export interface EventView {
  title: string; text: string; options: EventOptionView[];
  pips: number; maxPips: number; scrap: number;
  /** "Dull Rounds (2 rooms)", or ''. */
  curses: string;
  /** Where the run is (screenmodel.whereLine). */
  where: string;
}

export function eventView(p: RunProgress): EventView | null {
  const ev = openEvent(p);
  if (!ev) return null;
  return {
    title: ev.title, text: ev.text,
    options: ev.options.map((o, i) => {
      const t = optionTerms(o, p.act, p.scrap);
      const confirm = needsConfirm(o) && p.eventConfirm === i;
      return { label: optionLabel(o, p.act), gets: confirm ? [CONFIRM_SAY, ...t.gets] : t.gets, costs: t.costs, why: eventBlocked(p, i), confirm };
    }),
    pips: p.health.pips, maxPips: p.health.maxPips, scrap: p.scrap, curses: curseLine(p.curses), where: whereLine(p),
  };
}
