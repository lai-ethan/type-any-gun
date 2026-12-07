// The save: everything kept across runs, as one versioned JSON blob behind an
// injected key-value store (localStorage in the game, a Map in tests).
//
// Safety rules:
// - Never throws. Unparseable or non-object data loads as a fresh save; the
//   bad text is copied to SAVE_KEY + '.corrupt' first so it can be recovered.
// - Field by field: a bad field falls back to its default and is reported in
//   `repaired`; the good fields survive.
// - Older versions run through MIGRATIONS one step at a time.
// - A save from a NEWER build loads read-only (what can be read is used, but
//   writeSave refuses, so an old tab never clobbers new progress).
// - writeSave catches storage errors (quota, private mode) and returns false.
//
// Pure apart from the injected store.

import { BOARD_SIZE, isDateString, pruneBoards, type BoardEntry } from './daily';
import { clampTier } from './difficulty';
import { LOCKER_SIZE, type LockerEntry } from './locker';
import { emptyRecords, readRecords, type Records } from './records';
import { emptyStats, type LifetimeStats } from './summary';

/** The slice of Storage the save needs. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SAVE_KEY = 'type-any-gun.progress';
export const CORRUPT_KEY = `${SAVE_KEY}.corrupt`;
export const SAVE_VERSION = 2;

export interface SaveData {
  version: number;
  xp: number;
  /** Completed challenge ids. */
  achievements: string[];
  loadout: {
    chips: string[];
    overclock: boolean;
    startBonus: string | null;
    /** The tier picked for the next run. */
    tier: number;
  };
  cosmetics: { gun: string | null; arm: string | null; visor: string | null; title: string | null };
  /** Tutorial steps done. */
  tutorial: string[];
  locker: LockerEntry[];
  /** Daily boards by date (YYYY-MM-DD), each at most BOARD_SIZE. */
  daily: Record<string, BoardEntry[]>;
  stats: LifetimeStats;
  /** Unlock ids the player has seen (the hangar marks the rest NEW). */
  seen: string[];
  /** The records board: fastest win, wins per gun family, the last runs (records.ts). */
  records: Records;
}

export function freshSave(): SaveData {
  return {
    version: SAVE_VERSION, xp: 0, achievements: [],
    loadout: { chips: [], overclock: false, startBonus: null, tier: 0 },
    cosmetics: { gun: null, arm: null, visor: null, title: null },
    tutorial: [], locker: [], daily: {}, stats: emptyStats(), seen: [], records: emptyRecords(),
  };
}

export type LoadStatus = 'fresh' | 'loaded' | 'migrated' | 'corrupt' | 'newer';

export interface LoadResult {
  data: SaveData;
  status: LoadStatus;
  /** True for a save from a newer build: do not write it back. */
  readOnly: boolean;
  /** Fields that were invalid and reset to defaults. */
  repaired: string[];
}

type Json = Record<string, unknown>;
/** Version n → n+1. Each receives a plain object and returns one. */
export type Migration = (o: Json) => Json;

/**
 * Version 0 is any object without a version (a pre-release build kept just
 * `xp` and `chips`). Add the next entry here when SaveData changes shape.
 */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  0: (o) => ({
    version: 1,
    xp: o['xp'],
    achievements: o['achievements'],
    loadout: { chips: o['chips'], overclock: false, startBonus: null, tier: 0 },
    stats: o['stats'],
  }),
  // Version 2 adds the records board; everything else is kept as it was.
  1: (o) => ({ ...o, version: 2, records: emptyRecords() }),
};

// ---------------------------------------------------------------- field checks

const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown, lo: number, hi: number): number | undefined =>
  typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : undefined;
const int = (x: unknown, lo: number, hi: number): number | undefined => {
  const n = num(x, lo, hi);
  return n === undefined ? undefined : Math.trunc(n);
};
const str = (x: unknown, max = 200): string | undefined => (typeof x === 'string' ? x.slice(0, max) : undefined);
const strOrNull = (x: unknown): string | null | undefined => (x === null ? null : str(x, 64));
const strList = (x: unknown, maxItems: number, maxLen = 64): string[] | undefined =>
  Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string').map((s) => s.slice(0, maxLen)))].slice(0, maxItems) : undefined;

const MAX_XP = 1e9;

function readStats(x: unknown): LifetimeStats | undefined {
  if (!isObj(x)) return undefined;
  const d = emptyStats();
  const out: LifetimeStats = { ...d };
  for (const k of Object.keys(d) as (keyof LifetimeStats)[]) {
    if (k === 'bossKills') {
      const b = x['bossKills'];
      const kills: Record<string, number> = {};
      if (isObj(b)) for (const a of ['1', '2', '3']) { const v = int(b[a], 0, 1e9); if (v !== undefined) kills[a] = v; }
      out.bossKills = kills;
    } else if (k === 'highestTierWon') {
      out.highestTierWon = int(x[k], -1, 6) ?? -1;
    } else {
      out[k] = num(x[k], 0, 1e12) ?? 0;
    }
  }
  return out;
}

function readLocker(x: unknown): LockerEntry[] | undefined {
  if (!Array.isArray(x)) return undefined;
  const out: LockerEntry[] = [];
  for (const e of x) {
    if (!isObj(e)) continue;
    const key = str(e['key'], 2000);
    const prompts = strList(e['prompts'], 64, 500);
    if (!key || !prompts || prompts.length === 0) continue;
    if (out.some((o) => o.key === key)) continue;
    out.push({
      key, prompts, name: str(e['name'], 80) ?? 'Gun', description: str(e['description'], 300) ?? '',
      bestScore: num(e['bestScore'], 0, 1e12) ?? 0, bestDepth: int(e['bestDepth'], 0, 99) ?? 0,
      runs: int(e['runs'], 0, 1e9) ?? 0, wins: int(e['wins'], 0, 1e9) ?? 0, lastRun: int(e['lastRun'], 0, 1e9) ?? 0,
      pinned: e['pinned'] === true,
    });
  }
  return out.slice(0, LOCKER_SIZE + 8);
}

