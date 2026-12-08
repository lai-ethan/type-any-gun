// A headless player for whole seeded runs (Task 15): the real Run, the real Sim,
// the real interpret path with no model (the matcher alone) and the real
// calibration, with the player moved by stepPlayer exactly as main.ts does it.
//
// The bot aims at the nearest enemy in sight (no lead; a shield whose plate
// faces it comes last), circles the nearest enemy at a distance and backs
// straight off from anything about to touch it, circles close behind a facing
// shield to get round its plate, walks round cover (a grid route) when nothing
// is in sight, and circles the other way when it is stuck. Like a person who can
// see them, it sidesteps orbs about to hit it and keeps off lava and spike tiles
// (its walking route avoids them too). It holds the
// trigger (a charge gun is released when full), reloads when the gun is empty
// and not already reloading, dashes whenever an enemy is within DASH_NEAR m,
// and takes a PICK A CHANGE card after each cleared room (a seeded random one, or the
// first with picks 'first'). It pushes the stick to MOVE_SCALE, never jumps, crouches
// or slides. Deterministic for a seed: no clock, no Math.random. Each run stops
// at a sim-time cap so a test can never hang.

import { PAD_RADIUS, Run } from '../../src/game/run';
import { eventBlocked, mapChoices, openEvent, priceOf, cannotBuy, restBothPrice, PERK_BY_ID, type NodeType } from '../../src/game/progress/index';
import { motionOf, refillDash, resetMotion, setBody, stepPlayer, syncToSim, PLAYER, type BodyMods, type MoveInput } from '../../src/game/player';
import { ARENA_BOUNDS } from '../../src/game/rooms';
import { BOW_TAP_MIN_S, BOW_TAP_MUL, DT, EYE_HEIGHT, MELEE_REACH_M } from '../../src/sim/sim';
import { MELEE_LUNGE_M } from '../../src/sim/melee';
import type { AABB, FireInput, PlayerState, Target, Vec3 } from '../../src/sim/types';
import { fakeHud, makeSim } from '../game/fakes';
import { ENEMY_STATS, kindOf, plateUp } from '../../src/sim/enemies';
import { pullRate, sustainedDps } from '../../src/balance/budget';
import { worldOf, type Hazard } from '../../src/sim/world';
import { bossBrain } from '../../src/sim/bosses';
import { BossBot } from './bossbot';
import { bossFor } from '../../src/game/progress/acts';

/** Dash when an enemy is this close (xz, metres). */
export const DASH_NEAR = 3;
/** Distance the bot likes to keep from the nearest enemy (xz, metres). */
const KEEP = 9;
/** Distance it circles a shield that faces it, to get round the plate (shields turn at 2 rad/s). */
const FLANK = 3.5;
/** Metres added to a facing shield's distance when choosing what to shoot. */
const SHIELD_PENALTY = 12;
/** Closer than this (centre to centre, xz) the bot backs straight away from the nearest enemy. */
const BACK_OFF = 2.6;
/** A melee weapon keeps this close to the nearest enemy, and backs off only when closer than MELEE_BACK_OFF. */
const MELEE_KEEP = 4;
const MELEE_BACK_OFF = 2.2;
/** Stay this far from the arena's walls when circling. */
const WALL_MARGIN = 3;
/** The bot pushes the stick this far (0..1): full stick, as a player would. */
export const MOVE_SCALE = 1;

export interface RoomLog {
  room: number;
  act: number;
  step: number;
  kind: string;
  /** The room's arena modifiers, comma-joined ('' with none). */
  mods: string;
  /** Pips lost in this room (contact, orbs, self-damage). */
  pipsLost: number;
  /** Sim seconds from the start of the fight to the clear (or death, or the cap). */
  seconds: number;
  cleared: boolean;
  /** Health when the fight started, and the most it could be. */
  pipsAtStart: number;
  /** Health when the fight ended (or the run stopped): pipsAtStart − this is the room's net cost after heals. */
  pipsAtEnd: number;
  maxPips: number;
  /** The gun in hand for the fight: sustained damage a second, damage a shot × shots a pull, pulls a second. */
  gunDps: number;
  gunHit: number;
  /** One shot's damage (a pellet, a bolt, a swing) and the shots a pull. */
  gunShot: number;
  gunCount: number;
  gunPulls: number;
  /** Enemies the room sent (splitlings counted) and their mean max hp over their kind's base hp. */
  spawned: number;
  hpMul: number;
  /** Picks taken before the fight. */
  picks: number;
  /** Most enemies alive at once in this room. */
  maxAlive: number;
  /** The room's challenge (objective kind) and whether its goal was met; null outside a challenge. */
  objective: string | null;
  objectiveWon: boolean | null;
  /** A boss room: the boss's hp left when the room ended (0 if it fell). */
  bossHpLeft: number | null;
  bossMaxHp: number | null;
  /** Waves (entries arriving together) the room had in all when it ended (an endless challenge's repeats counted). */
  waves: number;
  /** Enemy hp the room sent all told (max hp at spawn, boss left out): hp / seconds is the gun's clear rate. */
  hpSent: number;
}

export interface BotResult {
  gun: string;
  seed: number;
  /** The room the run ended in (died, or was fighting when the cap or stop came). */
  roomReached: number;
  /** Highest room cleared (0 for none). */
  roomCleared: number;
  died: boolean;
  /** Won: act III's boss fell. */
  won: boolean;
  /** Where the run ended (or was when it stopped): act and step (5 = the boss). */
  act: number;
  step: number;
  /** Bosses killed (acts). */
  bosses: number[];
  /** Scrap earned in each act, and workshop buys made in each act. */
  scrapByAct: [number, number, number];
  buysByAct: [number, number, number];
  /** Each workshop visit: its act, the scrap brought in and the buys made (an EXTRA PICK's pick between them counts). */
  shops: { act: number; scrap: number; buys: number }[];
  /** The run's summary at the end (for the career). */
  summary: Run['summary'] | null;
  /** The run's score and where it came from (RunState.scoreParts) when it stopped. */
  score: number;
  scoreParts: Run['state']['scoreParts'] | null;
  /** When the run stopped alive: what was left in the room (for a report). */
  left?: string[];
  /** Most enemy units a room sent, and most alive at once. */
  maxRoomUnits: number;
  maxAlive: number;
  rooms: RoomLog[];
  simSeconds: number;
  maxLiveShots: number;
  maxOrbs: number;
  /** False if the run's prompts ever did not start with the first prompt. */
  promptsKeepFirst: boolean;
  /** Whatever a step threw, or null. */
  error: unknown;
  kills: number;
  /** What took each pip: `hazard`, `contact:<kind>` (an enemy within 3 m), or `fire` (orbs, shells, blasts). */
  hurts: string[];
  /** Each pip lost: the room it was lost in and the sim time (s) it went. */
  hurtAt: { room: number; t: number; kind: string }[];
}

export interface BotOptions {
  /** Sim seconds across the whole run at most (default 20 minutes). */
  maxSimS?: number;
  /** Which PICK A CHANGE card it takes: a seeded random one (default), always the first, or the signature card when there is one. */
  picks?: 'random' | 'first' | 'signature';
  /** Changes read onto the start gun before the first fight, as if taken at picks (a built gun from room 1). */
  build?: readonly string[];
  /** A human-like aim (lag, wobble, reaction time): see Skill. Absent: the perfect aimer. */
  skill?: Skill;
  /** Stop (alive) once this many combat rooms have been cleared. */
  stopAfterRooms?: number;
  /** Pool cards (picks.ts ids) taken onto the gun before the first fight, as picks would (a stacked gun). */
  cards?: readonly string[];
  /** Start in this act's room of this type instead of act I's first room (e.g. a boss with a stacked gun). */
  jump?: { act: 1 | 2 | 3; type: 'fight' | 'elite' | 'boss' | 'challenge'; step?: number; objective?: 'survive' | 'noHit' | 'carrier' | 'holdPad'; mods?: string[] };
  /** On the map (when not hurt), these node types first in act I (to measure challenge and elite rooms). */
  preferAct1?: readonly NodeType[];
  /** On the map (when not hurt), these node types first in every act. */
  prefer?: readonly NodeType[];
  /** False: the bot ignores a challenge's goal (never walks to a pad, does not kite a survive room). */
  goals?: boolean;
}

