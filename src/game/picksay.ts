// What a PICK A CHANGE card does in play, in one short caps line ("DASH JUMPS YOU 6 M AHEAD", "HITS BURN 3 S ·
// 2.5 DMG/S"), with the real numbers of the gun the card builds where there are any (the sim's own constants and
// the new rule's power, radius and count). The card shows this line under its title, then the changed stats.
//
// Pure: no DOM, no clock.

import type { EffectKind, Flight, Recipe, Rule, Trigger } from '../recipe/schema';
import {
  BOOST_S, BURN_DPS, BURN_S, CHARM_PER_POWER_S, EXPLODE_DAMAGE, LEECH_DAMAGE_PER_PIP, FREEZE_BASE_S, FREEZE_PER_POWER_S, MARK_BONUS, MARK_S, SHIELD_S, SHOCK_CHAINS,
  SHOCK_CHAINS_MAX, SHRINK_DAMAGE_TAKEN, SPLIT_MAX, SPLIT_MIN, ZONE_DPS, SHOCK_DAMAGE_FRACTION, SHOCK_RANGE, HEAL_COOLDOWN_S, SHIELD_REARM_S, SHRINK_S,
  PUSH_SPEED, SLOW_TIME_PER_POWER_S, SLOW_TIME_SCALE, SPLIT_DAMAGE_TOTAL, RICOCHET_RANGE,
} from '../sim/effect-handlers';
import { BLINK_M, FEAR_S, FREEZE_TIME_S, INVULN_S } from '../sim/extra-effects';
import { CORPSE_DAMAGE, MAGNET_RADIUS, SLOW_FRACTION, THORNS_DAMAGE } from '../sim/enemies';
import { COMPANION_DAMAGE, DRONE_EVERY_S, DRONE_RANGE, LIFE_PER_DURATION, ORB_COUNT, ORB_DPS, ORB_RADIUS_M, PET_DPS, TURRET_EVERY_S } from '../sim/companions';
import { RAMP_MAX } from '../sim/buffs';
import { CHOKE_DPS, DOWN_S, GLUE_S, GLUE_STACKS, POISON_DPS, POISON_STACKS, SLAM_STUN_S } from '../sim/matter';
import { ACCEL_MAX, MAX_BOUNCES, ORBIT_RADIUS, PIERCE_MAX, PLAYER_HOMING_TURN_DEG_PER_S, SLIDE_BOUNCES, SLIDE_KNOCK } from '../sim/flight';
import type { HeldIdea } from '../interpret/startcap';
import { GUARD_HITS } from '../sim/guard';

/** The most characters a card's line may take (it sits on one line of a card a third of the screen wide). */
export const SAY_MAX = 34;

export interface SayCtx { before: Recipe; after: Recipe }
/** A card's line: fixed, or worked out from the gun before and after the change. */
export type Say = string | ((c: SayCtx) => string);

/** 2.46 → "2.5", 12.3 → "12", 3.0 → "3". */
export function num(x: number): string {
  if (!Number.isFinite(x)) return '0';
  if (Math.abs(x) >= 10) return String(Math.round(x));
  return String(Math.round(x * 10) / 10);
}
const pct = (x: number) => `${Math.round(x * 100)}%`;
const lerp = ([a, b]: readonly [number, number], p: number) => a + (b - a) * Math.max(0, Math.min(1, p));

const sameRule = (a: Rule, b: Rule) => a.trigger === b.trigger && a.effect.kind === b.effect.kind;

/** The rule `after` has that `before` did not (of one of `kinds` when given; the last added first). */
export function newRule(c: SayCtx, ...kinds: EffectKind[]): Rule | undefined {
  const fresh = c.after.rules.filter((r) => !c.before.rules.some((b) => sameRule(b, r)));
  const pool = fresh.length > 0 ? fresh : c.after.rules;
  const hit = [...pool].reverse().find((r) => kinds.length === 0 || kinds.includes(r.effect.kind));
  return hit;
}

/** Up to SAY_MAX: the full line, else the part before its last " · ". */
export function fit(s: string): string {
  let out = s.toUpperCase();
  while (out.length > SAY_MAX && out.includes(' · ')) out = out.slice(0, out.lastIndexOf(' · '));
  return out.length > SAY_MAX ? out.slice(0, SAY_MAX).trimEnd() : out;
}

