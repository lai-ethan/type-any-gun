// Acts: a run is three acts. Each has its biome set, its enemy emphasis, its
// gun budget and its own boss. composeRoom() replaces the old per-room wave
// table and its overtime scaling (room 11 sent 144 swarm, room 20 sent 297):
// a room is now bought with THREAT POINTS from the act's weighted roster, and
// late difficulty comes from the mix, elites, affixes and boss behaviours —
// never from head count. Hard caps: at most MAX_ROOM_UNITS enemies a room
// (splitlings counted) and at most LIVE_CAP alive at once (the run already
// holds spawns back to honour it).
//
// Enemy kinds are plain strings matching sim/enemies.ts SpawnKind (tests check
// them against ENEMY_KINDS) so this file imports nothing that is being edited.
//
// Pure: the rng is injected.

import { pickWeighted, type Rng } from './rng';

export type ActNumber = 1 | 2 | 3;
export const ACTS: readonly ActNumber[] = [1, 2, 3];
/** Map steps per act before the boss (runmap.ts). */
export const STEPS_PER_ACT = 5;

/** The roster kinds composeRoom may pick (boss and splitling arrive by other means). */
export type RosterKind = 'chaser' | 'shooter' | 'shield' | 'swarm' | 'bomber' | 'sniper' | 'splitter' | 'charger' | 'healer';
export const ROSTER_KINDS: readonly RosterKind[] = ['chaser', 'shooter', 'shield', 'swarm', 'bomber', 'sniper', 'splitter', 'charger', 'healer'];

// ---------------------------------------------------------------- caps

/** At most this many enemies in one room, all waves together (each splitter counts with its splitlings). */
export const MAX_ROOM_UNITS = 64;
/** At most this many alive at once (rooms.ts LIVE_CAP; restated so tests can hold composeRoom to it per wave). */
export const LIVE_CAP = 40;
/**
 * A room's own caps, by act and step (the hard caps above are the ceiling): act I as it was; act II starts a
 * little above act I's last rooms and grows through the act; act III a little above that. Most alive at once
 * (every body counted: a swarm unit, a splitling, an elite's squad and a boss's call each count one; the sim
 * holds splits and calls to it too, RunTune.liveCap) and most sent all told (splitlings counted).
 */
export const ACT_LIVE_CAP: Readonly<Record<ActNumber, readonly number[]>> = {
  1: [12, 12, 12, 12, 12, 12],
  2: [11, 12, 13, 14, 14, 12],
  3: [14, 15, 16, 17, 17, 14],
};
// Acts II and III are fewer, denser waves (the judge's round: act II rooms took 40-60 s of waves): a room keeps more
// alive at once and sends about twice what it keeps alive, so an ordinary room is 30-40 s, never minutes. A boss room
// (index 5) keeps its old caps: its adds and summons are as they were.
export const ACT_ROOM_UNITS: Readonly<Record<ActNumber, readonly number[]>> = {
  1: [20, 28, 34, 36, 38, 38],
  2: [22, 24, 26, 28, 29, 46],
  3: [33, 36, 39, 42, 44, 60],
};
const stepOf = (step: number) => Math.max(0, Math.min(STEPS_PER_ACT, Math.trunc(step)));
/** Most enemies alive (and arriving) at once in a room at (act, step), a swarm unit or splitling counting half. */
export const liveCapAt = (act: ActNumber, step: number): number => ACT_LIVE_CAP[act][stepOf(step)]!;
/** Most enemies a room at (act, step) sends all told (splitlings counted; endless challenges and twists included). */
export const roomUnitsAt = (act: ActNumber, step: number): number => ACT_ROOM_UNITS[act][stepOf(step)]!;
/** What one enemy of `kind` weighs against liveCapAt: every body counts one (a swarm of 24 is 24 at once). */
export const liveWeight = (_kind: string): number => 1;
/** Swarm arrive in groups of this many (sim/enemies.ts SWARM_GROUP). */
export const SWARM_GROUP = 8;
/** At most this many swarm groups in a room: swarm is texture, not the threat. */
export const MAX_SWARM_GROUPS = 3;
/** Splitlings a dying splitter leaves (sim/enemies.ts SPLIT_COUNT). */
export const SPLIT_COUNT = 2;

/**
 * Threat points per enemy: roughly how much of a room's danger one adds, from
 * its hp, speed and how it pressures the player (a sniper or healer is worth
 * more than its hp says). A swarm unit is cheap; a group of 8 is ~2.8.
 */
export const THREAT: Readonly<Record<RosterKind, number>> = {
  chaser: 1, shooter: 1.4, shield: 2.2, swarm: 0.35, bomber: 2, sniper: 2.4, splitter: 1.8, charger: 2.8, healer: 2.6,
};
/** An elite costs this many times its kind (bigger, faster, maybe an affix). */
export const ELITE_THREAT = 2.5;
/** A mini-boss costs this many times its kind. */
export const MINIBOSS_THREAT = 6;

/** Units one enemy takes against MAX_ROOM_UNITS. */
export const unitsOf = (k: RosterKind): number => (k === 'splitter' ? 1 + SPLIT_COUNT : 1);

// ---------------------------------------------------------------- biomes

export interface Biome {
  id: string;
  name: string;
  act: ActNumber;
  /** rooms.ts layout names this biome draws from. */
  layouts: readonly string[];
  /** arena.ts ArenaModifier this biome rolls more often (the renderer may also retint by biome id). */
  modifierBias?: string;
  /** Unlocked on the track (xp.ts) rather than from the start. */
  unlock?: boolean;
  /** One line for the map header. */
  blurb: string;
}

