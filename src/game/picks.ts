// PICK A CHANGE: after every cleared combat room the player picks one of three changes to their gun (no typing
// after the start gun). The pool is data (PICK_POOL, one table); each option is applied through the run's edit
// path (an edit never makes the gun weaker unless the card states a trade; the readback and before → after
// rows are the same as a typed change's). Offers are drawn deterministically from the run seed and the room.
//
// Categories (at most one of each per offer):
//   held    an idea the player typed at the start that the start cap held back (startcap.ts): when any remain,
//           up to two cards (three while four or more are held) are them, taking turns (heldTurns: each comes up
//           within the first three screens, one
//           passed over comes back, never on two screens running);
//   effect  one status or effect added (burn, freeze, poison, shock, explode, slow, pull, push, mark, lifesteal…);
//   flight  how the shots fly (gentle homing, bounce, pierce, split, boomerang, orbit, from the sky…);
//   more    a number up (+1 barrel, magazine, fire rate, reload, range, bigger shots, damage);
//   shape   "X FRAME": a different frame grafted onto the typed gun (any of 19; related ones more often; the name
//           keeps the typed words in front, "Rubber Duck Minigun"), keeping every shot, effect,
//           flight and creature typed or picked (carryTyped), or not offered; one screen in four at most, three a run,
//           and a frame passed over never returns (shapeAllowed);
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
import { gunMatches, type GunTags } from './progress/mods';
import { GUARD_HITS } from '../sim/guard';
import { BAYONET_MULT } from '../sim/melee';
import { CRIT_MULT } from '../sim/enemies';
import { CHOKE_DPS } from '../sim/matter';
import { ORB_COUNT } from '../sim/companions';
import { pullRate, spreadHits } from '../balance/budget';
import { CRIT_BONUS_SHARE } from '../sim/sim';
import { AKIMBO_RATE } from '../recipe/schema';
import { hashSeed, makeRng, pickWeighted } from './progress/rng';
import type { HeldIdea } from '../interpret/startcap';
import { effectLine, effectSay, flightLine, newRule, num, type Say, type SayCtx } from './picksay';
import { SIG_POOL, sigCardsFor, isSigId, type SigKeys } from './signature';

export type PickCategory = 'held' | 'sig' | 'effect' | 'flight' | 'more' | 'shape' | 'wild';
export const PICK_CATEGORIES: readonly PickCategory[] = ['held', 'sig', 'effect', 'flight', 'more', 'shape', 'wild'];
/** The categories drawn by weight (held-back ideas and signature cards have their own places on a screen). */
export type DrawnCategory = Exclude<PickCategory, 'held' | 'sig'>;

export interface PickOption {
  id: string;
  /** The card's caps title ("BURN", "CROSSBOW FRAME", "CROUCH · SHIELD"). */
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
  /** Or a weight from the gun (a shape related to it comes up more often). */
  weightFor?: (r: Recipe) => number;
  /** A shape card: the frame noun it grafts on ("minigun"); the gun keeps its typed name in front ("Rubber Duck Minigun"). */
  frame?: string;
  /** The card's own number rows (default: what its new rules and flights say, picksay.ts ownRows). */
  numbers?: (c: SayCtx) => string[];
  /** A signature card (signature.ts): the start gun's handling class it deepens, or "fx:<effect>" for its intrinsic effect. */
  sig?: string;
  /** A signature card about the gun's numbers: it grants the run's budget step as a MORE card does. */
  budget?: boolean;
  /** The stat rows (gundiff labels) the card is about: they move as it says, the rest stay put (run.ts aboutOf). */
  about?: readonly string[];
}

/** A card about the gun's numbers (MORE, a held-back idea, a shape) grants the run's budget step; the rest add only what they say. */
export const grantsBudget = (o: Pick<PickOption, 'cat'> & { budget?: boolean }): boolean => o.cat === 'more' || o.cat === 'held' || o.cat === 'shape' || o.budget === true;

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

/** Emitter extras a shape card carries over (what was typed or picked onto the gun, not what a frame is). */
const CARRY_EXTRAS = ['desperation', 'aimAssist', 'hands', 'critBonus', 'rear', 'ring', 'guard', 'bayonet', 'zoom'] as const;

/**
 * A shape card's gun: the new frame (`after`, read from "make it a X") with what the player typed and picked
 * kept from `before`: the shot count (a 5-barrel shotgun made a musket is a 5-barrel volley musket) and its
 * spread, effects, flights, the creature it fires and the typed extras. Returns null when the new frame cannot
 * carry one of them (a flight on a swing, a beam): such a shape is not offered.
 */
