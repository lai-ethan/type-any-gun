// Challenge-room objectives: small state machines over plain events. The run
// feeds them what happened (time passing, hits, kills, standing on the pad,
// combo, the room clearing) and reads back the status and a HUD line. A won
// objective pays its reward (economy.ts objectiveScrap) and, for 'survive',
// 'holdPad' and 'carrier', ENDS the room (the integration kills or scatters
// what is left). A failed one leaves the room as a plain fight with no bonus.
//
// Base kinds: survive, noHit, carrier, holdPad. headhunter, combo and speedrun
// open on the unlock track (xp.ts).
//
// Pure.

export type ObjectiveKind = 'survive' | 'noHit' | 'carrier' | 'holdPad' | 'headhunter' | 'combo' | 'speedrun';
export const BASE_OBJECTIVES: readonly ObjectiveKind[] = ['survive', 'noHit', 'carrier', 'holdPad'];
export const UNLOCKABLE_OBJECTIVES: readonly ObjectiveKind[] = ['headhunter', 'combo', 'speedrun'];

export type ObjectiveEvent =
  | { t: 'time'; dt: number }
  | { t: 'hurt' }
  | { t: 'kill'; carrier?: boolean; headshot?: boolean }
  | { t: 'pad'; on: boolean }
  | { t: 'combo'; n: number }
  | { t: 'carrierEscaped' }
  | { t: 'clear' };

export type ObjectiveStatus = 'active' | 'won' | 'failed';

export interface ObjectiveState {
  kind: ObjectiveKind;
  status: ObjectiveStatus;
  /** Seconds since the room started. */
  elapsedS: number;
  /** Progress toward the goal in the kind's unit (seconds, kills, combo). */
  progress: number;
  /** The goal in the same unit. */
  goal: number;
  /** holdPad: the player is on the pad now. */
  onPad: boolean;
}

/**
 * How each kind plays. `goal(act)` is the target in the kind's unit; `endsRoom`
 * means winning finishes the room. `spawnMode` tells the run how to send
 * enemies: 'normal' (composeRoom waves), 'endless' (waves repeat until the
 * objective ends), 'carrier' (normal waves plus one fleeing carrier).
 */
export interface ObjectiveSpec {
  kind: ObjectiveKind;
  name: string;
  /** Shown on the map node and as the room banner. */
  brief: (goal: number) => string;
  goal: (act: number) => number;
  endsRoom: boolean;
  spawnMode: 'normal' | 'endless' | 'carrier';
  /** Sim notes for the integration. */
  notes: string;
}

export const OBJECTIVES: Readonly<Record<ObjectiveKind, ObjectiveSpec>> = {
  survive: {
    kind: 'survive', name: 'Hold Out', brief: (g) => `SURVIVE · ${g} S`,
    // Act I's is 25 s (a first challenge is a taste, not a whole life); +5 s an act after.
    goal: (act) => 20 + 5 * Math.max(1, Math.min(3, act)), endsRoom: true, spawnMode: 'endless',
    notes: 'Waves repeat (composeRoom, re-rolled each loop, at most ENDLESS_LOOPS times) until the timer ends; then every enemy left dies with no score. '
      + 'If everything sent is dead first, the room is survived.',
  },
  noHit: {
    kind: 'noHit', name: 'Untouched', brief: () => 'TAKE NO HITS FOR BONUS',
    goal: () => 1, endsRoom: false, spawnMode: 'normal',
    notes: 'A shield absorb is not a hit. Fails on the first pip lost; the room continues as a normal fight.',
  },
  carrier: {
    kind: 'carrier', name: 'Intercept', brief: (g) => `KILL THE CARRIER · ${g} S`,
    // 25 s in act 1: long enough to find it, short enough to force a chase.
    goal: (act) => 30 - 2.5 * act, endsRoom: true, spawnMode: 'carrier',
    notes: 'One carrier (a hasted elite shooter body, no weapon, marked with a beacon) spawns far from the player and runs between '
      + 'spawn points; it escapes when the timer runs out (send carrierEscaped). Killing it wins and ends the room.',
  },
  holdPad: {
    kind: 'holdPad', name: 'Uplink', brief: (g) => `STAND ON THE PAD · ${g} S`,
    goal: (act) => (act <= 1 ? 15 : act === 2 ? 18 : 20), endsRoom: true, spawnMode: 'endless',
    notes: 'A 3 m pad in the open. Progress fills while on it and drains at half speed off it. Enemies favour the pad. '
      + 'The waves stop after ENDLESS_LOOPS repeats: once everything sent is dead the room ends, the bonus lost.',
  },
  headhunter: {
    kind: 'headhunter', name: 'Headhunter', brief: (g) => `${g} WEAK-POINT KILLS`,
    goal: (act) => 6 + 3 * act, endsRoom: false, spawnMode: 'normal',
    notes: 'Counts kill events with crit set. Fails if the room clears first.',
  },
  combo: {
    kind: 'combo', name: 'Chain', brief: (g) => `${g}-KILL COMBO`,
    goal: (act) => 10 + 5 * act, endsRoom: false, spawnMode: 'normal',
    notes: 'Send the combo after every kill. Fails if the room clears first. Rooms with this objective get +1 swarm group if it fits the caps.',
  },
  speedrun: {
    kind: 'speedrun', name: 'Blitz', brief: (g) => `CLEAR IN ${g} S`,
    goal: (act) => 45 + 10 * act, endsRoom: false, spawnMode: 'normal',
    notes: 'The room clock (run.ts fightClock, which jumps when waves come early) is the timer.',
  },
};

