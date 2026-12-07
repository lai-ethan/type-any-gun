// One plain line saying what a gun does, shown to the player. Deterministic,
// never longer than MAX characters, and always states the gun's prices as plain
// consequences ("Takes 1.5 s to charge, only 3 shots before reloading.").

import type { Effect, EffectKind, EmitterKind, Flight, Recipe, Rule, Trigger } from './schema';
import { CHARGE_AUTO_S } from './schema';

const MAX = 140;
const ELLIPSIS = '…';
/** A boomerang's handling clause: the "boomerang shots" of a crowded gun's short fire clause already say it. */
const BACK_AGAIN = 'throws again once it is back';

/** onTimer is worded from the rule's everyS in ruleClause. */
const WHEN: Record<Exclude<Trigger, 'onTimer'>, string> = {
  onFire: 'each shot', onHit: 'on hit', onBounce: 'on bounce', onKill: 'on kill',
  onExpire: 'where it lands', whileHeld: 'while held', onReload: 'on reload',
  onEmpty: 'when empty', whenLowHealth: 'at low health', whenAirborne: 'in the air', onDamaged: 'when you are hit',
  onDash: 'when you dash', onJump: 'when you jump', onDoubleJump: 'when you double jump', onLand: 'when you land', onSlide: 'when you slide',
  whileMoving: 'while you move', whileStill: 'while you stand still', whileSliding: 'while you slide',
  onHeadshot: 'on a headshot', onMultiKill: 'on a multi-kill', onRoomStart: 'at the start of each room',
  onPickup: 'when you pick something up', onEnemyDeathNear: 'when an enemy dies near you', whenFullHealth: 'at full health',
  onShieldBreak: 'when your shield breaks', everyNthShot: 'every 3rd shot', onLastShot: 'on the last shot',
  onFirstShot: 'on the first shot after a reload', onMiss: 'on a miss', always: 'always',
  onCrouch: 'when you crouch', whileCrouching: 'while you crouch', whileAiming: 'while you aim', onKillStreak: 'on a kill streak',
};

/** Pickup names by dropPickup count (sim/world.ts PICKUP_KINDS order). */
export const PICKUP_NAMES: readonly string[] = ['heart', 'shield', 'speed', 'double damage', 'rapid fire', 'infinite ammo',
  'magnet', 'star', 'time slow', 'double score', 'nuke', 'overcharge'];

/** "a heart" for dropPickup with count k (1-12). */
function pickupName(count: number): string {
  const name = PICKUP_NAMES[Math.min(PICKUP_NAMES.length, Math.max(1, count)) - 1]!;
  return name === 'heart' ? 'drops a heart' : `drops a ${name} pickup`;
}

