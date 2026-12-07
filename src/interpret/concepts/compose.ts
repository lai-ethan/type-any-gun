// Properties → recipe parts. A rule table from (delivery, material, element, surface,
// shape, mass, size, traits) to emitter kind + flight + rules + numbers, using ONLY
// parts that exist in src/recipe/schema.ts (checked at run time against EFFECT_KINDS,
// FLIGHT_KINDS and EMITTER_KINDS, with fallbacks, so the table survives schema churn).
// Every behaviour records the property it came from, and the sim part it WISHES existed
// when today's part is only an approximation (see WISHES).
// Pure and deterministic.

import {
  EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, LIMITS,
  type Effect, type EffectKind, type Emitter, type EmitterKind, type Flight, type Projectile, type Rule, type Trigger,
} from '../../recipe/schema';
import type { BodyPart, Delivery, Props } from './ontology';

/** How far a sprung trap reaches (m): past the sim's mine trigger distance, so what set it off is caught. */
const TRAP_RADIUS = 2.5;

/** A recipe fragment: what the concept says; the matcher's STARTER (or the previous gun) fills the rest. */
export interface Fragment {
  emitter: Partial<Emitter> & { kind: EmitterKind };
  projectile: Partial<Projectile> & { shape: Projectile['shape']; flight: Flight[] };
  rules: Rule[];
}

/** One behaviour and where it came from: `from` is 'delivery:spray', 'surface:bouncy', 'trait:smelly' ... */
export interface Behaviour { part: string; from: string; note: string; wish?: WishId }

export type WishId = 'slideFlight' | 'knockDown' | 'puddle' | 'gasCloud' | 'ignite' | 'lunge' | 'streamEmitter' | 'repelAura'
  | 'poisonDot' | 'glue' | 'blind' | 'creatureShot' | 'floatUp' | 'soundWave' | 'shatterShards' | 'eatHeal' | 'groundSlam'
  | 'webNet' | 'liftOff';

/**
 * The sim parts this engine once wished existed, each with its spec. All but webNet and liftOff
 * are real parts now (sim/matter.ts, flight 'sliding', shape 'wave', emitter 'stream', melee lunge,
 * fuel, negative gravity) and compose() uses them directly; a behaviour carries a wish only while
 * its part is still a stand-in.
 */
export const WISHES: Record<WishId, string> = {
  slideFlight: "Flight 'sliding': the shot drops to the floor (y = floor + size/2) within 0.2 s and keeps its horizontal speed with ~5%/s friction, turning only by reflecting off walls (angle in = angle out) up to 8 times; it passes through enemies (each once) applying knockDown, and ends after lifeS. Turtle shells, hockey pucks, bowling balls, ice blocks.",
  knockDown: "Effect 'knockDown' (power 0-1): the target falls over (ragdoll or tip-over pose) for 0.6 + 1.4×power s — no moving, no attacking, takes normal damage — then stands up; bosses only stagger 0.3 s. Heavy, sliding or bowling things.",
  puddle: "Effect 'puddle' (radius, durationS, power): a flat decal coloured by the shot's primary colour; enemies inside move at (1 − 0.6×power) speed and slide (keep 70% of their velocity when turning); optional tiny dps; a fire effect touching an oily puddle ignites it. Liquids, goo, poop, slime, banana peels.",
  gasCloud: "Effect 'gasCloud' (radius, durationS, power, status): a soft sphere that grows from 0.5 m to radius over 0.4 s, drifts along the shot's last velocity at 1 m/s decaying, applies its status (fear, choke dps, sleep) to enemies inside each 0.5 s, and fades; flammable clouds ignite (see ignite). Farts, smoke, perfume, spores.",
  ignite: "Rule hook: any zone/puddle/gasCloud marked flammable turns into explode(radius = its radius) + burn when a burn/explode/fire shot touches it. Farts, oil, gasoline.",
  lunge: "Melee option 'lunge' (metres): on fire the player dashes up to N m toward the enemy nearest the crosshair (within 25° and 6 m), then the swing lands; no lunge with no target. Bites, headbutts, tackles.",
  streamEmitter: "Emitter kind 'stream': like beam (held, continuous) but the stream is a chain of fast droplets with gravity that arcs and has travel time; damage per droplet; on landing each droplet may leave a puddle tick. Hoses, pee, vomit, ketchup.",
  repelAura: "Effect 'repelAura' (radius, power): while active, enemies inside radius of the player steer straight out of it (fear limited to that radius) and do not attack from inside; drawn as a coloured haze ring. Stink, garlic, holy light.",
  poisonDot: "Effect 'poison' (power, durationS): damage over time like burn, green with bubbles instead of flames, stacks to 3, does not spread fire. Venom, toxic sludge, rotten food.",
  glue: "Effect 'glue' (power): target speed × (1 − 0.5×power) per stack, 3 stacks root it for 1 s; visible blobs on the target. Sticky things: honey, gum, snot, webs.",
  blind: "Effect 'blind' (durationS): the target loses the player (wanders, its shots spread 3× wider) for durationS. Flashes, sand, smoke, pepper spray.",
  creatureShot: "Flight or effect 'critter': a creature shot that lands and becomes a short-lived companion (summonPet with lifeS 3-5 s and the shot's model) that runs at the nearest enemy and bites. Cats, rats, bees, crabs.",
  floatUp: "Allow projectile gravity below 0 (to −0.5): the shot rises slowly as it drifts. Balloons, bubbles, ghosts, lanterns.",
  soundWave: "Shot shape 'wave': an expanding arc (width grows from 0.5 m to 4 m over its life) that hits every enemy it sweeps once and pushes them. Shouts, burps, trumpets, sonic booms.",
  shatterShards: "split option 'shards': children use a shard model in the parent's colours, short life, low damage. Glass, ice, porcelain, crystals.",
  eatHeal: "Effect 'eat' (power): a melee kill or hit on a weak enemy heals the player a share of the damage dealt and plays a chomp; food payloads heal a bit more. Bites, edible ammo.",
  groundSlam: "Melee option 'slam': the hit lands on the ground at the player's feet as a ring (radius by mass), pushing and briefly stunning everything in it; airborne slams are bigger. Stomps, butt slams, belly flops, hammers.",
  webNet: "Effect 'net': roots the target in place for durationS (breakable by damage); a web decal. Nets, webs, lassos.",
  liftOff: "Effect 'liftOff' on hit: target floats up gently then drops (gravityFlip limited to the target). Balloons, bubbles.",
};

