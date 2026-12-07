// PICK A CHANGE: after every cleared combat room the player picks one of three changes to their gun (no typing
// after the start gun). The pool is data (PICK_POOL, one table); each option is applied through the run's edit
// path (an edit never makes the gun weaker unless the card states a trade; the readback and before → after
// rows are the same as a typed change's). Offers are drawn deterministically from the run seed and the room.
//
// Categories (at most one of each per offer):
//   held    an idea the player typed at the start that the start cap held back (startcap.ts): when any remain,
//           one card is always one of them, oldest first;
//   effect  one status or effect added (burn, freeze, poison, shock, explode, slow, pull, push, mark, lifesteal…);
//   flight  how the shots fly (gentle homing, bounce, pierce, split, boomerang, orbit, from the sky…);
//   more    a number up (+1 barrel, magazine, fire rate, reload, range, bigger shots, damage);
//   shape   "make it a X": a different weapon or thing related to the current one (what was earned stays);
//   wild    a one-line rule with a catch or a twist (crouch shield, kills explode, glass rounds, the old perks).
// Every act mixes all five (seeded per screen); shape and wild grow in acts II–III, an elite or boss clear always
// offers a wild card, and every second screen has a shape or a wild card. Across screens (the run's pick history):
// no card that was passed over comes back within DECLINE_SCREENS screens, a stat card stacks at most STACK_MAX
// times and never on the screen right after it was taken, and while two or more ideas are held back a screen
// offers two of them.
//
// Pure: no DOM, no clock; the randomness is the run seed's (progress/rng.ts).

import type { Effect, EffectKind, Flight, Recipe, Rule, Trigger } from '../recipe/schema';
import { LIMITS } from '../recipe/schema';
import { PERK_BY_ID } from './progress/perks';
import { hashSeed, makeRng, pickWeighted } from './progress/rng';
import type { HeldIdea } from '../interpret/startcap';
import { effectLine, effectSay, flightLine, newRule, num, type Say } from './picksay';

export type PickCategory = 'held' | 'effect' | 'flight' | 'more' | 'shape' | 'wild';
export const PICK_CATEGORIES: readonly PickCategory[] = ['held', 'effect', 'flight', 'more', 'shape', 'wild'];

export interface PickOption {
  id: string;
  /** The card's caps title ("BURN", "MAKE IT A CROSSBOW", "CROUCH · SHIELD"). */
  title: string;
  /** One line: what it does (for the pool's documentation and checks). */
  rule: string;
  /** The card's caps line under the title: what happens in play, with the built gun's numbers (picksay.ts). */
  say: Say;
  /** A trade's cost, said on its own line in the cost colour ("−1 MAX HEALTH"). */
  cost?: string;
  /** What it adds (an effect kind, "flight:<flight>"): not offered while a held-back idea brings the same. */
  units?: readonly string[];
  cat: PickCategory;
  /** Words read as a typed edit onto the gun (the interpreter's edit path). */
  edit?: string;
  /** Or a direct change to the typed gun (before calibration). */
  gun?: (r: Recipe) => Recipe;
  /** A run perk it grants (progress/perks.ts): the old perk content lives on here. */
  perk?: string;
  /** The card states a trade: the edit may lower what it names (no hard floor). */
  trade?: boolean;
  /** Offered only when it can apply to this gun (and the gun does not already have it). */
  fits?: (r: Recipe) => boolean;
  /** Earliest act (default 1). */
  minAct?: number;
  /** Relative weight inside its category (default 1). */
  weight?: number;
}

// ------------------------------------------------------------------ helpers

const rule = (trigger: Trigger, kind: EffectKind, e: Partial<Effect> = {}, extra: Partial<Rule> = {}): Rule =>
  ({ trigger, effect: { kind, power: 0.5, radius: 3, durationS: 2, count: 1, ...e }, everyS: 1, ...extra });
const withRules = (...rs: Rule[]) => (r: Recipe): Recipe => ({ ...r, rules: [...r.rules, ...rs] });
const withFlight = (f: Flight) => (r: Recipe): Recipe => ({ ...r, projectile: { ...r.projectile, flight: [...r.projectile.flight.filter((x) => x !== 'straight'), f] } });

const hasEffect = (r: Recipe, ...k: EffectKind[]) => r.rules.some((x) => k.includes(x.effect.kind));
const hasTrigger = (r: Recipe, t: Trigger, k?: EffectKind) => r.rules.some((x) => x.trigger === t && (k === undefined || x.effect.kind === k));
const hasFlight = (r: Recipe, ...f: Flight[]) => r.projectile.flight.some((x) => f.includes(x));
const room = (r: Recipe) => r.rules.length < LIMITS.maxRules;
/** A gun whose shots fly (not a swing, a beam, a stream or a trap). */
const flies = (r: Recipe) => !['melee', 'beam', 'stream'].includes(r.emitter.kind) && !r.emitter.trap;
const notMelee = (r: Recipe) => r.emitter.kind !== 'melee';
const isFrame = (r: Recipe, ...f: string[]) => f.includes(r.look.frame ?? '') || f.includes(r.cls ?? '');

