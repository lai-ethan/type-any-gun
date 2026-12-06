// The gun as a terse stat line for the HUD and the death card: "BURST ×3 · HOMING · BOUNCE 2 · BURN · ON KILL HEAL · MAG 3".
// Fragments only, in caps, joined by " · ": how it fires, how the shot flies, what it does (with when, unless
// on hit), then what it costs (charge, small magazine, slow reload, self damage). Deterministic; never longer
// than STAT_LINE_MAX characters ("+N" says how many fragments did not fit). recipe.description (describe.ts)
// stays the long form the interpreter and its tests read.

import type { EffectKind, Recipe, Rule, Trigger } from './schema';

export const STAT_LINE_MAX = 72;

/** Numbers at most one decimal place, without a trailing ".0". */
const n = (x: number): string => String(Math.round(x * 10) / 10);

/** camelCase → "CAMEL CASE". */
const caps = (s: string): string => s.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();

/** Effect names where the kind's own words do not read. */
const EFFECT: Partial<Record<EffectKind, string>> = {
  spawn: 'SPAWNS', explode: 'EXPLODE', slowTime: 'SLOW TIME', damageBoost: 'DAMAGE UP', rateBoost: 'FIRE RATE UP',
  recoilJump: 'RECOIL JUMP', leech: 'LIFESTEAL', gravityFlip: 'FLOAT', speedBoost: 'SPEED UP', jumpBoost: 'JUMP UP',
  lowGravitySelf: 'LOW GRAVITY', dashReset: 'DASH RESET', dashBoost: 'DASH UP', ammoRefill: 'REFILL AMMO', reloadBoost: 'RELOAD UP',
  maxPipUp: '+1 MAX HEALTH', invisibility: 'INVISIBLE', growSelf: 'GROW', shrinkSelf: 'SHRINK YOU', scoreMult: 'SCORE ×2',
  rampDamage: 'DAMAGE RAMP', dropPickup: 'DROPS PICKUP', luck: 'MORE DROPS', slowEnemies: 'SLOW', stunDance: 'DANCE',
  polymorph: 'CRITTER', corpseExplode: 'CORPSE BLAST', chainOnDeath: 'SPREAD STATUS', gravityWorld: 'LOW GRAVITY', freezeTime: 'STOP TIME',
  launchEnemy: 'LAUNCH', summonDrone: 'DRONE', summonPet: 'PET', summonTurret: 'TURRET', summonOrbs: 'ORBS', summonDecoy: 'DECOY',
  knockDown: 'KNOCKDOWN', repelAura: 'REPEL', gasCloud: 'GAS', shatter: 'SHATTER', puddle: 'PUDDLE', zone: 'ZONE', critter: 'CRITTER BITE',
};

/** "WHEN" words for a rule; '' for on hit (the default a shot does). */
function when(rule: Rule): string {
  const t: Trigger = rule.trigger;
  if (t === 'onHit' || t === 'onExpire' || t === 'always') return '';
  if (t === 'onTimer') return `EVERY ${n(rule.everyS)}S`;
  if (t === 'everyNthShot') return `EVERY ${rule.n ?? 3} SHOTS`;
  if (t === 'onKillStreak') return `${rule.n ?? 3}-KILL STREAK`;
  if (t === 'onKill' && rule.n !== undefined && rule.n > 1) return `EVERY ${rule.n} KILLS`;
  if (t === 'onFire') return 'EACH SHOT';
  if (t === 'whenLowHealth') return 'LOW HEALTH';
  if (t === 'whenFullHealth') return 'FULL HEALTH';
  if (t === 'whenAirborne') return 'IN AIR';
  if (t === 'onDamaged') return 'WHEN HIT';
  return caps(t).replace(/^WHEN /, '');
}

function effectName(rule: Rule, r: Recipe): string {
  const e = rule.effect;
  if ((e.kind === 'summonPet' || e.kind === 'summonDrone' || e.kind === 'summonTurret') && r.look.companion && r.look.companion !== 'pet') return r.look.companion.toUpperCase();
  const base = EFFECT[e.kind] ?? caps(e.kind);
  if ((e.kind === 'split' || e.kind === 'shatter' || e.kind === 'ricochet' || e.kind.startsWith('summon')) && e.count > 1) return `${base} ×${e.count}`;
  if (e.kind === 'shock' && e.count > 3) return `CHAIN ×${Math.min(8, Math.round(e.count))}`;
  return base;
}