const has = (k: EffectKind) => EFFECT_KINDS.includes(k);
/** The first effect kind that exists, from a preference list (schema may be mid-edit). */
function pick(...kinds: EffectKind[]): EffectKind | undefined {
  return kinds.find(has);
}
const hasFlight = (f: Flight) => FLIGHT_KINDS.includes(f);
const emitterKind = (k: EmitterKind, fallback: EmitterKind): EmitterKind => (EMITTER_KINDS.includes(k) ? k : fallback);

interface Base { kind: EmitterKind; rate: number; count: number; spreadDeg: number; magazine: number; reloadS: number;
  kick: number; speed: number; gravity: number; lifeS: number; damage: number; size: number; note: string }

/** What each delivery fires, before the payload changes it. */
const DELIVERY_BASE: Record<Delivery, Base> = {
  launch: { kind: 'single', rate: 1.2, count: 1, spreadDeg: 0, magazine: 6, reloadS: 1.8, kick: 0.6, speed: 28, gravity: 0.7, lifeS: 3, damage: 30, size: 0.3, note: 'lobbed from a tube' },
  shoot: { kind: 'single', rate: 4, count: 1, spreadDeg: 1, magazine: 12, reloadS: 1.2, kick: 0.3, speed: 55, gravity: 0, lifeS: 2, damage: 12, size: 0.18, note: 'fired straight' },
  spray: { kind: 'spread', rate: 8, count: 6, spreadDeg: 22, magazine: 60, reloadS: 1.5, kick: 0.05, speed: 22, gravity: 0.1, lifeS: 0.35, damage: 3, size: 0.2, note: 'sprayed in a short cone' },
  cloud: { kind: 'spread', rate: 2, count: 4, spreadDeg: 30, magazine: 10, reloadS: 1.6, kick: 0.05, speed: 9, gravity: 0, lifeS: 0.6, damage: 2, size: 0.5, note: 'puffed out as a cloud' },
  stream: { kind: 'stream', rate: 14, count: 1, spreadDeg: 3, magazine: 120, reloadS: 1.6, kick: 0.02, speed: 30, gravity: 0.6, lifeS: 1, damage: 2, size: 0.12, note: 'squirted in an arcing stream' },
  beam: { kind: 'beam', rate: 10, count: 1, spreadDeg: 0, magazine: 100, reloadS: 1.5, kick: 0, speed: 60, gravity: 0, lifeS: 0.2, damage: 3, size: 0.12, note: 'a continuous ray' },
  throw: { kind: 'thrown', rate: 1.5, count: 1, spreadDeg: 0, magazine: 5, reloadS: 1.2, kick: 0.2, speed: 22, gravity: 1, lifeS: 3, damage: 25, size: 0.3, note: 'thrown by hand' },
  swing: { kind: 'melee', rate: 2, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.2, speed: 30, gravity: 0, lifeS: 0.15, damage: 30, size: 0.4, note: 'swung up close' },
  whip: { kind: 'melee', rate: 1.6, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.1, speed: 40, gravity: 0, lifeS: 0.2, damage: 22, size: 0.25, note: 'lashed out' },
  bite: { kind: 'melee', rate: 1.6, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.15, speed: 30, gravity: 0, lifeS: 0.15, damage: 35, size: 0.35, note: 'a lunging bite' },
  punch: { kind: 'melee', rate: 2.5, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.25, speed: 30, gravity: 0, lifeS: 0.15, damage: 22, size: 0.3, note: 'a punch' },
  kick: { kind: 'melee', rate: 1.8, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.3, speed: 30, gravity: 0, lifeS: 0.15, damage: 28, size: 0.35, note: 'a kick' },
  slam: { kind: 'melee', rate: 1, count: 1, spreadDeg: 0, magazine: 200, reloadS: 0.2, kick: 0.7, speed: 30, gravity: 0, lifeS: 0.15, damage: 40, size: 0.6, note: 'a ground slam' },
  trap: { kind: 'thrown', rate: 1, count: 1, spreadDeg: 0, magazine: 4, reloadS: 1.6, kick: 0.1, speed: 12, gravity: 1, lifeS: 8, damage: 35, size: 0.3, note: 'laid as a trap' },
  summon: { kind: 'single', rate: 0.5, count: 1, spreadDeg: 0, magazine: 3, reloadS: 2.5, kick: 0.1, speed: 20, gravity: 0.3, lifeS: 1.5, damage: 8, size: 0.3, note: 'called to fight for you' },
  aura: { kind: 'single', rate: 3, count: 1, spreadDeg: 0, magazine: 30, reloadS: 1.2, kick: 0.1, speed: 40, gravity: 0, lifeS: 0.6, damage: 8, size: 0.2, note: 'always around you' },
  shout: { kind: 'single', rate: 1.5, count: 1, spreadDeg: 0, magazine: 8, reloadS: 1.5, kick: 0.3, speed: 28, gravity: 0, lifeS: 0.5, damage: 14, size: 0.5, note: 'a widening wave of sound' },
  rain: { kind: 'single', rate: 1, count: 3, spreadDeg: 12, magazine: 6, reloadS: 2, kick: 0.2, speed: 30, gravity: 0, lifeS: 3, damage: 20, size: 0.3, note: 'rained from the sky' },
  roll: { kind: 'single', rate: 1.2, count: 1, spreadDeg: 0, magazine: 6, reloadS: 1.6, kick: 0.4, speed: 24, gravity: 2, lifeS: 4, damage: 26, size: 0.35, note: 'bowled along the ground' },
};

/** Hard enough to clonk with. */
const hardishEarly = (p: Props) => p.surface.includes('hard') || ['metal', 'stone', 'bone', 'wood', 'plastic', 'ice', 'crystal'].includes(p.material ?? '');

const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