/** Singular and plural names for a spawned child gun, by its emitter. */
const CHILD_GUN: Record<EmitterKind, [string, string]> = {
  single: ['pistol', 'pistols'], burst: ['burst gun', 'burst guns'], spread: ['shotgun', 'shotguns'],
  beam: ['beam gun', 'beam guns'], charge: ['cannon', 'cannons'], thrown: ['grenade', 'grenades'], melee: ['blade', 'blades'],
  stream: ['squirter', 'squirters'],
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
  if (c.projectile.flight.includes('airdrop')) return k === 1 ? 'calls down a strike from the sky' : `calls down ${k} strikes from the sky`;
  // The gun's own shot again ("shoots while I dash"): a plain copy, same size, no rules of its own.
  if (c.emitter.count === 1 && Math.abs(c.projectile.size - parent.projectile.size) < 1e-6 && c.rules.length === 0) {
    return `fires ${k === 1 ? 'a' : k} ${shotWord(k)}`;
  }
  // A thing the gun drops ("mines when I dash"): named by its one word.
  if (c.emitter.count === 1 && c.rules.length > 0 && /^[A-Z][a-z]+$/.test(c.look.name) && c.look.name !== parent.look.name) {
    const w = c.look.name.toLowerCase();
    return k === 1 ? `drops a ${w}` : `drops ${k} ${w}s`;
  }
  if (c.emitter.count === 1 && c.projectile.size > parent.projectile.size) return k === 1 ? 'fires one big shot' : `fires ${k} big shots`;
  if (c.projectile.flight.includes('orbiting')) return k === 1 ? 'adds a shot that circles you' : `adds ${k} shots that circle you`;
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
    case 'freeze': return 'freezes';
    case 'burn': return 'burns';
    case 'shock': return e.count > 3 ? `chains lightning through ${Math.min(8, Math.round(e.count))} enemies` : 'shocks nearby enemies';
    case 'pull': return 'pulls enemies in';
    case 'push': return 'pushes enemies away';
    case 'swap': return 'swaps places with it';
    case 'shrink': return 'shrinks';
    case 'grow': return 'the shot grows';
    case 'slowTime': return 'slows time';
    case 'split': return `splits into ${e.count} ${shotWord(e.count)}`;
    case 'teleport': return 'teleports you there';
    case 'heal': return 'heals you';
    case 'shield': return 'shields you';
    case 'zone': return 'leaves a damaging zone';
    case 'charm': return 'charms';
    case 'damageBoost': return 'boosts your damage';
    case 'rateBoost': return 'boosts fire rate';
    case 'recoilJump': return 'launches you backward';
    case 'ricochet': return e.count > 1 ? `ricochets to ${e.count} more enemies` : 'ricochets';
    case 'leech': return 'steals health';
    case 'mark': return 'marks';
    case 'gravityFlip': return 'makes enemies float';
    case 'confetti': return 'throws confetti';
    case 'speedBoost': return 'makes you faster';
    case 'jumpBoost': return 'gives you higher jumps and air jumps';
    case 'lowGravitySelf': return 'gives you low gravity';
    case 'glide': return 'lets you glide';
    case 'jetpack': return 'gives you a jetpack';
    case 'dashReset': return 'resets your dash';
    case 'dashBoost': return 'boosts your dash';
    case 'ammoRefill': return 'refills ammo';
    case 'reloadBoost': return 'speeds up reloads';
    case 'maxPipUp': return 'adds a max health pip';
    case 'extraLife': return 'gives you an extra life';
    case 'invisibility': return 'makes you invisible';
    case 'growSelf': return 'makes you big';
    case 'shrinkSelf': return 'makes you tiny';
    case 'invulnerable': return 'makes you invulnerable';
    case 'magnet': return 'pulls pickups to you';
    case 'scoreMult': return 'doubles score';
    case 'thorns': return 'hurts enemies that touch you';
    case 'armor': return 'gives you armor';
    case 'rampDamage': return 'stacks more damage';
    case 'rocketJump': return 'rocket-jumps you';
    case 'grapple': return 'grapples you there';
    case 'blink': return 'blinks you forward';
    case 'dropPickup': return pickupName(e.count);
    case 'luck': return 'makes enemies drop more pickups';
    case 'slowEnemies': return 'slows enemies';
    case 'stunDance': return 'makes enemies dance';
    case 'polymorph': return 'turns enemies into critters';
    case 'fear': return 'scares enemies away';
    case 'corpseExplode': return 'makes enemies explode when they die';
    case 'chainOnDeath': return 'spreads statuses when enemies die';
    case 'gravityWorld': return 'lowers gravity for everyone';
    case 'freezeTime': return 'stops time';
    case 'reveal': return 'reveals enemies through walls';
    case 'enlarge': return 'makes enemies huge';
    case 'launchEnemy': return 'launches enemies into the air';
    case 'yank': return 'yanks enemies to you';
    case 'bounty': return 'puts a bounty on an enemy';
    case 'summonDrone': return e.count === 1 ? 'summons a drone' : `summons ${e.count} drones`;
    case 'summonPet': return e.count === 1 ? 'summons a pet' : `summons ${e.count} pets`;
    case 'summonTurret': return e.count === 1 ? 'places a turret' : `places ${e.count} turrets`;
    case 'summonOrbs': return 'summons shield orbs';
    case 'summonDecoy': return 'leaves a decoy';
    case 'knockDown': return 'knocks enemies over';
    case 'glue': return 'glues them down';
    case 'repelAura': return 'drives enemies out of the area';
    case 'shatter': return `shatters into ${e.count} shards`;
    case 'puddle': return e.fuel ? 'leaves a slippery, flammable puddle' : 'leaves a slippery puddle';
    case 'gasCloud': {
      const what = e.count >= 3 ? 'a sleepy cloud' : e.count === 2 ? 'a cloud enemies flee' : 'a choking cloud';
      return `leaves ${e.fuel ? `${what.replace(/^a /, 'a flammable ')}` : what}`;
    }
    case 'poison': return 'poisons';
    case 'blind': return 'blinds enemies';
    case 'critter': return 'becomes a biting critter';
    case 'eat': return 'eats: heals you';
    case 'slam': return 'slams the ground';
  }
}

