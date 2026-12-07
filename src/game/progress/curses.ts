// Curses: the price of some event offers. A curse is a RunMods delta that lasts
// a number of combat rooms (fights, elites, challenges and bosses count; screens
// do not), then lifts. Curses never touch max pips or what the player may type.
//
// Pure data.

import type { ModDelta } from './mods';

export type CurseId = 'dull' | 'jitters' | 'marked' | 'debt' | 'restless' | 'leaden' | 'fumble' | 'short-fuse';

export interface Curse { id: CurseId; name: string; blurb: string; mods: ModDelta }

export const CURSES: Readonly<Record<CurseId, Curse>> = {
  dull: { id: 'dull', name: 'Dull Rounds', blurb: '−15% DAMAGE', mods: { damageMul: 0.85 } },
  jitters: { id: 'jitters', name: 'Jitters', blurb: '+40% SPREAD', mods: { spreadMul: 1.4 } },
  marked: { id: 'marked', name: 'Marked', blurb: '+20% ENEMIES', mods: { threatMul: 1.2 } },
  debt: { id: 'debt', name: 'Debt Collector', blurb: '−50% SCRAP', mods: { scrapMul: 0.5 } },
  restless: { id: 'restless', name: 'Restless', blurb: 'ENEMIES +12% SPEED', mods: { enemySpeedMul: 1.12 } },
  leaden: { id: 'leaden', name: 'Lead Boots', blurb: '−10% SPEED', mods: { speedMul: 0.9 } },
  fumble: { id: 'fumble', name: 'Fumble', blurb: 'RELOAD 25% SLOWER', mods: { reloadSpeedMul: 0.75 } },
  'short-fuse': { id: 'short-fuse', name: 'Short Fuse', blurb: 'ENEMY WIND-UPS −15%', mods: { telegraphMul: 0.85 } },
};
export const CURSE_IDS = Object.keys(CURSES) as CurseId[];

/** A curse on the run: rooms it still lasts. */
export interface ActiveCurse { id: CurseId; rooms: number }

/** Adds a curse (the same curse again extends it to the longer of the two). */
export function addCurse(list: readonly ActiveCurse[], id: CurseId, rooms: number): ActiveCurse[] {
  const n = Math.max(1, Math.round(rooms));
  const old = list.find((c) => c.id === id);
  return old ? list.map((c) => (c.id === id ? { id, rooms: Math.max(c.rooms, n) } : c)) : [...list, { id, rooms: n }];
}

/** One combat room done: every curse loses a room; spent ones lift. */
export function tickCurses(list: readonly ActiveCurse[]): ActiveCurse[] {
  return list.map((c) => ({ ...c, rooms: c.rooms - 1 })).filter((c) => c.rooms > 0);
}

/** The trade spelled out for the HUD and the map while it lasts: "MARKED +20% ENEMIES · 3 FIGHTS" (joined by " · "), or '' with none. */
export function curseLine(list: readonly ActiveCurse[]): string {
  return list.map((c) => `${CURSES[c.id].name.toUpperCase()} ${CURSES[c.id].blurb} · ${c.rooms} FIGHT${c.rooms === 1 ? '' : 'S'}`).join(' · ');
}