/** Every existing layout is used by a base biome; the unlockable biomes remix them with a bias. */
export const BIOMES: readonly Biome[] = [
  { id: 'yards', name: 'The Yards', act: 1, layouts: ['plaza', 'junction', 'dockyard', 'terraces', 'ring road'], blurb: 'Open lots and stacked containers' },
  { id: 'works', name: 'The Works', act: 2, layouts: ['colonnade', 'gorge', 'bastion', 'overpass', 'twin spires'], blurb: 'Pillars, trenches and catwalks' },
  { id: 'core', name: 'The Core', act: 3, layouts: ['caldera', 'thornfield', 'rubble', 'coliseum'], blurb: 'Heat, spikes and broken ground' },
  { id: 'glasshouse', name: 'Glasshouse', act: 1, layouts: ['plaza', 'colonnade', 'terraces'], modifierBias: 'overcharged', unlock: true,
    blurb: 'Sunlit glass; the ledges hum with charge' },
  { id: 'undercroft', name: 'Undercroft', act: 2, layouts: ['gorge', 'rubble', 'bastion'], modifierBias: 'darkness', unlock: true,
    blurb: 'Low light, close quarters' },
  { id: 'skyworks', name: 'Skyworks', act: 3, layouts: ['overpass', 'terraces', 'coliseum'], modifierBias: 'swift', unlock: true,
    blurb: 'High walkways, quick enemies' },
];
export const BIOME_BY_ID: ReadonlyMap<string, Biome> = new Map(BIOMES.map((b) => [b.id, b]));

/** The biomes act `act` may use, given unlocked biome ids. */
export function biomesFor(act: ActNumber, unlocked: ReadonlySet<string> = new Set()): Biome[] {
  return BIOMES.filter((b) => b.act === act && (!b.unlock || unlocked.has(b.id)));
}

// ---------------------------------------------------------------- per act

export interface ActSpec {
  act: ActNumber;
  name: string;
  /** Roster weights: what this act emphasises. Act 1 teaches the basics; act 2 adds ranged pressure; act 3 heavies and support. */
  roster: Readonly<Partial<Record<RosterKind, number>>>;
  /** Threat points of a Fight at step 0; +threatPerStep each step. */
  threat0: number;
  threatPerStep: number;
  /** Share of non-swarm picks made elite at step 0; +0.01 a step. */
  eliteShare: number;
  /** Chance an elite carries an affix. */
  affixChance: number;
  /** Mini-boss kinds for Elite nodes and late Fights. */
  minibosses: readonly RosterKind[];
  /** Waves a room is split into (more waves = longer, more varied rooms). */
  waves: number;
  /** Seconds between this act's waves (WAVE_GAP_S when absent). */
  waveGapS?: number;
  /**
   * A fight paces itself to the player: its next wave waits while more than this many enemies are alive or arriving
   * (absent: waves come on their clock). A slow killer meets the room a few at a time, not all of it at once.
   */
  waveHold?: number;
  /** Gun power budget at step 0 (run.ts arm()); +BUDGET_PER_STEP a step. */
  budget0: number;
  boss: string;
  /** The first step a kind may appear at in this act (absent = from step 0): act 1 introduces kinds one step at a time. */
  intro?: Readonly<Partial<Record<RosterKind, number>>>;
  /**
   * Enemy hp and fire rate in this act, on top of the sim's per-room scaling (the run folds them
   * into the sim's tune). The gun's budget grows ×3–4 over the run while the room scaling grows
   * enemy hp ×2.7: without this, later acts would get easier.
   */
  enemyHpMul: number;
  enemyFireMul: number;
  /** Enemy move speed in this act (on top of the run's mods). */
  enemySpeedMul: number;
  /** Straight enemy orbs' speed in this act (bosses' included; on top of the run's mods). */
  orbSpeedMul: number;
  /**
   * Burst grace (sim RunTune.burstPips / burstWindowS): at most this many pips lost within
   * burstWindowS seconds; 0 = only the usual second of invulnerability after a hit.
   */
  burstPips: number;
  burstWindowS: number;
  /** Swarm groups a room may have at most (MAX_SWARM_GROUPS when absent). */
  maxSwarm?: number;
  /** Later waves are bigger: wave i weighs 1 + waveRamp × i (0 or absent: even waves). */
  waveRamp?: number;
  /** Melee rushers in their attack run at once at most (sim RunTune.attackTokens); the rest hold off at range. */
  attackTokens: number;
  /** New arrivals move at approachMul of their speed for their first approachS seconds (sim RunTune). */
  approachS: number;
  approachMul: number;
  /** Seconds at least between two ranged enemy shots in a room (sim RunTune.volleyGapS). */
  volleyGapS: number;
  /** The boss's lull between attacks, s, and its calm opening (sim RunTune.bossRestS / bossCalmS). */
  bossRestS: number;
  bossCalmS: number;
}

