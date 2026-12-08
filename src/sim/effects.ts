// The rules engine: when a trigger fires, the matching rules of the recipe that
// owns the event run their effects (src/sim/effect-handlers.ts). The Sim calls in
// through two hooks:
//   onTrigger    -> fireTrigger   (event triggers: onFire, onHit, onBounce, onKill,
//                                  onExpire, onReload, onEmpty, onDamaged)
//   stepStatuses -> stepStatuses  (each step: boosts, target statuses, zones,
//                                  growing shots, then the time-based triggers)
//
// Limits:
//   - Rules belong to the recipe that owns the shot; gun-level triggers use the
//     equipped recipe at depth 1, at the muzzle, along the aim.
//   - At depth LIMITS.maxDepth (3) a recipe's spawn and split rules are ignored.
//   - One originating event runs at most MAX_CHAIN_EFFECTS effects, including
//     everything it sets off within the same call (child onFire, onKill from an
//     explosion, ...); the rest are dropped silently.
//   - Shot count is capped by Sim.makeRoom before any shots are added.

import { LIMITS, type Recipe, type Rule, type Trigger } from '../recipe/schema';
import { EFFECTS } from '../recipe/parts';
import { active, maxPips, stepBuffs } from './buffs';
import { FLOAT_LIFT, SHRINK_SCALE, SLOW_TIME_SCALE, dealDamage, runEffect, targetDamageTaken } from './effect-handlers';
import { BIG_SCALE, CRITTER_SCALE } from './extra-effects';
import { stepMatter, stepMatterStatus } from './matter';
import { DT, shotLife, type Sim } from './sim';
import { isEnemyTarget, type SimEvent, type Target, type TriggerCtx } from './types';

export { targetDamageTaken };

/** Effects one originating event may run, its whole chain included. */
export const MAX_CHAIN_EFFECTS = 64;
/** whileHeld fires at most this often while the fire button is down, seconds. */
export const WHILE_HELD_PERIOD_S = 0.1;
/** whenLowHealth fires this often while pips <= LOW_HEALTH_PIPS. */
export const LOW_HEALTH_PERIOD_S = 0.5;
export const LOW_HEALTH_PIPS = 2;
/** whenAirborne fires this often while player.airborne. */
export const AIRBORNE_PERIOD_S = 0.5;
/** whileMoving / whileStill / whileSliding / whenFullHealth / always fire this often while they hold. */
export const STATE_PERIOD_S = 0.5;
/** whileMoving: horizontal speed above this, m/s; whileStill: below STILL_SPEED. */
export const MOVING_SPEED = 2;
export const STILL_SPEED = 0.5;
/** onMultiKill: this many kills within MULTI_KILL_S seconds (then the count starts over). */
export const MULTI_KILL = 2;
export const MULTI_KILL_S = 1;
/** onEnemyDeathNear: an enemy dies within this many metres of the player. */
export const DEATH_NEAR_M = 6;
/** onKillStreak: fires on every Nth kill of a streak (the rule's n, else this); losing a pip ends the streak. */
export const KILL_STREAK_N = 3;

// Crouch and kill-streak triggers (recipe/schema.ts Trigger).
/** The crouch key's press edge, at the feet. */
export const ON_CROUCH: Trigger = 'onCrouch';
/** Twice a second while crouched on the ground (sliding counts), at the feet. */
export const WHILE_CROUCHING: Trigger = 'whileCrouching';
/** Twice a second while aiming down sights (FireInput.ads), from the gun. */
export const WHILE_AIMING: Trigger = 'whileAiming';
/** Every Nth kill of a kill streak (see KILL_STREAK_N), at the kill. */
export const ON_KILL_STREAK: Trigger = 'onKillStreak';
/** Rules whose n is a streak length, not a count of dispatches (nth() leaves them alone). */
const OWN_N = new Set<string>([ON_KILL_STREAK]);

const EPS = 1e-9;
/** Area effects (EffectPart.area: blasts, zones, clouds) one multi-shot pull's pellets may set off between them. */
export const VOLLEY_AREA_MAX = 3;