/** When a rule's effect happens, as a short tail (empty for a hit, which the effect line says itself). */
const WHEN: Partial<Record<Trigger, string>> = {
  onFire: 'ON FIRE', onKill: 'ON KILL', onReload: 'ON RELOAD', onDash: 'DASH', onJump: 'ON JUMP', onLand: 'ON LANDING',
  onCrouch: 'CROUCH', whileCrouching: 'CROUCHED', onRoomStart: 'EACH ROOM', onDamaged: 'WHEN HIT', whenLowHealth: 'AT 1 HEALTH',
  onKillStreak: '3 KILLS UNHIT', onHeadshot: 'ON WEAK POINT', onLastShot: 'LAST ROUND', onMiss: 'ON A MISS', onSlide: 'ON SLIDE',
  whileAiming: 'AIMING', onTimer: 'EVERY FEW S', onMultiKill: 'ON MULTI-KILL', onEmpty: 'ON EMPTY', everyNthShot: 'EVERY FEW SHOTS',
};
const HIT_LIKE = new Set<Trigger>(['onHit', 'onExpire', 'onBounce']);
/** Effects that land on everything within their radius when not set off by a hit. */
const AREA_ROW = new Set<EffectKind>(['freeze', 'fear', 'blind', 'knockDown', 'charm', 'corpseExplode', 'shrink', 'mark', 'slowEnemies', 'stunDance', 'polymorph', 'launchEnemy'] as EffectKind[]);
/** Statuses a boss or mini-boss shrugs off (sim/extra-effects.ts big). */
const SPARES_BIG = new Set<EffectKind>(['fear', 'stunDance', 'polymorph', 'launchEnemy'] as EffectKind[]);
/** The dash's cooldown (game/player.ts PLAYER.dashCooldownS), said on a dash card. */
const PLAYER_DASH_COOLDOWN_S = 1;
const LASTING = new Set<Trigger>(['whenLowHealth', 'whileAiming', 'whileCrouching', 'whileMoving', 'whileStill', 'whileSliding', 'whenAirborne', 'whenFullHealth', 'always']);