export const ACT_SPECS: Readonly<Record<ActNumber, ActSpec>> = {
  1: {
    act: 1, name: 'Act I', roster: { chaser: 30, shooter: 20, swarm: 18, splitter: 10, charger: 8, bomber: 6, shield: 8 },
    // 12 threat ≈ 7 chasers and two shooters (the old room 1); 24 by step 4.
    threat0: 19, threatPerStep: 3, eliteShare: 0, affixChance: 0, minibosses: ['shield', 'charger'], waves: 5, waveHold: 4, budget0: 100, boss: 'warden',
    // The first room is chasers and shooters; the rest a step or two after (shields need flanking: step 3).
    // Swarm from step 2 and one group a room at most: the second room is a step up, never 25 bodies at once.
    intro: { swarm: 3, splitter: 1, charger: 2, shield: 3, bomber: 3 }, enemyHpMul: 0.85, enemyFireMul: 0.85, enemySpeedMul: 0.9, orbSpeedMul: 0.85, maxSwarm: 1,
    // The first wave is the smallest: a starting gun meets a few, then more.
    waveRamp: 0.6,
    // Act I never takes the health bar in a few seconds: one pip in any 3 s at most (5 health lasts 12 s of the worst).
    burstPips: 1, burstWindowS: 4,
    // One rusher commits at a time; a new arrival walks in for its first 2.5 s (a slow gun has time to reload).
    attackTokens: 1, approachS: 2.5, approachMul: 0.6,
    // Ranged fire is spaced: at most one orb or shell a second across the room, so it can be read and dodged.
    volleyGapS: 1,
    // The Warden teaches: a real lull between attacks, and its first 10 s are slow and clearly told.
    bossRestS: 2.6, bossCalmS: 12,
  },
  2: {
    act: 2, name: 'Act II', roster: { chaser: 14, shooter: 16, shield: 10, swarm: 12, sniper: 10, bomber: 10, splitter: 12, healer: 8, charger: 8 },
    // 22 ≈ act I's last rooms in threat, but with half the bodies.
    // Rooms are four dense waves, 6 s apart, the next coming as the last is nearly dead (run.ts LATE_FEW_LEFT): ~30 s.
    // The pressure is ranged fire a player dodges (half a second between shots across the room, quick orbs): standing
    // still costs health, moving answers it.
    threat0: 33, threatPerStep: 8, eliteShare: 0.1, affixChance: 0.3, minibosses: ['bomber', 'shield', 'sniper'], waves: 4, waveGapS: 6, budget0: 240, boss: 'lamplighter', maxSwarm: 2,
    enemyHpMul: 1.35, enemyFireMul: 1.25, enemySpeedMul: 1, orbSpeedMul: 1.4, burstPips: 2, burstWindowS: 5, attackTokens: 2, approachS: 1.5, approachMul: 0.8, volleyGapS: 0.5, bossRestS: 1.6, bossCalmS: 8,
  },
  3: {
    act: 3, name: 'Act III', roster: { chaser: 8, shooter: 6, shield: 14, swarm: 12, sniper: 14, bomber: 12, splitter: 10, healer: 10, charger: 14 },
    // 26 at step 0, 38 by step 4: hard because of who comes, under 64 bodies.
    // 22 at step 0 (act II's last rooms 24), +3.5 a step.
    threat0: 67, threatPerStep: 11, eliteShare: 0.18, affixChance: 0.5, minibosses: ['charger', 'healer', 'sniper'], waves: 5, waveGapS: 6, budget0: 400, boss: 'foundry-mind', maxSwarm: 2,
    enemyHpMul: 1.75, enemyFireMul: 1.45, enemySpeedMul: 1, orbSpeedMul: 1.15, burstPips: 1, burstWindowS: 1.8, attackTokens: 4, approachS: 0.8, approachMul: 0.9, volleyGapS: 0.4, bossRestS: 2, bossCalmS: 12,
  },
};

/**
 * A charge gun (a bow, a crossbow, a railgun) draws this much faster by act (sim RunTune.chargeDrawMul): its few heavy
 * shots are capped in damage, so in acts II and III's crowds it fell furthest behind (the judge's round: a crossbow
 * died in an act II room of thirty). Never slower than its own draw.
 */
export const CHARGE_DRAW_MUL: Readonly<Record<ActNumber, number>> = { 1: 1.15, 2: 1.4, 3: 1.5 };

/**
 * Act I's hurt player finds health more often (sim RunTune.lowHealthPipBoost): a kill's pip chance × (1 + this × the
 * share of health missing), so at one health of five about one kill in five drops a pip. A player who is barely hit
 * sees no change; acts II and III have none.
 */
export const ACT1_LOW_HEALTH_PIP_BOOST = 5;

/** Gun budget gained per map step inside an act (the act jump is the big one). */
export const BUDGET_PER_STEP = 15;

/**
 * The power budget for the gun at (act, step) before RunMods.budgetMul; step 5 is
 * the boss. Act 1: 100 → 175, act 2: 240 → 315, act 3: 400 → 475. The jumps at
 * act starts (+37%, +27%) are what makes the typed gun visibly stronger.
 */
export function actBudget(act: ActNumber, step: number): number {
  return ACT_SPECS[act].budget0 + BUDGET_PER_STEP * Math.max(0, Math.min(STEPS_PER_ACT, Math.trunc(step)));
}

/**
 * The old room number to pass to the sim's per-room scaling (enemy hp
 * HP_PER_ROOM, fire rate FIRE_PER_ROOM): act 1 steps 0–5 → 1–6, act 2 → 7–12,
 * act 3 → 13–18. Keeps enemy hp in step with actBudget.
 */
export function scalingRoom(act: ActNumber, step: number): number {
  return (act - 1) * (STEPS_PER_ACT + 1) + Math.max(0, Math.min(STEPS_PER_ACT, Math.trunc(step))) + 1;
}

// ---------------------------------------------------------------- elite affixes

export type Affix = 'hasted' | 'armored' | 'volatile' | 'regenerating' | 'warding' | 'splitting' | 'shielded';
export const AFFIXES: Readonly<Record<Affix, { name: string; behaviour: string; minAct: ActNumber }>> = {
  hasted: { name: 'Hasted', behaviour: 'moves and winds up 25% faster', minAct: 2 },
  armored: { name: 'Armored', behaviour: 'takes 30% less from non-weak-point hits; plating glints', minAct: 2 },
  volatile: { name: 'Volatile', behaviour: 'on death, glows for 0.8 s then bursts (3.5 m, 1 damage)', minAct: 2 },
  regenerating: { name: 'Regenerating', behaviour: 'heals 2% max hp a second unless hit in the last 2 s', minAct: 3 },
  warding: { name: 'Warding', behaviour: 'every 8 s gives allies within 6 m a one-hit ward (visible ring)', minAct: 3 },
  splitting: { name: 'Splitting', behaviour: 'on death, breaks into two splitlings', minAct: 2 },
  shielded: { name: 'Shielded', behaviour: 'a one-hit ward that comes back 5 s after it breaks', minAct: 3 },
};
export const AFFIX_IDS = Object.keys(AFFIXES) as Affix[];

/**
 * Elite mutators: every Elite node's mini-boss carries one, from act I on, so an Elite
 * room is a different fight each time (plain elites roll AFFIXES by act as before).
 */
export const MUTATORS: readonly Affix[] = ['volatile', 'hasted', 'regenerating', 'splitting', 'shielded'];
/** Extra units an affix adds to its room (splitting leaves SPLIT_COUNT splitlings). */
export const affixUnits = (a: Affix | undefined): number => (a === 'splitting' ? SPLIT_COUNT : 0);

// ---------------------------------------------------------------- composing a room

export type CombatNode = 'fight' | 'elite' | 'challenge' | 'boss';

/** One spawn call or a batch of the same kind arriving together (like rooms.ts WaveEntry, plus affix). */
export interface SpawnRow {
  kind: RosterKind;
  /** Individual enemies (swarm: a multiple of SWARM_GROUP). */
  count: number;
  /** Seconds after the fight starts. */
  atS: number;
  rank?: 'elite' | 'miniboss';
  affix?: Affix;
}