// Chain budget. Dispatch is synchronous, so module state is safe: `nest` is 0
// between originating events.
let nest = 0;
let budget = 0;

/** Per sim: how many times each rule with an `n` (every Nth time) has been reached. */
const ruleCounts = new WeakMap<object, WeakMap<Rule, number>>();

/** True on the rule's every n-th call (rules without n: always). */
function nth(sim: Sim, rule: Rule): boolean {
  if (OWN_N.has(rule.trigger)) return true;
  const n = rule.n ?? (rule.trigger === 'everyNthShot' ? 3 : 0);
  if (n <= 1) return true;
  let m = ruleCounts.get(sim);
  if (!m) { m = new WeakMap(); ruleCounts.set(sim, m); }
  const c = (m.get(rule) ?? 0) + 1;
  m.set(rule, c % n);
  return c % n === 0;
}

/** Runs every rule of `recipe` whose trigger is `trigger`, in rule order. */
export function fireTrigger(sim: Sim, recipe: Recipe, trigger: Trigger, ctx: TriggerCtx, events: SimEvent[]): void {
  dispatch(sim, recipe, trigger, ctx, events, -1);
}

/** As fireTrigger; `only` >= 0 restricts it to that rule index (onTimer rules keep separate timers). */
function dispatch(sim: Sim, recipe: Recipe, trigger: Trigger, ctx: TriggerCtx, events: SimEvent[], only: number): void {
  const rules = recipe.rules;
  if (nest === 0) budget = MAX_CHAIN_EFFECTS;
  nest++;
  try {
    for (let i = 0; i < rules.length; i++) {
      const rule = rules[i]!;
      if (rule.trigger !== trigger || (only >= 0 && i !== only)) continue;
      const kind = rule.effect.kind;
      if ((kind === 'spawn' || kind === 'split' || kind === 'shatter') && ctx.depth >= LIMITS.maxDepth) continue;
      if (!nth(sim, rule)) continue;
      // A spread's pellets set off at most VOLLEY_AREA_MAX area effects a pull between them (eight exploding bees are
      // not eight blasts on the same crowd): a stack of multiplying area effects on a shotgun has diminishing returns.
      const v = ctx.shot?.volley;
      if (v && (trigger === 'onHit' || trigger === 'onExpire') && EFFECTS[kind]?.area) {
        if (v.area >= VOLLEY_AREA_MAX) continue;
        v.area++;
      }
      if (budget <= 0) return;
      budget--;
      runEffect(sim, recipe, rule.effect, ctx, events);
    }
  } finally {
    nest--;
  }
}

/**
 * Once per step, after the gun and before enemies and shots: counts down the
 * player's boosts and timers (shield, invulnerability), ticks target statuses (burn damage, freeze,
 * shrink / float restore), damages with zones, grows shots, then fires the
 * time-based triggers. All durations count real sim time (not timeScale).
 */
export function stepStatuses(sim: Sim, events: SimEvent[]): void {
  stepPlayer(sim);
  const targets = sim.targets;
  for (let i = 0; i < targets.length; i++) stepTarget(sim, targets[i]!, events);
  stepZones(sim, events);
  stepMatter(sim, events);
  stepGrowth(sim);
  stepTimedTriggers(sim, events);
}