export function carryTyped(before: Recipe, after: Recipe): Recipe | null {
  const flying = (r: Recipe) => !['melee', 'beam', 'stream'].includes(r.emitter.kind) && !r.emitter.trap;
  const emitter = { ...after.emitter };
  const projectile = { ...after.projectile };
  const look = { ...after.look };
  const swings = before.emitter.kind === 'melee' && after.emitter.kind === 'melee';
  if (before.emitter.count > emitter.count) {
    if (!flying(after) && !swings) return null;
    emitter.count = before.emitter.count;
    emitter.spreadDeg = Math.max(emitter.spreadDeg, Math.min(before.emitter.spreadDeg, 25), Math.min(12, 2 + emitter.count));
    look.barrels = Math.max(look.barrels ?? 1, before.look.barrels ?? Math.min(8, emitter.count), 2);
  }
  const flights = before.projectile.flight.filter((f) => f !== 'straight' && !projectile.flight.includes(f));
  if (flights.length > 0) {
    if (!flying(after)) return null;
    projectile.flight = [...projectile.flight.filter((f) => f !== 'straight'), ...flights];
  }
  if (before.projectile.thing && projectile.thing !== before.projectile.thing) {
    if (!flying(after) && after.emitter.kind !== 'stream') return null;
    projectile.thing = before.projectile.thing;
  }
  const has = new Set(after.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
  const kinds = new Set(after.rules.map((x) => x.effect.kind));
  // Every effect the gun had rides along, its frame's own (a rocket's blast) included: a shape never takes one away.
  const keep = before.rules.filter((x) => !has.has(`${x.trigger}:${x.effect.kind}`) && !(x.trigger === 'onHit' && kinds.has(x.effect.kind)))
    .map((x) => { const { of: _of, ...rest } = x; return rest as Rule; });
  const rules = [...after.rules, ...keep];
  if (rules.length > LIMITS.maxRules) {
    // The new frame's own parts make room first (they come back with the frame's look, not its numbers).
    const own = rules.filter((x) => x.of === 'arch');
    const cut = rules.length - LIMITS.maxRules;
    if (own.length < cut) return null;
    const drop = new Set(own.slice(0, cut));
    rules.splice(0, rules.length, ...rules.filter((x) => !drop.has(x)));
  }
  for (const k of CARRY_EXTRAS) {
    const v = before.emitter[k];
    if (v === undefined) continue;
    const now = emitter[k];
    if (now === undefined || v > now) (emitter as Record<string, unknown>)[k] = v;
  }
  if (before.look.attach?.length) look.attach = [...new Set([...(look.attach ?? []), ...before.look.attach])];
  return { ...after, emitter, projectile, look, rules };
}

/** What a shape card must keep of `typed` in `after` (count, flights, effects, creature): '' when it all survived, else what went. */
export function shapeLoses(typed: Recipe, after: Recipe): string {
  if (after.emitter.count < typed.emitter.count) return `shots ${typed.emitter.count} → ${after.emitter.count}`;
  for (const f of typed.projectile.flight) if (f !== 'straight' && !after.projectile.flight.includes(f)) return `flight ${f}`;
  const kinds = new Set(after.rules.map((x) => x.effect.kind));
  for (const x of typed.rules) if (!kinds.has(x.effect.kind)) return `effect ${x.effect.kind}`;
  if (typed.projectile.thing && after.projectile.thing !== typed.projectile.thing) return `thing ${typed.projectile.thing}`;
  return '';
}

/** A shape card's rows show a stat only when it moves at least this much (or appears). */
export const SHAPE_ROW_MIN = 0.15;
/** A shape card shows at most this many rows and is offered only with at least SHAPE_ROWS_MIN (it must play differently). */
export const SHAPE_ROWS_MAX = 3;
export const SHAPE_ROWS_MIN = 2;

/** The biggest blast radius `r`'s rules have (0 with none). */
const blastOf = (r: Recipe): number => r.rules.reduce((m, x) => (x.effect.kind === 'explode' && (x.trigger === 'onHit' || x.trigger === 'onExpire') ? Math.max(m, x.effect.radius) : m), 0);

/**
 * What a shape card changes in how the gun plays, as up to SHAPE_ROWS_MAX rows ("RATE 4/S → 1/S", "DAMAGE 12 → 60",
 * "MAG 8 → 2", "BLAST — → 3 M"): fire rate, damage a shot, magazine, reload, spread, charge and blast, the biggest
 * moves first, each at least SHAPE_ROW_MIN.
 */
export function shapeRows(before: Recipe, after: Recipe): { text: string; better: boolean }[] {
  type Row = { text: string; better: boolean; size: number };
  const out: Row[] = [];
  const add = (label: string, a: number, b: number, higher: boolean, unit = '') => {
    // Only a stat both guns have (never "— → 3 M": the say-line tells what the frame brings).
    if (!(a > 0) || !(b > 0)) return;
    if (Math.abs(Math.log(b / a)) < Math.log(1 + SHAPE_ROW_MIN)) return;
    if (num(a) === num(b)) return;
    const f = (x: number) => `${num(x)}${unit}`;
    out.push({ text: `${label} ${f(a)} → ${f(b)}`, better: (b > a) === higher, size: Math.abs(Math.log(b / a)) });
  };
  const ea = before.emitter, eb = after.emitter;
  const melee = ea.kind === 'melee' || eb.kind === 'melee';
  add('RATE', ea.rate, eb.rate, true, '/S');
  // Damage a pull that lands (pellets × their share that hit): a shotgun made a revolver is not "79 → 7" a pellet.
  const landed = (r: Recipe) => r.projectile.damage * Math.max(1, r.emitter.count) * spreadHits(r.emitter.spreadDeg);
  add(ea.count > 1 || eb.count > 1 ? 'PER PULL' : 'DAMAGE', landed(before), landed(after), true);
  if (ea.count !== eb.count) add('SHOTS', ea.count, eb.count, true);
  if (!melee) {
    add('MAG', ea.magazine, eb.magazine, true);
    add('RELOAD', ea.reloadS, eb.reloadS, false, ' S');
  }
  add('SPREAD', ea.spreadDeg, eb.spreadDeg, false, '°');
  add('CHARGE', ea.kind === 'charge' ? ea.chargeS : 0, eb.kind === 'charge' ? eb.chargeS : 0, false, ' S');
  // A charge gun grafted onto a frame that fires at once: said once, and only when the wait was real.
  if (ea.kind === 'charge' && eb.kind !== 'charge' && ea.chargeS >= 0.3) out.push({ text: 'NO CHARGE', better: true, size: 5 });
  add('BLAST', blastOf(before), blastOf(after), true, ' M');
  return out.sort((x, y) => y.size - x.size).slice(0, SHAPE_ROWS_MAX).map(({ text, better }) => ({ text, better }));
}

/**
 * A shape-shift: "make it a X". Every shooting gun can take any shooting shape (what was typed and picked rides
 * along, carryTyped); the shapes related to the gun (`near`) come up more often. Never the shape it already is.
 */
const shape = (to: string, near: (r: Recipe) => boolean, rule_: string, play: string, o: Partial<PickOption> = {}): PickOption => ({
  id: `shape-${to.replace(/\s+/g, '-')}`, title: `${to.toUpperCase()} FRAME`, rule: rule_, say: play, cat: 'shape', edit: `make it a ${to}`, frame: to,
  fits: (r) => r.emitter.kind !== 'melee' && !new RegExp(`\\b${to}\\b`, 'i').test(r.look.name),
  weightFor: (r) => (near(r) ? 2 : 0.7), ...o,
});
/** A swing's shape: offered to melee weapons only. */
const swingShape = (to: string, re: RegExp, rule_: string, play: string): PickOption =>
  shape(to, () => true, rule_, play, { fits: (r) => r.emitter.kind === 'melee' && !re.test(r.look.name), weightFor: () => 1 });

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
  // New in this round: each a thing seen in play (a flash, a cloud, a ring), with its numbers on the card.
  { id: 'pop', title: 'WEAK-POINT POP', rule: 'A weak-point hit bursts', say: ruleLine('explode'), cat: 'effect', units: ['explode'],
    gun: withRules(rule('onHeadshot', 'explode', { power: 0.6, radius: 3 })), fits: (r) => room(r) && notMelee(r) && !hasTrigger(r, 'onHeadshot') },
  { id: 'wildfire', title: 'WILDFIRE', rule: 'A kill sets what stands near it on fire', say: ruleLine('burn'), cat: 'effect',
    gun: withRules(rule('onKill', 'burn', { power: 0.7, radius: 4 })), fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'burn') },
  { id: 'vacuum', title: 'VACUUM', rule: 'A kill drags the enemies near it into a heap', say: (c) => `KILLS DRAG ENEMIES IN · ${num(newRule(c, 'pull')?.effect.radius ?? 5)} M`, cat: 'effect',
    gun: withRules(rule('onKill', 'pull', { power: 0.6, radius: 5 })), fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'pull') },
  { id: 'static', title: 'STATIC', rule: 'Every fourth shot arcs lightning to the enemies near it', say: 'EVERY 4TH SHOT ARCS LIGHTNING', cat: 'effect',
    gun: withRules(rule('everyNthShot', 'shock', { power: 0.5, count: 3 }, { n: 4 })), fits: (r) => room(r) && flies(r) && !hasTrigger(r, 'everyNthShot') && !hasEffect(r, 'shock') },
  { id: 'frost-nova', title: 'FROST NOVA', rule: 'Getting hit freezes every enemy near you', say: (c) => `WHEN HIT · FREEZE ALL ${num(newRule(c, 'freeze')?.effect.radius ?? 6)} M AROUND`, cat: 'effect',
    gun: withRules(rule('onDamaged', 'freeze', { power: 0.6, radius: 6 })), fits: (r) => room(r) && !hasTrigger(r, 'onDamaged') },
  { id: 'plague', title: 'PLAGUE', rule: 'A kill leaves a cloud of gas where it fell', say: (c) => `KILLS LEAVE GAS · ${num(CHOKE_DPS * (newRule(c, 'gasCloud')?.effect.power ?? 0.6))} DMG/S`, cat: 'effect',
    gun: withRules(rule('onKill', 'gasCloud', { power: 0.6, radius: 3, durationS: 3 })), fits: (r) => room(r) && !hasEffect(r, 'gasCloud') },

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
  { id: 'skid', title: 'SKIMMERS', rule: 'Shots drop to the floor and skid along it, bowling enemies over', say: flightLine('sliding'), units: ['flight:sliding'], cat: 'flight',
    gun: withFlight('sliding'), fits: (r) => flies(r) && !hasFlight(r, 'sliding', 'orbiting', 'airdrop', 'bouncing', 'homing', 'boomerang') },
  { id: 'cluster', title: 'CLUSTER SHOTS', rule: 'At the end of its flight a shot bursts into four', say: 'SHOTS BURST INTO 4 AT THE END', cat: 'flight',
    gun: withRules(rule('onExpire', 'split', { power: 0.5, count: 4 })), fits: (r) => room(r) && flies(r) && !hasEffect(r, 'split', 'spawn') && !hasTrigger(r, 'onExpire') },
  { id: 'bounce-blast', title: 'BOUNCE BLAST', rule: 'Shots bounce off walls and burst at each bounce', say: (c) => `SHOTS BOUNCE · EACH BLASTS ${num(newRule(c, 'explode')?.effect.radius ?? 2.5)} M`, cat: 'flight',
    units: ['flight:bouncing'], gun: (r) => withRules(rule('onBounce', 'explode', { power: 0.4, radius: 2.5 }))(hasFlight(r, 'bouncing', 'sliding') ? r : withFlight('bouncing')(r)),
    // A gun that already bounces and blasts would look the same with it: not offered.
    fits: (r) => room(r) && flies(r) && !hasTrigger(r, 'onBounce') && !hasFlight(r, 'orbiting', 'homing', 'boomerang') && !(hasFlight(r, 'bouncing', 'sliding') && hasEffect(r, 'explode')) },
  { id: 'blink', title: 'BLINK ON DASH', rule: 'A dash blinks you a few metres forward', say: effectLine('blink'), units: ['blink'], cat: 'flight', gun: withRules(rule('onDash', 'blink')),
    fits: (r) => room(r) && !hasEffect(r, 'blink') },

  // ---------------------------------------------------------------- more
  { id: 'barrel', title: '+1 BARREL', rule: 'One more barrel: one more shot every pull', say: (c) => `${c.after.emitter.count} SHOTS EVERY PULL`, cat: 'more', gun: addBarrel,
    fits: (r) => flies(r) && r.emitter.count < 12 },
  { id: 'mag', title: 'BIGGER MAG', rule: 'Twice the rounds before a reload', say: '×2 ROUNDS BEFORE A RELOAD', cat: 'more', edit: 'bigger magazine', fits: (r) => notMelee(r) && r.emitter.magazine < 100 },
  { id: 'rate', title: 'FASTER FIRE', rule: 'Fires faster', say: (c) => (c.after.emitter.kind === 'melee' ? 'MORE SWINGS EVERY SECOND' : 'MORE SHOTS EVERY SECOND'), cat: 'more', edit: 'fires faster', fits: (r) => r.emitter.rate < 15 },
  { id: 'reload', title: 'FASTER RELOAD', rule: 'Reloads faster', say: 'LESS TIME STUCK RELOADING', cat: 'more', edit: 'reloads faster', fits: (r) => notMelee(r) && r.emitter.reloadS > 0.5 },
  { id: 'range', title: 'MORE RANGE', rule: 'Shots fly further', say: 'SHOTS FLY FURTHER BEFORE FADING', cat: 'more', edit: 'more range', fits: (r) => flies(r) && r.projectile.speed * r.projectile.lifeS < 300 },
  { id: 'big', title: 'BIGGER SHOTS', rule: 'Shots are bigger and easier to land', say: 'WIDER SHOTS · EASIER TO LAND', cat: 'more', edit: 'bigger bullets', fits: (r) => flies(r) && r.projectile.size < 1 },
  { id: 'damage', title: 'HARDER HITS', rule: 'Each hit does more damage', say: 'EVERY HIT DOES MORE DAMAGE', cat: 'more', edit: 'more damage', weight: 1.2 },
  { id: 'spread', title: 'TIGHTER SPREAD', rule: 'Pellets fly closer together', say: (c) => (c.after.emitter.kind === 'melee' ? 'A NARROWER, HARDER SWING' : 'PELLETS FLY CLOSER TOGETHER'), cat: 'more', edit: 'tighter spread', fits: (r) => r.emitter.spreadDeg > 4 },
  { id: 'crit', title: 'WEAK SPOTS', rule: 'Weak-point hits do half again more', say: 'WEAK-POINT HITS DO +50% MORE', cat: 'more',
    numbers: (c) => [`WEAK POINT ×${num(CRIT_MULT * (1 + (c.before.emitter.critBonus ?? 0) * CRIT_BONUS_SHARE))} → ×${num(CRIT_MULT * (1 + (c.after.emitter.critBonus ?? 0) * CRIT_BONUS_SHARE))}`], gun: (r) => ({ ...r, emitter: { ...r.emitter, critBonus: Math.min(2, (r.emitter.critBonus ?? 0) + 0.5) } }),
    fits: (r) => (r.emitter.critBonus ?? 0) <= 1.5 },
  { id: 'scope', title: 'SCOPE', rule: 'Right mouse zooms and tightens the aim', say: 'RIGHT MOUSE ZOOMS IN ×2.5', cat: 'more', numbers: () => ['ZOOM ×2.5'], gun: (r) => ({ ...r, emitter: { ...r.emitter, zoom: 2.5 }, look: { ...r.look, attach: [...new Set([...(r.look.attach ?? []), 'scope' as const])] } }),
    fits: (r) => flies(r) && (r.emitter.zoom ?? 1) < 2 },

  // ---------------------------------------------------------------- shape-shift
  shape('crossbow', (r) => isFrame(r, 'pistol', 'revolver', 'bow', 'wand'), 'A heavy bolt that hits hard', 'SLOW · HEAVY BOLTS'),
  shape('hand cannon', (r) => isFrame(r, 'pistol', 'revolver', 'magnum', 'smg'), 'A huge pistol round', 'FEW ROUNDS · HUGE HITS'),
  shape('revolver', (r) => isFrame(r, 'pistol', 'smg'), 'Six heavy rounds', 'SIX ROUNDS · HEAVY HITS'),
  shape('blunderbuss', (r) => isFrame(r, 'shotgun', 'pump', 'double', 'pistol'), 'A wide cone of pellets', 'CLOSE · WIDE CONE'),
  shape('musket', (r) => isFrame(r, 'rifle', 'bolt', 'sniper', 'shotgun'), 'One long heavy shot', 'ONE SHOT · BIG HIT'),
  shape('harpoon gun', (r) => isFrame(r, 'sniper', 'bolt', 'rifle', 'bow', 'crossbow'), 'A harpoon that drags enemies in', 'SLOW · DRAGS ENEMIES IN'),
  shape('railgun', (r) => isFrame(r, 'sniper', 'bolt', 'rifle', 'railgun'), 'A charged slug through everything', 'CHARGE UP · ONE HUGE HIT'),
  shape('minigun', (r) => isFrame(r, 'smg', 'rifle', 'minigun', 'flamer'), 'A hail of small rounds', 'FAST · SMALL HITS'),
  shape('nail gun', (r) => isFrame(r, 'smg', 'pistol', 'rifle'), 'Fast nails', 'FAST · LIGHT NAILS'),
  shape('grenade launcher', (r) => isFrame(r, 'launcher', 'shotgun', 'pump', 'cannon'), 'Lobbed bursting shells', 'LOBBED · BURSTS ON LANDING'),
  shape('mortar', (r) => isFrame(r, 'launcher', 'cannon'), 'Shells from high above', 'SLOW · SHELLS FROM ABOVE'),
  shape('longbow', (r) => isFrame(r, 'bow', 'crossbow', 'sniper'), 'A long drawn arrow', 'DRAW · LONG HEAVY ARROW'),
  shape('shotgun', (r) => isFrame(r, 'pistol', 'revolver', 'smg', 'blunderbuss'), 'A close blast of pellets', 'CLOSE · CONE OF PELLETS'),
  shape('sniper rifle', (r) => isFrame(r, 'rifle', 'bolt', 'bow', 'crossbow'), 'One far precise round', 'SLOW · FAR PRECISE HITS'),
  shape('rocket launcher', (r) => isFrame(r, 'launcher', 'cannon', 'mortar'), 'A rocket that bursts', 'SLOW · BIG BLAST'),
  shape('flamethrower', (r) => isFrame(r, 'flamer', 'minigun') || r.emitter.kind === 'stream' || r.emitter.kind === 'beam', 'A gout of fire', 'CLOSE · STREAM OF FIRE', { minAct: 2 }),
  swingShape('spear', /spear/i, 'A longer reach', 'LONGER REACH · THRUST'),
  swingShape('war hammer', /hammer/i, 'A slow crushing swing', 'SLOW · CRUSHING SWING'),
  { id: 'shape-creature', title: 'BIGGER CREATURE', rule: 'The creature it fires grows up (a cat becomes a lion)', say: (c) => `${(c.before.projectile.thing ?? 'IT').toUpperCase()} GROWS INTO ${(c.after.projectile.thing ?? 'MORE').toUpperCase()}`, cat: 'shape', gun: creatureUp,
    fits: (r) => r.projectile.thing !== undefined && CREATURE_UP[r.projectile.thing] !== undefined, weight: 3 },

  // ---------------------------------------------------------------- wild
  wild('kills-explode', 'KILLS EXPLODE', 'Every kill bursts and hurts what is near', ruleLine('explode'), { gun: withRules(rule('onKill', 'explode', { power: 0.9, radius: 4 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'explode') }),
  wild('last-round', 'LAST ROUND', 'Emptying the mag makes the gun hit harder for a few seconds', ruleLine('damageBoost'), { gun: withRules(rule('onLastShot', 'damageBoost', { power: 0.6, durationS: 3 })),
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
  wild('twin', 'TWIN GUN', 'A second gun in the other hand; each hits softer', `+1 GUN · ${num(AKIMBO_RATE * 100)}% FIRE RATE`, { numbers: () => ['+1 GUN', `RATE ×${num(AKIMBO_RATE)}`], gun: (r) => ({ ...r, emitter: { ...r.emitter, hands: 2 } }), trade: true,
    fits: (r) => notMelee(r) && (r.emitter.hands ?? 1) < 2 && r.emitter.kind !== 'charge' }),
  wild('glass', 'GLASS ROUNDS', 'Much harder hits for one less health', 'EVERY HIT DOES +60% DAMAGE', { numbers: () => ['+60% DAMAGE'], perk: 'glass-rounds', trade: true, cost: '−1 MAX HEALTH' }),
  wild('magnet', 'MAGNET', 'Health and power-ups drift to you', ruleLine('magnet'), { gun: withRules(rule('always', 'magnet', { power: 0.6, durationS: 1 })),
    fits: (r) => room(r) && !hasEffect(r, 'magnet') }),
  wild('miss-ammo', 'MISSES RETURN AMMO', 'A shot that hits nothing comes back to the mag', 'A MISS PUTS 30% OF A MAG BACK', { gun: withRules(rule('onMiss', 'ammoRefill', { power: 0.3 })),
    fits: (r) => room(r) && flies(r) && !hasTrigger(r, 'onMiss') }),
  wild('pet', 'PET', 'A little ally joins you each room', ruleLine('summonPet'), { gun: withRules(rule('onRoomStart', 'summonPet', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret') }),
  wild('turret', 'TURRET', 'A small turret sets up when a room starts', ruleLine('summonTurret'), { gun: withRules(rule('onRoomStart', 'summonTurret', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret'), minAct: 2 }),
  wild('desperate', 'DESPERATE', 'The less health, the harder and faster it fires', 'AT 1 HEALTH · +60% DAMAGE AND RATE', { numbers: () => ['UP TO +60% DAMAGE', 'UP TO +60% RATE'], gun: (r) => ({ ...r, emitter: { ...r.emitter, desperation: Math.min(1, (r.emitter.desperation ?? 0) + 0.6) } }),
    fits: (r) => (r.emitter.desperation ?? 0) < 0.4 }),
  wild('rear', 'FIRES BACK TOO', 'Every shot has a twin fired behind you', '+1 SHOT BEHIND YOU EVERY PULL', { numbers: () => ['+1 SHOT BEHIND', 'SAME DAMAGE'], gun: (r) => ({ ...r, emitter: { ...r.emitter, rear: 1 } }), fits: (r) => flies(r) && !r.emitter.rear }),
  wild('guard', 'HELD SHIELD', 'Right mouse or crouch raises a shield in front', `RIGHT MOUSE · SHIELD STOPS ${GUARD_HITS} HITS`, { numbers: () => [`STOPS ${GUARD_HITS} HITS`, 'FRONT ONLY'], gun: (r) => ({ ...r, emitter: { ...r.emitter, guard: 1 } }), fits: (r) => !r.emitter.guard }),
  wild('bayonet', 'BAYONET', 'Point blank, it stabs instead of shooting', `POINT BLANK · STAB ×${BAYONET_MULT} DAMAGE`, { numbers: () => [`STAB ×${BAYONET_MULT} DMG`, 'POINT BLANK'], gun: (r) => ({ ...r, emitter: { ...r.emitter, bayonet: 1 }, look: { ...r.look, attach: [...new Set([...(r.look.attach ?? []), 'bayonet' as const])] } }),
    fits: (r) => flies(r) && !r.emitter.bayonet }),
  wild('ramp', 'RAMP UP', 'Hits build up damage the longer you keep firing', 'KEEP FIRING · DAMAGE BUILDS TO ×2', { gun: withRules(rule('onHit', 'rampDamage', { power: 0.4 })),
    fits: (r) => room(r) && !hasEffect(r, 'rampDamage') }),
  // Every 12th kill (it was every 8th: in act II's denser rooms that mended three health a room, so one card decided runs).
  wild('kill-heal', 'KILLS HEAL', 'Kills now and then mend you', 'EVERY 12TH KILL MENDS 1 HEALTH', { gun: withRules(rule('onKill', 'heal', { power: 0.25 }, { n: 12 })), minAct: 2,
    fits: (r) => room(r) && !hasTrigger(r, 'onKill', 'heal') }),
  wild('jump-slam', 'LANDING SLAM', 'Landing from a jump shakes enemies near you', (c) => `LANDING HITS ENEMIES ${num(newRule(c, 'slam')?.effect.radius ?? 3)} M AROUND`, { gun: withRules(rule('onLand', 'slam', { power: 0.5, radius: 3 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onLand') }),
  wild('aim-boost', 'STEADY AIM', 'Hold right mouse to hit harder', ruleLine('damageBoost'), { gun: withRules(rule('whileAiming', 'damageBoost', { power: 0.35, durationS: 1 })),
    fits: (r) => room(r) && !hasTrigger(r, 'whileAiming') && !r.emitter.guard }),
  wild('drone', 'DRONE', 'A drone flies with you each room and shoots', ruleLine('summonDrone'), { gun: withRules(rule('onRoomStart', 'summonDrone', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret', 'summonOrbs') }),
  wild('orbs', 'GUARD ORBS', 'Three orbs circle you each room, cutting what comes close', `EACH ROOM · ${ORB_COUNT} ORBS CIRCLE YOU`, { gun: withRules(rule('onRoomStart', 'summonOrbs', { power: 0.4, count: 1, durationS: 10 })),
    fits: (r) => room(r) && !hasEffect(r, 'summonPet', 'summonDrone', 'summonTurret', 'summonOrbs'), minAct: 2 }),
  wild('decoy', 'DECOY DASH', 'A dash leaves a decoy that draws enemy fire', 'DASH · A DECOY DRAWS FIRE', { gun: withRules(rule('onDash', 'summonDecoy', { power: 0.5, count: 1, durationS: 1 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onDash') && !hasEffect(r, 'summonDecoy') }),
  wild('time-stop', 'TIME STOP', 'Three kills at once stop every enemy for a moment', 'MULTI-KILL · TIME STOPS', { gun: withRules(rule('onMultiKill', 'freezeTime', { power: 0.4 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onMultiKill'), minAct: 2 }),
  wild('bullet-time', 'BULLET TIME', 'Reloading slows the world around you', 'RELOAD · TIME SLOWS', { gun: withRules(rule('onReload', 'slowTime', { power: 0.6 })),
    fits: (r) => room(r) && notMelee(r) && !hasTrigger(r, 'onReload') }),
  wild('thorns', 'THORNS', 'Enemies that touch you get hurt', ruleLine('thorns'), { gun: withRules(rule('always', 'thorns', { power: 0.5, durationS: 1 })),
    fits: (r) => room(r) && !hasEffect(r, 'thorns') }),
  wild('planted', 'PLANTED', 'Standing still, the gun hits harder', (c) => `STANDING STILL · +${num(100 * (newRule(c, 'damageBoost')?.effect.power ?? 0.4))}% DAMAGE`, { gun: withRules(rule('whileStill', 'damageBoost', { power: 0.4, durationS: 1 })),
    fits: (r) => room(r) && !hasTrigger(r, 'whileStill') }),
  wild('unscathed', 'UNSCATHED', 'At full health, the gun hits harder', (c) => `AT FULL HEALTH · +${num(100 * (newRule(c, 'damageBoost')?.effect.power ?? 0.3))}% DAMAGE`, { gun: withRules(rule('whenFullHealth', 'damageBoost', { power: 0.3, durationS: 1 })),
    cost: 'OFF WHILE HURT', fits: (r) => room(r) && !hasTrigger(r, 'whenFullHealth') }),
  wild('panic', 'PANIC RING', 'Getting hit scares every enemy near you away', (c) => `WHEN HIT · ENEMIES ${num(newRule(c, 'fear')?.effect.radius ?? 6)} M AROUND FLEE`, { gun: withRules(rule('onDamaged', 'fear', { power: 0.6, radius: 6 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onDamaged') }),
  wild('pulse', 'PULSE', 'Every few seconds a ring shoves enemies away from you', (c) => `EVERY 4 S · SHOVE ${num(newRule(c, 'push')?.effect.radius ?? 5)} M AROUND`, { gun: withRules(rule('onTimer', 'push', { power: 0.6, radius: 5 }, { everyS: 4 })),
    fits: (r) => room(r) && !hasTrigger(r, 'onTimer') }),
  // The old per-room perks, now cards with a clear rule.
  perkCard('echo', 'echo-chamber', 'ECHO', 'Every fifth pull fires a second time', 'EVERY 5TH SHOT FIRES TWICE', { numbers: () => ['EVERY 5TH PULL', 'FIRES ×2'], minAct: 2 }),
  perkCard('chain-reaction', 'chain-reaction', 'CHAIN REACTION', 'A kill sometimes sets off a small blast', '30% OF KILLS BLAST 3 M AROUND', { numbers: () => ['CHANCE 30%', 'BLAST 25 DMG', 'RADIUS 3 M'] }),
  perkCard('reactive', 'reactive-plate', 'REACTIVE PLATE', 'Getting hit blasts everything near you', 'WHEN HIT · BLAST 6 M AROUND YOU', { numbers: () => ['BLAST 60 DMG', 'RADIUS 6 M'] }),
  perkCard('spare-life', 'second-ignition', 'SPARE LIFE', 'The first time you would die, you get up at 2 health', 'FIRST DEATH · GET UP AT 2 HEALTH', { numbers: () => ['ONCE A RUN', 'BACK AT 2 HEALTH'], minAct: 2, weight: 0.6 }),
  perkCard('last-stand', 'last-stand', 'LAST STAND', 'At one health: two safe seconds and slow time, once a room', 'AT 1 HEALTH · 2 S SAFE, SLOW TIME', { numbers: () => ['SAFE 2 S', 'ONCE A ROOM'] }),
  perkCard('slipstream', 'slipstream', 'SLIPSTREAM', 'Kills often give your dash back', 'KILLS REFILL 35% OF A DASH', { numbers: () => ['DASH +35% A KILL'] }),
  perkCard('momentum', 'momentum-engine', 'MOMENTUM', 'A slide makes the gun hit harder for a moment', 'SLIDE · +30% DAMAGE FOR 2.5 S', { numbers: () => ['+30% DAMAGE', 'LASTS 2.5 S', '+10% RUN SPEED'], minAct: 2 }),
  perkCard('executioner', 'executioner', 'EXECUTIONER', 'A weak-point kill reloads at once', 'WEAK-POINT KILL · INSTANT RELOAD', { numbers: () => ['RELOAD 0 S', '+10% WEAK-POINT DMG'] }),
  perkCard('fresh-mag', 'fresh-mag', 'FRESH MAG', 'After a reload the gun hits harder for two seconds', 'RELOAD · +20% DAMAGE FOR 2 S', { numbers: () => ['+20% DAMAGE', 'LASTS 2 S'] }),
  perkCard('overdrive', 'overdrive-core', 'OVERDRIVE', 'A stronger gun for one less health', 'EVERY GUN STAT +25%', { numbers: () => ['ALL GUN STATS +25%'], trade: true, cost: '−1 MAX HEALTH', minAct: 2 }),
  perkCard('bulwark', 'bulwark', 'BULWARK', 'Each room starts with a hit absorbed', 'EACH ROOM · FIRST HIT IS BLOCKED', { numbers: () => ['BLOCKS 1 HIT', 'EVERY ROOM'] }),
  perkCard('second-charge', 'second-charge', '+1 DASH', 'One more dash in store', 'DASH TWICE BEFORE IT RECHARGES', { numbers: () => ['DASHES +1'] }),
  perkCard('updraft', 'updraft', '+1 AIR JUMP', 'Jump once more in the air', 'JUMP ONCE MORE IN MID-AIR', { numbers: () => ['AIR JUMPS +1'] }),
  perkCard('scrap-leech', 'scrap-leech', 'SCRAP LEECH', 'Elite kills sometimes mend one health', 'ELITE KILLS · 25% CHANCE OF +1 HP', { numbers: () => ['CHANCE 25%', '+1 HEALTH', 'ONCE A ROOM'] }),
];

/** Every card by id: the pool's and the signature cards (signature.ts SIG_POOL). */
export const PICK_BY_ID: ReadonlyMap<string, PickOption> = new Map([...PICK_POOL, ...SIG_POOL].map((o) => [o.id, o]));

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
  /** The gun as armed for this room (how it plays, for suitsGun); the typed gun when absent. */
  armed?: Recipe;
  /** The run's perks (a perk card is offered while a stack is left). */
  perks: Readonly<Record<string, number>>;
  /** Ideas held back at the start, oldest first. */
  held: readonly HeldIdea[];
  /** Cards to offer (3, or 4 with a chip). */
  cards?: number;
  /** The run's earlier pick screens, oldest first: the card ids shown and the one taken (null: none, a reroll). */
  history?: readonly PickScreen[];
  /** A RARE PICK (bought at a workshop): WILD and FRAME cards first, the other kinds only to fill the screen. */
  rare?: boolean;
  /** What the run's start gun is (signature.ts sigKeys): its signature cards are offered from SIG_FROM_SCREEN on. */
  sig?: Pick<SigKeys, 'cls' | 'fx'>;
}

/** One PICK A CHANGE screen as it went: the cards it showed and the one taken. */
export interface PickScreen { offered: readonly string[]; taken: string | null }

/** A card shown and passed over is not offered again for this many screens (a held-back idea always comes back). */
export const DECLINE_SCREENS = 4;
/** A signature card passed over comes back after this many screens (the pool's cards after DECLINE_SCREENS). */
export const SIG_DECLINE_SCREENS = 2;
/** A card taken is not offered again for this many screens (a stat card's next stack waits). */
export const TAKEN_REST = 2;
/** Signature cards come from the run's this-many-th pick screen on (0 = the first): from room 2's clear. */
export const SIG_FROM_SCREEN = 1;
/**
 * Generic flight cards that flatten a gun into the same stack (the judge: every thing ended Homing + Pierce + Through
 * walls + Bounce + Split): once FLATTEN_HELD of them are taken, the rest come up FLATTEN_WEIGHT as often.
 */
export const FLATTENERS: readonly string[] = ['homing', 'phase', 'pierce', 'split', 'bounce'];
export const FLATTEN_HELD = 2;
export const FLATTEN_WEIGHT = 0.25;
/** A card (by family: its title before " · ") is shown at most this many times a run while the pool has others. */
export const SHOWN_MAX = 2;
/** No shape card on the run's first screens: the typed gun is played as it is first. */
export const SHAPE_FROM_SCREEN = 2;
/** A screen may show a shape card only when none of the SHAPE_GAP screens before it did (at most 1 screen in 4). */
export const SHAPE_GAP = 3;
/** At most this many screens a run show a shape card. */
export const SHAPE_SCREENS_MAX = 3;
/** True for a shape card's id (a frame graft or BIGGER CREATURE). */
export const isShapeId = (id: string): boolean => id.startsWith('shape-');
/** Whether this screen may show a shape card, given the run's pick screens so far. */
export function shapeAllowed(history: readonly PickScreen[]): boolean {
  const n = history.length;
  if (n < SHAPE_FROM_SCREEN) return false;
  const with_ = history.filter((h) => h.offered.some(isShapeId));
  if (with_.length >= SHAPE_SCREENS_MAX) return false;
  for (let k = Math.max(0, n - SHAPE_GAP); k < n; k++) if (history[k]!.offered.some(isShapeId)) return false;
  return true;
}
/** A card's family: its title before " · " (KILL STREAK · RATE and KILL STREAK · DAMAGE are one), or its own. */
export const familyOf = (o: Pick<PickOption, 'title'>): string => o.title.split(' · ')[0]!;
/** How many times a stat card may be taken in a run (one not listed: STACK_DEFAULT). */
export const STACK_MAX: Readonly<Record<string, number>> = { mag: 2, reload: 2, range: 2, big: 2, spread: 2, barrel: 3, rate: 3, damage: 3, crit: 2, 'shape-creature': 2 };
export const STACK_DEFAULT = 2;
/** The id a held-back idea's card carries (stable while the list of held ideas changes). */
export const heldId = (h: HeldIdea): string => `held:${h.text}`;

/** Why a card cannot be offered on this screen given the run's pick history ('' when it can). */
export function historyBlock(id: string, history: readonly PickScreen[]): string {
  if (id.startsWith('held:')) return '';
  const n = history.length;
  if (id.startsWith('shape-') && id !== 'shape-creature') {
    if (history.some((h) => h.taken === id)) return 'taken';
    // A frame shown and passed over never comes back this run.
    if (history.some((h) => h.offered.includes(id))) return 'shown';
  }
  if (id === 'shape-creature' && history.some((h) => h.offered.includes(id) && h.taken !== id)) return 'declined';
  // A signature card is taken once; one passed over comes back sooner (it is the gun's own).
  if (isSigId(id) && history.some((h) => h.taken === id)) return 'taken';
  for (let k = Math.max(0, n - (isSigId(id) ? SIG_DECLINE_SCREENS : DECLINE_SCREENS)); k < n; k++) {
    const h = history[k]!;
    if (h.offered.includes(id) && h.taken !== id) return 'declined';
  }
  // A card taken rests TAKEN_REST screens (the judge's round: +1 BARREL and FASTER FIRE came up on 17 screens of 160).
  for (let k = Math.max(0, n - TAKEN_REST); k < n; k++) if (history[k]!.taken === id) return 'just taken';
  const taken = history.filter((h) => h.taken === id).length;
  if (taken >= (STACK_MAX[id] ?? STACK_DEFAULT)) return 'stacked';
  return '';
}

/** A card candidate: a pool option, or a held-back idea. */
export type PickCandidate = { cat: Exclude<PickCategory, 'held'>; option: PickOption } | { cat: 'held'; held: HeldIdea; index: number };

/**
 * Category weights per act (held is not drawn: it is always offered while ideas remain). Small stat bumps (MORE) thin
 * out as the run goes on (the judge's round: a run's picks felt like card luck, not a build): by act III a screen is
 * mostly new effects, flights, frames and rules.
 */
export const CATEGORY_WEIGHTS: Readonly<Record<number, Readonly<Record<DrawnCategory, number>>>> = {
  1: { more: 22, effect: 24, flight: 16, shape: 19, wild: 19 },
  2: { more: 12, effect: 22, flight: 19, shape: 20, wild: 24 },
  3: { more: 7, effect: 21, flight: 18, shape: 23, wild: 28 },
};

/**
 * Build-defining categories: a card that gives the gun a new effect, a new way to fly or a new frame (an idea the
 * player typed and the start held back is one too). Every screen shows at least one (offerPlan, run.ts planCards).
 */
export const BUILD_CATS: readonly PickCategory[] = ['held', 'sig', 'effect', 'flight', 'shape'];
export const buildsGun = (cat: PickCategory): boolean => BUILD_CATS.includes(cat);

/** How a gun plays, for which cards suit it (suitsGun). */
export type GunProfile = 'fast' | 'slow' | 'spread' | 'melee' | 'beam' | 'mid';
export function gunProfile(r: Recipe): GunProfile {
  if (r.emitter.kind === 'melee') return 'melee';
  if (r.emitter.kind === 'beam' || r.emitter.kind === 'stream') return 'beam';
  if (r.emitter.count >= 3) return 'spread';
  const pulls = pullRate(r.emitter);
  if (pulls >= 4) return 'fast';
  if (pulls < 1.5) return 'slow';
  return 'mid';
}
/** The cards that play to each kind of gun's strengths (many light hits carry statuses; a few heavy ones want more punch). */
export const SUITS: Readonly<Record<GunProfile, readonly string[]>> = {
  fast: ['burn', 'poison', 'shock', 'chain', 'mark', 'slow', 'freeze', 'ricochet', 'pierce', 'static', 'ramp', 'mag', 'reload', 'lifesteal', 'miss-ammo', 'streak-rate', 'barrel'],
  slow: ['damage', 'explode', 'pierce', 'crit', 'rate', 'reload', 'big', 'pop', 'corpse', 'sticky', 'cluster', 'split', 'last-round', 'executioner', 'scope', 'aim-boost', 'kills-explode'],
  spread: ['barrel', 'spread', 'push', 'burn', 'shock', 'bounce', 'corpse', 'knockdown', 'kills-explode', 'mag', 'reload', 'damage', 'pierce'],
  melee: ['damage', 'rate', 'burn', 'freeze', 'lifesteal', 'knockdown', 'push', 'blink', 'thorns', 'slipstream', 'kills-explode', 'wildfire', 'shock'],
  beam: ['burn', 'freeze', 'shock', 'chain', 'mark', 'slow', 'ramp', 'damage', 'lifesteal', 'poison'],
  mid: ['damage', 'rate', 'crit', 'pierce', 'barrel', 'burn', 'shock', 'explode', 'ricochet', 'mark', 'bounce', 'reload', 'split', 'executioner'],
};
/** Cards that build on an effect the gun already has (a burning gun meets WILDFIRE, a blast meets KILLS BURST). */
export const COMBOS: Readonly<Partial<Record<EffectKind, readonly string[]>>> = {
  burn: ['wildfire', 'fire-ground', 'explode', 'dash-fire'], freeze: ['shock', 'chain', 'frost-nova', 'shrink'], shock: ['chain', 'static', 'freeze', 'mark'],
  poison: ['gas', 'plague', 'mark'], explode: ['corpse', 'kills-explode', 'bounce-blast', 'chain-reaction', 'cluster'], pull: ['explode', 'vacuum', 'corpse'],
  mark: ['crit', 'pierce'], leech: ['ramp', 'rate'],
};
/** True when a card plays to this gun as built: its kind of handling, or an effect it already has. A held-back idea always does. */
export function suitsGun(id: string, r: Recipe): boolean {
  if (id.startsWith('held:') || isSigId(id)) return true;
  if (SUITS[gunProfile(r)].includes(id)) return true;
  return r.rules.some((x) => COMBOS[x.effect.kind]?.includes(id) ?? false);
}

/** The tags a perk's requirement reads (run.ts gunTags, restated here to keep picks.ts free of the run). */
export function tagsOf(r: Recipe): GunTags {
  return { emitter: r.emitter.kind, flights: [...r.projectile.flight], effects: [...new Set(r.rules.map((x) => x.effect.kind))], triggers: [...new Set(r.rules.map((x) => x.trigger))] };
}

/** The option is offered for this gun and run (its act, its fit, a perk stack left). */
export function offerable(o: PickOption, gun: Recipe, act: number, perks: Readonly<Record<string, number>>): boolean {
  if ((o.minAct ?? 1) > act) return false;
  if (o.perk) {
    const p = PERK_BY_ID.get(o.perk);
    if (!p || (perks[o.perk] ?? 0) >= p.maxStacks) return false;
    // A perk that needs a property the gun lacks (Demolition Permit without a blast) is never offered.
    if (p.requiresGun && !gunMatches(p.requiresGun, tagsOf(gun))) return false;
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
  /** Card families shown SHOWN_MAX times already this run: tried only when the screen cannot be filled otherwise. */
  worn: ReadonlySet<string>;
}

export function offerPlan(ctx: OfferContext): OfferPlan {
  const history = ctx.history ?? [];
  const screen = history.length;
  const rng = makeRng(hashSeed(ctx.seed, 'pick', ctx.act, ctx.step, ctx.source, ctx.draws, screen));
  const act = Math.max(1, Math.min(3, ctx.act));
  const weights: Record<DrawnCategory, number> = { ...CATEGORY_WEIGHTS[act]! };
  // Two flattening flights held: the flight category comes up less (the gun's own cards take the room).
  const flattened = history.filter((h) => h.taken !== null && FLATTENERS.includes(h.taken)).length >= FLATTEN_HELD;
  if (flattened) weights.flight *= 0.5;
  const order: PickCategory[] = [];
  if (ctx.held.length > 0) order.push('held');
  // The run's signature cards (signature.ts): one on every screen from SIG_FROM_SCREEN while any remain.
  const sigs = !ctx.rare && ctx.sig && screen >= SIG_FROM_SCREEN
    ? sigCardsFor(ctx.sig).filter((o) => offerable(o, ctx.gun, act, ctx.perks) && historyBlock(o.id, history) === '')
    : [];
  if (sigs.length > 0) order.push('sig');
  const wildFirst = ctx.source === 'elite' || ctx.source === 'boss' || ctx.rare === true;
  // Shape cards are rare (shapeAllowed: one screen in four at most, three a run): on other screens the slot goes
  // to an effect, a flight or a wild card.
  const shapes = shapeAllowed(history);
  // Every second screen (and every elite or boss clear) brings a shape or a wild card near the front.
  const oddOne = wildFirst || screen % 2 === 1;
  if (ctx.rare) {
    // A RARE PICK: wild cards and, when one may come, a frame; the rest only fill what they cannot.
    order.push('wild');
    if (shapes) order.push('shape');
  } else if (wildFirst) order.push('wild');
  else if (oddOne) order.push(shapes && rng.next() < 0.5 ? 'shape' : 'wild');
  const rest = (Object.keys(weights) as DrawnCategory[]).filter((c) => !order.includes(c) && (shapes || c !== 'shape'));
  while (rest.length > 0) {
    const c = pickWeighted(rng, rest, (k) => weights[k])!;
    order.push(c);
    rest.splice(rest.indexOf(c), 1);
  }
  const cards = ctx.cards ?? 3;
  // A signature card keeps its place on the screen: the held-back ideas take what is left.
  const heldMax = Math.max(1, cards - (sigs.length > 0 ? 1 : 0));
  // Every screen has a build-defining card (BUILD_CATS): when the screen's first categories are all stat bumps and
  // rules, the first effect, flight or frame category moves up to its last card.
  const slots = cards - (order[0] === 'held' ? Math.min(ctx.held.length, heldPerScreen(ctx.held.length), heldMax) : 0);
  if (slots > 0 && order[0] !== 'held') {
    const front = order.slice(0, slots);
    if (!front.some(buildsGun)) {
      const at = order.findIndex((c, i) => i >= slots && buildsGun(c));
      if (at >= 0) { const [c] = order.splice(at, 1); order.splice(slots - 1, 0, c!); }
    }
  }
  const candidates = { held: [], sig: [], effect: [], flight: [], more: [], shape: [], wild: [] } as Record<PickCategory, PickCandidate[]>;
  candidates.held = heldTurns(ctx.held, history).map((index) => ({ cat: 'held' as const, held: ctx.held[index]!, index }));
  // The signature cards in a seeded order, the class's and the effect's taking turns (the effect's first when the last
  // one taken was the class's).
  const lastSig = [...history].reverse().find((h) => h.taken !== null && isSigId(h.taken))?.taken ?? '';
  const lastWasFx = SIG_POOL.find((o) => o.id === lastSig)?.sig?.startsWith('fx:') ?? false;
  candidates.sig = sigs.map((o) => ({ o, k: rng.next() + (o.sig!.startsWith('fx:') === lastWasFx ? 0 : 1) }))
    .sort((a, b) => b.k - a.k).map(({ o }) => ({ cat: 'sig' as const, option: o }));
  // A held-back idea comes as its own YOURS card: the pool does not offer it again.
  const heldUnits = new Set(ctx.held.flatMap((h) => h.units));
  // How often each family was shown this run: one shown SHOWN_MAX times goes to the back (offered only when nothing else is left).
  const shown = new Map<string, number>();
  for (const h of history) for (const id of new Set(h.offered)) {
    const o = PICK_BY_ID.get(id);
    if (o) shown.set(familyOf(o), (shown.get(familyOf(o)) ?? 0) + 1);
  }
  for (const cat of ['effect', 'flight', 'more', 'shape', 'wild'] as const) {
    if (cat === 'shape' && !shapes) continue;
    const opts = PICK_POOL.filter((o) => o.cat === cat && offerable(o, ctx.gun, act, ctx.perks) && !(o.units ?? []).some((u) => heldUnits.has(u))
      && historyBlock(o.id, history) === '');
    // A weighted shuffle: each option keyed by u^(1/w); a family shown SHOWN_MAX times comes last.
    // From act II a stat bump that does not suit the gun (suitsGun) comes after the ones that do.
    const off = (o: PickOption) => (cat === 'more' && act >= 2 && !suitsGun(o.id, ctx.armed ?? ctx.gun) ? 1 : 0);
    const flat = (o: PickOption) => (flattened && FLATTENERS.includes(o.id) ? FLATTEN_WEIGHT : 1);
    const keyed = opts.map((o) => ({ o, worn: (shown.get(familyOf(o)) ?? 0) >= SHOWN_MAX ? 1 : 0, off: off(o), k: Math.pow(rng.next(), 1 / Math.max(0.05, (o.weightFor?.(ctx.gun) ?? o.weight ?? 1) * flat(o))) }))
      .sort((a, b) => a.worn - b.worn || a.off - b.off || b.k - a.k);
    candidates[cat] = keyed.map(({ o }) => ({ cat, option: o }));
  }
  const worn = new Set([...shown].filter(([, n]) => n >= SHOWN_MAX).map(([f]) => f));
  return { order, candidates, heldCards: Math.min(candidates.held.length, heldPerScreen(ctx.held.length), heldMax), oddOne, worn };
}

/** YOURS cards a screen shows: two, three while four or more ideas are held (each comes up within three screens). */
export const heldPerScreen = (held: number): number => (held >= 4 ? 3 : 2);

/**
 * The held-back ideas this screen offers, in turn: never shown first (typed order), then the one shown longest
 * ago. One shown on the screen before rests a screen (unless every idea was), so with three held ideas each is
 * offered within the first two screens, and one passed over always comes back.
 */
export function heldTurns(held: readonly HeldIdea[], history: readonly PickScreen[]): number[] {
  const n = history.length;
  const lastShown = (h: HeldIdea) => { for (let k = n - 1; k >= 0; k--) if (history[k]!.offered.includes(heldId(h))) return k; return -1; };
  const idx = held.map((_, i) => i);
  const rested = idx.filter((i) => lastShown(held[i]!) !== n - 1 || n === 0);
  const pool = rested.length > 0 ? rested : idx;
  return pool.sort((a, b) => lastShown(held[a]!) - lastShown(held[b]!) || a - b);
}
