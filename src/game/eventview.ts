// What the Event screen shows, as plain data (eventscreen.ts draws it): the
// event's title and scene, each option with the reason it is blocked (if it
// is), and the run's health, scrap and curses. Pure.

import { curseLine, eventBlocked, openEvent, optionLabel, type RunProgress } from './progress/index';
import { whereLine } from './screenmodel';

export interface EventOptionView { label: string; why: string | null }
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
    options: ev.options.map((o, i) => ({ label: optionLabel(o, p.act), why: eventBlocked(p, i) })),
    pips: p.health.pips, maxPips: p.health.maxPips, scrap: p.scrap, curses: curseLine(p.curses), where: whereLine(p),
  };
}
