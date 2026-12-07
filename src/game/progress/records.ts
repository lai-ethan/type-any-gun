// Records: the long-term board kept in the save (localStorage only). Best score and furthest room live in the
// lifetime stats; here: the fastest win, wins per gun family, and the last RECENT_MAX runs with their guns. A
// finished run is added with addRecord, which also says what it beat ("BEST SCORE", "FASTEST WIN").
//
// Pure.

/** One finished run on the board. */
export interface RecentRun {
  gun: string;
  /** The gun's family word ("SHOTGUN", "PISTOL", "THING"): what wins are counted by. */
  family: string;
  score: number;
  /** Depth as act × 10 + step (summary.depthOf). */
  depth: number;
  won: boolean;
  /** Seconds of fighting. */
  fightS: number;
  heat: number;
  /** The daily's date, or null. */
  daily: string | null;
}

export interface Records {
  /** Fewest fighting seconds in a won run, or null before the first win. */
  fastestWinS: number | null;
  winsByFamily: Record<string, number>;
  /** The last runs, newest first. */
  recent: RecentRun[];
}

export const RECENT_MAX = 10;

export function emptyRecords(): Records {
  return { fastestWinS: null, winsByFamily: {}, recent: [] };
}

/** What a run beat, for the end screen (before: the lifetime bests before this run). */
export function addRecord(r: Records, run: RecentRun, before: { bestScore: number; bestDepth: number; runs: number }): { records: Records; beat: string[] } {
  const beat: string[] = [];
  if (before.runs > 0 && run.score > before.bestScore) beat.push('BEST SCORE');
  if (before.runs > 0 && run.depth > before.bestDepth) beat.push('FURTHEST');
  let fastestWinS = r.fastestWinS;
  const winsByFamily = { ...r.winsByFamily };
  if (run.won) {
    if (fastestWinS === null || run.fightS < fastestWinS) { if (fastestWinS !== null) beat.push('FASTEST WIN'); fastestWinS = run.fightS; }
    if (!winsByFamily[run.family]) beat.push(`FIRST ${run.family} WIN`);
    winsByFamily[run.family] = (winsByFamily[run.family] ?? 0) + 1;
  }
  return { records: { fastestWinS, winsByFamily, recent: [run, ...r.recent].slice(0, RECENT_MAX) }, beat };
}

/** A gun's family word from its look and firing: the named frame, else what it does. */
export function gunFamilyWord(g: { frame?: string | undefined; object?: string | undefined; kind: string; count: number; rate: number }): string {
  const FRAME: Record<string, string> = {
    pistol: 'PISTOL', revolver: 'PISTOL', smg: 'SMG', rifle: 'RIFLE', bolt: 'SNIPER', sniper: 'SNIPER', shotgun: 'SHOTGUN', double: 'SHOTGUN', pump: 'SHOTGUN',
    minigun: 'MINIGUN', launcher: 'LAUNCHER', bow: 'BOW', crossbow: 'BOW', flamer: 'FLAMER', staff: 'MAGIC', wand: 'MAGIC',
  };
  if (g.frame && FRAME[g.frame]) return FRAME[g.frame]!;
  if (g.object) return 'THING';
  switch (g.kind) {
    case 'melee': return 'MELEE';
    case 'beam': return 'BEAM';
    case 'stream': return 'FLAMER';
    case 'thrown': return 'THROWN';
    case 'charge': return 'RAIL';
    case 'spread': return 'SHOTGUN';
    default: return g.count > 1 ? 'SHOTGUN' : g.rate >= 8 ? 'SMG' : 'PISTOL';
  }
}

/** "4:05" from seconds. */
export const clockText = (s: number): string => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const fin = (x: unknown, lo: number, hi: number): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : undefined);
const text = (x: unknown, max: number): string | undefined => (typeof x === 'string' ? x.slice(0, max) : undefined);

/** Records from saved JSON, field by field (a bad entry is dropped); undefined when it is not an object. */
export function readRecords(x: unknown): Records | undefined {
  if (!isObj(x)) return undefined;
  const out = emptyRecords();
  out.fastestWinS = fin(x['fastestWinS'], 0, 1e7) ?? null;
  if (isObj(x['winsByFamily'])) {
    for (const [k, v] of Object.entries(x['winsByFamily']).slice(0, 40)) { const n = fin(v, 0, 1e9); if (n !== undefined) out.winsByFamily[k.slice(0, 24)] = Math.trunc(n); }
  }
  if (Array.isArray(x['recent'])) {
    for (const e of x['recent'].slice(0, RECENT_MAX)) {
      if (!isObj(e)) continue;
      const score = fin(e['score'], 0, 1e12);
      if (score === undefined) continue;
      out.recent.push({
        gun: text(e['gun'], 80) ?? 'Gun', family: text(e['family'], 24) ?? 'PISTOL', score, depth: Math.trunc(fin(e['depth'], 0, 99) ?? 0),
        won: e['won'] === true, fightS: fin(e['fightS'], 0, 1e7) ?? 0, heat: Math.trunc(fin(e['heat'], 0, 9) ?? 0),
        daily: typeof e['daily'] === 'string' ? e['daily'].slice(0, 10) : null,
      });
    }
  }
  return out;
}