export interface RoomPlan {
  rows: SpawnRow[];
  /** Enemies the room sends, splitlings counted. */
  units: number;
  /** Threat points spent. */
  threat: number;
  elites: number;
  minibosses: number;
}

export interface ComposeOptions {
  act: ActNumber;
  /** Map step 0–4 (5 = the boss room's escorts). */
  step: number;
  node: CombatNode;
  /** RunMods.threatMul / eliteChanceAdd / affixChanceAdd (defaults neutral). */
  threatMul?: number;
  /** The gun's share of act I's threat (GunTags.threat): applied last, the opener's cap included. */
  gunMul?: number;
  eliteChanceAdd?: number;
  affixChanceAdd?: number;
  /**
   * A challenge room's goal. TAKE NO HITS ('noHit') is a fight the act's own roster sends at the challenge's lighter
   * threat (its goal only forfeits a bonus, never makes the room deadlier); the timed goals skip CHALLENGE_SKIP kinds.
   */
  objective?: string;
}

/** Node multipliers on threat. Elite rooms are harder AND pay better (economy.ts). */
export const NODE_THREAT: Readonly<Record<CombatNode, number>> = { fight: 1, elite: 1.15, challenge: 0.85, boss: 0.35 };
/**
 * Act I's elite and challenge rooms on top of NODE_THREAT: lighter, so a first-time player who takes the risk
 * loses about two health there, not the whole bar.
 */
export const ACT1_RISK_THREAT: Readonly<Partial<Record<CombatNode, number>>> = { elite: 0.92, challenge: 0.85 };
/** Kinds an act I challenge never sends (its endless waves with shields and shooters at once were a wall). */
export const ACT1_CHALLENGE_SKIP: readonly RosterKind[] = ['shield', 'bomber'];
/** Act II's challenges skip the same kinds (a pad or a clock to watch is the room's pressure) and send this share of a fight's threat (× NODE_THREAT). */
export const CHALLENGE_SKIP_ACTS: readonly ActNumber[] = [1, 2];
export const LATE_CHALLENGE_THREAT: Readonly<Partial<Record<ActNumber, number>>> = { 2: 0.85, 3: 0.9 };
/** How loosely a room's kinds keep their seeded order across its waves (composeRoom): 0 one kind a wave, larger more mixed. */
export const WAVE_MIX = 5;
/** Seconds between waves. */
export const WAVE_GAP_S = 7;
/**
 * A challenge room's waves by act (its clock, pad or carrier is the pressure, so it keeps the old spread of waves,
 * WAVE_GAP_S apart): acts II and III's fights are fewer, denser waves (ActSpec.waves, waveGapS).
 */
export const CHALLENGE_WAVES: Readonly<Partial<Record<ActNumber, number>>> = { 2: 7, 3: 9 };
/** The Warden's escorts are lighter still (act I's boss is the first one a player meets). */
export const ACT1_ESCORT_MUL = 0.5;
/** Acts II and III's boss escorts (× NODE_THREAT.boss): the boss and its own adds are the fight; a plain gun can win it by dodging. */
export const LATE_ESCORT_MUL: Readonly<Partial<Record<ActNumber, number>>> = { 2: 0.8, 3: 0.45 };

/** The threat points for a room. */
export function roomThreat(o: ComposeOptions): number {
  const a = ACT_SPECS[o.act];
  const step = Math.max(0, Math.min(STEPS_PER_ACT, Math.trunc(o.step)));
  const base = (o.act === 1 && step === 1 ? Math.min(SECOND_ROOM_THREAT, a.threat0 + a.threatPerStep) : a.threat0 + a.threatPerStep * step)
    + (STEP_THREAT[o.act]?.[step] ?? 0);
  const t = base * NODE_THREAT[o.node] * (o.node === 'boss' ? (o.act === 1 ? ACT1_ESCORT_MUL : LATE_ESCORT_MUL[o.act] ?? 1) : 1) * (o.act === 1 ? ACT1_RISK_THREAT[o.node] ?? 1 : o.node === 'challenge' ? LATE_CHALLENGE_THREAT[o.act] ?? 1 : 1) * (o.threatMul ?? 1);
  return (isOpener(o) ? Math.min(OPENER_THREAT, t) : t) * (o.gunMul ?? 1);
}

/**
 * Threat added at (act, step) on top of the act's slope: act I's middle rooms bite a little harder
 * (players there coast), act III's first room eases in from the act before.
 */
export const STEP_THREAT: Readonly<Partial<Record<ActNumber, Readonly<Partial<Record<number, number>>>>>> = {
  // Act I's middle rooms (where shields and the swarm arrive) a little lighter: a first-time player loses about one health a room.
  1: { 2: 0, 3: -1.5, 4: -4 },
  3: { 0: -6 },
};

/** Act I's second step is a step up from the opener, not a wall: its base threat (15 by the act's slope) is held to this; node and run multipliers still apply. */
export const SECOND_ROOM_THREAT = 10;

/**
 * The run's first room (act 1, step 0) is the onboarding room: at most this many threat points (three or four
 * enemies), its rank and file at OPENER_HP_MUL, their shots slow and few (OPENER_FIRE_MUL, OPENER_ORB_SPEED_MUL), and
 * at most one health in any EASE_BURST_S[0] seconds: a player who cannot aim yet gets through it and learns.
 */
export const OPENER_THREAT = 4.5;
/** The first room's enemies have this share of their hp (a wild aim still kills them). */
export const OPENER_HP_MUL = 0.7;
/** The first room's straight orbs fly at this share of their speed (seen coming, stepped out of). */
export const OPENER_ORB_SPEED_MUL = 0.7;
/**
 * The run's first this many rooms (act I) never end it: a hit that would take the last health leaves one (a first-time
 * player who cannot aim yet gets through them and learns; from the third room on health is the run's).
 */