function fire(r: Recipe): string {
  const { kind, count } = r.emitter;
  if (r.emitter.trap) return count > 1 ? `TRAPS ×${count}` : 'TRAP';
  if (r.projectile.shape === 'wave' && kind !== 'melee' && kind !== 'beam') return count > 1 ? `WAVES ×${count}` : 'SOUND WAVE';
  if (r.projectile.flight.includes('orbiting') && kind !== 'melee' && kind !== 'beam' && kind !== 'stream') return count > 1 ? `ORBIT ×${count}` : 'ORBIT';
  switch (kind) {
    case 'single': return count > 1 ? `${count} SHOTS` : 'SINGLE';
    case 'burst': return `BURST ×${count}`;
    case 'spread': return `SPREAD ×${count}`;
    case 'beam': return 'BEAM';
    case 'charge': return `CHARGE${r.emitter.chargeS > 0 ? ` ${n(r.emitter.chargeS)}S` : ''}${count > 1 ? ` ×${count}` : ''}`;
    case 'thrown': return count > 1 ? `THROWN ×${count}` : 'THROWN';
    case 'melee': return (r.emitter.reach ?? 0) >= 4.5 ? 'LONG MELEE' : 'MELEE';
    case 'stream': return 'STREAM';
  }
}

/** The fragments, most important first: fire, flight, handling, effects, then prices (always kept). */
export function statParts(r: Recipe): { body: string[]; prices: string[] } {
  const e = r.emitter;
  const body: string[] = [fire(r)];
  for (const f of r.projectile.flight) {
    if (f === 'straight' || f === 'orbiting') continue;
    if (f === 'bouncing') body.push(r.projectile.bounces !== undefined && r.projectile.bounces > 1 ? `BOUNCE ${r.projectile.bounces}` : 'BOUNCE');
    else if (f === 'piercing') { if (e.kind !== 'melee') body.push('PIERCE'); }
    else if (f === 'phasing') body.push('THROUGH WALLS');
    else if (f === 'airdrop') body.push('FROM SKY');
    else body.push(f.toUpperCase());
  }
  if ((e.hands ?? 1) > 1) body.push('AKIMBO');
  if ((e.zoom ?? 1) > 1) body.push(`SCOPE ${n(e.zoom!)}×`);
  if ((e.aimAssist ?? 0) > 0) body.push('AIM ASSIST');
  if ((e.critBonus ?? 0) > 0) body.push('WEAK-POINT +');
  if ((e.rear ?? 0) > 0) body.push('FIRES BACK TOO');
  if ((e.guard ?? 0) > 0) body.push((e.guard ?? 0) >= 2 ? 'SHIELD REFLECTS' : 'SHIELD (AIM)');
  if ((e.bayonet ?? 0) > 0) body.push('BAYONET');
  if ((e.desperation ?? 0) > 0) body.push('STRONGER HURT');
  const seen = new Set<string>();
  for (const rule of r.rules) {
    const w = when(rule);
    const part = w ? `${w} ${effectName(rule, r)}` : effectName(rule, r);
    if (!seen.has(part)) { seen.add(part); body.push(part); }
  }
  const prices: string[] = [];
  if (e.kind !== 'melee' && e.kind !== 'beam' && e.kind !== 'stream') {
    if (e.magazine <= 3) prices.push(`MAG ${e.magazine}`);
    if (e.reloadS >= 2) prices.push(`RELOAD ${n(e.reloadS)}S`);
  }
  if (e.selfDamage > 0) prices.push('HURTS YOU');
  return { body, prices };
}

/** The whole line, at most `max` characters; fragments that do not fit are counted ("+2"), prices always kept. */
export function statLine(r: Recipe, max = STAT_LINE_MAX): string {
  const { body, prices } = statParts(r);
  const guess = r.guess ? [`GUESS ${r.guess.toUpperCase()}`] : [];
  const all = [body[0]!, ...guess, ...body.slice(1)];
  const join = (xs: readonly string[]) => xs.join(' · ');
  let k = all.length;
  const line = (m: number) => join([...all.slice(0, m), ...(m < all.length ? [`+${all.length - m}`] : []), ...prices]);
  while (k > 1 && line(k).length > max) k--;
  const out = line(k);
  return out.length <= max ? out : `${out.slice(0, max - 1)}…`;
}