function stepPlayer(sim: Sim): void {
  if (sim.damageBoostS > 0) {
    sim.damageBoostS -= DT;
    if (sim.damageBoostS <= EPS) { sim.damageBoostS = 0; sim.damageBoostMult = 1; }
  }
  if (sim.rateBoostS > 0) {
    sim.rateBoostS -= DT;
    if (sim.rateBoostS <= EPS) { sim.rateBoostS = 0; sim.rateBoostMult = 1; }
  }
  if (sim.slowTimeS > 0) {
    sim.slowTimeS -= DT;
    if (sim.slowTimeS <= EPS) { sim.slowTimeS = 0; sim.timeScale = 1; }
  }
  stepBuffs(sim, DT);
  // freezeTime stops enemies outright; slowTime slows them.
  if (active(sim, 'freezeTime')) sim.timeScale = 0;
  else if (sim.timeScale === 0) sim.timeScale = sim.slowTimeS > 0 ? SLOW_TIME_SCALE : 1;
  if (sim.healCooldownS > 0) sim.healCooldownS = Math.max(0, sim.healCooldownS - DT);
  if (sim.leechCooldownS > 0) sim.leechCooldownS = Math.max(0, sim.leechCooldownS - DT);
  if (sim.shieldRearmS > 0) sim.shieldRearmS = Math.max(0, sim.shieldRearmS - DT);
  if (sim.swingGuardS > 0) sim.swingGuardS = Math.max(0, sim.swingGuardS - DT);
  const p = sim.player;
  if (p.shieldS > 0) {
    p.shieldS -= DT;
    if (p.shieldS <= EPS) p.shieldS = 0;
  }
  // The only countdown of invulnerability (set by Sim.hurtPlayer / enemies.ts hitPlayer).
  if (p.invulnS > 0) {
    p.invulnS -= DT;
    if (p.invulnS <= EPS) p.invulnS = 0;
  }
}

/** Counts a status down by DT; deletes it and returns true when it runs out. */
function tick(st: Record<string, number>, name: string): boolean {
  const v = st[name]! - DT;
  if (v <= EPS) {
    delete st[name];
    return true;
  }
  st[name] = v;
  return false;
}

function stepTarget(sim: Sim, tg: Target, events: SimEvent[]): void {
  const st = tg.status;
  const sp = tg.statusPower;
  if (st.freeze !== undefined) {
    tg.vel[0] = 0; tg.vel[1] = 0; tg.vel[2] = 0;
    tick(st, 'freeze');
  }
  if (st.burn !== undefined) {
    if (tg.alive) dealDamage(sim, tg, (sp.burn ?? 0) * DT, events, false);
    if (tick(st, 'burn')) delete sp.burn;
  }
  if (st.charm !== undefined) tick(st, 'charm');
  if (st.slow !== undefined) tick(st, 'slow');
  if (st.mark !== undefined && tick(st, 'mark')) delete sp.mark;
  if (st.shrink !== undefined && tick(st, 'shrink')) tg.radius /= SHRINK_SCALE;
  if (st.float !== undefined && tick(st, 'float')) {
    tg.pos[1] -= sp.float ?? FLOAT_LIFT;
    delete sp.float;
  }
  if (st.dance !== undefined) tick(st, 'dance');
  if (st.launch !== undefined) tick(st, 'launch');
  if (st.fear !== undefined) tick(st, 'fear');
  if (st.bounty !== undefined) tick(st, 'bounty');
  if (st.contagious !== undefined) tick(st, 'contagious');
  if (st.volatile !== undefined && tick(st, 'volatile')) { delete sp.volatile; delete sp.volatileP; }
  if (st.critter !== undefined && tick(st, 'critter')) tg.radius /= CRITTER_SCALE;
  if (st.big !== undefined && tick(st, 'big')) tg.radius /= BIG_SCALE;
  stepMatterStatus(sim, tg, events);
}

/**
 * Each zone damages living targets within its radius by dps × DT (and a lasting pull drags them toward its middle),
 * then counts down; expired zones are removed.
 */
function stepZones(sim: Sim, events: SimEvent[]): void {
  const zones = sim.zones;
  if (zones.length === 0) return;
  const targets = sim.targets;
  let w = 0;
  for (let i = 0; i < zones.length; i++) {
    const z = zones[i]!;
    for (let j = 0; j < targets.length; j++) {
      const tg = targets[j]!;
      if (!tg.alive) continue;
      const dx = tg.pos[0] - z.pos[0];
      const dy = tg.pos[1] - z.pos[1];
      const dz = tg.pos[2] - z.pos[2];
      const r = z.radius + tg.radius;
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      if (z.dps > 0) dealDamage(sim, tg, z.dps * DT, events, false);
      const flat = Math.hypot(dx, dz);
      // A lasting pull drags toward the middle at `pull` m/s (set each step, never past the middle).
      if (z.pull && flat > 0.3) {
        const step = Math.min(z.pull * DT, flat - 0.3);
        tg.pos[0] -= (dx / flat) * step;
        tg.pos[2] -= (dz / flat) * step;
      }
    }
    z.secondsLeft -= DT;
    if (z.secondsLeft > EPS) zones[w++] = z;
  }
  zones.length = w;
}