/**
 * A decent-but-imperfect player's hands: the view chases the target with a lag (aimTauS, capped
 * at maxTurnDegS), wobbles by about noiseDeg, takes reactS to pick a new target (and to notice an
 * orb), fires only while the crosshair is near the target's body, and never uses cover.
 */
export interface Skill {
  reactS: number;
  aimTauS: number;
  maxTurnDegS: number;
  noiseDeg: number;
  /** Fires while the crosshair is within the target's body plus this much. */
  fireSlackDeg: number;
  /**
   * A first-time player's feet: only strafes (left/right, flipping every few seconds; never backs off, flanks a
   * shield or sidesteps an orb), dashes rarely (about once in `dashEveryS` seconds while something is close).
   */
  novice?: { dashEveryS: number; flipS: number };
  /**
   * A player who never dodges: aims and shoots like `DECENT_SKILL`, walks straight at what it shoots until it is
   * within `standM` (a melee weapon: within reach) and then stands still. Never strafes, circles, backs off, dashes,
   * sidesteps an orb or reads a boss's tell (it still walks round cover and keeps off lava).
   */
  noDodge?: { standM: number };
}
export const DECENT_SKILL: Skill = { reactS: 0.25, aimTauS: 0.09, maxTurnDegS: 540, noiseDeg: 0.7, fireSlackDeg: 0.8 };
/**
 * A first-time player ("face the nearest enemy, fire, strafe, dash sometimes"): slower to react and turn, a wider
 * wobble, only strafes, rarely dashes, never uses cover, does not dodge orbs.
 */
/** The player that does not dodge at all (the judge's "a bot that never dodged" check): good aim, still feet. */
export const NO_DODGE_SKILL: Skill = { reactS: 0.25, aimTauS: 0.09, maxTurnDegS: 540, noiseDeg: 0.7, fireSlackDeg: 0.8, noDodge: { standM: 7 } };
export const NOVICE_SKILL: Skill = { reactS: 0.45, aimTauS: 0.16, maxTurnDegS: 360, noiseDeg: 1.6, fireSlackDeg: 1.2, novice: { dashEveryS: 6, flipS: 2.5 } };
/**
 * A very bad aimer on a first run (the judge's round: ±30° of aim noise, a lagging view): slow to react and turn, a
 * wobble of 15° (±30° at two deviations), holds the trigger whenever the target is roughly ahead, strafes like the
 * novice and dashes even less.
 */
export const TERRIBLE_SKILL: Skill = { reactS: 0.7, aimTauS: 0.35, maxTurnDegS: 220, noiseDeg: 15, fireSlackDeg: 30, novice: { dashEveryS: 10, flipS: 2.5 } };
/** A mediocre aimer (the judge's ±13°): a novice's feet and a 6.5° wobble. */
export const MEDIOCRE_SKILL: Skill = { reactS: 0.5, aimTauS: 0.2, maxTurnDegS: 300, noiseDeg: 6.5, fireSlackDeg: 13, novice: { dashEveryS: 8, flipS: 2.5 } };