/** What an effect does, from its rule (numbers from the sim's constants and the rule's power, radius, count). */
export function effectSay(kind: EffectKind, rule?: Rule): string {
  const e = rule?.effect;
  const p = e?.power ?? 0.5;
  const r = num(e?.radius ?? 3);
  const d = num(e && e.durationS > 0 ? e.durationS : 2);
  // Refreshed while its condition holds (low health, aiming): no running time to say.
  const lasting = rule !== undefined && LASTING.has(rule.trigger);
  const core = ((): string => {
    switch (kind) {
      case 'burn': return `HITS BURN ${BURN_S} S · ${num(BURN_DPS * p)} DMG/S`;
      case 'freeze': return `HITS FREEZE ENEMIES · ${num(FREEZE_BASE_S + FREEZE_PER_POWER_S * p)} S`;
      case 'freezeTime': return 'HITS STOP TIME FOR A MOMENT';
      case 'poison': return `HITS POISON · STACKS ×${POISON_STACKS}`;
      case 'shock': return `HITS ARC TO ${Math.min(SHOCK_CHAINS_MAX, Math.max(SHOCK_CHAINS, Math.round(e?.count ?? 1)))} MORE ENEMIES`;
      case 'explode': return `HITS BLAST ${num(EXPLODE_DAMAGE * p)} DMG · ${r} M`;
      case 'slowEnemies': return `HIT ENEMIES SLOW ${pct(SLOW_FRACTION * Math.min(1, Math.max(0.3, p)))} · ${d} S`;
      case 'pull': return `HITS DRAG ENEMIES IN · ${r} M`;
      case 'push': return `HITS SHOVE ENEMIES BACK · ${r} M`;
      case 'mark': return `HIT ENEMIES TAKE +${pct(MARK_BONUS * p)} · ${MARK_S} S`;
      case 'leech': return `+1 HEALTH PER ${LEECH_DAMAGE_PER_PIP} DMG DEALT`;
      case 'blind': return `HIT ENEMIES LOSE YOU · ${d} S`;
      case 'knockDown': return `HITS KNOCK ENEMIES DOWN · ${num(lerp(DOWN_S, p))} S`;
      case 'glue': return `HITS GLUE ENEMIES IN PLACE · ${GLUE_S} S`;
      case 'shrink': return `HIT ENEMIES SHRINK · TAKE +${pct(SHRINK_DAMAGE_TAKEN - 1)}`;
      case 'fear': return `HIT ENEMIES RUN AWAY · ${num(lerp(FEAR_S, p))} S`;
      case 'gasCloud': return `SHOTS LEAVE GAS · ${num(CHOKE_DPS * p)} DMG/S`;
      case 'zone': return `HITS LEAVE FIRE · ${num(ZONE_DPS * p)} DMG/S`;
      case 'charm': return `HIT ENEMIES FIGHT FOR YOU · ${num(CHARM_PER_POWER_S * p)} S`;
      case 'corpseExplode': return `HIT ENEMIES DIE IN A ${num(CORPSE_DAMAGE * (0.5 + p))} DMG BLAST`;
      case 'chainOnDeath': return 'KILLS SPREAD TO NEARBY ENEMIES';
      case 'split': return `HITS SPLIT INTO ${Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(e?.count ?? 2)))} SHOTS`;
      case 'spawn': return 'HITS RELEASE MORE SHOTS';
      case 'ricochet': { const n = Math.max(1, Math.round(e?.count ?? 1)); return `HITS HOP TO ${n} MORE ${n === 1 ? 'ENEMY' : 'ENEMIES'}`; }
      case 'blink': return `DASH JUMPS YOU ${num(lerp(BLINK_M, p))} M AHEAD`;
      case 'teleport': return 'HITS TELEPORT YOU THERE';
      case 'shield': return `SHIELD BLOCKS HITS ${SHIELD_S} S`;
      case 'heal': return 'MENDS 1 HEALTH';
      case 'summonPet': return `PET BITES ${num(lerp(PET_DPS, p))} DMG/S`;
      case 'summonTurret': return `TURRET SHOOTS ${num(lerp(COMPANION_DAMAGE, p) / TURRET_EVERY_S)} DMG/S`;
      case 'summonDrone': return `DRONE SHOOTS ${num(lerp(COMPANION_DAMAGE, p) / DRONE_EVERY_S)} DMG/S`;
      case 'summonOrbs': return 'ORBS CIRCLE AND CUT ENEMIES';
      case 'summonDecoy': return 'A DECOY DRAWS ENEMY FIRE';
      case 'magnet': return `PICKUPS FLY TO YOU FROM ${MAGNET_RADIUS} M`;
      case 'damageBoost': return `+${pct(p)} DAMAGE${lasting ? '' : ` · ${BOOST_S} S`}`;
      case 'rateBoost': return `+${pct(p)} FIRE RATE${lasting ? '' : ` · ${BOOST_S} S`}`;
      case 'rampDamage': return `KEEP FIRING · DAMAGE BUILDS TO ×${RAMP_MAX}`;
      case 'ammoRefill': return 'REFILLS SOME AMMO';
      case 'slam': return `A SHOCKWAVE HITS ${r} M AROUND`;
      case 'slowTime': return 'TIME SLOWS FOR A MOMENT';
      case 'grapple': return 'PULLS YOU TO WHERE IT HITS';
      case 'invisibility': return 'ENEMIES LOSE SIGHT OF YOU';
      case 'speedBoost': return 'YOU RUN FASTER';
      case 'jumpBoost': return 'YOU JUMP HIGHER';
      case 'thorns': return 'ENEMIES THAT HIT YOU GET HURT';
      case 'armor': return 'TAKE LESS DAMAGE';
      default: return `${kind.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()} ON HIT`;
    }
  })();
  const when = rule && !HIT_LIKE.has(rule.trigger) && rule.trigger !== 'always' ? WHEN[rule.trigger] : undefined;
  // A "HITS …" line with another trigger names it instead ("KILLS BLAST · 3 M AROUND").
  if (when && /^HITS /.test(core)) {
    if (rule!.trigger === 'onKill') return fit(core.replace(/^HITS /, 'KILLS '));
    return fit(`${when} · ${core.replace(/^HITS /, '')}`);
  }
  if (when && /^HIT ENEMIES /.test(core)) return fit(`${when} · ${core.replace(/^HIT /, '')}`);
  if (when && kind !== 'blink') return fit(`${when} · ${core}`);
  return fit(core);
}