/** Growing shots: radius = baseRadius × (1 + grow × age / life). */
function stepGrowth(sim: Sim): void {
  const shots = sim.shots;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]!;
    const fx = s.fx;
    if (fx === null || fx.grow <= 0) continue;
    s.radius = fx.baseRadius * (1 + fx.grow * Math.min(1, s.age / shotLife(s.recipe)));
  }
}

/**
 * onTimer (each rule every everyS while equipped, first after everyS),
 * whileHeld (fire button down, at most 10/s), whenLowHealth (pips <= 2, 2/s)
 * and whenAirborne (2/s), for the equipped recipe at depth 1, at the muzzle,
 * along the aim. Timers reset when the equipped recipe changes.
 */
function stepTimedTriggers(sim: Sim, events: SimEvent[]): void {
  const r = sim.recipe;
  const rules = r.rules;
  const T = sim.ruleTimers;
  if (T.recipe !== r) {
    T.recipe = r;
    T.onTimer = rules.map(() => 0);
    T.whileHeld = 0;
    T.lowHealth = 0;
    T.airborne = 0;
    T.state = {};
  }
  const mo = sim.player.motion;
  // A double jump is an event of its own (audio, renderer), whatever the gun's rules.
  if (mo?.doubleJumped) {
    const p = sim.player.pos;
    events.push({ t: 'doubleJump', pos: [p[0], p[1], p[2]] });
  }
  if (rules.length === 0) { if (mo) clearEdges(mo); return; }
  let held = false;
  let low = false;
  let air = false;
  const want = new Set<Trigger>();
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]!;
    switch (rule.trigger) {
      case 'onTimer':
        T.onTimer[i]! += DT;
        if (T.onTimer[i]! >= rule.everyS - EPS) {
          T.onTimer[i]! -= rule.everyS;
          dispatch(sim, r, 'onTimer', gunCtx(sim), events, i);
        }
        break;
      case 'whileHeld': held = true; break;
      case 'whenLowHealth': low = true; break;
      case 'whenAirborne': air = true; break;
      default: want.add(rule.trigger); break;
    }
  }
  if (held) T.whileHeld = gate(sim, r, 'whileHeld', sim.triggerDown, T.whileHeld, WHILE_HELD_PERIOD_S, events);
  if (low) T.lowHealth = gate(sim, r, 'whenLowHealth', sim.player.pips <= LOW_HEALTH_PIPS, T.lowHealth, LOW_HEALTH_PERIOD_S, events);
  if (air) T.airborne = gate(sim, r, 'whenAirborne', sim.player.airborne, T.airborne, AIRBORNE_PERIOD_S, events);
  if (want.size === 0) { if (mo) clearEdges(mo); return; }
  // Movement edges come from the game's player controller (game/player.ts syncToSim) and the bot alike.
  const p = sim.player;
  const speed = mo ? mo.speed : Math.hypot(p.vel[0], p.vel[2]);
  if (mo) {
    if (mo.dashed && want.has('onDash')) dispatch(sim, r, 'onDash', feetCtx(sim), events, -1);
    if (mo.jumped && want.has('onJump')) dispatch(sim, r, 'onJump', feetCtx(sim), events, -1);
    // 'onDoubleJump' is not yet a schema Trigger (the interpreter maps it); its rules fire here once it is.
    if (mo.doubleJumped && want.has(ON_DOUBLE_JUMP)) dispatch(sim, r, ON_DOUBLE_JUMP, feetCtx(sim), events, -1);
    if (mo.landed && want.has('onLand')) dispatch(sim, r, 'onLand', feetCtx(sim), events, -1);
    if (mo.slid && want.has('onSlide')) dispatch(sim, r, 'onSlide', feetCtx(sim), events, -1);
    if (mo.crouched && want.has(ON_CROUCH)) dispatch(sim, r, ON_CROUCH, feetCtx(sim), events, -1);
    clearEdges(mo);
  }
  const st = T.state;
  const cond = (t: Trigger, c: boolean): void => {
    if (want.has(t)) st[t] = gate(sim, r, t, c, st[t] ?? 0, STATE_PERIOD_S, events, t === 'whileSliding' || t === 'whileMoving' || t === WHILE_CROUCHING ? feetCtx(sim) : undefined);
  };
  cond('whileMoving', speed > MOVING_SPEED);
  cond('whileStill', speed < STILL_SPEED && !p.airborne);
  cond('whileSliding', !!mo?.sliding);
  cond(WHILE_CROUCHING, !!mo?.crouching);
  cond(WHILE_AIMING, sim.ads);
  cond('whenFullHealth', p.pips >= maxPips(sim));
  cond('always', true);
}

