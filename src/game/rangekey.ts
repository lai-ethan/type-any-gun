// When the Range key (F1 or `) may switch between the run and the range. The
// Hangar uses F1 for its Loadout tab: the Range toggle acts only in a run
// (fighting, typing, between rooms, paused, its end card) or in the range
// itself, never on the Hangar.
// Pure.

export interface RangeKeyContext {
  /** The Hangar is showing (between runs). */
  atHangar: boolean;
  /** What the screen layer shows ('' for nothing; 'hangar', 'map', 'pause', …). */
  screen: string;
  mode: 'run' | 'range';
}

/** Screens that own F1 / ` themselves (the Hangar's tabs). */
const OWNERS: ReadonlySet<string> = new Set(['hangar']);

export function rangeToggleAllowed(c: RangeKeyContext): boolean {
  if (c.mode === 'range') return true;
  return !c.atHangar && !OWNERS.has(c.screen);
}