/** An effect card: the words, unless the gun already has the effect. */
const effect = (id: string, title: string, rule_: string, edit: string, kinds: EffectKind[], o: Partial<PickOption> = {}): PickOption =>
  ({ id, title, rule: rule_, cat: 'effect', edit, units: kinds, say: effectLine(...kinds), fits: (r) => room(r) && !hasEffect(r, ...kinds), ...o });

/** A creature a thing gun's creature grows into ("cat launcher → lion launcher"). */
export const CREATURE_UP: Readonly<Record<string, string>> = {
  cat: 'lion', kitten: 'tiger', dog: 'wolf', puppy: 'wolf', bee: 'hornet', duck: 'swan', chicken: 'ostrich', mouse: 'rat', rat: 'badger',
  snake: 'python', fish: 'shark', bird: 'eagle', frog: 'toad', spider: 'tarantula', bat: 'vampire bat', rabbit: 'hare', hamster: 'beaver',
  pigeon: 'hawk', ant: 'fire ant', squirrel: 'raccoon', goat: 'ram', pig: 'boar', crab: 'lobster', piranha: 'shark', worm: 'serpent',
};

const capWord = (w: string) => w.replace(/\b\w/g, (c) => c.toUpperCase());

/** "cat launcher" → "lion launcher": the shot's creature grows, the gun keeps everything else. */
function creatureUp(r: Recipe): Recipe {
  const from = r.projectile.thing ?? '';
  const to = CREATURE_UP[from];
  if (!to) return r;
  const re = new RegExp(`\\b${from}\\b`, 'i');
  const name = re.test(r.look.name) ? r.look.name.replace(re, capWord(to)) : `${capWord(to)} ${r.look.name}`;
  return {
    ...r, look: { ...r.look, name: name.slice(0, 40) },
    projectile: { ...r.projectile, thing: to, size: Math.min(LIMITS.size[1], r.projectile.size * 1.35) },
  };
}

/** The words a barrel count reads as at the front of a name. */
const BARREL_WORD: Readonly<Record<number, string>> = { 2: 'Twin', 3: 'Triple', 4: 'Quad' };

/**
 * +1 BARREL: one more shot every pull, drawn as one more barrel on the gun (Look.barrels), the shots fanned a
 * little so each one reads; a single-shot gun's name says how many ("Twin Revolver").
 */
export function addBarrel(r: Recipe): Recipe {
  const count = Math.min(12, r.emitter.count + 1);
  const shown = Math.min(8, Math.max(r.look.barrels ?? 1, count));
  let name = r.look.name;
  const word = BARREL_WORD[count];
  if (word && count === shown) {
    const bare = name.replace(/^(?:Twin|Triple|Quad|Double)\s+/i, '');
    if (`${word} ${bare}`.length <= 28) name = `${word} ${bare}`;
  }
  return {
    ...r,
    emitter: { ...r.emitter, count, spreadDeg: Math.max(r.emitter.spreadDeg, Math.min(12, 2 + count)) },
    look: { ...r.look, barrels: shown, name },
  };
}

/** A shape-shift: "make it a X", offered from the guns it is related to. */
const shape = (to: string, from: (r: Recipe) => boolean, rule_: string, o: Partial<PickOption> = {}): PickOption => ({
  id: `shape-${to.replace(/\s+/g, '-')}`, title: `MAKE IT A ${to.toUpperCase()}`, rule: rule_, say: rule_.toUpperCase(), cat: 'shape', edit: `make it a ${to}`,
  fits: (r) => from(r) && !new RegExp(`\\b${to}\\b`, 'i').test(r.look.name), ...o,
});

const wild = (id: string, title: string, rule_: string, say: Say, o: Partial<PickOption>): PickOption => ({ id, title, rule: rule_, say, cat: 'wild', ...o });
/** A wild card that is an old perk: offered while the run can still take a stack of it. */
const perkCard = (id: string, perk: string, title: string, rule_: string, say: Say, o: Partial<PickOption> = {}): PickOption => wild(id, title, rule_, say, { perk, ...o });
/** A wild card's line from its new rule (the rule's trigger said: "KILLS BLAST · 3 M AROUND"). */
const ruleLine = (kind: EffectKind): Say => (c) => effectSay(kind, newRule(c, kind));

// ------------------------------------------------------------------ the pool