/** Per-run state of the imperfect aim (seeded, deterministic). */
interface Hands {
  skill: Skill;
  rng: () => number;
  target: number;
  /** Seconds until the next target choice may be made. */
  thinkS: number;
  /** The wobble now and the one it drifts toward (yaw, pitch, radians), and seconds to the next draw. */
  noise: [number, number]; noiseTo: [number, number]; noiseS: number;
  /** The view without the wobble (radians); null until the first fight step. */
  baseYaw: number | null; basePitch: number;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

const living = (targets: readonly Target[]) => targets.filter((t) => t.alive && t.kind !== 'dummy');

/** Plays one run of `gun` from `seed`. Never throws: a thrown step ends the run and is returned in `error`. */
export async function playRun(gun: string, seed: number, opts: BotOptions = {}): Promise<BotResult> {
  const maxSteps = Math.round((opts.maxSimS ?? 20 * 60) / DT);
  const pickRng = mulberry(seed * 104729 + 31);
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  const me: PlayerState = { pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: PLAYER.pips, airborne: false, shieldS: 0, invulnS: 0 };
  const res: BotResult = {
    gun, seed, roomReached: 1, roomCleared: 0, died: false, won: false, act: 1, step: 0, bosses: [], scrapByAct: [0, 0, 0], buysByAct: [0, 0, 0], shops: [],
    summary: null, score: 0, scoreParts: null, maxRoomUnits: 0, maxAlive: 0, rooms: [], simSeconds: 0,
    maxLiveShots: 0, maxOrbs: 0, promptsKeepFirst: true, error: null, kills: 0, hurts: [], hurtAt: [],
  };
  let steps = 0;
  let fireWasDown = false;
  let yaw = 0;
  let pitch = 0;
  const memo: Memo = { goal: null, age: 0, dir: 1, anchor: [0, 0, 0], hp: 0, check: STUCK_EVERY, lastHp: 0, stall: 0, retreat: 0, padGoal: null, padAge: 0 };
  const hands: Hands | null = opts.skill
    ? { skill: opts.skill, rng: mulberry(seed * 7919 + 17), target: -1, thinkS: 0, noise: [0, 0], noiseTo: [0, 0], noiseS: 0, baseYaw: null, basePitch: 0 }
    : null;

  /** The player moves into the room's new sim (main.ts enterSim). */
  const enter = () => {
    const p = run.sim.player;
    me.pos = [...p.pos];
    me.vel = [...p.vel];
    me.airborne = false;
    resetMotion(me);
    yaw = 0; pitch = 0;
    memo.goal = null; memo.age = 0; memo.stall = 0; memo.retreat = 0; memo.padGoal = null; memo.padAge = 0;
    if (hands) { hands.target = -1; hands.thinkS = hands.skill.reactS; hands.baseYaw = null; hands.basePitch = 0; }
  };

  let body: BodyMods | null = null;
  let bossBot: BossBot | null = null;
  let bossBotFor = -1;
  let dodge: [number, number] | null = null;
  run.hooks.sink.dashRefill = (n) => refillDash(me, n);
  try {
    await run.start(seed, 0);
    await run.answer(gun);
    for (const e of opts.build ?? []) await run.applyEdit(e);
    for (const id of opts.cards ?? []) await run.debugCard(id);
    if (opts.jump) run.debugJump(opts.jump.act, opts.jump.type, opts.jump.step ?? 2, undefined, opts.jump.mods as Parameters<Run['debugJump']>[4], opts.jump.objective);
    enter();
    let picks = 0;
    const newLog = (): RoomLog => {
      const g = run.sim.recipe;
      return { room: run.state.room, act: run.state.act, step: run.state.step, kind: run.state.kind, mods: run.state.modifiers.join(','), pipsLost: 0, seconds: 0, cleared: false, pipsAtStart: run.sim.player.pips, pipsAtEnd: run.sim.player.pips, maxPips: run.progress.health.maxPips,
        gunDps: sustainedDps(g), gunHit: g.projectile.damage * Math.max(1, g.emitter.count), gunShot: g.projectile.damage, gunCount: Math.max(1, g.emitter.count), gunPulls: pullRate(g.emitter), spawned: 0, hpMul: 0, picks,
        maxAlive: 0, objective: run.state.objective?.kind ?? null, objectiveWon: null, bossHpLeft: null, bossMaxHp: null, waves: 0, hpSent: 0 };
    };
    let log: RoomLog = newLog();
    res.rooms.push(log);
    let roomUnits = 0;
    let lastRoom = run.state.room;
    let scrapSeen = run.progress.scrap;
    while (steps < maxSteps) {
      const st = run.state;
      if (st.prompts[0] !== gun) res.promptsKeepFirst = false;
      if (st.phase === 'dead') { res.died = true; break; }
      if (st.phase === 'won') {
        // Act III's boss fell: the room was cleared (the run goes straight to Victory).
        if (!log.cleared) { log.cleared = true; res.roomCleared = st.room; res.bosses.push(st.act); }
        res.won = true;
        break;
      }
      const gained = run.progress.scrap - scrapSeen;
      if (gained > 0) res.scrapByAct[run.progress.act - 1]! += gained;
      scrapSeen = run.progress.scrap;
      if (st.phase === 'between') {
        // The fight just ended (a clear opens PICK A CHANGE).
        if (!log.cleared && st.room === log.room) {
          log.cleared = true;
          res.roomCleared = st.room;
          if (st.kind === 'boss') res.bosses.push(st.act);
          if (st.objective) log.objectiveWon = st.objective.status === 'won';
          log.waves = run.waveProgress().of;
        }
        if (opts.stopAfterRooms !== undefined && res.rooms.filter((l) => l.cleared).length >= opts.stopAfterRooms) break;
        if (run.progress.phase === 'pick') {
          const cards = await run.offersReady();
          if (!cards || cards.length === 0) throw new Error('a pick with no cards');
          const roll = opts.picks === 'first' ? 0 : Math.floor(pickRng() * cards.length);
          // 'signature': the gun's own card when the screen has one (signature.ts), else the seeded random one.
          const sig = opts.picks === 'signature' ? cards.findIndex((c) => c.cat === 'sig') : -1;
          run.pick(sig >= 0 ? sig : roll);
          picks++;
          continue;
        }
        const shopAt = run.progress.phase === 'workshop' ? { act: run.progress.act, scrap: run.progress.scrap } : null;
        const bought = betweenRooms(run, opts.preferAct1, opts.prefer);
        if (bought) res.buysByAct[run.progress.act - 1]! += bought;
        if (shopAt) res.shops.push({ ...shopAt, buys: bought });
        scrapSeen = run.progress.scrap;
        if (run.state.phase === 'fighting' && run.state.room !== lastRoom) {
          lastRoom = run.state.room;
          enter();
          log = newLog();
          res.rooms.push(log);
          roomUnits = 0;
        }
        continue;
      }
      if (st.phase !== 'fighting') throw new Error(`unexpected phase ${st.phase}`);

      const sim = run.sim;
      const ob = run.state.objective;
      const aware = opts.goals !== false;
      const pad = aware && ob && ob.kind === 'holdPad' && ob.status === 'active' ? run.pad : null;
      // Challenge aware: a survive room is kited from further off; a carrier is shot first.
      const goal: Goal = { kite: aware && !!ob && ob.kind === 'survive' && ob.status === 'active', carrier: aware && ob && ob.kind === 'carrier' && ob.status === 'active' ? run.carrier : -1 };
      const { move, fire, aimYaw, aimPitch } = decide(sim.targets, me, sim, run.layout.solids, yaw, fireWasDown, memo, pad, hands, pitch, goal);
      yaw = aimYaw; pitch = aimPitch;
      move.yaw = yaw; move.pitch = pitch;
      // A boss's told attack: all but the novice walk to where its tell says is safe (they read ground markers).
      // (never onto lava or spikes, or out of the arena: then it keeps to its own feet).
      const hz = worldOf(sim).hazards;
      const b = ARENA_BOUNDS;
      const safe = (x: number, z: number) => x > b.min[0] + 1.5 && x < b.max[0] - 1.5 && z > b.min[2] + 1.5 && z < b.max[2] - 1.5 && standable(x, z, [], hz);
      if (dodge && [0.25, 0.5, 0.75, 1].every((f) => safe(me.pos[0] + (dodge![0] - me.pos[0]) * f, me.pos[2] + (dodge![1] - me.pos[2]) * f))) {
        const gx = dodge[0] - me.pos[0], gz = dodge[1] - me.pos[2];
        const gl = Math.hypot(gx, gz);
        if (gl > 0.4) {
          const wx = gx / gl, wz = gz / gl, sy = Math.sin(yaw), cy = Math.cos(yaw);
          move.fwd = (wx * -sy + wz * -cy) * MOVE_SCALE;
          move.right = (wx * cy + wz * -sy) * MOVE_SCALE;
        } else { move.fwd = 0; move.right = 0; }
      }
      fireWasDown = fire.held;
      // The run's body (chips and perks) as main.ts applies it.
      if (body !== run.body) { body = run.body; setBody(me, body); }
      stepPlayer(me, move, run.layout.solids, ARENA_BOUNDS, DT);
      for (const e of motionOf(me).events) if (e.t === 'dash' || e.t === 'jump' || e.t === 'land' || e.t === 'slide') run.onMove(e.t);
      const sp = sim.player;
      syncToSim(me, sp);
      const pipsBefore = sp.pips;
      const fireNear = fireKindNear(sim, me);
      const events = sim.step(fire);
      for (const e of events) {
        if (e.t === 'playerMove') {
          me.pos = [e.pos[0], e.pos[1], e.pos[2]];
          me.vel = [e.vel[0], e.vel[1], e.vel[2]];
        }
      }
      for (const e of events) if (e.t === 'playerHurt' && !e.absorbed) {
        const cause = hurtCause(sim, me);
        // The sim's own cause first (what the HUD's "HIT · …" says), then the bot's guess.
        res.hurts.push(`r${run.state.room}:${e.cause ?? '?'}:${cause === 'fire' ? `fire:${fireNear}` : cause}`);
        res.hurtAt.push({ room: run.state.room, t: sim.time, kind: run.state.kind });
      }
      for (const e of events) {
        if (e.t !== 'enemySpawn') continue;
        roomUnits++;
        const t = sim.targets.find((x) => x.id === e.target);
        const base = ENEMY_STATS[e.kind as keyof typeof ENEMY_STATS]?.hp;
        if (t && t.kind !== 'boss') log.hpSent += t.maxHp;
        if (t && base && t.kind !== 'boss') { log.hpMul = (log.hpMul * log.spawned + t.maxHp / base) / (log.spawned + 1); log.spawned++; }
      }
      if (roomUnits > res.maxRoomUnits) res.maxRoomUnits = roomUnits;
      let alive = 0;
      for (const t of sim.targets) if (t.alive && t.kind !== 'dummy') alive++;
      if (alive > res.maxAlive) res.maxAlive = alive;
      if (alive > log.maxAlive) log.maxAlive = alive;
      const boss = sim.targets.find((t) => t.alive && t.kind === 'boss');
      if (boss) { log.bossHpLeft = boss.hp; log.bossMaxHp = boss.maxHp; } else if (log.bossHpLeft !== null) log.bossHpLeft = 0;
      if (run.state.objective) log.objectiveWon = run.state.objective.status === 'won';
      if (boss && !opts.skill?.novice && !opts.skill?.noDodge) {
        if (!bossBot || bossBotFor !== boss.id) { bossBot = new BossBot(bossFor(run.progress.act), PLAYER.speed * 0.9); bossBotFor = boss.id; }
        dodge = bossBot.steer(sim, events, boss.id);
      } else dodge = null;
      run.onSimEvents(events);
      run.update();
      steps++;
      log.seconds += DT;
      log.pipsLost += Math.max(0, pipsBefore - sim.player.pips);
      log.pipsAtEnd = sim.player.pips;
      if (sim.liveShots > res.maxLiveShots) res.maxLiveShots = sim.liveShots;
      if (sim.orbs.length > res.maxOrbs) res.maxOrbs = sim.orbs.length;
    }
  } catch (err) {
    res.error = err;
  }
  const lastLog = res.rooms[res.rooms.length - 1];
  if (lastLog && !lastLog.cleared) lastLog.waves = run.waveProgress().of;
  if (!res.died && !res.won) {
    res.left = run.sim.targets.filter((t) => t.alive && t.kind !== 'dummy').map((t) => `${kindOf(t)}@${t.pos.map((v) => v.toFixed(1)).join(',')}`);
    res.left.push(`mods ${run.state.modifiers.join(',')} left ${run.enemiesLeft()} phase ${run.state.phase} me@${me.pos.map((v) => v.toFixed(1)).join(',')} layout ${run.layout.name}`);
  }
  res.roomReached = run.state.room;
  res.act = run.state.act;
  res.step = run.state.step;
  res.summary = run.summary;
  res.score = run.state.score;
  res.scoreParts = { ...run.state.scoreParts };
  res.kills = run.state.kills;
  res.simSeconds = steps * DT;
  return res;
}

/** What enemy fire is about to reach the player (for the hurt log): a shell, a sniper round, an orb, a fuse; '-' for none. */
function fireKindNear(sim: Run['sim'], me: PlayerState): string {
  let best = '-';
  let bd = 2.5;
  for (const o of sim.orbs) {
    const d = Math.hypot(o.pos[0] - me.pos[0], o.pos[2] - me.pos[2]) - (o.blast ?? 0);
    if (d < bd) { bd = d; best = o.blast ? 'shell' : o.radius < 0.25 ? 'sniper' : 'orb'; }
  }
  for (const b of worldOf(sim).blasts) if (Math.hypot(b.pos[0] - me.pos[0], b.pos[2] - me.pos[2]) < b.radius + 0.6) best = 'fuse';
  return best;
}

function hurtCause(sim: Run['sim'], me: PlayerState): string {
  if (worldOf(sim).feed.some((f) => f.t === 'hazard')) return 'hazard';
  const boss = sim.targets.find((t) => t.alive && t.kind === 'boss');
  const brain = boss ? bossBrain(sim, boss.id) : null;
  const near = living(sim.targets).find((t) => t.kind !== 'boss' && Math.hypot(t.pos[0] - me.pos[0], t.pos[2] - me.pos[2]) - t.radius < 3);
  if (brain && !near) return `boss:${brain.state}:${brain.pattern?.id ?? '-'}@${sim.time.toFixed(1)}`;
  let best: Target | null = null;
  let bd = 3;
  for (const t of living(sim.targets)) {
    const d = Math.hypot(t.pos[0] - me.pos[0], t.pos[2] - me.pos[2]) - t.radius;
    if (d < bd) { bd = d; best = t; }
  }
  return best ? `contact:${kindOf(best)}` : 'fire';
}

interface Decision { move: MoveInput; fire: FireInput; aimYaw: number; aimPitch: number }
/** What a challenge asks of the bot: kite (survive: keep further off) and a carrier to shoot first (its target id, or -1). */
interface Goal { kite: boolean; carrier: number }
/** A survive room is kited from this far. */
const KITE_KEEP = 13;

/** Is `t` a shield whose plate faces the bot (shots from here would be blocked)? */
function shieldFacing(t: Target, me: PlayerState): boolean {
  if (t.kind !== 'shield' || !plateUp(t)) return false;
  const dx = me.pos[0] - t.pos[0];
  const dz = me.pos[2] - t.pos[2];
  const l = Math.hypot(dx, dz) || 1;
  return (t.facing[0] * dx + t.facing[2] * dz) / l >= 0.5;
}

/** Does the segment a→b pass through box `s` (slab test)? */
function segmentHits(a: Vec3, b: Vec3, s: AABB): boolean {
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i]! - a[i]!;
    if (Math.abs(d) < 1e-12) {
      if (a[i]! <= s.min[i]! || a[i]! >= s.max[i]!) return false;
      continue;
    }
    let u0 = (s.min[i]! - a[i]!) / d;
    let u1 = (s.max[i]! - a[i]!) / d;
    if (u0 > u1) { const t = u0; u0 = u1; u1 = t; }
    t0 = Math.max(t0, u0);
    t1 = Math.min(t1, u1);
    if (t0 >= t1) return false;
  }
  return true;
}