/** The double-jump trigger's name (recipe/schema.ts Trigger gains it with the interpreter's matcher). */
export const ON_DOUBLE_JUMP = 'onDoubleJump' as Trigger;

function clearEdges(mo: NonNullable<Sim['player']['motion']>): void {
  mo.dashed = false; mo.jumped = false; mo.landed = false; mo.slid = false; mo.doubleJumped = false; mo.crouched = false;
}

/** Event context at the player's feet, along the aim (dash mines, landing shockwaves, slide trails). */
function feetCtx(sim: Sim): TriggerCtx {
  const p = sim.player;
  const a = p.aim;
  return { pos: [p.pos[0], p.pos[1] + 0.3, p.pos[2]], dir: [a[0], a[1], a[2]], depth: 1 };
}

/** Per sim: kill times for onMultiKill, and whether onRoomStart has fired. */
interface EventState { kills: number[]; roomStarted: boolean; summonedFor: Recipe | null; streak: number; /** Pips last step (a drop ends the streak). */ pips: number }

/** The companion summons (companions.ts): a gun's room-start summons come with it the moment it is equipped. */
const SUMMONS = new Set<string>(['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy']);
const eventStates = new WeakMap<object, EventState>();

/**
 * After the shots move (Sim.step): the event triggers read off the step's events. onMultiKill
 * (MULTI_KILL kills within MULTI_KILL_S), onEnemyDeathNear (a kill within DEATH_NEAR_M of the
 * player), onPickup (a pickup collected) and onRoomStart (the first step with a living enemy).
 */