/** A card's number rows are this short (they sit under the card's line, two or three of them). */
export const ROW_MAX = 22;

/**
 * The numbers of an effect, as a card's rows ("BLAST 20 DMG", "RADIUS 3 M", "LASTS 3 S"): the sim's own constants
 * with the rule's power, radius, count and duration. Empty for an effect with no number to say.
 */
export function effectRows(kind: EffectKind, rule?: Rule): string[] {
  const e = rule?.effect;
  const p = e?.power ?? 0.5;
  const r = `RADIUS ${num(e?.radius ?? 3)} M`;
  const d = e && e.durationS > 0 ? e.durationS : 2;
  const lasting = rule !== undefined && LASTING.has(rule.trigger);
  const rows = ((): string[] => {
    switch (kind) {
      case 'burn': return [`BURN ${num(BURN_DPS * p)} DMG/S`, `LASTS ${BURN_S} S`];
      case 'freeze': return [`FROZEN ${num(FREEZE_BASE_S + FREEZE_PER_POWER_S * p)} S`];
      case 'freezeTime': return [`TIME STOPS ${num(lerp(FREEZE_TIME_S, p))} S`];
      case 'poison': return [`POISON ${num(POISON_DPS * p)} DMG/S`, `STACKS ×${POISON_STACKS}`];
      case 'shock': return [`ARCS TO ${Math.min(SHOCK_CHAINS_MAX, Math.max(SHOCK_CHAINS, Math.round(e?.count ?? 1)))}`, `ARC ${pct(SHOCK_DAMAGE_FRACTION)} OF HIT`, `REACH ${SHOCK_RANGE} M`];
      case 'explode': return [`BLAST ${num(EXPLODE_DAMAGE * p)} DMG`, r];
      case 'slowEnemies': return [`SLOW ${pct(SLOW_FRACTION * Math.min(1, Math.max(0.3, p)))}`, `LASTS ${num(d)} S`];
      case 'pull': return [r, `PULL ${num(PUSH_SPEED * p)} M/S`];
      case 'push': return [r, `SHOVE ${num(PUSH_SPEED * p)} M/S`];
      case 'mark': return [`+${pct(MARK_BONUS * p)} DMG TAKEN`, `LASTS ${MARK_S} S`];
      case 'leech': return [`+1 HP / ${LEECH_DAMAGE_PER_PIP} DMG`];
      case 'blind': return [`BLIND ${num(d)} S`];
      case 'knockDown': return [`DOWN ${num(lerp(DOWN_S, p))} S`];
      case 'glue': return [`STUCK ${GLUE_S} S`, `STACKS ×${GLUE_STACKS}`];
      case 'shrink': return [`+${pct(SHRINK_DAMAGE_TAKEN - 1)} DMG TAKEN`, `LASTS ${SHRINK_S} S`];
      case 'fear': return [`FLEE ${num(lerp(FEAR_S, p))} S`];
      case 'gasCloud': return [`GAS ${num(CHOKE_DPS * p)} DMG/S`, r];
      case 'zone': return [`FIRE ${num(ZONE_DPS * p)} DMG/S`, r, `LASTS ${num(d)} S`];
      case 'charm': return [`ALLY ${num(CHARM_PER_POWER_S * p)} S`];
      case 'corpseExplode': return [`BLAST ${num(CORPSE_DAMAGE * (0.5 + p))} DMG`];
      case 'split': return [`${Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(e?.count ?? 2)))} SHOTS`, `${pct(SPLIT_DAMAGE_TOTAL)} DMG SHARED`];
      case 'ricochet': return [`HOPS ${Math.max(1, Math.round(e?.count ?? 1))}`, `REACH ${RICOCHET_RANGE} M`];
      case 'blink': return [`BLINK ${num(lerp(BLINK_M, p))} M`];
      case 'shield': return [`SHIELD ${SHIELD_S} S`, `REARM ${SHIELD_REARM_S} S`];
      case 'heal': return ['+1 HEALTH', `COOLDOWN ${HEAL_COOLDOWN_S} S`];
      case 'summonPet': return [`BITES ${num(lerp(PET_DPS, p))} DMG/S`, `STAYS ${num(d * LIFE_PER_DURATION)} S`];
      case 'summonTurret': return [`${num(lerp(COMPANION_DAMAGE, p))} DMG A SHOT`, `${num(1 / TURRET_EVERY_S)} SHOTS/S`, `STAYS ${num(d * LIFE_PER_DURATION)} S`];
      case 'summonDrone': return [`${num(lerp(COMPANION_DAMAGE, p))} DMG A SHOT`, `REACH ${DRONE_RANGE} M`, `STAYS ${num(d * LIFE_PER_DURATION)} S`];
      case 'summonOrbs': return [`${ORB_COUNT} ORBS · ${num(lerp(ORB_DPS, p))} DMG/S`, `RADIUS ${ORB_RADIUS_M} M`, `STAYS ${num(d * LIFE_PER_DURATION)} S`];
      case 'summonDecoy': return [`STAYS ${num(d * LIFE_PER_DURATION)} S`];
      case 'magnet': return [`REACH ${MAGNET_RADIUS} M`];
      case 'damageBoost': return lasting ? [`+${pct(p)} DAMAGE`] : [`+${pct(p)} DAMAGE`, `LASTS ${BOOST_S} S`];
      case 'rateBoost': return lasting ? [`+${pct(p)} FIRE RATE`] : [`+${pct(p)} FIRE RATE`, `LASTS ${BOOST_S} S`];
      case 'rampDamage': return [`UP TO ×${RAMP_MAX} DMG`];
      case 'ammoRefill': return [`+${pct(Math.min(1, p))} OF A MAG`];
      case 'slam': return [r, `STUN ${SLAM_STUN_S} S`];
      case 'slowTime': return [`SLOW TIME ${num(SLOW_TIME_PER_POWER_S * p)} S`, `WORLD ${pct(SLOW_TIME_SCALE)} SPEED`];
      case 'thorns': return [`THORNS ${num(lerp(THORNS_DAMAGE, p))} DMG`];
      case 'invulnerable': return [`SAFE ${num(lerp(INVULN_S, p))} S`];
      default: return [];
    }
  })();
  // A one-number card gets a second where one exists: the reach of an effect that lands around a point (not on the
  // enemy hit), what a status that throws enemies about spares, a dash's cooldown.
  if (rows.length === 1 && e) {
    const onTarget = rule !== undefined && (HIT_LIKE.has(rule.trigger) || rule.trigger === 'onHeadshot');
    // A kill blast's reach is its radius whatever set it (the enemy blows up around itself).
    if ((!onTarget || kind === 'corpseExplode') && e.radius >= 1 && AREA_ROW.has(kind)) rows.push(`RADIUS ${num(e.radius)} M`);
    else if (SPARES_BIG.has(kind)) rows.push('NOT BOSSES');
    else if (rule?.trigger === 'onDash') rows.push(`EVERY DASH · ${num(PLAYER_DASH_COOLDOWN_S)} S`);
  }
  const n = rule?.n;
  if (rule?.trigger === 'onTimer' && rule.everyS > 0) rows.push(`EVERY ${num(rule.everyS)} S`);
  else if (n && n > 1 && (rule!.trigger === 'onKill' || rule!.trigger === 'everyNthShot' || rule!.trigger === 'onKillStreak')) rows.push(`EVERY ${n}${rule!.trigger === 'everyNthShot' ? ' SHOTS' : ' KILLS'}`);
  return rows.map((x) => x.slice(0, ROW_MAX));
}