export interface ComposeInput {
  delivery: Delivery;
  body?: BodyPart;
  /** The main payload; `extra` are the other payloads in a list (they add behaviours, not shape). */
  props: Props;
  extra?: Props[];
  /** Words for the payload's main noun chain ("cat", "pet", "mammal" ...), for summon choices. */
  chain?: string[];
  count?: number;
  /** The verb's own traits ("tickle" → funny, dizzy). */
  verbProps?: Props;
  /**
   * The facts each typed describing word brought ("melted" → surface:sticky, trait:stretchy), as `from` keys
   * ('trait:x', 'element:x', 'surface:x', 'material:x'). Every typed word (the noun and each of these) brings
   * at most ONE intrinsic behaviour: fire burns, ice freezes, heavy knocks back, bees sting.
   */
  typed?: string[][];
}

/** A `from` key's fact, without its value detail ("trait:alive" stays, "mass:4" → "mass"). */
const factKey = (from: string): string => from;
/** How strongly a fact says what the thing does, for picking a word's one behaviour (generic life and shape last). */
const SIGNATURE_TRAITS = new Set(['explosive', 'magnetic', 'party', 'love', 'smoky', 'healing', 'transform', 'shrinking', 'growing',
  'returning', 'seeking', 'spinning', 'stretchy', 'sleepy', 'dizzy', 'cursed', 'valuable', 'lucky', 'angry', 'ghostly', 'stinging',
  'venomous', 'toxic', 'blinding', 'cold', 'spicy', 'floaty']);
/** Surfaces that say what a thing does when it lands (a ball bounces, a peel slips, glue sticks, glass shatters). */
const ACTIVE_SURFACES = new Set(['bouncy', 'slippery', 'sticky', 'brittle', 'sharp', 'spiky']);
function intrinsicRank(from: string, prio: number): number {
  const [kind, what] = from.split(':') as [string, string];
  if (kind === 'trait' && what === 'party') return prio + 40;
  if (kind === 'trait' && what === 'explosive') return prio + 25;
  if (kind === 'element' && what !== 'dark' && what !== 'magic') return prio + 20;
  if (kind === 'surface' && ACTIVE_SURFACES.has(what)) return prio + 12;
  if (kind === 'trait' && SIGNATURE_TRAITS.has(what)) return prio + 10;
  if (kind === 'trait' && (what === 'alive' || what === 'hot' || what === 'gross' || what === 'funny' || what === 'loud' || what === 'cute' || what === 'sweet' || what === 'hatching' || what === 'musical')) return prio - 10;
  if (kind === 'shape' || kind === 'size' || kind === 'chain') return prio - 10;
  return prio;
}

export interface Composed { fragment: Fragment; behaviours: Behaviour[]; wishes: WishId[] }

interface RuleDraft { trigger: Trigger; kind: EffectKind; power: number; radius?: number; durationS?: number; count?: number; everyS?: number; fuel?: 1; prio: number; from: string; note: string; wish?: WishId }