export const ONBOARD_GUARD_ROOMS = 2;
/** The second room's enemies have this share of their hp. */
export const SECOND_ROOM_HP_MUL = 0.85;
/** The run's first room comes in this many waves (the act's other rooms in ActSpec.waves). */
export const OPENER_WAVES = 3;
/** The run's first room: enemy fire rate × this (its shooters teach dodging before they punish standing still). */
export const OPENER_FIRE_MUL = 0.45;
/**
 * Act I's first EASE_STEPS rooms are where a new player learns: one rusher commits at a time, enemies move at
 * EASE_SPEED_MUL and walk in slowly for their first EASE_APPROACH_S seconds.
 */
export const EASE_STEPS = 3;
export const EASE_SPEED_MUL = 0.85;
export const EASE_APPROACH_S = 4;
/** Act I's eased rooms by step: at most one health in any this many seconds (the act's own is ActSpec.burstWindowS). */
export const EASE_BURST_S: readonly number[] = [6, 5, 4];
/** Act I's eased rooms after the first: straight orbs at this share of their speed. */
export const EASE_ORB_SPEED_MUL = 0.85;
export const isEased = (act: number, step: number): boolean => act === 1 && Math.trunc(step) < EASE_STEPS;
/** The only kinds the first room sends. */
export const OPENER_KINDS: readonly RosterKind[] = ['chaser', 'shooter'];
/** True for the run's first room: act 1 step 0 (always a Fight, the tutorial room). */
export const isOpener = (o: Pick<ComposeOptions, 'act' | 'step' | 'node'>): boolean => o.act === 1 && Math.trunc(o.step) === 0 && o.node === 'fight';

/**
 * Buys a room with threat points: kinds by the act's roster weight, elites by
 * the act's share, a mini-boss in Elite rooms (and in step-4 Fights from act 2),
 * all under the room's roomUnitsAt (never over MAX_ROOM_UNITS) and MAX_SWARM_GROUPS, then split into waves with no
 * wave over LIVE_CAP. Deterministic for a given rng state.
 */
export function composeRoom(rng: Rng, o: ComposeOptions): RoomPlan {
  const spec = ACT_SPECS[o.act];
  const step = Math.max(0, Math.min(STEPS_PER_ACT, Math.trunc(o.step)));
  // The run's first room teaches: plain chasers and shooters, fewer of them, whatever the tier or twist.
  const opener = isOpener(o);
  let budget = roomThreat(o);
  // The room's own cap on bodies (act II's first rooms send fewer than its last).
  const maxUnits = Math.min(MAX_ROOM_UNITS, roomUnitsAt(o.act, step));
  const eliteShare = opener ? 0 : Math.min(0.45, spec.eliteShare + 0.01 * step + (o.eliteChanceAdd ?? 0) + (o.node === 'elite' ? 0.1 : 0));
  const affixChance = Math.min(1, spec.affixChance + (o.affixChanceAdd ?? 0));
  type Pick = { kind: RosterKind; rank?: 'elite' | 'miniboss'; affix?: Affix };
  const picks: Pick[] = [];
  let units = 0;
  let swarmGroups = 0;
  let threat = 0;

  const rollAffix = (): Affix | undefined => {
    if (rng.next() >= affixChance) return undefined;
    const ok = AFFIX_IDS.filter((a) => AFFIXES[a].minAct <= o.act);
    return ok.length ? ok[Math.floor(rng.next() * ok.length)] : undefined;
  };

  const wantsMiniboss = !opener && (o.node === 'elite' || (o.node === 'fight' && step >= 4 && o.act >= 2 && rng.next() < 0.5));
  if (wantsMiniboss) {
    // A mini-boss the room can afford (an early elite room cannot pay for a charger's).
    // Only a kind the act has brought in by this step (no shield before act I's fourth room, even as an elite).
    const met = spec.minibosses.filter((k) => step >= (spec.intro?.[k] ?? 0));
    const known: readonly RosterKind[] = met.length > 0 ? met : ['chaser'];
    const fit = known.filter((k) => THREAT[k] * MINIBOSS_THREAT <= budget + 1.5);
    const pool = fit.length > 0 ? fit : known;
    const kind = pool[Math.floor(rng.next() * pool.length)]!;
    const cost = THREAT[kind] * MINIBOSS_THREAT;
    // An Elite node's mini-boss carries a mutator.
    const mutator = o.node === 'elite' ? MUTATORS[Math.floor(rng.next() * MUTATORS.length)]! : undefined;
    picks.push(mutator ? { kind, rank: 'miniboss', affix: mutator } : { kind, rank: 'miniboss' });
    units += unitsOf(kind) + affixUnits(mutator);
    threat += cost;
    budget -= cost;
  }

  const kinds = ROSTER_KINDS.filter((k) => (spec.roster[k] ?? 0) > 0 && step >= (spec.intro?.[k] ?? 0) && (!opener || OPENER_KINDS.includes(k))
    && !(CHALLENGE_SKIP_ACTS.includes(o.act) && o.node === 'challenge' && o.objective !== 'noHit' && ACT1_CHALLENGE_SKIP.includes(k)));
  // A boss calls its own adds: its escorts get one swarm group at most.
  // The Warden's escorts send none (its own swarm call is the act's first): a first-time player is not mobbed.
  const maxSwarm = o.node === 'boss' ? (o.act === 1 ? 0 : 1) : spec.maxSwarm ?? MAX_SWARM_GROUPS;
  for (let guard = 0; guard < 200 && budget > 0.5; guard++) {
    const fits = (k: RosterKind) => {
      if (k === 'swarm') return swarmGroups < maxSwarm && units + SWARM_GROUP <= maxUnits && THREAT.swarm * SWARM_GROUP <= budget + 1;
      return units + unitsOf(k) <= maxUnits && THREAT[k] <= budget + 0.5;
    };
    const kind = pickWeighted(rng, kinds, (k) => (fits(k) ? spec.roster[k] ?? 0 : 0));
    if (!kind) break;
    if (kind === 'swarm') {
      picks.push({ kind });
      swarmGroups++;
      units += SWARM_GROUP;
      const cost = THREAT.swarm * SWARM_GROUP;
      threat += cost;
      budget -= cost;
      continue;
    }
    let rank: 'elite' | undefined;
    let cost = THREAT[kind];
    if (rng.next() < eliteShare && cost * ELITE_THREAT <= budget + 0.5) { rank = 'elite'; cost *= ELITE_THREAT; }
    const rolled = rank ? rollAffix() : undefined;
    const affix = rolled && units + unitsOf(kind) + affixUnits(rolled) > maxUnits ? undefined : rolled;
    picks.push(affix ? { kind, rank: 'elite', affix } : rank ? { kind, rank } : { kind });
    units += unitsOf(kind) + affixUnits(affix);
    threat += cost;
    budget -= cost;
  }

  // Waves: the opening wave is the plain enemies, the mini-boss closes the room.
  // The run's first room stays quick (three small waves); a boss's escorts come in two.
  const nWaves = Math.max(1, o.node === 'boss' ? 2 : opener ? OPENER_WAVES : o.node === 'challenge' ? CHALLENGE_WAVES[o.act] ?? spec.waves : spec.waves);
  const mini = picks.filter((p) => p.rank === 'miniboss');
  const rest = picks.filter((p) => p.rank !== 'miniboss');
  // The run's first room ramps: chasers (melee, slow to land a hit) open it, the shooters come after.
  if (opener) rest.sort((a, b) => (a.kind === 'chaser' ? 0 : 1) - (b.kind === 'chaser' ? 0 : 1));
  else if (o.node !== 'boss' && nWaves > 2) {
    // Each wave has its own make-up: the kinds come in a seeded order, loosely (a little jitter mixes neighbours), so one
    // wave leans on rushers, the next on shooters or a pack, rather than every wave the same mix.
    const ord = [...ROSTER_KINDS];
    for (let i = ord.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [ord[i], ord[j]] = [ord[j]!, ord[i]!]; }
    // Swarm groups are spread through the room (never two packs in one wave).
    const packs = rest.filter((p) => p.kind === 'swarm');
    const key = new Map(rest.map((p) => [p, p.kind === 'swarm'
      ? ((packs.indexOf(p) + 0.5) / packs.length) * (ord.length + WAVE_MIX)
      : ord.indexOf(p.kind) + rng.next() * WAVE_MIX]));
    rest.sort((a, b) => key.get(a)! - key.get(b)!);
  }
  const waves: Pick[][] = Array.from({ length: nWaves }, () => []);
  // Wave i takes a share 1 + ramp × i of the picks (even with no ramp).
  const ramp = spec.waveRamp ?? 0;
  const weights = Array.from({ length: nWaves }, (_, i) => 1 + ramp * i);
  const total = weights.reduce((a, b) => a + b, 0);
  const waveOf = (i: number): number => {
    const u = ((i + 0.5) / Math.max(1, rest.length)) * total;
    let acc = 0;
    for (let k = 0; k < nWaves; k++) { acc += weights[k]!; if (u < acc) return k; }
    return nWaves - 1;
  };
  rest.forEach((p, i) => waves[ramp > 0 ? waveOf(i) : Math.min(nWaves - 1, Math.floor((i * nWaves) / Math.max(1, rest.length)))]!.push(p));
  for (const m of mini) waves[nWaves - 1]!.push(m);

  const rows: SpawnRow[] = [];
  waves.forEach((w, wi) => {
    // A boss room's escorts arrive late (the boss is the opening act).
    const atS = (o.node === 'boss' ? 20 : 0) + wi * (o.node === 'boss' || o.node === 'challenge' ? WAVE_GAP_S : spec.waveGapS ?? WAVE_GAP_S);
    for (const p of w) {
      const n = p.kind === 'swarm' ? SWARM_GROUP : 1;
      const same = !p.rank && rows.find((r) => r.atS === atS && r.kind === p.kind && !r.rank);
      if (same) same.count += n;
      else rows.push({ kind: p.kind, count: n, atS, ...(p.rank ? { rank: p.rank } : {}), ...(p.affix ? { affix: p.affix } : {}) });
    }
  });
  return {
    rows, units, threat,
    elites: picks.filter((p) => p.rank === 'elite').length,
    minibosses: mini.length,
  };
}