/** The numbers of a flight, as card rows. */
export function flightRows(f: Flight, after?: Recipe): string[] {
  switch (f) {
    case 'homing': return [`TURN ${PLAYER_HOMING_TURN_DEG_PER_S}°/S`];
    case 'bouncing': return [`BOUNCES ×${after?.projectile.bounces ?? MAX_BOUNCES}`];
    case 'piercing': return [`THROUGH ${PIERCE_MAX} ENEMIES`];
    case 'boomerang': return ['HITS ×2 A THROW'];
    case 'orbiting': return [`RADIUS ${ORBIT_RADIUS} M`];
    case 'accelerating': return [`SPEED UP TO ×${ACCEL_MAX}`];
    case 'airdrop': return ['DROPS ON TARGET'];
    case 'phasing': return ['THROUGH ALL COVER'];
    case 'sliding': return [`REBOUNDS ×${SLIDE_BOUNCES}`, `KNOCK DOWN ${num(lerp(DOWN_S, SLIDE_KNOCK))} S`];
    default: return [];
  }
}

/**
 * A card's own numbers, from the gun before and after it (each rule and flight it added, said by effectRows and
 * flightRows), at most three rows. Never a number that only moved with the run's budget.
 */
export function ownRows(c: SayCtx, max = 3): string[] {
  const fresh = c.after.rules.filter((r) => !c.before.rules.some((b) => sameRule(b, r)));
  const out: string[] = [];
  for (const r of fresh) out.push(...effectRows(r.effect.kind, r));
  for (const f of c.after.projectile.flight) if (f !== 'straight' && !c.before.projectile.flight.includes(f)) out.push(...flightRows(f, c.after));
  return [...new Set(out)].slice(0, max);
}