/** Properties → a schema-legal recipe fragment and the behaviours it carries. */
export function compose(input: ComposeInput): Composed {
  const { delivery, props } = input;
  const all: Props[] = [props, ...(input.extra ?? [])];
  const t = (x: string) => all.some((p) => p.traits.includes(x as never)) || Boolean(input.verbProps?.traits.includes(x as never));
  const tMain = (x: string) => props.traits.includes(x as never) || Boolean(input.verbProps?.traits.includes(x as never));
  const surf = (x: string) => all.some((p) => p.surface.includes(x as never));
  const elem = (x: string) => all.some((p) => p.element === x) || input.verbProps?.element === x;
  const mat = (x: string) => props.material === x;
  const size = props.size ?? 3;
  const mass = props.mass ?? 3;
  const melee = ['swing', 'whip', 'bite', 'punch', 'kick', 'slam'].includes(delivery);

  const base = { ...DELIVERY_BASE[delivery] };
  const behaviours: Behaviour[] = [{ part: `emitter:${base.kind}`, from: `delivery:${delivery}`, note: base.note }];
  const flights: Flight[] = [];
  const rules: RuleDraft[] = [];
  const addFlight = (f: Flight, from: string, note: string, wish?: WishId) => {
    if (!hasFlight(f) || flights.includes(f)) return;
    // A floor-sliding shot already rebounds off walls: it does not also bounce.
    if (f === 'bouncing' && flights.includes('sliding')) return;
    flights.push(f);
    behaviours.push({ part: `flight:${f}`, from, note, wish });
  };
  const addRule = (r: Omit<RuleDraft, 'kind'> & { kinds: EffectKind[] }) => {
    const kind = pick(...r.kinds);
    if (!kind) return;
    const same = rules.find((x) => x.kind === kind && x.trigger === r.trigger);
    if (same) { same.power = Math.max(same.power, r.power); same.prio = Math.max(same.prio, r.prio); return; }
    rules.push({ ...r, kind });
  };
  const note = (part: string, from: string, n: string, wish?: WishId) => behaviours.push({ part, from, note: n, wish });

  // ── numbers from size and mass ──
  const sizeMul = [0.45, 0.7, 1, 1.5, 2.2][size - 1]!;
  const massMul = [0.6, 0.8, 1, 1.25, 1.6][mass - 1]!;
  let { rate, damage, speed, gravity, lifeS, kick, count, spreadDeg, magazine } = base;
  let shotSize = base.size * sizeMul;
  if (!melee && delivery !== 'beam') {
    damage *= massMul;
    rate /= Math.sqrt(massMul);
    speed /= Math.sqrt(massMul);
    if (delivery === 'launch' || delivery === 'throw' || delivery === 'roll') gravity = gravity * massMul;
    kick = kick * massMul;
  } else if (melee) {
    damage *= massMul;
    rate /= Math.sqrt(massMul);
  }
  if (mass >= 4 && !melee && delivery !== 'beam' && delivery !== 'cloud' && delivery !== 'spray') note('stat:heavy', `mass:${mass}`, 'heavy: slow, hard-hitting, drops fast');
  if (input.count && input.count > 1 && !melee) {
    count = Math.min(LIMITS.count[1], input.count);
    spreadDeg = Math.max(spreadDeg, Math.min(30, 4 + count * 2));
    damage /= Math.sqrt(count);
    note('emitter:count', `count:${count}`, `${count} at once`);
  }

  // A gas cloud's status: stink or fear makes them flee, sleepy makes them drowsy, the rest chokes.
  const cloudStatus = elem('stink') || t('smelly') || t('scary') ? 2 : t('sleepy') ? 3 : 1;
  const fuel: { fuel?: 1 } = t('flammable') ? { fuel: 1 } : {};
  let lunge = 0;
  let wave = false;

  // ── delivery rules ──
  switch (delivery) {
    case 'cloud':
      addRule({ trigger: 'onExpire', kinds: ['gasCloud', 'zone'], power: 0.3, radius: clamp(2 + size * 0.6, LIMITS.radius), durationS: 4, count: cloudStatus, ...fuel, prio: 9, from: 'delivery:cloud', note: 'hangs in the air as a lingering cloud' });
      break;
    case 'spray':
      if (mat('gas') || mat('smoke') || props.shape === 'cloud') {
        addRule({ trigger: 'onExpire', kinds: ['gasCloud', 'zone'], power: 0.25, radius: 2.5, durationS: 3, count: cloudStatus, ...fuel, prio: 9, from: `material:${props.material ?? 'gas'}`, note: 'the spray hangs as a lingering cloud' });
      }
      break;
    case 'stream':
      note('emitter:stream', 'delivery:stream', 'a held, arcing stream of droplets');
      break;
    case 'bite':
      addRule({ trigger: 'onHit', kinds: ['eat', 'leech'], power: 0.5, prio: 10, from: 'delivery:bite', note: 'every bite heals you a little' });
      lunge = 3;
      note('emitter:lunge', 'delivery:bite', 'you lunge forward to bite');
      break;
    case 'punch':
      addRule({ trigger: 'onHit', kinds: ['push'], power: 0.5, radius: 1.5, prio: 8, from: 'delivery:punch', note: 'knocks them back' });
      if (input.body === 'head') {
        addRule({ trigger: 'onHit', kinds: ['stunDance', 'slowEnemies', 'freeze'], power: 0.4, prio: 7, from: 'body:head', note: 'a headbutt leaves them seeing stars' });
        lunge = 2;
        note('emitter:lunge', 'body:head', 'you lunge in head first');
      }
      break;
    case 'kick':
      addRule({ trigger: 'onHit', kinds: ['knockDown', 'launchEnemy'], power: 0.5, prio: 8, from: 'delivery:kick', note: 'kicks them off their feet' });
      addRule({ trigger: 'onHit', kinds: ['push'], power: 0.4, radius: 1.5, prio: 7, from: 'delivery:kick', note: 'and sends them back' });
      break;
    case 'slam':
      addRule({ trigger: 'onHit', kinds: ['slam', 'push'], power: 0.7, radius: clamp(2 + mass * 0.6, LIMITS.radius), prio: 9, from: 'delivery:slam', note: 'a shockwave knocks over everything around' });
      break;
    case 'whip':
      addRule({ trigger: 'onHit', kinds: ['yank', 'pull'], power: 0.4, prio: 8, from: 'delivery:whip', note: 'drags them to you' });
      break;
    case 'trap':
      addFlight('sticky', 'delivery:trap', 'waits on the floor until something walks by');
      // A slippery thing on the floor is what you slip on.
      if (surf('slippery')) addRule({ trigger: 'onHit', kinds: ['knockDown', 'push'], power: 0.5, prio: 9, from: 'surface:slippery', note: 'they step on it and go flying' });
      break;
    case 'rain':
      addFlight('airdrop', 'delivery:rain', 'falls from the sky');
      break;
    case 'roll':
      addFlight('sliding', 'delivery:roll', 'rolls along the floor, off the walls, bowling them over');
      break;
    case 'shout':
      wave = true;
      note('shape:wave', 'delivery:shout', 'a widening wave of sound sweeps through and shoves everyone');
      addRule({ trigger: 'onHit', kinds: ['push'], power: 0.4, radius: 2, prio: 2, from: 'delivery:shout', note: 'and shoves everyone back' });
      break;
    case 'summon': {
      const chain = input.chain ?? [];
      const mech = tMain('mechanical');
      const flyer = tMain('flying');
      const kinds: EffectKind[] = mech ? (flyer ? ['summonDrone', 'summonTurret', 'summonPet'] : ['summonTurret', 'summonDrone', 'summonPet'])
        : props.traits.includes('ghostly') ? ['summonOrbs', 'summonPet'] : ['summonPet', 'summonDrone'];
      addRule({ trigger: 'onFire', kinds, power: clamp(0.3 + (mass - 3) * 0.1, LIMITS.power), durationS: 10, everyS: 2, prio: 10,
        from: chain.length ? `chain:${chain[0]}` : 'trait:alive', note: mech ? 'it builds a machine that fights for you' : 'it comes to fight for you' });
      break;
    }
    default: break;
  }

  // ── what the payload is ──
  const hardish = surf('hard') || mat('metal') || mat('stone') || mat('bone') || mat('wood') || mat('plastic') || mat('ice') || mat('crystal');
  const fluid = mat('liquid') || mat('goo');
  const gas = mat('gas') || mat('smoke') || props.shape === 'cloud';
  const thrownLike = !melee && delivery !== 'beam' && delivery !== 'cloud' && delivery !== 'aura';

  // Slides: a hard, smooth, flat or round thing skids along the floor and bowls things over.
  if (thrownLike && delivery !== 'trap' && surf('slippery') && hardish && (props.shape === 'disc' || props.shape === 'slab' || props.shape === 'ball' || props.shape === 'box')) {
    gravity = Math.max(gravity, 1.6);
    speed = Math.max(speed, 26);
    lifeS = Math.max(lifeS, 4);
    addFlight('sliding', 'surface:slippery', 'slides along the ground, off the walls, and knocks over whatever it hits');
  }
  if (surf('bouncy') && thrownLike) addFlight('bouncing', 'surface:bouncy', 'bounces off walls and floors');
  if (thrownLike && t('hopping')) addFlight('bouncing', 'trait:hopping', 'hops along');
  if ((surf('sharp') || props.shape === 'blade') && !melee && delivery !== 'beam') addFlight('piercing', surf('sharp') ? 'surface:sharp' : 'shape:blade', 'cuts through enemies');
  if (melee && surf('sharp')) { damage *= 1.15; note('stat:damage', 'surface:sharp', 'a sharp edge cuts deep'); }
  else if (melee && hardishEarly(props) && delivery === 'swing') addRule({ trigger: 'onHit', kinds: ['push'], power: 0.35, radius: 1.5, prio: 5, from: `material:${props.material ?? 'hard'}`, note: 'a blunt clonk that knocks them back' });
  if (surf('spiky')) addRule({ trigger: 'onHit', kinds: ['mark'], power: 0.4, prio: 6, from: 'surface:spiky', note: 'spikes leave wounds that take extra damage' });
  // Only a thing made to break (glass, ice, crystal) shatters by nature; a brittle taco is just a taco.
  if (surf('brittle') && !gas && !fluid && (mat('glass') || mat('ice') || mat('crystal'))) addRule({ trigger: 'onHit', kinds: ['shatter', 'split'], power: 0.4, count: 4, prio: 6, from: 'surface:brittle', note: 'shatters into shards' });
  if (surf('sticky') && !melee) addRule({ trigger: 'onHit', kinds: ['glue', 'slowEnemies'], power: 0.4, radius: 1.5, durationS: 3, prio: 7, from: 'surface:sticky', note: 'sticks to them and gums them up' });
  if (surf('slippery') && !hardish && !gas && !tMain('alive')) {
    addRule({ trigger: 'onExpire', kinds: ['puddle', 'slowEnemies'], power: 0.5, radius: 2.5, durationS: 4, ...fuel, prio: 7, from: 'surface:slippery', note: 'leaves a slippery puddle they slide in' });
  }
  if (surf('soft') && !surf('sticky') && !gas && !fluid) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.2, radius: 1, prio: 3, from: 'surface:soft', note: 'bonks them back softly' });
  if (surf('fluffy') && !t('alive')) addRule({ trigger: 'onHit', kinds: ['slowEnemies'], power: 0.3, radius: 1.5, durationS: 2, prio: 3, from: 'surface:fluffy', note: 'smothers them in fluff' });
  if (surf('rough') && !melee) { damage *= 1.1; note('stat:damage', 'surface:rough', 'rough and scraping'); }

  if (mass >= 4 && !melee && !gas && delivery !== 'beam') addRule({ trigger: 'onHit', kinds: ['push'], power: clamp(0.2 + (mass - 3) * 0.2, LIMITS.power), radius: 1.5, prio: 6, from: `mass:${mass}`, note: 'the weight knocks them back' });
  if (mass >= 5 && size >= 4 && !gas) addRule({ trigger: 'onHit', kinds: ['knockDown', 'launchEnemy'], power: 0.6, prio: 5, from: `size:${size}`, note: 'so big it flattens them' });
  if (melee && mass >= 4) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.5, radius: 2, prio: 6, from: `mass:${mass}`, note: 'a heavy swing that sends them flying' });
  if (mass <= 1 && (t('floaty') || t('flying')) && thrownLike && !t('alive')) {
    gravity = -0.15; speed = Math.min(speed, 14);
    note('stat:gravity', 'trait:floaty', 'floats up as it drifts');
    addRule({ trigger: 'onHit', kinds: ['gravityFlip'], power: 0.4, radius: 1.5, prio: 5, from: 'trait:floaty', note: 'lifts them off their feet' });
  }

  // Elements.
  if (elem('fire') || mat('fire') || t('hot')) addRule({ trigger: 'onHit', kinds: ['burn'], power: 0.5, prio: 8, from: elem('fire') ? 'element:fire' : mat('fire') ? 'material:fire' : 'trait:hot', note: 'sets them on fire' });
  if (elem('ice') || t('cold')) addRule({ trigger: 'onHit', kinds: ['freeze'], power: 0.4, prio: 8, from: elem('ice') ? 'element:ice' : 'trait:cold', note: 'freezes them' });
  if (elem('shock')) addRule({ trigger: 'onHit', kinds: ['shock'], power: 0.5, prio: 8, from: 'element:shock', note: 'electricity jumps to nearby enemies' });
  if (elem('poison') || t('toxic') || t('venomous') || t('stinging')) addRule({ trigger: 'onHit', kinds: ['poison', 'zone'], power: 0.4, radius: 1.5, durationS: 4, prio: 7, from: elem('poison') ? 'element:poison' : t('toxic') ? 'trait:toxic' : t('venomous') ? 'trait:venomous' : 'trait:stinging', note: 'poisons them' });
  if (elem('acid')) {
    addRule({ trigger: 'onHit', kinds: ['zone'], power: 0.35, radius: 1.5, durationS: 3, prio: 7, from: 'element:acid', note: 'leaves a burning acid splash' });
    addRule({ trigger: 'onHit', kinds: ['mark'], power: 0.3, prio: 5, from: 'element:acid', note: 'eats through armour' });
  }
  if (elem('holy')) addRule({ trigger: 'onKill', kinds: ['heal', 'leech'], power: 0.3, prio: 6, from: 'element:holy', note: 'blessed: kills heal you' });
  if (elem('dark')) addRule({ trigger: 'onHit', kinds: ['leech'], power: 0.3, prio: 6, from: 'element:dark', note: 'drains their life into you' });
  if (elem('magic')) addFlight('homing', 'element:magic', 'magic finds its target');
  if (elem('radiation')) addRule({ trigger: 'onHit', kinds: ['zone'], power: 0.3, radius: 2.5, durationS: 4, prio: 7, from: 'element:radiation', note: 'leaves a glowing radioactive patch' });
  if (elem('water') && fluid) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.3, radius: 1.5, prio: 4, from: 'element:water', note: 'the splash shoves them back' });
  if (elem('wind')) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.6, radius: 3, prio: 7, from: 'element:wind', note: 'a gust blows them away' });
  if ((elem('sound') || mat('sound')) && delivery !== 'shout') {
    if (thrownLike && delivery !== 'stream') { wave = true; note('shape:wave', 'element:sound', 'travels as a widening sound wave'); }
    addRule({ trigger: 'onHit', kinds: ['push'], power: 0.5, radius: 2, prio: 7, from: 'element:sound', note: 'the noise knocks them back' });
  }
  if (elem('stink') && delivery !== 'cloud' && !(delivery === 'spray' && gas)) addRule({ trigger: delivery === 'aura' ? 'always' : 'onHit', kinds: ['repelAura', 'fear'], power: 0.5, radius: delivery === 'aura' ? 4 : 3, durationS: 3, prio: 9, from: 'element:stink', note: 'smells so bad enemies get out of there' });

  // Materials.
  if (gas && delivery !== 'cloud' && delivery !== 'spray') addRule({ trigger: 'onExpire', kinds: ['gasCloud', 'zone'], power: 0.25, radius: 2.5, durationS: 3, count: cloudStatus, ...fuel, prio: 8, from: `material:${props.material ?? 'gas'}`, note: 'lingers as a cloud where it lands' });
  if (mat('paper') || mat('cloth')) { damage *= 0.7; rate *= 1.3; addRule({ trigger: 'onHit', kinds: ['mark'], power: 0.2, prio: 3, from: `material:${props.material}`, note: mat('paper') ? 'flutters and gives paper cuts' : 'soft cloth wraps them up' }); }
  if (mat('metal') && !melee) { damage *= 1.15; note('stat:damage', 'material:metal', 'solid metal hits hard'); }
  if (mat('energy') && !melee) { speed *= 1.3; note('stat:speed', 'material:energy', 'pure energy flies fast'); }
  if (mat('shadow')) addFlight('phasing', 'material:shadow', 'slips through walls');
  if (mat('light') || t('blinding')) addRule({ trigger: 'onHit', kinds: ['blind', 'slowEnemies'], power: 0.4, radius: 2, durationS: 2, prio: 6, from: mat('light') ? 'material:light' : 'trait:blinding', note: 'dazzles them blind' });
  if (mat('smoke') || t('smoky')) addRule({ trigger: 'onExpire', kinds: ['blind', 'slowEnemies'], power: 0.3, radius: 3, durationS: 2, prio: 5, from: mat('smoke') ? 'material:smoke' : 'trait:smoky', note: 'leaves smoke that blinds them' });
  if (mat('goo') && !surf('sticky') && !melee) addRule({ trigger: 'onHit', kinds: ['glue', 'slowEnemies'], power: 0.35, radius: 1.5, durationS: 3, prio: 6, from: 'material:goo', note: 'gums them up' });
  if (fluid && delivery === 'stream') addRule({ trigger: 'onExpire', kinds: ['puddle', 'slowEnemies'], power: 0.3, radius: 1.5, durationS: 3, ...fuel, prio: 5, from: `material:${props.material ?? 'liquid'}`, note: 'leaves puddles' });

  // Life.
  if (tMain('alive') && delivery !== 'summon' && !melee && thrownLike) {
    addFlight('homing', 'trait:alive', 'runs at the nearest enemy by itself');
    if (['launch', 'throw', 'shoot', 'roll', 'rain'].includes(delivery)) addRule({ trigger: 'onExpire', kinds: ['critter', 'summonPet'], power: 0.5, durationS: 4, prio: 8, from: 'trait:alive', note: 'lands and keeps biting as a little critter' });
  }
  if (tMain('biting') && delivery !== 'bite' && delivery !== 'summon') addRule({ trigger: 'onHit', kinds: ['mark'], power: 0.3, prio: 5, from: 'trait:biting', note: 'bites, leaving them open to more damage' });
  if (t('flying') && thrownLike && tMain('alive')) { gravity = 0; note('stat:gravity', 'trait:flying', 'flies'); }
  if (t('swarm') && !melee && delivery !== 'beam' && delivery !== 'summon') {
    count = Math.max(count, Math.min(LIMITS.count[1], 3 + (input.count ?? 0)));
    spreadDeg = Math.max(spreadDeg, 14);
    shotSize *= 0.7;
    damage /= 1.6;
    note('emitter:count', 'trait:swarm', 'comes as a swarm');
  }
  if (t('fast')) { speed *= 1.4; rate *= 1.15; addFlight('accelerating', 'trait:fast', 'picks up speed'); }
  if (t('slow')) { speed *= 0.65; damage *= 1.2; note('stat:speed', 'trait:slow', 'slow but hits harder'); }
  if (t('seeking')) addFlight('homing', 'trait:seeking', 'seeks out enemies');
  if (t('returning')) addFlight('boomerang', 'trait:returning', 'comes back to you');
  if (t('ghostly')) addFlight('phasing', 'trait:ghostly', 'passes through walls');
  if (t('spinning') && !melee) addRule({ trigger: 'onHit', kinds: ['ricochet'], power: 0.5, prio: 4, from: 'trait:spinning', note: 'spins off toward the next enemy' });

  // Character.
  if (t('explosive')) {
    addRule({ trigger: 'onHit', kinds: ['explode'], power: 0.6, radius: clamp(1.5 + size * 0.6, LIMITS.radius), prio: 10, from: 'trait:explosive', note: 'explodes' });
    if (!melee) addRule({ trigger: 'onExpire', kinds: ['explode'], power: 0.6, radius: clamp(1.5 + size * 0.6, LIMITS.radius), prio: 9, from: 'trait:explosive', note: 'explodes when it lands' });
  }
  if (t('flammable') && (elem('fire') || mat('fire') || t('hot'))) addRule({ trigger: 'onHit', kinds: ['explode'], power: 0.5, radius: 3, prio: 9, from: 'trait:flammable', note: 'it is flammable and on fire: it goes up in a fireball' });
  else if (t('flammable')) note('fuel', 'trait:flammable', 'flammable: fire sets its clouds and puddles off');
  if (t('magnetic')) addRule({ trigger: 'onHit', kinds: ['pull'], power: 0.5, radius: 4, prio: 7, from: 'trait:magnetic', note: 'pulls enemies together' });
  if (t('scary')) addRule({ trigger: 'onHit', kinds: ['fear'], power: 0.4, durationS: 2, prio: 6, from: 'trait:scary', note: 'scares them off' });
  if (t('smelly') && !elem('stink')) addRule({ trigger: 'onHit', kinds: ['repelAura', 'fear'], power: 0.35, radius: 2.5, durationS: 2, prio: 6, from: 'trait:smelly', note: 'the smell makes them back away' });
  if (t('gross') && !t('smelly') && !elem('stink')) addRule({ trigger: 'onHit', kinds: ['slowEnemies'], power: 0.3, radius: 1.5, durationS: 2, prio: 4, from: 'trait:gross', note: 'so gross they gag and slow down' });
  if (t('love')) addRule({ trigger: 'onHit', kinds: ['charm'], power: 0.5, prio: 7, from: 'trait:love', note: 'charms them onto your side' });
  else if (t('cute') && !t('scary')) addRule({ trigger: 'onHit', kinds: ['charm'], power: 0.3, prio: 4, from: 'trait:cute', note: 'too cute to fight: charms them' });
  if (t('sweet') && !t('love') && !t('cute')) addRule({ trigger: 'onHit', kinds: ['charm'], power: 0.25, prio: 3, from: 'trait:sweet', note: 'so sweet they forget to fight' });
  if (t('spicy') && !elem('fire')) addRule({ trigger: 'onHit', kinds: ['burn'], power: 0.4, prio: 7, from: 'trait:spicy', note: 'so spicy it burns' });
  if (t('sour')) addRule({ trigger: 'onHit', kinds: ['slowEnemies'], power: 0.3, radius: 1, durationS: 2, prio: 3, from: 'trait:sour', note: 'so sour they pucker up and slow down' });
  if (t('sleepy')) addRule({ trigger: 'onHit', kinds: ['slowEnemies', 'slowTime'], power: 0.5, radius: 2, durationS: 3, prio: 6, from: 'trait:sleepy', note: 'makes them drowsy' });
  if (t('dizzy')) addRule({ trigger: 'onHit', kinds: ['stunDance', 'slowEnemies'], power: 0.4, prio: 6, from: 'trait:dizzy', note: 'leaves them dizzy' });
  if (t('musical')) addRule({ trigger: 'onHit', kinds: ['stunDance', 'slowEnemies'], power: 0.4, prio: 6, from: 'trait:musical', note: 'they cannot help dancing' });
  // At most one confetti rule (C12): a party thing's kills, else a funny thing's hits.
  if (t('funny') && !t('party')) addRule({ trigger: 'onHit', kinds: ['confetti'], power: 0.3, prio: 2, from: 'trait:funny', note: 'a silly burst on every hit' });
  if (t('party')) addRule({ trigger: 'onKill', kinds: ['confetti'], power: 0.6, prio: 2, from: 'trait:party', note: 'kills end in confetti' });
  if (t('loud') && delivery !== 'shout') addRule({ trigger: 'onHit', kinds: ['push'], power: 0.25, radius: 2, prio: 3, from: 'trait:loud', note: 'so loud it knocks them back' });
  if (t('angry')) { rate *= 1.2; addRule({ trigger: 'onKill', kinds: ['rampDamage', 'damageBoost'], power: 0.3, prio: 4, from: 'trait:angry', note: 'gets angrier with every kill' }); }
  if (t('cursed')) addRule({ trigger: 'onHit', kinds: ['mark'], power: 0.5, prio: 6, from: 'trait:cursed', note: 'curses them to take more damage' });
  if (t('healing')) addRule({ trigger: 'onHit', kinds: ['leech'], power: 0.4, prio: 7, from: 'trait:healing', note: 'heals you as it hits' });
  if (t('edible') && (delivery === 'bite')) addRule({ trigger: 'onHit', kinds: ['eat', 'leech'], power: 0.6, prio: 10, from: 'trait:edible', note: 'you eat it: heals you' });
  // Gold, a gem: what it is made of is its look (the owner: a material brings no effect nobody asked for).
  if (t('lucky')) addRule({ trigger: 'onKill', kinds: ['luck'], power: 0.4, prio: 3, from: 'trait:lucky', note: 'lucky: enemies drop more' });
  if (t('growing')) addRule({ trigger: 'onFire', kinds: ['grow'], power: 0.5, prio: 5, from: 'trait:growing', note: 'grows as it flies' });
  if (t('shrinking')) addRule({ trigger: 'onHit', kinds: ['shrink'], power: 0.5, prio: 6, from: 'trait:shrinking', note: 'shrinks them' });
  if (t('transform')) addRule({ trigger: 'onHit', kinds: ['polymorph', 'shrink'], power: 0.5, prio: 7, from: 'trait:transform', note: 'turns them into a harmless critter' });
  if (t('hatching') && !melee) addRule({ trigger: 'onExpire', kinds: ['critter', 'summonPet'], power: 0.3, durationS: 4, prio: 4, from: 'trait:hatching', note: 'hatches a little critter where it lands' });
  if (t('stretchy')) addRule({ trigger: 'onHit', kinds: ['yank', 'pull'], power: 0.3, prio: 4, from: 'trait:stretchy', note: 'snaps back and drags them along' });
  if (t('glowing') && !mat('light')) addRule({ trigger: 'onHit', kinds: ['reveal'], power: 0.3, everyS: 4, prio: 2, from: 'trait:glowing', note: 'lights them up' });
  if (t('tough') && melee) { damage *= 1.1; note('stat:damage', 'trait:tough', 'tough'); }
  if (props.shape === 'creature' && !tMain('alive') && thrownLike) addFlight('homing', 'shape:creature', 'scuttles toward them');
  if (props.shape === 'ring' && thrownLike && !flights.includes('boomerang')) addRule({ trigger: 'onHit', kinds: ['ricochet'], power: 0.4, prio: 2, from: 'shape:ring', note: 'rings off to another enemy' });
  if (props.shape === 'slab' && thrownLike) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.3, radius: 1.5, prio: 2, from: 'shape:slab', note: 'flat and blunt: shoves them' });
  if (props.shape === 'shard' && thrownLike && !flights.includes('piercing')) addFlight('piercing', 'shape:shard', 'a pointed shard pierces through');

  // Aura: the strongest area effect is always on around the player.
  if (delivery === 'aura') {
    const area = rules.filter((r) => ['repelAura', 'fear', 'slowEnemies', 'zone', 'burn', 'freeze', 'push', 'charm', 'stunDance', 'poison', 'blind', 'glue'].includes(r.kind)).sort((a, b) => b.prio - a.prio)[0];
    if (area) {
      area.trigger = 'always';
      area.radius = Math.max(area.radius ?? 3, 3.5);
      note(`rule:always:${area.kind}`, area.from, 'hangs around you all the time');
    } else addRule({ trigger: 'always', kinds: ['slowEnemies'], power: 0.3, radius: 4, durationS: 1, prio: 8, from: 'delivery:aura', note: 'enemies near you slow down' });
  }

  // A trap springs when something comes near (the sim expires a stuck shot then): what it does on a hit,
  // it does to everything around it when it goes off.
  if (delivery === 'trap') {
    for (const r of rules) if (r.trigger === 'onHit') { r.trigger = 'onExpire'; r.radius = Math.max(r.radius ?? 0, TRAP_RADIUS); }
  }

  // A payload whose properties changed nothing gets one honest behaviour from its strongest fact.
  const PAYLOAD_FROM = /^(surface|trait|element|material|mass|size|shape|chain):/;
  const fromPayload = (b: { from: string }) => PAYLOAD_FROM.test(b.from);
  if (!behaviours.some((b) => b.part.startsWith('flight:') && fromPayload(b)) && !rules.some(fromPayload) && (props.shape || props.material)) {
    if (hardish) addRule({ trigger: 'onHit', kinds: ['push'], power: 0.3, radius: 1.2, prio: 1, from: `material:${props.material ?? 'hard'}`, note: 'solid: knocks them back' });
    else if (fluid) addRule({ trigger: 'onExpire', kinds: ['puddle', 'slowEnemies'], power: 0.3, radius: 2, durationS: 3, ...fuel, prio: 1, from: `material:${props.material ?? 'liquid'}`, note: 'splashes into a puddle' });
    else addRule({ trigger: 'onHit', kinds: ['push'], power: 0.2, radius: 1, prio: 1, from: `shape:${props.shape ?? 'blob'}`, note: 'thumps them back' });
  }

  // ── one intrinsic behaviour per typed noun ──
  // The payload's own facts (not the delivery's, the verb's or the body's) are grouped by the word that brought
  // them; the noun keeps only its strongest behaviour (a rule or a flight).
  {
    const groups = [...(input.typed ?? []), ...(input.verbProps ? [[...input.verbProps.traits.map((x) => `trait:${x}`), ...(input.verbProps.element ? [`element:${input.verbProps.element}`] : [])]] : [])];
    const groupOf = (from: string): number => {
      const i = groups.findIndex((g) => g.includes(factKey(from)));
      return i;
    };
    const best = new Map<number, { rank: number; rule?: RuleDraft; flight?: Flight }>();
    const payloadFlights = behaviours.filter((b) => b.part.startsWith('flight:') && PAYLOAD_FROM.test(b.from));
    const free = (r: RuleDraft) => !PAYLOAD_FROM.test(r.from) || r.kind.startsWith('summon');
    for (const r of rules) {
      if (free(r)) continue;
      const g = groupOf(r.from), rank = intrinsicRank(r.from, r.prio);
      const cur = best.get(g);
      if (!cur || rank > cur.rank) best.set(g, { rank, rule: r });
    }
    for (const b of payloadFlights) {
      const g = groupOf(b.from), rank = intrinsicRank(b.from, 7);
      const cur = best.get(g);
      if (!cur || rank > cur.rank) best.set(g, { rank, flight: b.part.slice('flight:'.length) as Flight });
    }
    // A describing word typed with it says what it does ("explosive", "melted"): those are kept as said; the
    // noun's own facts (group -1) give it its one obvious behaviour.
    const keepRules = new Set([...best.values()].map((x) => x.rule).filter(Boolean));
    const keepFlights = new Set([...best.values()].map((x) => x.flight).filter(Boolean));
    for (let i = rules.length - 1; i >= 0; i--) if (!free(rules[i]!) && groupOf(rules[i]!.from) < 0 && !keepRules.has(rules[i]!)) rules.splice(i, 1);
    for (const b of payloadFlights) {
      const f = b.part.slice('flight:'.length) as Flight;
      if (keepFlights.has(f) || groupOf(b.from) >= 0) continue;
      // A flight another (kept) fact also gives stays.
      if (behaviours.some((o) => o !== b && o.part === b.part && !payloadFlights.includes(o))) continue;
      flights.splice(flights.indexOf(f), 1);
      behaviours.splice(behaviours.indexOf(b), 1);
    }
  }

  // ── assemble ──
  rules.sort((a, b) => b.prio - a.prio);
  const kept = rules.slice(0, LIMITS.maxRules);
  for (const r of kept) behaviours.push({ part: `rule:${r.trigger}:${r.kind}`, from: r.from, note: r.note, wish: r.wish });
  const outRules: Rule[] = kept.map((r) => {
    const effect: Effect = {
      kind: r.kind, power: round(clamp(r.power, LIMITS.power)), radius: round(clamp(r.radius ?? 3, LIMITS.radius)),
      durationS: round(clamp(r.durationS ?? 2, LIMITS.durationS)), count: Math.round(clamp(r.count ?? 1, LIMITS.effectCount)),
      ...(r.fuel && (r.kind === 'puddle' || r.kind === 'gasCloud') ? { fuel: 1 as const } : {}),
    };
    return { trigger: r.trigger, effect, everyS: round(clamp(r.everyS ?? 1, LIMITS.everyS)) };
  });
  const flight: Flight[] = flights.length ? flights : ['straight'];
  const kind = emitterKind(base.kind, 'single');
  const shape: Projectile['shape'] = wave ? 'wave' : props.shape === 'disc' || props.shape === 'ring' ? 'disc'
    : props.shape === 'shard' || props.shape === 'blade' || props.shape === 'cone' ? 'shard'
      : props.shape === 'box' || props.shape === 'slab' ? 'cube' : 'sphere';
  const fragment: Fragment = {
    emitter: {
      kind, rate: round(clamp(rate, LIMITS.rate)), count: Math.round(clamp(count, LIMITS.count)), spreadDeg: round(clamp(spreadDeg, LIMITS.spreadDeg)),
      magazine: Math.round(clamp(magazine, LIMITS.magazine)), reloadS: round(clamp(base.reloadS, LIMITS.reloadS)), kick: round(clamp(kick, LIMITS.kick)),
      ...(kind === 'charge' ? { chargeS: 1 } : {}),
      ...(kind === 'melee' && lunge > 0 ? { lunge } : {}),
      // 'laid as a trap' is true only of a real trap emitter (sim/traps.ts).
      ...(delivery === 'trap' ? { trap: 1 as const } : {}),
    },
    projectile: {
      shape, glyph: '', speed: round(clamp(speed, LIMITS.speed)), size: round(clamp(shotSize, LIMITS.size)), gravity: round(clamp(gravity, LIMITS.gravity)),
      lifeS: round(clamp(lifeS, LIMITS.lifeS)), damage: round(clamp(damage, LIMITS.damage), 1), flight,
    },
    rules: outRules,
  };
  const wishes = [...new Set(behaviours.map((b) => b.wish).filter((w): w is WishId => Boolean(w)))];
  return { fragment, behaviours, wishes };
}