/** How many waves `rows` make: entries arriving at the same second are one wave (the HUD's WAVE n/N, the map card). */
export function waveGroups(rows: readonly { atS: number }[]): number {
  const at: number[] = [];
  for (const r of rows) if (!at.some((t) => Math.abs(t - r.atS) < 0.01)) at.push(r.atS);
  return at.length;
}

/** Units arriving in each wave (rows grouped by atS), for the LIVE_CAP check. */
export function unitsPerWave(plan: RoomPlan): number[] {
  const by = new Map<number, number>();
  for (const r of plan.rows) by.set(r.atS, (by.get(r.atS) ?? 0) + r.count * (unitsOf(r.kind) + affixUnits(r.affix)));
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, n]) => n);
}

// ---------------------------------------------------------------- bosses

export type PatternShape = 'ring' | 'fan' | 'spiral' | 'sweep' | 'line' | 'beam' | 'circles' | 'slam' | 'charge' | 'summon' | 'zone' | 'blink';

/**
 * One telegraphed attack. `tellS` is the base wind-up (× RunMods.telegraphMul,
 * floored at TELL_MIN_S); the tell is BOTH a visual and a sound so it reads in
 * a crowd. Damage is in pips. `params` are the sim's tuning numbers.
 */
export interface AttackPattern {
  id: string;
  name: string;
  shape: PatternShape;
  tellS: number;
  tellVisual: string;
  tellAudio: string;
  damagePips: number;
  cooldownS: number;
  params: Readonly<Record<string, number>>;
  /** How a player beats it: the design promise the sim must keep. */
  counterplay: string;
}

export interface BossPhase {
  /** Enters at or below this fraction of max hp (phase 1 is 1). Phases only ever rise. */
  fromHp: number;
  /** Pattern ids it cycles, in order, cooldowns respected. */
  patterns: readonly string[];
  /** Adds it calls in this phase, if any (still under LIVE_CAP). */
  adds?: { kind: RosterKind; count: number; everyS: number; maxAlive: number };
  /** What changes on entry (a roar, a ring, arena change), for the sim and the renderer. */
  onEnter: string;
}