/** How a flight changes the shots. */
export function flightSay(f: Flight, after?: Recipe): string {
  switch (f) {
    case 'homing': return `SHOTS CURVE ${PLAYER_HOMING_TURN_DEG_PER_S}°/S TO ENEMIES AHEAD`;
    case 'bouncing': return `SHOTS BOUNCE OFF WALLS ×${after?.projectile.bounces ?? MAX_BOUNCES}`;
    case 'piercing': return `SHOTS PASS THROUGH ${PIERCE_MAX} ENEMIES`;
    case 'boomerang': return 'SHOTS COME BACK · HIT TWICE';
    case 'orbiting': return `SHOTS CIRCLE YOU ${ORBIT_RADIUS} M OUT`;
    case 'airdrop': return 'SHOTS FALL ON ENEMIES FROM ABOVE';
    case 'phasing': return 'SHOTS PASS THROUGH ALL COVER';
    case 'accelerating': return `SHOTS SPEED UP · ×${ACCEL_MAX} BY THE END`;
    case 'sticky': return 'SHOTS STICK WHERE THEY LAND';
    case 'sliding': return 'SHOTS SLIDE ALONG THE FLOOR';
    default: return 'SHOTS FLY STRAIGHT';
  }
}

/** An effect card's line: what its new rule does. */
export const effectLine = (...kinds: EffectKind[]): Say => (c) => {
  const r = newRule(c, ...kinds);
  return effectSay(r?.effect.kind ?? kinds[0]!, r);
};
/** A flight card's line. */
export const flightLine = (f: Flight): Say => (c) => flightSay(f, c.after);

/** The line a card shows: its own, worked out on the gun. */
export function sayOf(say: Say, c: SayCtx): string {
  return fit(typeof say === 'string' ? say : say(c));
}

const EXTRA_LINE: Readonly<Record<string, string>> = {
  guard: `RIGHT MOUSE · SHIELD STOPS ${GUARD_HITS} HITS`, hands: 'A SECOND GUN IN THE OTHER HAND', ring: 'SHOTS FIRE ALL AROUND YOU',
  rear: 'EVERY SHOT ALSO FIRES BEHIND', aimAssist: 'SHOTS BEND ONTO WEAK POINTS',
};

/** A held-back idea's card line: the shots it fires, the extra it adds, or what its first effect does. */
export function heldSay(h: HeldIdea, c: SayCtx): string {
  if (h.count !== undefined) return fit(`FIRES ${c.after.emitter.count} SHOTS EVERY PULL`);
  if (h.extra !== undefined) return fit(EXTRA_LINE[h.extra] ?? `${h.say} ADDED`);
  const u = h.units[0];
  if (u?.startsWith('flight:')) return flightSay(u.slice(7) as Flight, c.after);
  if (u) return effectSay(u as EffectKind, newRule(c, u as EffectKind));
  return fit(`${h.say} ADDED`);
}