export const PICK_POOL: readonly PickOption[] = [
  // ---------------------------------------------------------------- effect
  effect('burn', 'BURN', 'Hits set enemies on fire', 'burns', ['burn']),
  effect('freeze', 'FREEZE', 'Hits slow enemies to a crawl, then freeze them', 'freezing', ['freeze', 'freezeTime']),
  effect('poison', 'POISON', 'Hits poison: damage over time', 'poisons', ['poison']),
  effect('shock', 'SHOCK', 'Hits arc to a nearby enemy', 'shocks', ['shock']),
  effect('explode', 'EXPLODE', 'Shots burst where they land', 'explodes', ['explode'], { fits: (r) => room(r) && !hasEffect(r, 'explode') && r.rules.length < LIMITS.maxRules - 1 }),
  effect('slow', 'SLOW', 'Hit enemies move slower', 'slows enemies', ['slowEnemies', 'freeze']),
  effect('pull', 'PULL', 'Hits drag nearby enemies in', 'pulls enemies in', ['pull']),
  effect('push', 'KNOCKBACK', 'Hits shove enemies away', 'pushes enemies back', ['push']),
  effect('mark', 'MARK', 'Hit enemies take more damage for a while', 'marks enemies', ['mark']),
  effect('lifesteal', 'LIFESTEAL', 'Damage dealt slowly heals you', 'lifesteal', ['leech'], { minAct: 2 }),
  effect('blind', 'BLIND', 'Hit enemies lose track of you', 'blinds enemies', ['blind']),
  effect('knockdown', 'KNOCK DOWN', 'Hits knock enemies off their feet', 'knocks them down', ['knockDown']),
  effect('glue', 'GLUE', 'Hits stick enemies in place', 'glues enemies', ['glue']),
  effect('shrink', 'SHRINK', 'Hit enemies shrink and take more damage', 'shrinks enemies', ['shrink']),
  effect('fear', 'FEAR', 'Hit enemies run away', 'scares enemies', ['fear']),
  effect('gas', 'GAS CLOUD', 'Shots leave a poison cloud where they land', 'leaves a gas cloud', ['gasCloud'], { fits: (r) => room(r) && flies(r) && !hasEffect(r, 'gasCloud') }),
  effect('fire-ground', 'BURNING GROUND', 'Hits leave a patch that hurts', 'leaves burning ground', ['zone']),
  effect('charm', 'CHARM', 'Hit enemies fight for you a while', 'charms enemies', ['charm'], { minAct: 2 }),
  effect('corpse', 'KILLS BURST', 'Enemies blow up when they die', 'enemies explode on death', ['corpseExplode']),
  effect('chain', 'CHAIN LIGHTNING', 'Hits jump to more enemies', 'chain lightning', ['shock']),

  // ---------------------------------------------------------------- flight
  { id: 'homing', title: 'HOMING', rule: 'Shots curve gently toward an enemy just ahead of them', say: flightLine('homing'), units: ['flight:homing'], cat: 'flight', edit: 'homing',
    fits: (r) => flies(r) && !hasFlight(r, 'homing', 'orbiting') },
  { id: 'bounce', title: 'BOUNCE', rule: 'Shots bounce off walls three times', say: flightLine('bouncing'), units: ['flight:bouncing'], cat: 'flight', edit: 'bounces 3 times',
    fits: (r) => flies(r) && !hasFlight(r, 'bouncing', 'orbiting', 'sliding') },
  { id: 'pierce', title: 'PIERCE', rule: 'Shots go through enemies', say: flightLine('piercing'), units: ['flight:piercing'], cat: 'flight', edit: 'pierces', fits: (r) => flies(r) && !hasFlight(r, 'piercing') },
  { id: 'split', title: 'SPLIT ON HIT', rule: 'A hit splits the shot into smaller ones', say: effectLine('split', 'spawn'), cat: 'flight', edit: 'splits on hit',
    fits: (r) => room(r) && flies(r) && !hasEffect(r, 'split', 'spawn') },
  { id: 'boomerang', title: 'BOOMERANG', rule: 'Shots fly out and come back through enemies', say: flightLine('boomerang'), units: ['flight:boomerang'], cat: 'flight', edit: 'comes back like a boomerang',
    fits: (r) => flies(r) && !hasFlight(r, 'boomerang', 'orbiting', 'homing') },
  { id: 'orbit', title: 'ORBIT RING', rule: 'Shots circle you, cutting what comes close', say: flightLine('orbiting'), units: ['flight:orbiting'], cat: 'flight', gun: withFlight('orbiting'),
    fits: (r) => flies(r) && !hasFlight(r, 'orbiting', 'homing', 'boomerang') && r.emitter.count <= 8, minAct: 2 },
  { id: 'skydrop', title: 'FROM THE SKY', rule: 'Shots drop on enemies from above', say: flightLine('airdrop'), units: ['flight:airdrop'], cat: 'flight', gun: withFlight('airdrop'),
    fits: (r) => flies(r) && !hasFlight(r, 'airdrop', 'orbiting') },
  { id: 'phase', title: 'THROUGH WALLS', rule: 'Shots pass through cover', say: flightLine('phasing'), units: ['flight:phasing'], cat: 'flight', gun: withFlight('phasing'), fits: (r) => flies(r) && !hasFlight(r, 'phasing') },
  { id: 'ricochet', title: 'RICOCHET', rule: 'A hit hops to the next enemy', say: effectLine('ricochet'), cat: 'flight', edit: 'ricochets',
    fits: (r) => room(r) && flies(r) && !hasEffect(r, 'ricochet') && !hasFlight(r, 'bouncing', 'orbiting') },
  { id: 'accelerate', title: 'SHOTS SPEED UP', rule: 'Shots gather speed as they fly', say: flightLine('accelerating'), units: ['flight:accelerating'], cat: 'flight', gun: withFlight('accelerating'),
    fits: (r) => flies(r) && !hasFlight(r, 'accelerating', 'orbiting') },
  { id: 'sticky', title: 'STICKY BOMBS', rule: 'Shots stick where they hit and burst', say: (c) => `SHOTS STICK, THEN BLAST · ${num(newRule(c, 'explode')?.effect.radius ?? 2.5)} M`, cat: 'flight',
    gun: (r) => withRules(rule('onExpire', 'explode', { power: 0.4, radius: 2.5 }))(withFlight('sticky')(r)),
    fits: (r) => r.rules.length < LIMITS.maxRules && flies(r) && !hasFlight(r, 'sticky', 'orbiting', 'bouncing') && !hasEffect(r, 'explode'), minAct: 2 },
  { id: 'blink', title: 'BLINK ON DASH', rule: 'A dash blinks you a few metres forward', say: effectLine('blink'), units: ['blink'], cat: 'flight', gun: withRules(rule('onDash', 'blink')),
    fits: (r) => room(r) && !hasEffect(r, 'blink') },

  // ---------------------------------------------------------------- more
  { id: 'barrel', title: '+1 BARREL', rule: 'One more barrel: one more shot every pull', say: (c) => `${c.after.emitter.count} SHOTS EVERY PULL`, cat: 'more', gun: addBarrel,
    fits: (r) => flies(r) && r.emitter.count < 12, weight: 1.3 },
  { id: 'mag', title: 'BIGGER MAG', rule: 'Twice the rounds before a reload', say: 'MORE ROUNDS BEFORE A RELOAD', cat: 'more', edit: 'bigger magazine', fits: (r) => notMelee(r) && r.emitter.magazine < 100 },
  { id: 'rate', title: 'FASTER FIRE', rule: 'Fires faster', say: (c) => (c.after.emitter.kind === 'melee' ? 'MORE SWINGS EVERY SECOND' : 'MORE SHOTS EVERY SECOND'), cat: 'more', edit: 'fires faster', fits: (r) => r.emitter.rate < 15, weight: 1.2 },
  { id: 'reload', title: 'FASTER RELOAD', rule: 'Reloads faster', say: 'LESS TIME STUCK RELOADING', cat: 'more', edit: 'reloads faster', fits: (r) => notMelee(r) && r.emitter.reloadS > 0.5 },
  { id: 'range', title: 'MORE RANGE', rule: 'Shots fly further', say: 'SHOTS FLY FURTHER BEFORE FADING', cat: 'more', edit: 'more range', fits: (r) => flies(r) && r.projectile.speed * r.projectile.lifeS < 300 },
  { id: 'big', title: 'BIGGER SHOTS', rule: 'Shots are bigger and easier to land', say: 'WIDER SHOTS · EASIER TO LAND', cat: 'more', edit: 'bigger bullets', fits: (r) => flies(r) && r.projectile.size < 1 },
  { id: 'damage', title: 'HARDER HITS', rule: 'Each hit does more damage', say: 'EVERY HIT DOES MORE DAMAGE', cat: 'more', edit: 'more damage', weight: 1.2 },
  { id: 'spread', title: 'TIGHTER SPREAD', rule: 'Pellets fly closer together', say: (c) => (c.after.emitter.kind === 'melee' ? 'A NARROWER, HARDER SWING' : 'PELLETS FLY CLOSER TOGETHER'), cat: 'more', edit: 'tighter spread', fits: (r) => r.emitter.spreadDeg > 4 },
  { id: 'crit', title: 'WEAK SPOTS', rule: 'Weak-point hits do half again more', say: 'WEAK-POINT HITS DO +50% MORE', cat: 'more', gun: (r) => ({ ...r, emitter: { ...r.emitter, critBonus: Math.min(2, (r.emitter.critBonus ?? 0) + 0.5) } }),
    fits: (r) => (r.emitter.critBonus ?? 0) <= 1.5 },
  { id: 'scope', title: 'SCOPE', rule: 'Right mouse zooms and tightens the aim', say: 'RIGHT MOUSE ZOOMS IN ×2.5', cat: 'more', gun: (r) => ({ ...r, emitter: { ...r.emitter, zoom: 2.5 }, look: { ...r.look, attach: [...new Set([...(r.look.attach ?? []), 'scope' as const])] } }),
    fits: (r) => flies(r) && (r.emitter.zoom ?? 1) < 2 },

  // ---------------------------------------------------------------- shape-shift
  shape('crossbow', (r) => isFrame(r, 'pistol', 'revolver', 'bow', 'wand'), 'A heavy bolt that hits hard'),
  shape('hand cannon', (r) => isFrame(r, 'pistol', 'revolver', 'magnum', 'smg'), 'A huge pistol round'),
  shape('revolver', (r) => isFrame(r, 'pistol', 'smg'), 'Six heavy rounds'),
  shape('blunderbuss', (r) => isFrame(r, 'shotgun', 'pump', 'double', 'pistol'), 'A wide cone of pellets'),
  shape('musket', (r) => isFrame(r, 'rifle', 'bolt', 'sniper', 'shotgun'), 'One long heavy shot'),
  shape('harpoon gun', (r) => isFrame(r, 'sniper', 'bolt', 'rifle', 'bow', 'crossbow'), 'A harpoon that drags enemies in'),
  shape('railgun', (r) => isFrame(r, 'sniper', 'bolt', 'rifle', 'railgun'), 'A charged slug through everything'),
  shape('minigun', (r) => isFrame(r, 'smg', 'rifle', 'minigun', 'flamer'), 'A hail of small rounds'),
  shape('nail gun', (r) => isFrame(r, 'smg', 'pistol', 'rifle'), 'Fast nails'),
  shape('grenade launcher', (r) => isFrame(r, 'launcher', 'shotgun', 'pump', 'cannon'), 'Lobbed bursting shells'),
  shape('mortar', (r) => isFrame(r, 'launcher', 'cannon'), 'Shells from high above'),
  shape('longbow', (r) => isFrame(r, 'bow', 'crossbow', 'sniper'), 'A long drawn arrow'),
  shape('spear', (r) => r.emitter.kind === 'melee' && !/spear/i.test(r.look.name), 'A longer reach'),
  shape('war hammer', (r) => r.emitter.kind === 'melee' && !/hammer/i.test(r.look.name), 'A slow crushing swing'),
  shape('flamethrower', (r) => isFrame(r, 'flamer', 'minigun') || r.emitter.kind === 'stream' || r.emitter.kind === 'beam', 'A gout of fire', { minAct: 2 }),
  // An act's own fallback when nothing above is related: one per act.
  shape('crossbow', (r) => !isFrame(r, 'pistol', 'revolver', 'bow', 'wand', 'crossbow') && r.emitter.kind !== 'melee', 'A heavy bolt that hits hard', { id: 'shape-act-crossbow', weight: 0.4 }),
  shape('harpoon gun', (r) => r.emitter.kind !== 'melee' && !isFrame(r, 'sniper', 'bolt', 'rifle', 'bow', 'crossbow', 'harpoon'), 'A harpoon that drags enemies in', { id: 'shape-act-harpoon', minAct: 2, weight: 0.4 }),
  shape('railgun', (r) => r.emitter.kind !== 'melee' && !isFrame(r, 'sniper', 'bolt', 'rifle', 'railgun'), 'A charged slug through everything', { id: 'shape-act-railgun', minAct: 3, weight: 0.4 }),
  { id: 'shape-creature', title: 'BIGGER CREATURE', rule: 'The creature it fires grows up (a cat becomes a lion)', say: (c) => `${(c.before.projectile.thing ?? 'IT').toUpperCase()} GROWS INTO ${(c.after.projectile.thing ?? 'MORE').toUpperCase()}`, cat: 'shape', gun: creatureUp,
    fits: (r) => r.projectile.thing !== undefined && CREATURE_UP[r.projectile.thing] !== undefined, weight: 3 },

  // ---------------------------------------------------------------- wild
  wild('kills-explode', 'KILLS EXPLODE', 'Every kill bursts and hurts what is near', ruleLine('explode'), { gun: withRules(rule('onKill', 'explode', { power: 0.45, radius: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'explode') }),
  wild('last-round', 'LAST ROUND', 'The last round in the mag hits much harder', 'LAST ROUND IN THE MAG HITS HARDER', { edit: 'last shot in the mag crits',
    fits: (r) => room(r) && notMelee(r) && r.emitter.magazine > 1 && !hasTrigger(r, 'onLastShot') }),
  wild('reload-wave', 'RELOAD SHOCKWAVE', 'Reloading blasts everything near you', (c) => `RELOAD BLASTS ENEMIES ${num(newRule(c, 'explode')?.effect.radius ?? 4)} M AROUND`, { gun: withRules(rule('onReload', 'explode', { power: 0.4, radius: 4 })),
    fits: (r) => room(r) && notMelee(r) && !hasTrigger(r, 'onReload') }),
  wild('crouch-shield', 'CROUCH SHIELD', 'Crouching raises a short shield', ruleLine('shield'), { gun: withRules(rule('onCrouch', 'shield', { power: 0.5, durationS: 1.5 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onCrouch') }),
  wild('dash-fire', 'DASH LEAVES FIRE', 'A dash leaves a burning patch behind', ruleLine('zone'), { gun: withRules(rule('onDash', 'zone', { power: 0.5, radius: 2.5, durationS: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onDash', 'zone') }),
  wild('low-rate', 'LOW HEALTH FRENZY', 'At one health the gun fires much faster', ruleLine('rateBoost'), { gun: withRules(rule('whenLowHealth', 'rateBoost', { power: 0.7 })),
    fits: (r) => room(r) && !hasTrigger(r, 'whenLowHealth') }),
  wild('streak-rate', 'KILL STREAK · RATE', 'Three kills without a hit speed the gun up', ruleLine('rateBoost'), { gun: withRules(rule('onKillStreak', 'rateBoost', { power: 0.6, durationS: 4 }, { n: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onKillStreak') }),
  wild('streak-damage', 'KILL STREAK · DAMAGE', 'Three kills without a hit make it hit harder', ruleLine('damageBoost'), { gun: withRules(rule('onKillStreak', 'damageBoost', { power: 0.6, durationS: 4 }, { n: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onKillStreak') }),
  wild('twin', 'TWIN GUN', 'A second gun in the other hand; each hits softer', 'A SECOND GUN IN THE OTHER HAND', { gun: (r) => ({ ...r, emitter: { ...r.emitter, hands: 2 } }), trade: true,
    fits: (r) => notMelee(r) && (r.emitter.hands ?? 1) < 2 && r.emitter.kind !== 'charge' }),
  wild('glass', 'GLASS ROUNDS', 'Much harder hits for one less health', 'EVERY HIT DOES +60% DAMAGE', { perk: 'glass-rounds', trade: true, cost: '−1 MAX HEALTH' }),
  wild('magnet', 'MAGNET', 'Health and power-ups drift to you', ruleLine('magnet'), { gun: withRules(rule('always', 'magnet', { power: 0.6, durationS: 1 })),
    fits: (r) => room(r) && !hasEffect(r, 'magnet') }),
  wild('miss-ammo', 'MISSES RETURN AMMO', 'A shot that hits nothing comes back to the mag', 'A SHOT THAT MISSES COMES BACK', { gun: withRules(rule('onMiss', 'ammoRefill', { power: 0.3 })),
    fits: (r) => room(r) && flies(r) && !hasTrigger(r, 'onMiss') }),
  wild('pet', 'PET', 'A little ally joins you each room', 'A SMALL PET FIGHTS BESIDE YOU', { gun: withRules(rule('onRoomStart', 'summonPet', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret') }),
  wild('turret', 'TURRET', 'A small turret sets up when a room starts', 'A TURRET SETS UP EACH ROOM', { gun: withRules(rule('onRoomStart', 'summonTurret', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret'), minAct: 2 }),
  wild('desperate', 'DESPERATE', 'The less health, the harder and faster it fires', 'LOW HEALTH · HITS HARDER, FASTER', { gun: (r) => ({ ...r, emitter: { ...r.emitter, desperation: Math.min(1, (r.emitter.desperation ?? 0) + 0.6) } }),
    fits: (r) => (r.emitter.desperation ?? 0) < 0.4 }),
  wild('rear', 'FIRES BACK TOO', 'Every shot has a twin fired behind you', 'EVERY SHOT ALSO FIRES BEHIND YOU', { gun: (r) => ({ ...r, emitter: { ...r.emitter, rear: 1 } }), fits: (r) => flies(r) && !r.emitter.rear }),
  wild('guard', 'HELD SHIELD', 'Right mouse or crouch raises a shield in front', 'RIGHT MOUSE RAISES A SHIELD AHEAD', { gun: (r) => ({ ...r, emitter: { ...r.emitter, guard: 1 } }), fits: (r) => !r.emitter.guard }),
  wild('bayonet', 'BAYONET', 'Point blank, it stabs instead of shooting', 'POINT BLANK, IT STABS INSTEAD', { gun: (r) => ({ ...r, emitter: { ...r.emitter, bayonet: 1 }, look: { ...r.look, attach: [...new Set([...(r.look.attach ?? []), 'bayonet' as const])] } }),
    fits: (r) => flies(r) && !r.emitter.bayonet }),
  wild('ramp', 'RAMP UP', 'Hits build up damage the longer you keep firing', 'KEEP FIRING · DAMAGE BUILDS TO ×2', { gun: withRules(rule('onHit', 'rampDamage', { power: 0.4 })),
    fits: (r) => room(r) && !hasEffect(r, 'rampDamage') }),
  wild('kill-heal', 'KILLS HEAL', 'Kills now and then mend you', 'EVERY 8TH KILL MENDS 1 HEALTH', { gun: withRules(rule('onKill', 'heal', { power: 0.25 }, { n: 8 })), minAct: 2,
    fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'heal') }),
  wild('jump-slam', 'LANDING SLAM', 'Landing from a jump shakes enemies near you', (c) => `LANDING HITS ENEMIES ${num(newRule(c, 'slam')?.effect.radius ?? 3)} M AROUND`, { gun: withRules(rule('onLand', 'slam', { power: 0.5, radius: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onLand') }),
  wild('aim-boost', 'STEADY AIM', 'Hold right mouse to hit harder', ruleLine('damageBoost'), { gun: withRules(rule('whileAiming', 'damageBoost', { power: 0.35, durationS: 1 })),
    fits: (r) => room(r) && !hasTrigger(r, 'whileAiming') && !r.emitter.guard }),
  // The old per-room perks, now cards with a clear rule.
  perkCard('echo', 'echo-chamber', 'ECHO', 'Every fifth pull fires a second time', 'EVERY 5TH SHOT FIRES TWICE', { minAct: 2 }),
  perkCard('chain-reaction', 'chain-reaction', 'CHAIN REACTION', 'A kill sometimes sets off a small blast', '30% OF KILLS BLAST 3 M AROUND'),
  perkCard('reactive', 'reactive-plate', 'REACTIVE PLATE', 'Getting hit blasts everything near you', 'WHEN HIT · BLAST 6 M AROUND YOU'),
  perkCard('spare-life', 'second-ignition', 'SPARE LIFE', 'The first time you would die, you get up at 2 health', 'FIRST DEATH · GET UP AT 2 HEALTH', { minAct: 2, weight: 0.6 }),
  perkCard('last-stand', 'last-stand', 'LAST STAND', 'At one health: two safe seconds and slow time, once a room', 'AT 1 HEALTH · 2 S SAFE, SLOW TIME'),
  perkCard('slipstream', 'slipstream', 'SLIPSTREAM', 'Kills often give your dash back', 'KILLS REFILL 35% OF A DASH'),
  perkCard('momentum', 'momentum-engine', 'MOMENTUM', 'A slide makes the gun hit harder for a moment', 'SLIDE · +30% DAMAGE FOR 2.5 S', { minAct: 2 }),
  perkCard('executioner', 'executioner', 'EXECUTIONER', 'A weak-point kill reloads at once', 'WEAK-POINT KILL · INSTANT RELOAD'),
  perkCard('fresh-mag', 'fresh-mag', 'FRESH MAG', 'After a reload the gun hits harder for two seconds', 'RELOAD · +20% DAMAGE FOR 2 S'),
  perkCard('overdrive', 'overdrive-core', 'OVERDRIVE', 'A stronger gun for one less health', 'EVERY GUN STAT +25%', { trade: true, cost: '−1 MAX HEALTH', minAct: 2 }),
  perkCard('bulwark', 'bulwark', 'BULWARK', 'Each room starts with a hit absorbed', 'EACH ROOM · FIRST HIT IS BLOCKED'),
  perkCard('second-charge', 'second-charge', '+1 DASH', 'One more dash in store', 'DASH TWICE BEFORE IT RECHARGES'),
  perkCard('updraft', 'updraft', '+1 AIR JUMP', 'Jump once more in the air', 'JUMP ONCE MORE IN MID-AIR'),
  perkCard('scrap-leech', 'scrap-leech', 'SCRAP LEECH', 'Elite kills sometimes mend one health', 'ELITE KILLS · 25% CHANCE OF +1 HP'),
];

export const PICK_BY_ID: ReadonlyMap<string, PickOption> = new Map(PICK_POOL.map((o) => [o.id, o]));

// ------------------------------------------------------------------ offers

/** What a pick offer is drawn from. */
export interface OfferContext {
  seed: number; act: number; step: number;
  /** 'room', 'elite', 'boss' (a clear), 'workshop' (bought), 'extra' (a banked extra pick). */
  source: string;
  /** Offers drawn so far for this pick (a reroll draws again). */
  draws: number;
  /** The gun as typed (before calibration). */
  gun: Recipe;
  /** The run's perks (a perk card is offered while a stack is left). */
  perks: Readonly<Record<string, number>>;
  /** Ideas held back at the start, oldest first. */
  held: readonly HeldIdea[];
  /** Cards to offer (3, or 4 with a chip). */
  cards?: number;
  /** The run's earlier pick screens, oldest first: the card ids shown and the one taken (null: none, a reroll). */
  history?: readonly PickScreen[];
}

/** One PICK A CHANGE screen as it went: the cards it showed and the one taken. */
export interface PickScreen { offered: readonly string[]; taken: string | null }

/** A card shown and passed over is not offered again for this many screens (a held-back idea always comes back). */
export const DECLINE_SCREENS = 3;
/** How many times a stat card may be taken in a run (one not listed: STACK_DEFAULT). */
export const STACK_MAX: Readonly<Record<string, number>> = { mag: 2, reload: 2, range: 2, big: 2, spread: 2, barrel: 3, rate: 3, damage: 3, crit: 2, 'shape-creature': 2 };
export const STACK_DEFAULT = 2;
/** The id a held-back idea's card carries (stable while the list of held ideas changes). */
export const heldId = (h: HeldIdea): string => `held:${h.text}`;

/** Why a card cannot be offered on this screen given the run's pick history ('' when it can). */
export function historyBlock(id: string, history: readonly PickScreen[]): string {
  if (id.startsWith('held:')) return '';
  const n = history.length;
  for (let k = Math.max(0, n - DECLINE_SCREENS); k < n; k++) {
    const h = history[k]!;
    if (h.offered.includes(id) && h.taken !== id) return 'declined';
  }
  if (n > 0 && history[n - 1]!.taken === id) return 'just taken';
  const taken = history.filter((h) => h.taken === id).length;
  if (taken >= (STACK_MAX[id] ?? STACK_DEFAULT)) return 'stacked';
  return '';
}

/** A card candidate: a pool option, or a held-back idea. */
export type PickCandidate = { cat: Exclude<PickCategory, 'held'>; option: PickOption } | { cat: 'held'; held: HeldIdea; index: number };

/** Category weights per act (held is not drawn: it is always offered while ideas remain). */
export const CATEGORY_WEIGHTS: Readonly<Record<number, Readonly<Record<Exclude<PickCategory, 'held'>, number>>>> = {
  1: { more: 22, effect: 24, flight: 16, shape: 19, wild: 19 },
  2: { more: 18, effect: 20, flight: 18, shape: 20, wild: 24 },
  3: { more: 16, effect: 18, flight: 16, shape: 22, wild: 28 },
};

/** The option is offered for this gun and run (its act, its fit, a perk stack left). */
export function offerable(o: PickOption, gun: Recipe, act: number, perks: Readonly<Record<string, number>>): boolean {
  if ((o.minAct ?? 1) > act) return false;
  if (o.perk) {
    const p = PERK_BY_ID.get(o.perk);
    if (!p || (perks[o.perk] ?? 0) >= p.maxStacks) return false;
  }
  try { return o.fits ? o.fits(gun) : true; } catch { return false; }
}

/**
 * The candidates for one offer, in the order to try them: a list per category (each shuffled by weight from
 * the seed) and the order of categories (held first while any remain; a wild card first after an elite or a
 * boss). The run tries each category's candidates in order and keeps the first that changes the gun, until it
 * has `cards` cards; a category with nothing that applies gives way to the next.
 */
export interface OfferPlan {
  order: PickCategory[];
  candidates: Record<PickCategory, PickCandidate[]>;
  /** Held-back ideas to show as cards on this screen (two while two or more remain). */
  heldCards: number;
  /** This screen must show a shape or a wild card: when the first of them has none that applies, the other is tried next. */
  oddOne: boolean;
}

export function offerPlan(ctx: OfferContext): OfferPlan {
  const history = ctx.history ?? [];
  const screen = history.length;
  const rng = makeRng(hashSeed(ctx.seed, 'pick', ctx.act, ctx.step, ctx.source, ctx.draws, screen));
  const act = Math.max(1, Math.min(3, ctx.act));
  const weights = { ...CATEGORY_WEIGHTS[act]! };
  const order: PickCategory[] = [];
  if (ctx.held.length > 0) order.push('held');
  const wildFirst = ctx.source === 'elite' || ctx.source === 'boss';
  // Every second screen (and every elite or boss clear) brings a shape or a wild card near the front.
  const oddOne = wildFirst || screen % 2 === 1;
  if (wildFirst) order.push('wild');
  else if (oddOne) order.push(rng.next() < 0.5 ? 'shape' : 'wild');
  const rest = (Object.keys(weights) as Exclude<PickCategory, 'held'>[]).filter((c) => !order.includes(c));
  while (rest.length > 0) {
    const c = pickWeighted(rng, rest, (k) => weights[k])!;
    order.push(c);
    rest.splice(rest.indexOf(c), 1);
  }
  const candidates = { held: [], effect: [], flight: [], more: [], shape: [], wild: [] } as Record<PickCategory, PickCandidate[]>;
  candidates.held = ctx.held.map((held, index) => ({ cat: 'held' as const, held, index }));
  // A held-back idea comes as its own YOURS card: the pool does not offer it again.
  const heldUnits = new Set(ctx.held.flatMap((h) => h.units));
  for (const cat of ['effect', 'flight', 'more', 'shape', 'wild'] as const) {
    const opts = PICK_POOL.filter((o) => o.cat === cat && offerable(o, ctx.gun, act, ctx.perks) && !(o.units ?? []).some((u) => heldUnits.has(u))
      && historyBlock(o.id, history) === '');
    // A weighted shuffle: each option keyed by u^(1/w).
    const keyed = opts.map((o) => ({ o, k: Math.pow(rng.next(), 1 / Math.max(0.05, o.weight ?? 1)) })).sort((a, b) => b.k - a.k);
    candidates[cat] = keyed.map(({ o }) => ({ cat, option: o }));
  }
  return { order, candidates, heldCards: Math.min(ctx.held.length, ctx.held.length >= 2 ? 2 : 1), oddOne };
}