function clear(a: Vec3, b: Vec3, solids: readonly AABB[]): boolean {
  for (const s of solids) if (segmentHits(a, b, s)) return false;
  return true;
}

/** A walking graph over the arena: nodes NAV_STEP apart where the player fits, 8-connected. */
interface Nav { nodes: Vec3[]; links: number[][] }
const NAV_STEP = 1.5;
const navCache = new WeakMap<readonly AABB[], Nav>();

/** Is xz point (x, z) clear of every solid grown by the player's radius plus a little? */
/** True when the straight walk from (x0, z0) toward (x1, z1), stopping `short` m before it, crosses no hazard tile. */
function walkable(x0: number, z0: number, x1: number, z1: number, hazards: readonly Hazard[], short: number): boolean {
  const d = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.ceil(Math.max(0, d - short) / 0.5);
  for (let i = 1; i <= n; i++) {
    const f = (i * 0.5) / Math.max(1e-9, d);
    if (!standable(x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, [], hazards)) return false;
  }
  return true;
}

function standable(x: number, z: number, solids: readonly AABB[], hazards: readonly Hazard[] = []): boolean {
  const r = PLAYER.radius + 0.1;
  for (const s of solids) {
    if (x > s.min[0] - r && x < s.max[0] + r && z > s.min[2] - r && z < s.max[2] + r) return false;
  }
  for (const h of hazards) {
    if (x > h.min[0] - r && x < h.max[0] + r && z > h.min[1] - r && z < h.max[1] + r) return false;
  }
  return true;
}

function navFor(solids: readonly AABB[], hazards: readonly Hazard[] = []): Nav {
  const cached = navCache.get(solids);
  if (cached) return cached;
  const lo = ARENA_BOUNDS.min[0] + NAV_STEP;
  const n = Math.round((ARENA_BOUNDS.max[0] - ARENA_BOUNDS.min[0]) / NAV_STEP) - 1;
  const index: number[] = [];
  const nodes: Vec3[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = lo + i * NAV_STEP;
    const z = lo + j * NAV_STEP;
    index.push(standable(x, z, solids, hazards) ? nodes.push([x, EYE_HEIGHT, z]) - 1 : -1);
  }
  const links: number[][] = nodes.map(() => []);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const a = index[i * n + j]!;
    if (a < 0) continue;
    for (const [di, dj] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const) {
      const ii = i + di;
      const jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
      const b = index[ii * n + jj]!;
      if (b < 0) continue;
      const A = nodes[a]!;
      const B = nodes[b]!;
      // Diagonals need both corners free so the player does not clip a solid's corner.
      if (di !== 0 && dj !== 0 && (index[ii * n + j]! < 0 || index[i * n + jj]! < 0)) continue;
      if (!standable((A[0] + B[0]) / 2, (A[2] + B[2]) / 2, solids, hazards)) continue;
      links[a]!.push(b);
      links[b]!.push(a);
    }
  }
  const nav = { nodes, links };
  navCache.set(solids, nav);
  return nav;
}

/**
 * Where to walk to get a view of `to` from `from`: Dijkstra over the walking
 * graph, seeded from every node that sees `to` (cost: the distance to it), then
 * the best nearby node the player can walk straight to. Null if there is no way.
 */