/** The words for when a rule fires; onTimer from its everyS. */
function whenOf(rule: Rule): string {
  if (rule.trigger === 'onTimer') return `every ${n(rule.everyS)} s`;
  if (rule.trigger === 'everyNthShot') return `every ${ordinal(rule.n ?? 3)} shot`;
  if (rule.trigger === 'onKillStreak') return `on a kill streak (${rule.n ?? 3} kills without being hit)`;
  if (rule.trigger === 'onKill' && rule.n !== undefined && rule.n > 1) return `every ${ordinal(rule.n)} kill`;
  if (rule.n !== undefined && rule.n > 1) return `${WHEN[rule.trigger]} (every ${ordinal(rule.n)} time)`;
  return WHEN[rule.trigger];
}

function ordinal(k: number): string {
  const s = k % 100 >= 11 && k % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] ?? 'th';
  return `${k}${s}`;
}

/** Flight words in the fire clause ("homing, bouncing shots"); straight says nothing. */
const FLIGHT_WORD: Record<Flight, string> = {
  straight: '', homing: 'homing', bouncing: 'bouncing', orbiting: 'orbiting', boomerang: 'boomerang', piercing: 'piercing',
  sticky: 'sticky', phasing: 'wall-phasing', accelerating: 'accelerating', airdrop: 'sky-dropped', sliding: 'floor-sliding',
};

function fireClause(r: Recipe): string {
  const flights = r.projectile.flight.map((f) => FLIGHT_WORD[f]).filter((w) => w !== '');
  const kinds = flights.length > 0 ? `${flights.join(', ')} ` : '';
  const shots = `${kinds}shots`;
  const { kind, count } = r.emitter;
  const counted = `${count} ${kinds}${shotWord(count)}`;
  const shape = r.projectile.shape === 'wave';
  if (shape && kind !== 'melee' && kind !== 'beam') return count > 1 ? `Sends out ${count} sound waves at a time` : 'Sends out sound waves';
  // A laid trap (Emitter.trap, sim/traps.ts): set down, or thrown, to spring when an enemy comes near.
  if (r.emitter.trap) return kind === 'thrown' ? `Throws ${count > 1 ? `${count} traps` : 'traps'} that sit until an enemy comes near, then spring`
    : `Lays ${count > 1 ? `${count} traps` : 'a trap'} at your feet that ${count > 1 ? 'sit' : 'sits'} until an enemy comes near, then ${count > 1 ? 'spring' : 'springs'}`;
  // Orbiting shots stay round the player in a ring of `count` (sim flight.ts joinRing).
  if (r.projectile.flight.includes('orbiting') && kind !== 'melee' && kind !== 'beam' && kind !== 'stream') {
    const rest = flights.filter((f) => f !== 'orbiting');
    const what = rest.length > 0 ? `${rest.join(', ')} shots` : 'shots';
    return count > 1 ? `Keeps a ring of ${count} ${what} circling you` : `Keeps ${rest.length > 0 ? `a ${rest.join(', ')} shot` : 'a shot'} circling you`;
  }
  switch (kind) {
    case 'single': return count > 1 ? `Fires ${counted} at a time` : `Fires single ${shots}`;
    case 'burst': return `Fires bursts of ${counted}`;
    case 'spread': return `Fires a spread of ${counted}`;
    case 'beam': return flights.length > 0 ? `Fires a ${flights.join(', ')} beam` : 'Fires a beam';
    // The price says it charges ("Takes 1.5 s to charge").
    case 'charge': return count > 1 ? `Fires ${counted} at a time` : flights.length > 0 ? `Fires ${shots}` : 'Fires single shots';
    case 'thrown': return count > 1 ? `Throws ${counted}` : `Throws ${shots}`;
    // A swing always cuts through (piercing goes unsaid); other flights are said.
    case 'melee': {
      const rest = flights.filter((f) => !/pierc/.test(f));
      const reach = r.emitter.reach ?? 0;
      const lunge = reach >= 5.5 ? 'Swings a long lash' : reach >= 4.5 ? 'Swings a long thrust' : (r.emitter.lunge ?? 0) > 0 ? 'Lunges in and swings' : 'Swings up close';
      return rest.length > 0 ? `${lunge} (${rest.join(', ')}), knocking shots away` : `${lunge}, hitting everything in reach and knocking shots away`;
    }
    case 'stream': return flights.length > 0 ? `Squirts a ${flights.join(', ')} stream` : 'Squirts an arcing stream';
  }
}