function readBoards(x: unknown): Record<string, BoardEntry[]> | undefined {
  if (!isObj(x)) return undefined;
  const out: Record<string, BoardEntry[]> = {};
  for (const [date, list] of Object.entries(x)) {
    if (!isDateString(date) || !Array.isArray(list)) continue;
    const entries: BoardEntry[] = [];
    for (const e of list) {
      if (!isObj(e)) continue;
      const score = num(e['score'], 0, 1e12);
      if (score === undefined) continue;
      entries.push({
        score, depth: int(e['depth'], 0, 99) ?? 0, fightS: num(e['fightS'], 0, 1e7) ?? 0,
        gun: str(e['gun'], 80) ?? '', order: int(e['order'], 0, 1e9) ?? 0,
      });
    }
    out[date] = entries.slice(0, BOARD_SIZE);
  }
  return pruneBoards(out);
}

/** A SaveData from any object: each field read or defaulted. `repaired` names the defaulted ones that were present. */
export function sanitize(o: Json): { data: SaveData; repaired: string[] } {
  const d = freshSave();
  const repaired: string[] = [];
  const take = <T>(name: string, v: T | undefined, fallback: T): T => {
    if (v === undefined) { if (name.split('.').reduce<unknown>((a, k) => (isObj(a) ? a[k] : undefined), o) !== undefined) repaired.push(name); return fallback; }
    return v;
  };
  const lo = isObj(o['loadout']) ? o['loadout'] : {};
  const co = isObj(o['cosmetics']) ? o['cosmetics'] : {};
  if (o['loadout'] !== undefined && !isObj(o['loadout'])) repaired.push('loadout');
  if (o['cosmetics'] !== undefined && !isObj(o['cosmetics'])) repaired.push('cosmetics');
  const data: SaveData = {
    version: SAVE_VERSION,
    xp: take('xp', num(o['xp'], 0, MAX_XP), d.xp),
    achievements: take('achievements', strList(o['achievements'], 200), d.achievements),
    loadout: {
      chips: take('loadout.chips', strList(lo['chips'], 20), d.loadout.chips),
      overclock: lo['overclock'] === true,
      startBonus: take('loadout.startBonus', strOrNull(lo['startBonus']), d.loadout.startBonus),
      tier: clampTier(take('loadout.tier', int(lo['tier'], 0, 99), d.loadout.tier)),
    },
    cosmetics: {
      gun: take('cosmetics.gun', strOrNull(co['gun']), null),
      arm: take('cosmetics.arm', strOrNull(co['arm']), null),
      visor: take('cosmetics.visor', strOrNull(co['visor']), null),
      title: take('cosmetics.title', strOrNull(co['title']), null),
    },
    tutorial: take('tutorial', strList(o['tutorial'], 32), d.tutorial),
    locker: take('locker', readLocker(o['locker']), d.locker),
    daily: take('daily', readBoards(o['daily']), d.daily),
    stats: take('stats', readStats(o['stats']), d.stats),
    seen: take('seen', strList(o['seen'], 500), d.seen),
    records: take('records', readRecords(o['records']), d.records),
  };
  return { data, repaired };
}

/** Loads the save; never throws. `migrations` is for tests. */
export function loadSave(store: KeyValueStore, migrations: Readonly<Record<number, Migration>> = MIGRATIONS): LoadResult {
  let raw: string | null;
  try { raw = store.getItem(SAVE_KEY); } catch { return { data: freshSave(), status: 'fresh', readOnly: false, repaired: [] }; }
  if (raw === null) return { data: freshSave(), status: 'fresh', readOnly: false, repaired: [] };
  const corrupt = (): LoadResult => {
    try { store.setItem(CORRUPT_KEY, raw!); } catch { /* best effort */ }
    return { data: freshSave(), status: 'corrupt', readOnly: false, repaired: [] };
  };
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return corrupt(); }
  if (!isObj(parsed)) return corrupt();
  let o: Json = parsed;
  const v = o['version'] === undefined ? 0 : o['version'];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) return corrupt();
  if (v > SAVE_VERSION) {
    const { data, repaired } = sanitize(o);
    return { data, status: 'newer', readOnly: true, repaired };
  }
  let migrated = false;
  for (let from = v; from < SAVE_VERSION; from++) {
    const m = migrations[from];
    if (!m) return corrupt();
    try { o = m(o); } catch { return corrupt(); }
    if (!isObj(o)) return corrupt();
    migrated = true;
  }
  const { data, repaired } = sanitize(o);
  return { data, status: migrated ? 'migrated' : 'loaded', readOnly: false, repaired };
}

/** Writes the save; false when the store refused or the save is read-only. */
export function writeSave(store: KeyValueStore, data: SaveData, readOnly = false): boolean {
  if (readOnly) return false;
  try {
    store.setItem(SAVE_KEY, JSON.stringify({ ...data, version: SAVE_VERSION }));
    return true;
  } catch {
    return false;
  }
}

/** An in-memory store (tests; or the game when localStorage is unavailable). */
export function memoryStore(init: Record<string, string> = {}): KeyValueStore & { dump(): Record<string, string> } {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); },
    dump: () => Object.fromEntries(m),
  };
}