export function afterStep(sim: Sim, events: SimEvent[]): void {
  const r = sim.recipe;
  let es = eventStates.get(sim);
  if (!es) { es = { kills: [], roomStarted: false, summonedFor: null, streak: 0, pips: sim.player.pips }; eventStates.set(sim, es); }
  if (!es.roomStarted && sim.targets.some((t) => t.alive && isEnemyTarget(t))) {
    es.roomStarted = true;
    es.summonedFor = r;
    if (r.rules.length > 0) dispatch(sim, r, 'onRoomStart', gunCtx(sim), events, -1);
  } else if (es.summonedFor !== r) {
    // A gun just built or changed (before the room's enemies, or mid-room): its room-start
    // companions come now, not at the next room. (Summoning again refreshes, never doubles.)
    es.summonedFor = r;
    for (let i = 0; i < r.rules.length; i++) {
      const rule = r.rules[i]!;
      if (rule.trigger === 'onRoomStart' && SUMMONS.has(rule.effect.kind)) dispatch(sim, r, 'onRoomStart', gunCtx(sim), events, i);
    }
  }
  // The kill streak runs whatever the gun (a gun changed mid-streak keeps it); being hit ends it (a pip
  // lost, here or between steps, or a hit a shield or armour took).
  const n = events.length;
  const pips = sim.player.pips;
  if (pips < es.pips) es.streak = 0;
  for (let i = 0; i < n; i++) if (events[i]!.t === 'playerHurt') { es.streak = 0; break; }
  es.pips = pips;
  if (r.rules.length === 0) {
    for (let i = 0; i < n; i++) { const ev = events[i]!; if (ev.t === 'kill' && isEnemyKill(sim, ev.target)) es.streak++; }
    return;
  }
  let multi = false, near = false, pick = false, streak = false;
  for (const rule of r.rules) {
    if (rule.trigger === 'onMultiKill') multi = true;
    else if (rule.trigger === 'onEnemyDeathNear') near = true;
    else if (rule.trigger === 'onPickup') pick = true;
    else if (rule.trigger === ON_KILL_STREAK) streak = true;
  }
  const p = sim.player.pos;
  for (let i = 0; i < n; i++) {
    const ev = events[i]!;
    if (ev.t === 'kill') {
      const tg = sim.targets.find((t) => t.id === ev.target);
      if (tg && !isEnemyTarget(tg)) continue;
      es.streak++;
      if (streak) {
        for (let j = 0; j < r.rules.length; j++) {
          const rule = r.rules[j]!;
          if (rule.trigger !== ON_KILL_STREAK) continue;
          const every = Math.max(2, Math.round(rule.n ?? KILL_STREAK_N));
          if (es.streak % every === 0) dispatch(sim, r, ON_KILL_STREAK, { ...gunCtx(sim), pos: [ev.pos[0], ev.pos[1], ev.pos[2]], target: tg }, events, j);
        }
      }
      if (multi) {
        const k = es.kills.filter((t) => sim.time - t <= MULTI_KILL_S);
        k.push(sim.time);
        if (k.length >= MULTI_KILL) { es.kills = []; dispatch(sim, r, 'onMultiKill', { ...gunCtx(sim), pos: [ev.pos[0], ev.pos[1], ev.pos[2]] }, events, -1); }
        else es.kills = k;
      }
      if (near && (ev.pos[0] - p[0]) ** 2 + (ev.pos[2] - p[2]) ** 2 <= DEATH_NEAR_M * DEATH_NEAR_M) {
        dispatch(sim, r, 'onEnemyDeathNear', { ...gunCtx(sim), pos: [ev.pos[0], ev.pos[1], ev.pos[2]], target: tg }, events, -1);
      }
    } else if (ev.t === 'pickup' && pick) {
      dispatch(sim, r, 'onPickup', gunCtx(sim), events, -1);
    }
  }
}

/** Is `id` an enemy (not a dummy or a barrel)? A kill whose target has already left the list counts. */
function isEnemyKill(sim: Sim, id: number): boolean {
  const tg = sim.targets.find((t) => t.id === id);
  return !tg || isEnemyTarget(tg);
}

/**
 * A rate-limited condition trigger: fires when `cond` holds and the cooldown
 * has run out, then waits `period`. Returns the new cooldown. Like the gun's
 * cooldown it keeps fractional overshoot while firing and banks nothing idle.
 */
function gate(sim: Sim, r: Recipe, trigger: Trigger, cond: boolean, cooldown: number, period: number, events: SimEvent[], ctx?: TriggerCtx): number {
  let c = cooldown;
  const fire = cond && c <= EPS;
  if (fire) {
    c += period;
    dispatch(sim, r, trigger, ctx ?? gunCtx(sim), events, -1);
  }
  c -= DT;
  if (!fire && c < 0) c = 0;
  return c;
}

/** Event context for gun-level triggers: at the muzzle, along the aim, depth 1. */
function gunCtx(sim: Sim): TriggerCtx {
  const m = sim.muzzlePos();
  const a = sim.player.aim;
  return { pos: [m[0], m[1], m[2]], dir: [a[0], a[1], a[2]], depth: 1 };
}