function routeToward(from: Vec3, to: Vec3, solids: readonly AABB[], hazards: readonly Hazard[]): Vec3 | null {
  const nav = navFor(solids, hazards);
  const { nodes, links } = nav;
  const cost = new Array<number>(nodes.length).fill(Infinity);
  const done = new Array<boolean>(nodes.length).fill(false);
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i]!;
    if (clear(p, to, solids)) cost[i] = Math.hypot(p[0] - to[0], p[2] - to[2]);
  }
  for (;;) {
    let u = -1;
    for (let i = 0; i < nodes.length; i++) if (!done[i] && cost[i]! < Infinity && (u < 0 || cost[i]! < cost[u]!)) u = i;
    if (u < 0) break;
    done[u] = true;
    const pu = nodes[u]!;
    for (const v of links[u]!) {
      const pv = nodes[v]!;
      const c = cost[u]! + Math.hypot(pu[0] - pv[0], pu[2] - pv[2]);
      if (c < cost[v]!) cost[v] = c;
    }
  }
  // The best node it can walk straight to nearby: least route cost plus half the walk
  // there. Weighing the walk at half keeps it moving on (a neighbour one link nearer
  // always wins over the node it stands on), and needs no "which node am I at",
  // so a player that carries momentum past a node never turns back to it.
  // Failing that, the nearest node it can walk straight to.
  let best = -1;
  let bestScore = Infinity;
  let near = -1;
  let nearD = Infinity;
  for (let i = 0; i < nodes.length; i++) {
    if (cost[i]! === Infinity) continue;
    const p = nodes[i]!;
    const d = Math.hypot(p[0] - from[0], p[2] - from[2]);
    if (d > NAV_STEP * 2.2 && d >= nearD) continue;
    if (!clear(from, p, solids)) continue;
    if (d < nearD) { nearD = d; near = i; }
    const score = cost[i]! + d * 0.5;
    if (d <= NAV_STEP * 2.2 && score < bestScore) { bestScore = score; best = i; }
  }
  if (best >= 0) return nodes[best]!;
  return near >= 0 ? nodes[near]! : null;
}

/** The route goal, recomputed every ROUTE_EVERY steps while no enemy is in sight. */
interface Memo {
  goal: Vec3 | null; age: number;
  /** A blade walking a narrow way between lava tiles (a bridge) this step: it keeps only a body's width off them. */
  bridging?: boolean;
  /** Which way it circles (+1 / −1); flipped when it is stuck. */
  dir: number;
  /** Where it was, and the enemies' total hp, at the last stuck check; steps until the next. */
  anchor: Vec3; hp: number; check: number;
  /** The enemies' total hp last step; steps since it last fell; steps left of a retreat. */
  lastHp: number; stall: number; retreat: number;
  /** The way to an Uplink pad, re-routed every ROUTE_EVERY steps. */
  padGoal: Vec3 | null; padAge: number;
  /** A novice's seconds until it flips its strafe. */
  flipS?: number;
}
/**
 * No damage done for STALL_S (say, a shield on a crate with its plate to the
 * bot, which never climbs): it walks away for RETREAT_S so whatever holds the
 * high ground comes down after it, then fights again.
 */
const STALL_S = 15;
const RETREAT_S = 5;
/** Every STUCK_EVERY steps: if it moved less than STUCK_M and did no damage, it circles the other way. */
const STUCK_EVERY = 120;
const STUCK_M = 1.5;
const ROUTE_EVERY = 15;
/** Sidestep orbs that would pass within 1.2 m in the next DODGE_S seconds. */
const DODGE_S = 0.6;
/** Stay this far from hazard tiles. */
const HAZARD_MARGIN = 2;

/**
 * One step's input: aim at the nearest enemy in sight (or walk toward the
 * nearest one round whatever hides it), circle away from it, fire, reload, dash.
 */
