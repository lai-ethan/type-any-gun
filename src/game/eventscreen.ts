// The Event screen: drawn by the screen layer itself (Screens.event), so it looks,
// keys and pauses exactly like the Rest and Cache screens.

import type { ScreenHint, Screens } from './screens';
import type { EventView } from './eventview';

/** Shows the event; `choose(i)` takes option i (the last is always "Walk away", also on Esc). `hint`: the first-time note. */
export function showEvent(screens: Screens, v: EventView, choose: (i: number) => void, hint: ScreenHint | null = null): void {
  screens.event(v, choose, hint);
}
