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

import { LIMITS, type Recipe, type Trigger } from '../recipe/schema';
import { FLOAT_LIFT, SHRINK_SCALE, dealDamage, runEffect, targetDamageTaken } from './effect-handlers';
import { DT, shotLife, type Sim } from './sim';
import type { SimEvent, Target, TriggerCtx } from './types';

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

const EPS = 1e-9;

// Chain budget. Dispatch is synchronous, so module state is safe: `nest` is 0
// between originating events.
let nest = 0;
let budget = 0;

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
      if ((kind === 'spawn' || kind === 'split') && ctx.depth >= LIMITS.maxDepth) continue;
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
  if (sim.healCooldownS > 0) sim.healCooldownS = Math.max(0, sim.healCooldownS - DT);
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
}

/** Each zone damages living targets within its radius by dps × DT, then counts down; expired zones are removed. */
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
      if (dx * dx + dy * dy + dz * dz <= r * r) dealDamage(sim, tg, z.dps * DT, events, false);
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
  }
  if (rules.length === 0) return;
  let held = false;
  let low = false;
  let air = false;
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
      default: break;
    }
  }
  if (held) T.whileHeld = gate(sim, r, 'whileHeld', sim.triggerDown, T.whileHeld, WHILE_HELD_PERIOD_S, events);
  if (low) T.lowHealth = gate(sim, r, 'whenLowHealth', sim.player.pips <= LOW_HEALTH_PIPS, T.lowHealth, LOW_HEALTH_PERIOD_S, events);
  if (air) T.airborne = gate(sim, r, 'whenAirborne', sim.player.airborne, T.airborne, AIRBORNE_PERIOD_S, events);
}

/**
 * A rate-limited condition trigger: fires when `cond` holds and the cooldown
 * has run out, then waits `period`. Returns the new cooldown. Like the gun's
 * cooldown it keeps fractional overshoot while firing and banks nothing idle.
 */
function gate(sim: Sim, r: Recipe, trigger: Trigger, cond: boolean, cooldown: number, period: number, events: SimEvent[]): number {
  let c = cooldown;
  const fire = cond && c <= EPS;
  if (fire) {
    c += period;
    dispatch(sim, r, trigger, gunCtx(sim), events, -1);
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