function decide(targets: readonly Target[], me: PlayerState, sim: Run['sim'], solids: readonly AABB[], yaw: number, fireWasDown: boolean, memo: Memo, pad: Vec3 | null = null, hands: Hands | null = null, pitch = 0, goal: Goal = { kite: false, carrier: -1 }): Decision {
  const enemies = living(targets);
  const eye: Vec3 = [me.pos[0], me.pos[1] + EYE_HEIGHT, me.pos[2]];
  let near: Target | null = null;
  let nearD = Infinity;
  let seen: Target | null = null;
  let seenD = Infinity;
  for (const t of enemies) {
    const d = Math.hypot(t.pos[0] - me.pos[0], t.pos[2] - me.pos[2]);
    if (d < nearD) { nearD = d; near = t; }
    // A shield facing the bot would block its shots: anything else in sight comes first.
    const score = d + (shieldFacing(t, me) ? SHIELD_PENALTY : 0) - (t.id === goal.carrier ? 100 : 0);
    if (score < seenD && clear(eye, [t.pos[0], EYE_HEIGHT, t.pos[2]], solids)) { seenD = score; seen = t; }
  }
  let aimYaw = yaw;
  let aimPitch = 0;
  // Wanted direction of travel in world xz.
  let wx = 0;
  let wz = 0;
  const melee = sim.recipe.emitter.kind === 'melee';
  let aim = seen ?? near;
  /** The imperfect hands: on target (crosshair over its body) this step. */
  let onTarget = true;
  if (hands) {
    // A target is kept while it lives and is in sight; a new one is chosen at most every reactS.
    hands.thinkS -= DT;
    const cur = enemies.find((t) => t.id === hands.target);
    const curOk = !!cur && clear(eye, [cur.pos[0], EYE_HEIGHT, cur.pos[2]], solids);
    if (!curOk && hands.target !== -1) { hands.target = -1; hands.thinkS = Math.max(hands.thinkS, hands.skill.reactS); }
    if (hands.thinkS <= 0) {
      const pick = seen ?? near;
      if (pick) hands.target = pick.id;
      hands.thinkS = hands.skill.reactS;
    }
    aim = enemies.find((t) => t.id === hands.target) ?? null;
    const base = hands.baseYaw ?? yaw;
    let want = base;
    let wantP = hands.basePitch;
    if (aim) {
      const dx = aim.pos[0] - me.pos[0];
      const dy = aim.pos[1] - (me.pos[1] + EYE_HEIGHT);
      const dz = aim.pos[2] - me.pos[2];
      want = Math.atan2(-dx, -dz);
      wantP = Math.atan2(dy, Math.hypot(dx, dz));
    }
    const k = 1 - Math.exp(-DT / hands.skill.aimTauS);
    const cap = (hands.skill.maxTurnDegS * Math.PI / 180) * DT;
    let ey = want - base;
    while (ey > Math.PI) ey -= 2 * Math.PI;
    while (ey < -Math.PI) ey += 2 * Math.PI;
    hands.baseYaw = base + Math.max(-cap, Math.min(cap, ey * k));
    hands.basePitch += Math.max(-cap, Math.min(cap, (wantP - hands.basePitch) * k));
    // The wobble drifts toward a new draw every 0.15 s.
    hands.noiseS -= DT;
    if (hands.noiseS <= 0) {
      const r = (hands.skill.noiseDeg * Math.PI) / 180;
      hands.noiseTo = [gauss(hands.rng) * r, gauss(hands.rng) * r * 0.6];
      hands.noiseS = 0.15;
    }
    hands.noise[0] += (hands.noiseTo[0] - hands.noise[0]) * Math.min(1, DT / 0.1);
    hands.noise[1] += (hands.noiseTo[1] - hands.noise[1]) * Math.min(1, DT / 0.1);
    aimYaw = hands.baseYaw + hands.noise[0];
    aimPitch = hands.basePitch + hands.noise[1];
    if (aim) {
      // Fires only while the crosshair is over the body (plus a little slack).
      const dx = aim.pos[0] - me.pos[0];
      const dy = aim.pos[1] - (me.pos[1] + EYE_HEIGHT);
      const dz = aim.pos[2] - me.pos[2];
      const d = Math.max(1e-6, Math.hypot(dx, dy, dz));
      const cp = Math.cos(aimPitch);
      const vx = -Math.sin(aimYaw) * cp;
      const vy = Math.sin(aimPitch);
      const vz = -Math.cos(aimYaw) * cp;
      const err = Math.acos(Math.max(-1, Math.min(1, (vx * dx + vy * dy + vz * dz) / d)));
      const allow = Math.atan(aim.radius / d) + (hands.skill.fireSlackDeg * Math.PI) / 180;
      onTarget = err <= allow;
      void pitch;
    } else onTarget = false;
  } else if (aim) {
    const dx = aim.pos[0] - me.pos[0];
    const dy = aim.pos[1] - (me.pos[1] + EYE_HEIGHT);
    const dz = aim.pos[2] - me.pos[2];
    // Yaw 0 looks along -z, positive yaw turns left: aim = (-sin yaw, -cos yaw).
    aimYaw = Math.atan2(-dx, -dz);
    aimPitch = Math.atan2(dy, Math.hypot(dx, dz));
  }
  // A melee weapon swings only at what it can reach (with the swing's lunge).
  if (melee && aim) {
    const d = Math.hypot(aim.pos[0] - me.pos[0], aim.pos[2] - me.pos[2]) - aim.radius;
    if (d > MELEE_REACH_M + MELEE_LUNGE_M) onTarget = false;
  }
  if (seen) memo.age = 0;
  if (--memo.check <= 0) {
    let hp = 0;
    for (const t of enemies) hp += t.hp;
    const moved = Math.hypot(me.pos[0] - memo.anchor[0], me.pos[2] - memo.anchor[2]);
    if (moved < STUCK_M && hp >= memo.hp - 1e-9) memo.dir = -memo.dir;
    memo.anchor = [me.pos[0], me.pos[1], me.pos[2]];
    memo.hp = hp;
    memo.check = STUCK_EVERY;
  }
  let hpNow = 0;
  for (const t of enemies) hpNow += t.hp;
  memo.stall = hpNow < memo.lastHp - 1e-9 ? 0 : memo.stall + 1;
  memo.lastHp = hpNow;
  if (memo.stall * DT >= STALL_S) { memo.stall = 0; memo.retreat = Math.round(RETREAT_S / DT); }
  const still = hands?.skill.noDodge;
  if (still) {
    // Never dodges: walks straight at what it aims at (round cover when out of sight), stands once close enough.
    memo.retreat = 0;
    const c = aim ?? near;
    if (c && seen) {
      const l = Math.max(1e-9, Math.hypot(c.pos[0] - me.pos[0], c.pos[2] - me.pos[2]));
      const stand = melee ? MELEE_REACH_M + c.radius * 0.5 : still.standM;
      if (l > stand) { wx = (c.pos[0] - me.pos[0]) / l; wz = (c.pos[2] - me.pos[2]) / l; }
    } else if (near) {
      if (memo.goal === null || memo.age <= 0) {
        memo.goal = routeToward(eye, [near.pos[0], EYE_HEIGHT, near.pos[2]], solids, worldOf(sim).hazards) ?? [0, 0, 0];
        memo.age = ROUTE_EVERY;
      }
      memo.age--;
      wx = memo.goal[0] - me.pos[0];
      wz = memo.goal[2] - me.pos[2];
    }
  } else if (memo.retreat > 0 && near) {
    // Stalled: walk straight away from the nearest enemy (the walls turn it).
    memo.retreat--;
    const l = Math.max(1e-9, nearD);
    wx = (me.pos[0] - near.pos[0]) / l;
    wz = (me.pos[2] - near.pos[2]) / l;
  } else if (seen && near && hands?.skill.novice) {
    // A novice strafes across its view (no backing off, no flanking), flipping now and then.
    memo.flipS = (memo.flipS ?? hands.skill.novice.flipS) - DT;
    // Facing a shield's plate it keeps strafing one way (round the plate, as the SHIELD banner says).
    if (memo.flipS <= 0 && !shieldFacing(seen, me)) { memo.dir = -memo.dir; memo.flipS = hands.skill.novice.flipS * (0.6 + 0.8 * hands.rng()); }
    wx = Math.cos(aimYaw) * memo.dir;
    wz = -Math.sin(aimYaw) * memo.dir;
  } else if (seen && near) {
    // Circle the nearest enemy (tangent), leaning away when closer than KEEP and in when
    // further; a facing shield is circled close (FLANK), where the bot turns faster than it.
    const flank = seen.kind === 'shield' && shieldFacing(seen, me) && near.kind !== 'swarm';
    // A blade goes after a challenge's carrier (it cannot shoot it from here).
    const carrier = melee && goal.carrier >= 0 ? enemies.find((t) => t.id === goal.carrier) ?? null : null;
    const c = flank ? seen : carrier ?? near;
    const l = Math.max(1e-9, Math.hypot(me.pos[0] - c.pos[0], me.pos[2] - c.pos[2]));
    const ux = (me.pos[0] - c.pos[0]) / l;
    const uz = (me.pos[2] - c.pos[2]) / l;
    const away = Math.max(-0.5, Math.min(1.5, ((flank ? FLANK : melee ? MELEE_KEEP : goal.kite ? KITE_KEEP : KEEP) - l) / 3));
    wx = -uz * memo.dir + ux * away;
    wz = ux * memo.dir + uz * away;
    // A blade with lava between it and what it must reach (the Foundry Mind's moat) walks the way round: a bridge.
    const bridge = melee && l > MELEE_KEEP + 1.5 && worldOf(sim).hazards.some((h) => h.kind === 'lava');
    if (bridge && walkable(me.pos[0], me.pos[2], c.pos[0], c.pos[2], worldOf(sim).hazards, c.radius + 1)) {
      // Straight on along it (no circling off a narrow bridge).
      wx = -ux; wz = -uz;
      memo.bridging = true;
    } else if (bridge) {
      if (memo.goal === null || memo.age <= 0) {
        memo.goal = routeToward(eye, [c.pos[0], EYE_HEIGHT, c.pos[2]], solids, worldOf(sim).hazards) ?? [c.pos[0], 0, c.pos[2]];
        memo.age = ROUTE_EVERY;
      }
      memo.age--;
      wx = memo.goal[0] - me.pos[0];
      wz = memo.goal[2] - me.pos[2];
    }
    if (flank) {
      // Head for a point FLANK metres behind its plate, on the side it is circling.
      const bx = c.pos[0] - c.facing[0] * FLANK - me.pos[0];
      const bz = c.pos[2] - c.facing[2] * FLANK - me.pos[2];
      const bl = Math.max(1e-9, Math.hypot(bx, bz));
      wx += bx / bl;
      wz += bz / bl;
    }
    // Anything about to touch: back straight off from it first.
    if (nearD < (melee ? MELEE_BACK_OFF : BACK_OFF)) {
      const k = 3 * (BACK_OFF - nearD);
      wx += ((me.pos[0] - near.pos[0]) / Math.max(1e-9, nearD)) * k;
      wz += ((me.pos[2] - near.pos[2]) / Math.max(1e-9, nearD)) * k;
    }
  } else if (near) {
    // Nothing in sight: walk round the cover toward the nearest enemy.
    if (memo.goal === null || memo.age <= 0) {
      memo.goal = routeToward(eye, [near.pos[0], EYE_HEIGHT, near.pos[2]], solids, worldOf(sim).hazards) ?? [0, 0, 0];
      memo.age = ROUTE_EVERY;
    }
    memo.age--;
    const goal = memo.goal;
    wx = goal[0] - me.pos[0];
    wz = goal[2] - me.pos[2];
  }
  // An Uplink challenge: get onto the pad (round cover) and fight from it.
  if (pad) {
    const d = Math.hypot(pad[0] - me.pos[0], pad[2] - me.pos[2]);
    if (d > PAD_RADIUS * 0.5) {
      if (memo.padAge <= 0) {
        memo.padGoal = clear(eye, [pad[0], EYE_HEIGHT, pad[2]], solids) ? pad : routeToward(eye, [pad[0], EYE_HEIGHT, pad[2]], solids, worldOf(sim).hazards) ?? pad;
        memo.padAge = ROUTE_EVERY;
      }
      memo.padAge--;
      const g = memo.padGoal ?? pad;
      wx = g[0] - me.pos[0];
      wz = g[2] - me.pos[2];
    } else {
      wx *= 0.3;
      wz *= 0.3;
    }
  }
  // Sidestep orbs that would hit within DODGE_S (perpendicular to the orb, away from its line).
  let incoming = false;
  for (const o of sim.orbs) {
    // A lobbed shell: its landing ring is drawn on the floor; a player who reads it (not the novice, not the bot that
    // never dodges) walks out of the ring once it has noticed it.
    if (o.blast) {
      if (hands && (hands.skill.novice || hands.skill.noDodge || o.age < hands.skill.reactS)) continue;
      const g = o.gravity ?? 0;
      const y = o.pos[1] - o.radius;
      const tl = g > 0 ? (o.vel[1] + Math.sqrt(Math.max(0, o.vel[1] * o.vel[1] + 2 * g * y))) / g : 0;
      const lx = o.pos[0] + o.vel[0] * tl;
      const lz = o.pos[2] + o.vel[2] * tl;
      const dx = me.pos[0] - lx;
      const dz = me.pos[2] - lz;
      const d = Math.hypot(dx, dz);
      if (d > o.blast + 0.8) continue;
      incoming = true;
      const k = 3;
      if (d < 1e-3) { wx += Math.cos(aimYaw) * k; wz -= Math.sin(aimYaw) * k; } else { wx += (dx / d) * k; wz += (dz / d) * k; }
      continue;
    }
    // An imperfect player notices an orb only once it has flown for its reaction time; a novice never sidesteps.
    if (hands && (hands.skill.novice || hands.skill.noDodge || o.age < hands.skill.reactS)) continue;
    const rx = me.pos[0] - o.pos[0];
    const rz = me.pos[2] - o.pos[2];
    const vx = o.vel[0];
    const vz = o.vel[2];
    const v2 = vx * vx + vz * vz;
    if (v2 < 1e-6) continue;
    const tc = (rx * vx + rz * vz) / v2; // time of closest approach
    if (tc < 0 || tc > DODGE_S) continue;
    const cx = rx - vx * tc;
    const cz = rz - vz * tc;
    const miss = Math.hypot(cx, cz);
    if (miss > 1.2) continue;
    incoming = true;
    const vl = Math.sqrt(v2);
    // Away from the orb's line; straight across it if dead on.
    let px = cx;
    let pz = cz;
    if (miss < 1e-3) { px = -vz / vl; pz = vx / vl; } else { px /= miss; pz /= miss; }
    const k = 2.5 * (1.2 - miss + 0.3);
    wx += px * k;
    wz += pz * k;
  }
  // A blast about to go off (an explosive room's corpse, a volatile elite): step out of its ring, as a player who
  // sees the fuse would (not the novice or the bot that never dodges).
  if (!hands?.skill.novice && !hands?.skill.noDodge) for (const b of worldOf(sim).blasts) {
    const dx = me.pos[0] - b.pos[0];
    const dz = me.pos[2] - b.pos[2];
    const d = Math.hypot(dx, dz);
    if (d > b.radius + 1 || d < 1e-6) continue;
    wx += (dx / d) * 4;
    wz += (dz / d) * 4;
  }
  // Keep off floor hazards (lava, spikes): push out of any within HAZARD_MARGIN.
  const margin = memo.bridging ? PLAYER.radius + 0.35 : HAZARD_MARGIN;
  memo.bridging = false;
  for (const h of worldOf(sim).hazards) {
    const qx = Math.max(h.min[0], Math.min(h.max[0], me.pos[0]));
    const qz = Math.max(h.min[1], Math.min(h.max[1], me.pos[2]));
    let dx = me.pos[0] - qx;
    let dz = me.pos[2] - qz;
    let d = Math.hypot(dx, dz);
    if (d > margin) continue;
    if (d < 1e-6) {
      // Inside: out through the nearest edge the bot can stand beyond (it never jumps onto a ledge).
      const exits: [number, number, number][] = [
        [me.pos[0] - h.min[0], -1, 0], [h.max[0] - me.pos[0], 1, 0], [me.pos[2] - h.min[1], 0, -1], [h.max[1] - me.pos[2], 0, 1],
      ];
      exits.sort((a, b) => a[0] - b[0]);
      // Never out through the arena's wall (a strip along it has its outer edge on the wall).
      const inArena = (x: number, z: number) => x > ARENA_BOUNDS.min[0] + 0.5 && x < ARENA_BOUNDS.max[0] - 0.5 && z > ARENA_BOUNDS.min[2] + 0.5 && z < ARENA_BOUNDS.max[2] - 0.5;
      const ok = exits.find(([m, ex, ez]) => inArena(me.pos[0] + ex * (m + 0.8), me.pos[2] + ez * (m + 0.8)) && standable(me.pos[0] + ex * (m + 0.8), me.pos[2] + ez * (m + 0.8), solids)) ?? exits[0]!;
      dx = ok[1];
      dz = ok[2];
      d = 1;
    }
    wx += (dx / d) * 10;
    wz += (dz / d) * 10;
  }
  // Keep off the walls: push back toward the middle near the bounds.
  const b = ARENA_BOUNDS;
  if (me.pos[0] < b.min[0] + WALL_MARGIN) wx += 1.5;
  if (me.pos[0] > b.max[0] - WALL_MARGIN) wx -= 1.5;
  if (me.pos[2] < b.min[2] + WALL_MARGIN) wz += 1.5;
  if (me.pos[2] > b.max[2] - WALL_MARGIN) wz -= 1.5;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-9) { wx /= wl; wz /= wl; }
  // World direction to the player's forward/right for this yaw.
  const sy = Math.sin(aimYaw);
  const cy = Math.cos(aimYaw);
  const fwd = wx * -sy + wz * -cy;
  const right = wx * cy + wz * -sy;

  const e = sim.recipe.emitter;
  // A charge gun fires on release: let go for one step once it is full.
  // A bow's quick tap: let go early once the lighter arrow would still finish what it aims at (as a player would on
  // a small enemy), instead of drawing a full arrow it does not need.
  const drawn = e.chargeS - sim.chargeLeft;
  const tapDamage = sim.recipe.projectile.damage * (BOW_TAP_MUL + (1 - BOW_TAP_MUL) * Math.min(1, drawn / Math.max(1e-9, e.chargeS)));
  const tap = e.kind === 'charge' && sim.recipe.cls === 'bow' && fireWasDown && sim.chargeLeft > 1e-9 && drawn >= BOW_TAP_MIN_S
    && aim !== null && onTarget && aim.kind !== 'boss' && aim.hp <= tapDamage;
  const release = e.kind === 'charge' && fireWasDown && (sim.chargeLeft <= 1e-9 || tap);
  // A draw once started is held while the view tracks (as a player keeps the string back): letting go early
  // would throw the charge away.
  const drawing = e.kind === 'charge' && fireWasDown && sim.chargeLeft > 1e-9;
  const held = aim !== null && !release && (onTarget || drawing);
  const fire: FireInput = {
    held,
    pressed: held && !fireWasDown,
    reload: sim.ammo === 0 && sim.reloadLeft === 0,
  };
  // A held shield comes up (crouch) when an orb is about to hit, or a melee enemy close by is winding up.
  const guard = (e.guard ?? 0) > 0 && (incoming || enemies.some((t) => t.ai?.act === 1 && Math.hypot(t.pos[0] - me.pos[0], t.pos[2] - me.pos[2]) < 6));
  const move: MoveInput = { fwd: fwd * MOVE_SCALE, right: right * MOVE_SCALE, jump: false, dash: !still && nearD < DASH_NEAR && (!hands?.skill.novice || hands.rng() < DT / hands.skill.novice.dashEveryS), yaw: aimYaw, pitch: aimPitch, ...(guard ? { crouch: true } : {}) };
  return { move, fire, aimYaw, aimPitch };
}