/** A reload at least this long is said to be slow. */
const SLOW_RELOAD_S = 2;

/**
 * What the gun costs the player, as plain consequences: the charge time of a charge
 * gun, a small magazine, a slow reload, self damage.
 */
function prices(r: Recipe): string[] {
  const e = r.emitter;
  const out: string[] = [];
  if (e.kind === 'charge' && e.chargeS > 0) {
    // A short charge fires by itself once full (sim.ts): the player only has to hold.
    out.push(e.chargeS <= CHARGE_AUTO_S + 1e-9 ? `hold ${n(e.chargeS)} s to charge` : `takes ${n(e.chargeS)} s to charge`);
  }
  const slow = e.reloadS >= SLOW_RELOAD_S;
  const s = n(e.reloadS);
  if (e.magazine === 1) out.push(slow ? `reloads after every shot (${s} s)` : 'reloads after every shot');
  else if (e.magazine <= 3) out.push(slow ? `only ${e.magazine} shots, then a slow ${s} s reload` : `only ${e.magazine} shots before reloading`);
  else if (slow) out.push(`reloads slowly (${s} s)`);
  if (e.selfDamage > 0) out.push('hurts you to fire');
  return out;
}

/** The handling passives (Emitter.aimAssist, zoom, hands, critBonus), each as a short clause. */
function handling(r: Recipe): string[] {
  const e = r.emitter;
  const out: string[] = [];
  if ((e.hands ?? 1) > 1) out.push('one in each hand');
  if ((e.aimAssist ?? 0) > 0) out.push('auto-aims at heads');
  if ((e.zoom ?? 1) > 1) out.push(`${n(e.zoom!)}x scope`);
  if ((e.critBonus ?? 0) > 0) out.push('bigger headshots');
  if ((e.rear ?? 0) > 0) out.push('fires backwards too');
  // A held shield (sim guard.ts): one raise rule, said plainly.
  if ((e.guard ?? 0) > 0) out.push(`hold aim (right mouse) or crouch to raise a shield that blocks shots from the front${(e.guard ?? 0) >= 2 ? ' and sends them back' : ''}`);
  if ((e.bayonet ?? 0) > 0) out.push('stabs with a bayonet up close');
  const b = r.projectile.bounces;
  if (b !== undefined && r.projectile.flight.includes('bouncing')) out.push(b === 1 ? 'bounces once' : `bounces ${b} times`);
  if (r.projectile.flight.includes('boomerang') && !r.projectile.flight.includes('orbiting') && e.count === 1 && e.rate < 5 && e.kind !== 'melee') out.push(BACK_AGAIN);
  return out;
}

