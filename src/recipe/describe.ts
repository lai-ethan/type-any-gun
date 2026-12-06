// One plain line saying what a gun does, shown to the player. Deterministic,
// never longer than MAX characters, and always states the gun's prices.

import type { Effect, EmitterKind, Recipe, Rule, Trigger } from './schema';

const MAX = 140;
const ELLIPSIS = '…';

/** onTimer is worded from the rule's everyS in ruleClause. */
const WHEN: Record<Exclude<Trigger, 'onTimer'>, string> = {
  onFire: 'each shot', onHit: 'on hit', onBounce: 'on bounce', onKill: 'on kill',
  onExpire: 'when it lands or fades', whileHeld: 'while held', onReload: 'on reload',
  onEmpty: 'when empty', whenLowHealth: 'at low health', whenAirborne: 'in the air', onDamaged: 'when you are hit',
};

/** Singular and plural names for a spawned child gun, by its emitter. */
const CHILD_GUN: Record<EmitterKind, [string, string]> = {
  single: ['pistol', 'pistols'], burst: ['burst gun', 'burst guns'], spread: ['shotgun', 'shotguns'],
  beam: ['beam gun', 'beam guns'], charge: ['cannon', 'cannons'], thrown: ['grenade', 'grenades'],
};

/** Numbers at most one decimal place, without a trailing ".0". */
function n(x: number): string {
  return String(Math.round(x * 10) / 10);
}

/** "shot" for a count of 1, "shots" otherwise. */
function shotWord(count: number): string {
  return count === 1 ? 'shot' : 'shots';
}

/** What a spawn releases, said plainly when the child is one big shot, an orbiting shot or one emoji. */
function spawning(e: Effect, parent: Recipe): string {
  const c = e.child!;
  const k = e.count;
  if (c.emitter.count === 1 && c.projectile.size > parent.projectile.size) return k === 1 ? 'fires one big shot' : `fires ${k} big shots`;
  if (c.projectile.flight.includes('orbiting')) return k === 1 ? 'releases a shot that circles you' : `releases ${k} shots that circle you`;
  if (c.emitter.count === 1 && c.projectile.shape === 'glyph' && c.projectile.glyph) {
    return k === 1 ? `releases a ${c.projectile.glyph}` : `releases ${k} ${c.projectile.glyph}`;
  }
  const [one, many] = CHILD_GUN[c.emitter.kind];
  return k === 1 ? `spawns a mini ${one}` : `spawns ${k} mini ${many}`;
}

function doing(e: Effect, parent: Recipe): string {
  switch (e.kind) {
    case 'spawn': {
      if (!e.child) return e.count === 1 ? 'spawns a shot' : `spawns ${e.count} shots`;
      return spawning(e, parent);
    }
    case 'explode': return 'explodes';
    case 'freeze': return 'freezes the target';
    case 'burn': return 'burns the target';
    case 'shock': return 'shocks nearby enemies';
    case 'pull': return 'pulls enemies in';
    case 'push': return 'pushes enemies away';
    case 'swap': return 'swaps places with the target';
    case 'shrink': return 'shrinks the target';
    case 'grow': return 'the shot grows';
    case 'slowTime': return 'slows time';
    case 'split': return `splits into ${e.count} ${shotWord(e.count)}`;
    case 'teleport': return 'teleports you there';
    case 'heal': return 'heals you';
    case 'shield': return 'shields you';
    case 'zone': return 'leaves a damaging zone';
    case 'charm': return 'turns the target on its allies';
    case 'damageBoost': return 'boosts your damage';
    case 'rateBoost': return 'boosts fire rate';
    case 'recoilJump': return 'launches you backward';
    case 'ricochet': return 'ricochets to another enemy';
    case 'leech': return 'heals you as you deal damage';
    case 'mark': return 'marks the target';
    case 'gravityFlip': return 'makes enemies float';
    case 'confetti': return 'throws confetti';
  }
}

function ruleClause(rule: Rule, parent: Recipe): string {
  const when = rule.trigger === 'onTimer' ? `every ${n(rule.everyS)} s` : WHEN[rule.trigger];
  return `${when}, ${doing(rule.effect, parent)}`;
}

function fireClause(r: Recipe): string {
  const flights = r.projectile.flight.filter((f) => f !== 'straight');
  const kinds = flights.length > 0 ? `${flights.join(', ')} ` : '';
  const shots = `${kinds}shots`;
  const { kind, count } = r.emitter;
  const counted = `${count} ${kinds}${shotWord(count)}`;
  switch (kind) {
    case 'single': return count > 1 ? `Fires ${counted} at a time` : `Fires single ${shots}`;
    case 'burst': return `Fires bursts of ${counted}`;
    case 'spread': return `Fires a spread of ${counted}`;
    case 'beam': return flights.length > 0 ? `Fires a ${flights.join(', ')} beam` : 'Fires a beam';
    case 'charge': return count > 1 ? `Fires ${count} charged ${shots}` : `Fires charged ${shots}`;
    case 'thrown': return count > 1 ? `Throws ${counted}` : `Throws ${shots}`;
  }
}

function prices(r: Recipe): string[] {
  const out: string[] = [];
  if (r.emitter.chargeS >= 1) out.push(`${n(r.emitter.chargeS)} s charge`);
  if (r.emitter.magazine <= 3) out.push(`${r.emitter.magazine}-shot magazine`);
  if (r.emitter.selfDamage > 0) out.push('hurts you');
  return out;
}

/**
 * "Fires a spread of 8 shots; on hit, spawns 3 mini shotguns. Price: 6 s charge, hurts you."
 * Rule clauses that do not fit are dropped from the end and replaced by an ellipsis;
 * the prices are never dropped.
 */
export function describe(r: Recipe): string {
  const p = prices(r);
  const tail = p.length > 0 ? ` Price: ${p.join(', ')}.` : '';
  // The same effect on hit and on expiry is one clause: it happens on whatever the shot touches.
  const said = r.rules.map((rule) => ruleClause(rule, r));
  const clauses = [...new Set(r.rules.flatMap((rule, i) => {
    const what = doing(rule.effect, r);
    const twin = (t: Trigger) => r.rules.some((x) => x.trigger === t && doing(x.effect, r) === what);
    if (rule.trigger === 'onHit' && twin('onExpire')) return [`on any impact, ${what}`];
    if (rule.trigger === 'onExpire' && twin('onHit')) return [];
    return [said[i]!];
  }))];

  let body = fireClause(r);
  let cut = false;
  for (const clause of clauses) {
    const next = `${body}; ${clause}`;
    // Room for the ending: "." when everything fits, "…" when cut short.
    if (next.length + 1 + tail.length > MAX) { cut = true; break; }
    body = next;
  }
  const line = `${body}${cut ? ELLIPSIS : '.'}${tail}`;
  return line.length <= MAX ? line : line.slice(0, MAX - 1) + ELLIPSIS;
}