/** The bot's results as table rows for a report. */
export function describeResult(r: BotResult): string {
  const rooms = r.rooms.map((l) => `${l.act}.${l.step}${l.kind[0]}${l.mods ? `[${l.mods}]` : ''}:${l.cleared ? '' : 'x'}-${l.pipsLost}p/${l.seconds.toFixed(0)}s`).join(' ');
  return `${r.gun} | seed ${r.seed} | ${r.won ? 'WON' : `act ${r.act} step ${r.step}`} | rooms ${r.roomCleared} | ${r.died ? 'died' : r.won ? 'won' : 'alive'} | kills ${r.kills} | scrap ${r.scrapByAct.join('/')} buys ${r.buysByAct.join('/')} | units ${r.maxRoomUnits} alive ${r.maxAlive} | maxLive ${r.maxLiveShots} | maxOrbs ${r.maxOrbs} | ${r.simSeconds.toFixed(0)} s | ${rooms}${r.error ? ` | ERROR ${String(r.error)}` : ''}`;
}

/** Map preference by a fixed rule: fights before the rest of the map; when hurt, a rest or a safe node first. */
// A workshop comes late unless the bot holds SHOP_AT (a sensible player brings enough for about two buys).
const MAP_ORDER: readonly NodeType[] = ['fight', 'cache', 'event', 'elite', 'challenge', 'workshop', 'rest'];
/** Scrap (act I; × the act's prices later) at which the bot goes shopping when a workshop is on offer. */
const SHOP_AT = 70;
const HURT_ORDER: readonly NodeType[] = ['rest', 'workshop', 'cache', 'event', 'fight', 'challenge', 'elite'];