/**
 * An endless room (survive, holdPad) repeats its waves at most this many times by act, then sends nothing more:
 * a player who ignores the pad meets a few waves and loses the bonus, never an endless stream.
 */
export const ENDLESS_LOOPS: Readonly<Record<number, number>> = { 1: 1, 2: 2, 3: 2 };

/** Drain rate off the pad, as a fraction of the fill rate. */
export const PAD_DRAIN = 0.5;

export function startObjective(kind: ObjectiveKind, act: number): ObjectiveState {
  return { kind, status: 'active', elapsedS: 0, progress: 0, goal: OBJECTIVES[kind].goal(act), onPad: false };
}

/** The next state after event `e` (the input is not changed). Won and failed are final. */
export function stepObjective(s: ObjectiveState, e: ObjectiveEvent): ObjectiveState {
  if (s.status !== 'active') return s;
  const n: ObjectiveState = { ...s };
  switch (e.t) {
    case 'time': {
      const dt = Math.max(0, Number.isFinite(e.dt) ? e.dt : 0);
      n.elapsedS += dt;
      if (n.kind === 'survive') n.progress = Math.min(n.goal, n.elapsedS);
      if (n.kind === 'holdPad') n.progress = Math.max(0, Math.min(n.goal, n.progress + (n.onPad ? dt : -dt * PAD_DRAIN)));
      if (n.kind === 'carrier') n.progress = Math.min(n.goal, n.elapsedS);
      if (n.kind === 'speedrun') { n.progress = Math.min(n.goal, n.elapsedS); if (n.elapsedS > n.goal) n.status = 'failed'; }
      if (n.kind === 'carrier' && n.elapsedS >= n.goal) n.status = 'failed';
      break;
    }
    case 'hurt':
      if (n.kind === 'noHit') n.status = 'failed';
      break;
    case 'kill':
      if (n.kind === 'carrier' && e.carrier) n.status = 'won';
      if (n.kind === 'headhunter' && e.headshot) n.progress++;
      break;
    case 'pad':
      n.onPad = e.on;
      break;
    case 'combo':
      if (n.kind === 'combo') n.progress = Math.max(n.progress, e.n);
      break;
    case 'carrierEscaped':
      if (n.kind === 'carrier') n.status = 'failed';
      break;
    case 'clear':
      if (n.kind === 'noHit') n.status = 'won';
      else if (n.kind === 'speedrun') n.status = n.elapsedS <= n.goal ? 'won' : 'failed';
      else if (n.kind === 'headhunter' || n.kind === 'combo') n.status = n.progress >= n.goal ? 'won' : 'failed';
      // survive and holdPad rooms stop sending after ENDLESS_LOOPS: everything sent is dead. Surviving it all is a
      // survive won; a pad not held by then is lost (the room ends, its bonus forfeit). A carrier room cannot clear while it runs.
      if (n.kind === 'survive') n.status = 'won';
      else if (n.kind === 'holdPad' || n.kind === 'carrier') n.status = 'failed';
      break;
  }
  if (n.status === 'active') {
    if ((n.kind === 'survive' || n.kind === 'holdPad' || n.kind === 'headhunter' || n.kind === 'combo') && n.progress >= n.goal) n.status = 'won';
  }
  return n;
}

/** Feeds several events in order. */
export function stepAll(s: ObjectiveState, events: readonly ObjectiveEvent[]): ObjectiveState {
  return events.reduce(stepObjective, s);
}

/** What a missed goal says before "· NO BONUS". */
const FAIL_LINE: Partial<Record<ObjectiveKind, string>> = { carrier: 'CARRIER ESCAPED', noHit: 'HIT TAKEN', holdPad: 'PAD LOST', speedrun: 'TOO SLOW' };

/** The HUD line: what to do and how far along (or the result; a win names its `reward` in scrap when given). */
export function objectiveLine(s: ObjectiveState, reward?: number | null): string {
  const spec = OBJECTIVES[s.kind];
  if (s.status === 'won') return `${spec.name.toUpperCase()} DONE${typeof reward === 'number' && reward > 0 ? ` · +${reward} SCRAP` : ''}`;
  // A miss loses only the bonus: the line says so (the room goes on to its clear).
  if (s.status === 'failed') return `${FAIL_LINE[s.kind] ?? `${spec.name.toUpperCase()} MISSED`} · NO BONUS`;
  const left = Math.max(0, Math.ceil(s.goal - s.progress));
  switch (s.kind) {
    case 'survive': return `SURVIVE · ${left} S LEFT`;
    case 'noHit': return 'TAKE NO HITS FOR BONUS';
    case 'carrier': return `KILL THE CARRIER · ${left} S LEFT`;
    // Seconds still to stand on it (they drain back off it), and where to go when off it.
    case 'holdPad': return s.onPad ? `HOLD THE PAD · ${left} S` : `STAND ON THE PAD · ${left} S LEFT`;
    case 'headhunter': return `WEAK-POINT KILLS ${s.progress}/${s.goal}`;
    case 'combo': return `COMBO ${s.progress}/${s.goal}`;
    case 'speedrun': return `CLEAR IN ${left} S`;
  }
}

/** True when winning this objective ends the room at once. */
export const endsRoomOnWin = (s: ObjectiveState): boolean => s.status === 'won' && OBJECTIVES[s.kind].endsRoom;
