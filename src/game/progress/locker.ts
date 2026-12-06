// The gun locker: the guns the player has typed, saved as cards with their
// best result. A gun is identified by its prompt chain (first prompt plus every
// change, normalised), so replaying the same words updates the same card.
// Pinned cards are never pushed out; the rest keep the LOCKER_SIZE best by
// score, then most recent. A locker card can start a new run with its prompts
// pre-filled (the player may still type anything; this is a shortcut, not a
// gate).
//
// Pure.

export interface LockerEntry {
  /** Normalised prompt chain (lower case, single spaces, joined by " | "). */
  key: string;
  name: string;
  prompts: string[];
  description: string;
  bestScore: number;
  /** summary.depthOf: act × 10 + step. */
  bestDepth: number;
  runs: number;
  wins: number;
  /** Run counter when last played (for recency without a clock). */
  lastRun: number;
  pinned: boolean;
}

export const LOCKER_SIZE = 24;
export const MAX_PINNED = 8;

export function gunKey(prompts: readonly string[]): string {
  return prompts.map((p) => p.trim().toLowerCase().replace(/\s+/g, ' ')).filter((p) => p !== '').join(' | ');
}

export interface GunResult { name: string; prompts: readonly string[]; description: string; score: number; depth: number; won: boolean; runNumber: number }

/** The locker after a run with this gun; isNewBest when the score beat the card's best (or the card is new). */
export function recordGun(locker: readonly LockerEntry[], r: GunResult): { locker: LockerEntry[]; isNewBest: boolean } {
  const key = gunKey(r.prompts);
  if (key === '') return { locker: [...locker], isNewBest: false };
  const old = locker.find((e) => e.key === key);
  const entry: LockerEntry = old
    ? {
      ...old, name: r.name, description: r.description, prompts: [...r.prompts], runs: old.runs + 1, wins: old.wins + (r.won ? 1 : 0),
      bestScore: Math.max(old.bestScore, r.score), bestDepth: Math.max(old.bestDepth, r.depth), lastRun: r.runNumber,
    }
    : {
      key, name: r.name, prompts: [...r.prompts], description: r.description, bestScore: r.score, bestDepth: r.depth,
      runs: 1, wins: r.won ? 1 : 0, lastRun: r.runNumber, pinned: false,
    };
  const isNewBest = !old || r.score > old.bestScore;
  const rest = locker.filter((e) => e.key !== key);
  return { locker: trimLocker([entry, ...rest]), isNewBest };
}

/** Pinned first (all kept), then the best by score, then the most recent, up to LOCKER_SIZE. */
export function trimLocker(entries: readonly LockerEntry[]): LockerEntry[] {
  const pinned = entries.filter((e) => e.pinned).slice(0, MAX_PINNED);
  const others = entries.filter((e) => !pinned.includes(e)).sort((a, b) => b.bestScore - a.bestScore || b.lastRun - a.lastRun);
  return [...pinned, ...others].slice(0, Math.max(LOCKER_SIZE, pinned.length));
}

/** Pins or unpins a card (pinning fails past MAX_PINNED). */
export function setPinned(locker: readonly LockerEntry[], key: string, pinned: boolean): LockerEntry[] {
  if (pinned && locker.filter((e) => e.pinned).length >= MAX_PINNED) return [...locker];
  return locker.map((e) => (e.key === key ? { ...e, pinned } : e));
}