/**
 * One screen between rooms, by a fixed rule: the first perk offered; on the map the boss when
 * it is next, two or more pips down the first node in HURT_ORDER (a rest first), else the first in MAP_ORDER; at a workshop
 * a repair when hurt, then the cheapest perk it can afford; a rest heals when hurt, else
 * fortifies; a cache is left; an event mends when hurt, buys a perk with scrap when whole, else is walked away from. Returns the workshop buys made.
 */
function betweenRooms(run: Run, prefer?: readonly NodeType[], preferAll?: readonly NodeType[]): number {
  const p = run.progress;
  switch (p.phase) {
    case 'draft': run.pickPerk(p.draft!.offers[0]!); return 0;
    case 'map': {
      if (run.bossNext()) { run.enterBoss(); return 0; }
      const choices = mapChoices(p);
      // Hurt (two pips or more down): the safest way on the map offers.
      const hurt = p.health.pips <= p.health.maxPips - 2;
      // With scrap to spend (SHOP_AT a workshop's worth), a workshop first, as a player would.
      const base = hurt ? HURT_ORDER : p.scrap >= SHOP_AT * (1 + 0.2 * (p.act - 1)) ? ['workshop', ...MAP_ORDER.filter((t) => t !== 'workshop')] as NodeType[] : MAP_ORDER;
      const want = preferAll && !hurt ? preferAll : prefer && p.act === 1 ? prefer : null;
      const order = want ? [...want, ...base.filter((t) => !want.includes(t))] : base;
      const pick = [...choices].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type))[0]!;
      run.chooseNode(pick.id);
      return 0;
    }
    case 'workshop': {
      let buys = 0;
      const can = (b: Parameters<Run['buy']>[0]) => { const q = run.progress; return q.workshop !== null && Number.isFinite(priceOf(q.workshop, b)) && cannotBuy(q.workshop, b, q.scrap, q.health.pips, q.health.maxPips) === null; };
      // A typical player: mends while hurt, takes +1 max health, then spends the rest on the gun (a TUNE-UP, an
      // EXTRA PICK, which opens a pick and comes back here) while it can, two of each a visit at most.
      // Two or more missing: a FULL HEAL when it can (one buy for the lot), else heal one at a time.
      if (run.progress.health.pips <= run.progress.health.maxPips - 2 && can({ t: 'fullHeal' })) { run.buy({ t: 'fullHeal' }); buys++; }
      while (run.progress.health.pips < run.progress.health.maxPips && can({ t: 'heal' })) { run.buy({ t: 'heal' }); buys++; }
      if (can({ t: 'maxPip' })) { run.buy({ t: 'maxPip' }); buys++; }
      const w0 = run.progress.workshop!;
      if ((w0.tunes ?? 0) < 2 && (w0.tunes ?? 0) <= (w0.picks ?? 0) && can({ t: 'tune' })) { run.buy({ t: 'tune' }); return buys + 1; }
      if ((w0.picks ?? 0) < 2 && can({ t: 'change' })) { run.buy({ t: 'change' }); return buys + 1; }
      if ((w0.tunes ?? 0) < 2 && can({ t: 'tune' })) { run.buy({ t: 'tune' }); return buys + 1; }
      if (can({ t: 'rarePick' })) { run.buy({ t: 'rarePick' }); return buys + 1; }
      const q = run.progress;
      const shelf = q.workshop!.shelf.filter((id) => !(q.workshop!.sold ?? []).includes(id)).map((id) => ({ id, rarity: PERK_BY_ID.get(id)!.rarity }))
        .map((x) => ({ ...x, price: priceOf(q.workshop!, { t: 'perk', id: x.id, rarity: x.rarity }) }))
        .sort((a, b) => a.price - b.price);
      // The cheapest perks it can afford, two at most (in act III, the last shop before the end, as many as it can:
      // scrap left is only score).
      let perks = 0;
      for (const x of shelf) {
        if (cannotBuy(q.workshop!, { t: 'perk', id: x.id, rarity: x.rarity }, run.progress.scrap, q.health.pips, q.health.maxPips)) continue;
        run.buy({ t: 'perk', id: x.id, rarity: x.rarity });
        buys++;
        if (++perks >= 2 && run.progress.act < 3) break;
      }
      run.leaveWorkshop();
      return buys;
    }
    case 'rest': {
      const both = restBothPrice(p.act, p.mods.priceMul) <= p.scrap && p.health.pips < p.health.maxPips;
      run.rest(both ? 'both' : p.health.pips < p.health.maxPips ? 'heal' : 'fortify');
      return both ? 1 : 0;
    }
    case 'cache': run.leaveCache(); return 0;
    // An event: when hurt, a mend it can take (paid in scrap or a curse, never a pip); when whole, a perk
    // paid in scrap alone; else it walks away (the last option is free).
    case 'event': {
      const opts = openEvent(p)!.options;
      const free = (o: (typeof opts)[number], i: number) => !o.cost.pips && !o.cost.curse && eventBlocked(p, i) === null;
      const want = p.health.pips < p.health.maxPips
        ? opts.findIndex((o, i) => (o.gain.heal || o.gain.healFull) && !o.cost.pips && eventBlocked(p, i) === null)
        : opts.findIndex((o, i) => o.gain.draft !== undefined && free(o, i));
      run.chooseEvent(want >= 0 ? want : opts.length - 1);
      return 0;
    }
    default: throw new Error(`unexpected progress phase ${p.phase}`);
  }
}