/** "a, b and c". */
function list(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The fewest words for an effect, for a gun with too much to say (doing() for the rest). */
const TERSE: Partial<Record<EffectKind, string>> = {
  shock: 'shocks', pull: 'pulls', push: 'pushes', swap: 'swaps', teleport: 'teleports you', heal: 'heals', shield: 'shields',
  zone: 'zone', gravityFlip: 'floats foes', confetti: 'confetti', leech: 'steals health', damageBoost: 'damage up', rateBoost: 'faster fire',
  recoilJump: 'launches you', speedBoost: 'speed', jumpBoost: 'jumps', lowGravitySelf: 'low gravity', jetpack: 'jetpack', glide: 'glide',
  invisibility: 'invisible', thorns: 'thorns', armor: 'armor', slowEnemies: 'slows', stunDance: 'dance', polymorph: 'critters',
  fear: 'scares', launchEnemy: 'launches foes', reveal: 'reveals', grapple: 'grapples', yank: 'yanks', luck: 'luck',
  corpseExplode: 'corpses explode', chainOnDeath: 'spreads statuses', freezeTime: 'stops time', enlarge: 'enlarges',
  extraLife: 'extra life', maxPipUp: 'max health', invulnerable: 'invulnerable', magnet: 'magnet', scoreMult: 'score x2',
  knockDown: 'trips', glue: 'glue', repelAura: 'repels', puddle: 'puddle', gasCloud: 'cloud', poison: 'poison', blind: 'blinds',
  critter: 'critter', eat: 'eats', slam: 'slam',
};

/** An effect in its fewest words, if it has a short form. */
function terseDoing(e: Effect): string | undefined {
  if (e.kind === 'spawn' && e.child) {
    const f = e.child.projectile.flight;
    if (f.includes('airdrop')) return 'calls down strikes';
    if (f.includes('orbiting')) return 'adds orbiters';
    return undefined;
  }
  return TERSE[e.kind];
}

/** The rules grouped by when they happen, in the order they first appear: [when, what it does][]. */
function groups(r: Recipe, terse = false): [string, string[]][] {
  const out: [string, string[]][] = [];
  const add = (when: string, what: string): void => {
    const g = out.find(([w]) => w === when);
    if (!g) out.push([when, [what]]);
    else if (!g[1].includes(what)) g[1].push(what);
  };
  for (const rule of r.rules) {
    const what = (terse ? terseDoing(rule.effect) : undefined) ?? doing(rule.effect, r);
    // The same effect on hit and on expiry is one: it happens on whatever the shot touches.
    const twin = (t: Trigger) => r.rules.some((x) => x.trigger === t && x.effect.kind === rule.effect.kind
      && ((terse ? terseDoing(x.effect) : undefined) ?? doing(x.effect, r)) === what);
    if (rule.trigger === 'onHit' && twin('onExpire')) add('on any impact', what);
    else if (rule.trigger === 'onExpire' && twin('onHit')) continue;
    else add(whenOf(rule), what);
  }
  return out;
}

/** The fire clause cut short, for a crowded gun: the flights and the emitter in as few words as can say them. */
function shortFireClause(r: Recipe): string {
  const flights = r.projectile.flight.map((f) => FLIGHT_WORD[f]).filter((w) => w !== '');
  const shots = flights.length > 0 ? `${flights.join(', ')} shots` : '';
  const { kind, count } = r.emitter;
  if (r.emitter.trap) return kind === 'thrown' ? 'thrown traps' : 'lays traps';
  switch (kind) {
    case 'single': case 'charge': return count > 1 ? `${count} ${shots || 'shots'} at a time` : shots;
    case 'burst': return `bursts of ${count} ${shots || 'shots'}`;
    case 'spread': return `spread of ${count} ${shots || 'shots'}`;
    case 'beam': return flights.length > 0 ? `${flights.join(', ')} beam` : 'beam';
    case 'thrown': return `throws ${shots || 'shots'}`;
    case 'melee': return (r.emitter.lunge ?? 0) > 0 ? 'lunges in' : 'swings up close';
    case 'stream': return flights.length > 0 ? `${flights.join(', ')} stream` : 'stream';
  }
}

/** One description from fire clause `fire` ('' for none): the line, whether it was cut, and how many effects it says. */
function compose(r: Recipe, fire: string, tail: string, terse = false): { line: string; cut: boolean; said: number } {
  const room = (text: string): boolean => text.length + 1 + tail.length <= MAX;
  const join = (body: string, clause: string): string => (body === '' ? clause : `${body}; ${clause}`);
  let body = fire;
  let cut = false;
  let said = 0;
  if ((r.emitter.desperation ?? 0) > 0) {
    const next = join(body, 'fires faster and harder as you lose health');
    if (room(next)) { body = next; said++; } else cut = true;
  }
  const said0 = handling(r).length;
  // A terse line's "boomerang shots" already says the boomerang comes back: one clause said by the fire clause.
  const clauses = handling(r).filter((c) => !(terse && c === BACK_AGAIN && fire.includes('boomerang')));
  said += said0 - clauses.length;
  for (const clause of clauses) {
    if (cut) break;
    const next = join(body, clause);
    if (room(next)) { body = next; said++; } else cut = true;
  }
  for (const [when, whats] of groups(r, terse)) {
    if (cut) break;
    let k = 0;
    while (k < whats.length && room(join(body, `${when}, ${list(whats.slice(0, k + 1))}`))) k++;
    if (k < whats.length) cut = true;
    if (k > 0) body = join(body, `${when}, ${list(whats.slice(0, k))}`);
    said += k;
  }
  // A fire clause too long on its own is cut, never the prices after it.
  if (!room(body)) { body = Array.from(body).slice(0, Math.max(0, MAX - 1 - tail.length)).join('').trimEnd(); cut = true; }
  // Room for the ending: "." when everything fits, "…" when cut short.
  const text = body.replace(/^./, (c) => c.toUpperCase());
  return { line: `${text}${cut ? ELLIPSIS : '.'}${tail}`, cut, said };
}

/**
 * "Fires a spread of 8 shots; on hit, spawns 3 mini shotguns. Takes 6 s to charge, hurts you to fire."
 * Effects that happen at the same time share one clause ("on hit, burns and freezes"). A gun
 * with too much to say in MAX characters gets a shorter fire clause ("Piercing shots; ...");
 * effects that still do not fit are dropped from the end and replaced by an ellipsis. The
 * prices are never dropped.
 */
export function describe(r: Recipe): string {
  const p = prices(r);
  const tail = p.length > 0 ? ` ${p.join(', ').replace(/^./, (c) => c.toUpperCase())}.` : '';
  let best = compose(r, fireClause(r), tail);
  if (best.cut) {
    const short = compose(r, shortFireClause(r), tail);
    if (short.said > best.said) best = short;
  }
  // Still too much: each effect in its fewest words.
  if (best.cut) {
    const terse = compose(r, shortFireClause(r), tail, true);
    if (terse.said > best.said) best = terse;
  }
  // A companion gun names its creature ("summons a golden retriever").
  const c = r.look.companion;
  let line = c && c !== 'pet' ? best.line.replace(/\bsummons a (?:pet|drone)\b/, `summons a ${c}`).replace(/\bplaces a turret\b/, `places a ${c}`) : best.line;
  // A gun read from words the reader guessed at says so first ("(guess from "tuesday") Fires ...").
  if (r.guess) line = `(guess from ${r.guess}) ${line}`;
  return line.length <= MAX + (r.guess ? r.guess.length + 14 : 0) ? line : line.slice(0, MAX - 1) + ELLIPSIS;
}