export interface BossSpec {
  id: string;
  name: string;
  /** HUD subtitle. */
  title: string;
  act: ActNumber;
  /** × ENEMY_STATS.boss.hp (1500) at the sim's scaling room and the act's enemyHpMul (bossHp). */
  hpMul: number;
  speed: number;
  radius: number;
  /** Which layout the fight uses (a rooms.ts layout name), chosen for the patterns. */
  arena: string;
  phases: readonly BossPhase[];
  patterns: readonly AttackPattern[];
  /** Weak point (sim HEAD_ZONES style): where crits land. */
  weakPoint: string;
  /** Behaviour notes for the sim engineer. */
  notes: string;
}

export const BOSSES: readonly BossSpec[] = [
  {
    id: 'warden', name: 'The Warden', title: 'Keeper of the Yards', act: 1, hpMul: 1.2, speed: 2.5, radius: 1.5, arena: 'warden-coliseum',
    weakPoint: 'the glowing eye on its front face (crit ×1.5)',
    notes: 'The existing boss (sim/enemies.ts stepBoss), kept as act 1’s teacher. Changes: every pattern gets the tell below '
      + '(today rings fire with no wind-up), and the phase-2 swarm call respects maxAlive. Hovers, turns to face the player.',
    phases: [
      // The stomp's ring lands where the player stands: standing still is the one way to lose to it.
      { fromHp: 1, patterns: ['warden-ring', 'warden-stomp', 'warden-fan'], onEnter: 'rises from the floor; arena lights come up' },
      { fromHp: 2 / 3, patterns: ['warden-spiral', 'warden-ring'], adds: { kind: 'chaser', count: 2, everyS: 30, maxAlive: 2 },
        onEnter: 'BOSS_PHASE_RING burst after a 1 s pause; eye turns amber' },
      { fromHp: 1 / 3, patterns: ['warden-sweep', 'warden-stomp', 'warden-gap-ring'], onEnter: 'BOSS_PHASE_RING burst; eye turns red; music up a step' },
    ],
    patterns: [
      { id: 'warden-ring', name: 'Ring', shape: 'ring', tellS: 0.8, tellVisual: 'body flares and the floor ring under it brightens', tellAudio: 'rising hum',
        damagePips: 1, cooldownS: 2, params: { orbs: 10, speed: 8 }, counterplay: 'stand between two orbs or jump the ring at range' },
      { id: 'warden-fan', name: 'Aimed Fan', shape: 'fan', tellS: 0.6, tellVisual: 'eye narrows and a thin aim line points at the player', tellAudio: 'click-click',
        damagePips: 1, cooldownS: 2, params: { orbs: 3, spreadDeg: 24, speed: 11 }, counterplay: 'strafe sideways at the click' },
      { id: 'warden-spiral', name: 'Spiral', shape: 'spiral', tellS: 1, tellVisual: 'it starts spinning; two arms of light trace the spiral’s start', tellAudio: 'turbine spin-up',
        damagePips: 1, cooldownS: 6, params: { durationS: 4, every: 0.12, step: 0.35 }, counterplay: 'circle with the spiral’s turn, keep shooting' },
      { id: 'warden-sweep', name: 'Sweep', shape: 'sweep', tellS: 0.9, tellVisual: 'a ground decal arc shows the sweep’s width', tellAudio: 'low drone',
        damagePips: 1, cooldownS: 5, params: { halfDeg: 50, periodS: 3, every: 0.08 }, counterplay: 'get outside the arc or close in under it' },
      { id: 'warden-stomp', name: 'Stomp', shape: 'circles', tellS: 1.0, tellVisual: 'a landing ring fills on the floor where the player stands',
        tellAudio: 'low thud building', damagePips: 1, cooldownS: 4, params: { shells: 1, radius: 2.4 },
        counterplay: 'step out of the ring before it fills' },
      { id: 'warden-gap-ring', name: 'Gap Ring', shape: 'ring', tellS: 0.8, tellVisual: 'ring flare with a dark gap facing the player', tellAudio: 'rising hum, higher',
        damagePips: 1, cooldownS: 3, params: { orbs: 18, gapDeg: 60, speed: 8 }, counterplay: 'stay in the gap: it opens toward you' },
    ],
  },
  {
    // hpMul 0.8: 1500 × 0.8 × 2.1 (room 12) × 1.7 (act II enemy hp) = 4284, ×1.9 the Warden (it was 0.79 at ×2: 4977, a
    // 29 s fight at perfect aim with a pistol at the act's budget, ~45 s for a player; now ~25 s / ~38 s).
    id: 'lamplighter', name: 'The Lamplighter', title: 'Tender of the Works', act: 2, hpMul: 1.52, speed: 4, radius: 1.3, arena: 'lamplighter-bastion',
    weakPoint: 'the lantern it carries (crit ×1.5; hitting it during Lantern Toss staggers it for 1.5 s)',
    notes: 'A walking boss that controls space with fire. It moves between the arena’s quadrants, leaves burning trails, '
      + 'and lobs mortars whose landing circles are drawn first. Burning ground uses the existing hazard tiles (lava kind, '
      + 'short-lived). In phase 3 the lights go down (rooms.ts darkness) and its lantern is the light source.',
    phases: [
      { fromHp: 1, patterns: ['lamp-mortar', 'lamp-trail'], onEnter: 'lights its lantern; four wall braziers ignite' },
      { fromHp: 0.6, patterns: ['lamp-mortar', 'lamp-sweep', 'lamp-trail'], adds: { kind: 'bomber', count: 1, everyS: 14, maxAlive: 2 },
        onEnter: 'slams the lantern down: a shockwave ring (1 damage) (1 s tell, jumpable)' },
      { fromHp: 0.3, patterns: ['lamp-toss', 'lamp-mortar', 'lamp-sweep'], onEnter: 'blows out the braziers: darkness; only lit trails and its lantern glow' },
    ],
    patterns: [
      { id: 'lamp-mortar', name: 'Mortar Volley', shape: 'circles', tellS: 1.1, tellVisual: 'orange landing circles on the floor, filling as they near impact',
        tellAudio: 'hollow thunk per shell', damagePips: 1, cooldownS: 3, params: { shells: 4, radius: 2.5, spreadM: 9, burnS: 3 },
        counterplay: 'leave the circles; the burn patch lingers, so do not retreat into the last volley' },
      { id: 'lamp-trail', name: 'Ember Trail', shape: 'zone', tellS: 0.6, tellVisual: 'its feet glow before it starts to stride', tellAudio: 'sizzle',
        damagePips: 1, cooldownS: 8, params: { strideS: 3, speed: 7, burnS: 5, width: 1.6 }, counterplay: 'do not cross the trail; jump it if you must' },
      { id: 'lamp-sweep', name: 'Flame Sweep', shape: 'beam', tellS: 1.0, tellVisual: 'a faint line traces the flame’s path across the floor',
        tellAudio: 'gas hiss building', damagePips: 1, cooldownS: 6, params: { arcDeg: 120, durationS: 1.4, range: 14 },
        counterplay: 'get behind it or beyond 14 m; a dash through is safe in the grace window' },
      { id: 'lamp-toss', name: 'Lantern Toss', shape: 'charge', tellS: 0.9, tellVisual: 'it winds the lantern back; the lantern flares white',
        tellAudio: 'chain rattle', damagePips: 1, cooldownS: 7, params: { speed: 16, returnS: 1.2, radius: 1 },
        counterplay: 'sidestep the throw; shoot the lantern in flight to stagger it' },
    ],
  },
  {
    // hpMul 0.68: 1500 × 0.68 × 2.7 (room 18) × 2.6 (act III enemy hp) = 7160, ×1.7 the Lamplighter (it was 0.85: 8951,
    // a 35 s fight at perfect aim with a pistol at the act's budget; now ~28 s). A stacked gun's fight is held longer
    // instead (run.ts BOSS_FIGHT_MUL): a plain gun's is not.
    id: 'foundry-mind', name: 'The Foundry Mind', title: 'Heart of the Core', act: 3, hpMul: 1.42, speed: 0, radius: 2.2, arena: 'foundry-caldera',
    weakPoint: 'the core, exposed only while an arm is down or during Overload (crit ×1.5; armored otherwise: 50% less damage)',
    notes: 'A stationary core with two arm turrets (separate targets, 25% of boss hp each). Destroying an arm exposes the core '
      + 'for 6 s and removes that arm’s patterns until the next phase rebuilds it. Phase 3 shrinks the safe floor: the outer '
      + 'ring becomes lava (existing hazard) with a 2 s floor-glow tell.',
    phases: [
      { fromHp: 1, patterns: ['mind-lattice', 'mind-rivets'], onEnter: 'arms unfold; a scan line passes over the arena' },
      { fromHp: 0.65, patterns: ['mind-lattice', 'mind-slam', 'mind-rivets'], adds: { kind: 'charger', count: 1, everyS: 28, maxAlive: 1 },
        onEnter: 'rebuilds any lost arm; summons an elite charger (telegraphed spawn)' },
      { fromHp: 0.3, patterns: ['mind-overload', 'mind-lattice', 'mind-slam'], adds: { kind: 'healer', count: 1, everyS: 25, maxAlive: 1 },
        onEnter: 'outer ring turns to lava after a 2 s glow; music drops to the heartbeat layer' },
    ],
    patterns: [
      { id: 'mind-lattice', name: 'Lattice', shape: 'line', tellS: 1.2, tellVisual: 'thin red guide lines cross the floor, then thicken into beams',
        tellAudio: 'charging whine, pitch rises to the fire', damagePips: 1, cooldownS: 5, params: { lines: 3, rotateDegPerS: 24, durationS: 2 },
        counterplay: 'stand in a gap between guide lines and walk with the rotation' },
      { id: 'mind-rivets', name: 'Rivet Burst', shape: 'fan', tellS: 0.7, tellVisual: 'the arm’s muzzle glows and recoils back',
        tellAudio: 'pneumatic hiss', damagePips: 1, cooldownS: 3, params: { orbs: 9, spreadDeg: 60, speed: 14 }, counterplay: 'break line of sight or sidestep out of the fan' },
      { id: 'mind-slam', name: 'Arm Slam', shape: 'slam', tellS: 1.0, tellVisual: 'an arm rises over the player’s position; its shadow marks the impact',
        tellAudio: 'hydraulic groan', damagePips: 1, cooldownS: 6, params: { radius: 3.5, shockRing: 1 }, counterplay: 'dash out of the shadow; jump the ring' },
      { id: 'mind-overload', name: 'Overload', shape: 'ring', tellS: 1.5, tellVisual: 'the core opens and pulses three times, brighter each time',
        tellAudio: 'three heartbeat thumps', damagePips: 1, cooldownS: 12, params: { rings: 3, orbs: 20, gapDeg: 30, speed: 8 },
        counterplay: 'the core is exposed during the tell: burst it, then take the gaps' },
    ],
  },
];
export const BOSS_BY_ID: ReadonlyMap<string, BossSpec> = new Map(BOSSES.map((b) => [b.id, b]));

/** The sim's boss hp (sim/enemies.ts ENEMY_STATS.boss.hp) and its per-room scaling (HP_PER_ROOM), restated (a test checks them). */
export const BOSS_BASE_HP = 1500;
export const BOSS_HP_PER_ROOM = 0.1;

/**
 * The act's boss max hp before RunMods (tier, perks): base × hpMul × the room scaling at the boss's
 * scalingRoom × the act's enemyHpMul. Act I 2250, II ≈ 3400 (×1.5), III ≈ 4410 (×1.3); the boss damage cap
 * (sim/effect-handlers.ts bossCap) keeps a strong gun from melting any of them.
 */
export function bossHp(act: ActNumber): number {
  const room = scalingRoom(act, STEPS_PER_ACT);
  return BOSS_BASE_HP * bossFor(act).hpMul * (1 + BOSS_HP_PER_ROOM * (room - 1)) * ACT_SPECS[act].enemyHpMul;
}

/** The boss of act `act`. */
export function bossFor(act: ActNumber): BossSpec {
  return BOSS_BY_ID.get(ACT_SPECS[act].boss)!;
}

/** The phase index (0-based) for hp fraction `frac`, never lower than `prev`. */
export function bossPhaseAt(boss: BossSpec, frac: number, prev = 0): number {
  let ph = 0;
  boss.phases.forEach((p, i) => { if (frac <= p.fromHp) ph = i; });
  return Math.max(prev, ph);
}
