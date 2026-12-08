// SIGNATURE cards: changes that deepen what the typed gun IS instead of flattening it into the generic stack (the
// judge's round: a fridge, a spider, a cat and a rubber chicken all ended as the same Homing + Pierce + Through walls
// + Bounce + Split gun, "not recognisably a fridge"). They are made by rule from the start gun, never per noun:
//
//   handling class   what the start gun's numbers and frame say it is (handlingClass): heavy, swarm, long-thin, tiny,
//                    round-lobbed, big, plain pistol, shotgun, smg, sniper, charge, melee, beam, launcher, twin. A
//                    typed thing gets its class from the nature its numbers came from (interpret/nature.ts KINDS: a
//                    fridge is slow, few and huge; a spider fast and many), a weapon from its frame and class.
//                    Each class has 3-4 cards that push it further its own way (a heavy gun gets slower and harder,
//                    a swarm gets more of them).
//   intrinsic effect the start gun's one effect (glue, knock down, stun dance, poison, freeze, burn, push, pull, eat,
//                    leech, repel, blast, shock, a pierce or a bounce): two cards that upgrade it (a spider's glue
//                    WEBs onto the enemies round a kill, a cat's pounce CHAINs).
//
// The card's tag names the gun ("YOUR FRIDGE"). Every card is made of sim mechanics that exist (the recipe's own
// numbers, rules and flights), and goes through the same edit path, floor and ledger as every pick (run.ts
// planChange). The offer rule lives in picks.ts offerPlan: from the run's second pick screen on, every screen
// shows one signature card while any remain.
//
// Pure: no DOM, no clock.

import { LIMITS, type EffectKind, type Recipe, type Rule, type Trigger } from '../recipe/schema';
import { effectRows, num, type SayCtx } from './picksay';
import type { PickOption } from './picks';

export type HandlingClass = 'heavy' | 'swarm' | 'thin' | 'tiny' | 'lobbed' | 'big' | 'pistol' | 'shotgun' | 'smg' | 'sniper' | 'charge'
  | 'melee' | 'beam' | 'launcher' | 'twin';
export const HANDLING_CLASSES: readonly HandlingClass[] = ['heavy', 'swarm', 'thin', 'tiny', 'lobbed', 'big', 'pistol', 'shotgun', 'smg', 'sniper',
  'charge', 'melee', 'beam', 'launcher', 'twin'];

/** The intrinsic effects signature cards upgrade (an effect kind, or a flight as "flight:<f>"). */
export const SIG_EFFECTS: readonly string[] = ['glue', 'knockDown', 'stunDance', 'poison', 'freeze', 'burn', 'push', 'pull', 'eat', 'leech',
  'repelAura', 'explode', 'shock', 'flight:piercing', 'flight:bouncing'];

const explodes = (r: Recipe) => r.rules.some((x) => x.effect.kind === 'explode' && (x.trigger === 'onHit' || x.trigger === 'onExpire'));

/**
 * What the start gun is, by rule from its recipe: its frame and class first (a melee swing, a beam, two hands, a
 * charge, a launcher's blast, a shotgun's pellets, a sniper's one round, an smg's spray), then a typed thing's
 * handling by the numbers its nature gave it (nature.ts: heavy is slow and huge, swarm fast with a deep mag, a
 * long thin thing flies fast, a round thing is lobbed...). Anything else plays like the plain pistol.
 */
export function handlingClass(r: Recipe): HandlingClass {
  const e = r.emitter, p = r.projectile;
  const cls = r.cls ?? '';
  const frame = r.look.frame ?? '';
  if (e.kind === 'melee') return 'melee';
  if (e.kind === 'beam' || e.kind === 'stream') return 'beam';
  if ((e.hands ?? 1) >= 2) return 'twin';
  if (e.kind === 'charge') return 'charge';
  if ((cls === 'launcher' || frame === 'launcher') && explodes(r)) return 'launcher';
  if (cls === 'shotgun' || e.kind === 'spread' || e.count >= 3) return 'shotgun';
  if (['sniper', 'railgun', 'bolt'].includes(cls) || frame === 'sniper' || frame === 'bolt') return 'sniper';
  if (['smg', 'minigun', 'rifle'].includes(cls) || frame === 'smg' || frame === 'minigun') return 'smg';
  if (cls === 'pistol' || frame === 'pistol' || frame === 'revolver') return 'pistol';
  // A typed thing (or anything without a frame): by the handling its numbers carry.
  if (p.size >= 0.3 && e.rate <= 1.7) return 'heavy';
  if (p.gravity >= 0.6) return 'lobbed';
  if (p.size >= 0.28 && e.rate <= 2.8) return 'big';
  if (e.rate >= 7 && e.magazine >= 26) return 'swarm';
  if (e.rate >= 6) return 'tiny';
  if (p.speed >= 95) return 'thin';
  if (explodes(r)) return 'launcher';
  return 'pistol';
}

/** The start gun's one intrinsic effect (SIG_EFFECTS), or undefined: a thing's own rule first, else its first on-hit effect, else its flight. */
export function intrinsicEffect(r: Recipe): string | undefined {
  const hit = (x: Rule) => (x.trigger === 'onHit' || x.trigger === 'onExpire') && SIG_EFFECTS.includes(x.effect.kind);
  const own = r.rules.find((x) => x.of === 'thing' && hit(x)) ?? r.rules.find((x) => x.of !== 'arch' && hit(x)) ?? r.rules.find(hit);
  if (own) return own.effect.kind;
  for (const f of ['piercing', 'bouncing'] as const) if (r.projectile.flight.includes(f) && r.emitter.kind !== 'melee') return `flight:${f}`;
  return undefined;
}

const NOUN_TAIL = /^(?:launcher|gun|blaster|shooter|cannon|thrower)$/i;
/** The gun's noun for the card's tag ("FRIDGE", "SPIDER", "PISTOL", "KATANA"): the typed thing, else the name's noun. */
export function gunNoun(r: Recipe): string {
  const thing = r.look.object ?? r.projectile.thing;
  if (thing && thing.length <= 16) return thing.toUpperCase();
  const words = r.look.name.split(/\s+/).filter(Boolean);
  while (words.length > 1 && NOUN_TAIL.test(words[words.length - 1]!)) words.pop();
  const w = (words[words.length - 1] ?? 'GUN').replace(/s$/i, '');
  return w.toUpperCase().slice(0, 14);
}

/** What the run's signature cards are keyed on: the start gun's class, its effect and its noun. */
export interface SigKeys { cls: HandlingClass; fx?: string; noun: string }
export function sigKeys(start: Recipe): SigKeys {
  const fx = intrinsicEffect(start);
  return { cls: handlingClass(start), ...(fx ? { fx } : {}), noun: gunNoun(start) };
}
/** The card's tag: "YOUR FRIDGE". */
export const sigTag = (k: Pick<SigKeys, 'noun'>): string => `YOUR ${k.noun}`;

// ------------------------------------------------------------------ helpers

const room = (r: Recipe) => r.rules.length < LIMITS.maxRules;
const flies = (r: Recipe) => !['melee', 'beam', 'stream'].includes(r.emitter.kind) && !r.emitter.trap;
const hasRule = (r: Recipe, t: Trigger, k: EffectKind) => r.rules.some((x) => x.trigger === t && x.effect.kind === k);
const hasEffect = (r: Recipe, k: EffectKind) => r.rules.some((x) => x.effect.kind === k);
const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));
const rule = (trigger: Trigger, kind: EffectKind, power: number, radius: number, durationS = 2, count = 1, n?: number): Rule =>
  ({ trigger, effect: { kind, power, radius, durationS, count }, everyS: 1, ...(n ? { n } : {}) });
const addRule = (x: Rule) => (r: Recipe): Recipe => ({ ...r, rules: [...r.rules, x] });
const em = (f: (e: Recipe['emitter']) => Partial<Recipe['emitter']>) => (r: Recipe): Recipe => ({ ...r, emitter: { ...r.emitter, ...f(r.emitter) } });
const pr = (f: (p: Recipe['projectile']) => Partial<Recipe['projectile']>) => (r: Recipe): Recipe => ({ ...r, projectile: { ...r.projectile, ...f(r.projectile) } });
const both = (...fs: ((r: Recipe) => Recipe)[]) => (r: Recipe): Recipe => fs.reduce((a, f) => f(a), r);
/** The gun's on-hit rules of `kind` stronger: power × `mul` (to 1), radius × `rad`, duration × `dur`. */
const upRule = (kind: EffectKind, mul: number, rad = 1, dur = 1) => (r: Recipe): Recipe => ({
  ...r, rules: r.rules.map((x) => (x.effect.kind === kind && x.trigger !== 'onKill' ? {
    ...x, effect: { ...x.effect, power: clamp(x.effect.power * mul, LIMITS.power), radius: clamp(x.effect.radius * rad, LIMITS.radius), durationS: clamp(x.effect.durationS * dur, LIMITS.durationS) },
  } : x)),
});
const onHitPower = (r: Recipe, k: EffectKind) => r.rules.reduce((m, x) => (x.effect.kind === k && x.trigger !== 'onKill' ? Math.max(m, x.effect.power) : m), 0);
const withFlight = (f: Recipe['projectile']['flight'][number]) => pr((p) => ({ flight: [...p.flight.filter((x) => x !== 'straight' && x !== f), f] }));

/** A rule upgrade's rows: the effect's first number before → after ("POISON 1.6 → 2.4 DMG/S"). */
function upRows(kind: EffectKind) {
  return (c: SayCtx): string[] => {
    const find = (r: Recipe) => [...r.rules].filter((x) => x.effect.kind === kind && x.trigger !== 'onKill').sort((a, b) => b.effect.power - a.effect.power)[0];
    const a = effectRows(kind, find(c.before))[0];
    const b = effectRows(kind, find(c.after))[0];
    if (!a || !b) return b ? [b] : [];
    const m = /^(.*?)(\d+(?:\.\d+)?)(.*)$/;
    const ma = m.exec(a), mb = m.exec(b);
    if (!ma || !mb || ma[1] !== mb[1] || ma[2] === mb[2]) return [b];
    return [`${mb[1]}${ma[2]} → ${mb[2]}${mb[3]}`.slice(0, 22)];
  };
}
const statRow = (label: string, get: (r: Recipe) => number, unit = '') => (c: SayCtx): string[] => {
  const a = get(c.before), b = get(c.after);
  return num(a) === num(b) ? [] : [`${label} ${num(a)}${unit} → ${num(b)}${unit}`];
};

/** A signature card: keyed on a handling class or an intrinsic effect. */
type SigOpt = Omit<PickOption, 'cat' | 'say'> & { say: PickOption['say'] };
const card = (sig: string, o: SigOpt): PickOption => ({ ...o, cat: 'sig', sig });

// ------------------------------------------------------------------ the cards

/** +n shots every pull, fanned a little (the class's own MORE). */
const moreShots = (n: number, fan: number) => em((e) => ({ count: Math.min(LIMITS.count[1], e.count + n), spreadDeg: Math.max(e.spreadDeg, Math.min(LIMITS.spreadDeg[1], fan + e.count)) }));

export const SIG_POOL: readonly PickOption[] = [
  // ---------------------------------------------------------------- heavy (a fridge, an anvil, a piano)
  card('heavy', { id: 'sig-heavy-crater', title: 'IMPACT CRATER', rule: 'Each landing leaves a shock ring that knocks enemies back', say: (c) => `EACH LANDING · SHOCK RING ${num(c.after.rules.find((x) => x.effect.kind === 'slam')?.effect.radius ?? 3)} M`,
    gun: addRule(rule('onHit', 'slam', 0.6, 3)), fits: (r) => room(r) && !hasRule(r, 'onHit', 'slam') }),
  card('heavy', { id: 'sig-heavy-heavier', title: 'HEAVIER', rule: 'Even slower, hits much harder', say: 'EVEN SLOWER · HITS MUCH HARDER', budget: true, about: ['rate', 'size'],
    gun: both(em((e) => ({ rate: clamp(e.rate * 0.72, LIMITS.rate) })), pr((p) => ({ size: clamp(p.size * 1.2, LIMITS.size) }))),
    numbers: statRow('DAMAGE', (r) => r.projectile.damage), fits: (r) => r.emitter.rate > 0.5 }),
  card('heavy', { id: 'sig-heavy-topple', title: 'TOPPLE', rule: 'Hits knock enemies flat', say: 'HITS KNOCK THEM FLAT',
    gun: addRule(rule('onHit', 'knockDown', 0.5, 1)), fits: (r) => room(r) && !hasEffect(r, 'knockDown') }),
  card('heavy', { id: 'sig-heavy-aftershock', title: 'AFTERSHOCK', rule: 'A kill shakes the floor around it', say: 'KILLS SHAKE THE FLOOR · 4 M',
    gun: addRule(rule('onKill', 'slam', 0.6, 4)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'slam') }),

  // ---------------------------------------------------------------- swarm (a spider, a bee, a wasp)
  card('swarm', { id: 'sig-swarm-more', title: 'MORE OF THEM', rule: 'Two more every pull', say: (c) => `${c.after.emitter.count} EVERY PULL`, about: ['shots', 'spread'],
    gun: moreShots(2, 12), numbers: statRow('SHOTS', (r) => r.emitter.count), fits: (r) => flies(r) && r.emitter.count <= 10 }),
  card('swarm', { id: 'sig-swarm-nest', title: 'NEST', rule: 'A kill hatches three more', say: 'KILLS HATCH 3 MORE',
    gun: addRule(rule('onKill', 'split', 0.5, 2, 2, 3)), fits: (r) => room(r) && flies(r) && !hasRule(r, 'onKill', 'split') }),
  card('swarm', { id: 'sig-swarm-bites', title: 'BITE MARKS', rule: 'Every hit marks: the swarm hits a marked enemy harder', say: 'EVERY HIT MARKS · MORE DMG TAKEN',
    gun: addRule(rule('onHit', 'mark', 0.35, 1)), fits: (r) => room(r) && !hasEffect(r, 'mark') }),

  // ---------------------------------------------------------------- long and thin (a pencil, a snake, a needle)
  card('thin', { id: 'sig-thin-point', title: 'POINT FIRST', rule: 'Faster, and weak points take much more', say: 'FASTER · WEAK POINTS TAKE +75%', about: ['crit'],
    gun: both(pr((p) => ({ speed: clamp(p.speed * 1.25, LIMITS.speed) })), em((e) => ({ critBonus: Math.min(2, (e.critBonus ?? 0) + 0.75) }))),
    numbers: statRow('SPEED', (r) => r.projectile.speed, ' M/S'), fits: (r) => (r.emitter.critBonus ?? 0) <= 1.25 }),
  card('thin', { id: 'sig-thin-skewer', title: 'SKEWER', rule: 'Shots run through enemies', say: 'SHOTS RUN THROUGH ENEMIES', units: ['flight:piercing'],
    gun: withFlight('piercing'), fits: (r) => flies(r) && !r.projectile.flight.includes('piercing') }),
  card('thin', { id: 'sig-thin-pin', title: 'PIN', rule: 'Hits pin enemies where they stand', say: 'HITS PIN THEM IN PLACE',
    gun: addRule(rule('onHit', 'glue', 0.6, 0.5, 3)), fits: (r) => room(r) && !hasEffect(r, 'glue') }),

  // ---------------------------------------------------------------- tiny (a pebble, a marble, a seed)
  card('tiny', { id: 'sig-tiny-pepper', title: 'PEPPER', rule: 'One more every pull, close together', say: (c) => `${c.after.emitter.count} EVERY PULL · TIGHT`, budget: true, about: ['shots', 'spread'],
    gun: moreShots(1, 3), numbers: statRow('SHOTS', (r) => r.emitter.count), fits: (r) => flies(r) && r.emitter.count <= 10 }),
  card('tiny', { id: 'sig-tiny-hail', title: 'HAIL', rule: 'Fires faster, holds more', say: 'FASTER · DEEPER MAG', budget: true, about: ['rate', 'mag'],
    gun: em((e) => ({ rate: clamp(e.rate * 1.25, LIMITS.rate), magazine: clamp(Math.round(e.magazine * 1.5), LIMITS.magazine) })),
    numbers: statRow('RATE', (r) => r.emitter.rate, '/S'), fits: (r) => r.emitter.rate < 14 }),
  card('tiny', { id: 'sig-tiny-sting', title: 'PRICKLE', rule: 'Every hit stings: poison that stacks', say: 'EVERY HIT STINGS · STACKS',
    gun: addRule(rule('onHit', 'poison', 0.3, 1, 3)), fits: (r) => room(r) && !hasEffect(r, 'poison') }),

  // ---------------------------------------------------------------- round, lobbed (a balloon, a ball)
  card('lobbed', { id: 'sig-lobbed-splash', title: 'SPLASHDOWN', rule: 'Each landing splashes the enemies near it', say: 'EACH LANDING SPLASHES · 2 M',
    gun: addRule(rule('onHit', 'explode', 0.35, 2)), fits: (r) => room(r) && !hasEffect(r, 'explode') }),
  card('lobbed', { id: 'sig-lobbed-bounce', title: 'BOUNCE ON', rule: 'Shots bounce on and keep going', say: 'SHOTS BOUNCE ON · ×4', units: ['flight:bouncing'],
    gun: both(withFlight('bouncing'), pr(() => ({ bounces: 4 }))), fits: (r) => flies(r) && !r.projectile.flight.some((f) => ['bouncing', 'orbiting', 'sliding', 'homing'].includes(f)) }),
  card('lobbed', { id: 'sig-lobbed-roll', title: 'ROLL ON', rule: 'Landed shots roll on along the floor, bowling enemies over', say: 'LANDED SHOTS ROLL · BOWL THEM OVER', units: ['flight:sliding'],
    gun: withFlight('sliding'), fits: (r) => flies(r) && !r.projectile.flight.some((f) => ['sliding', 'orbiting', 'airdrop', 'bouncing', 'homing', 'boomerang'].includes(f)) }),

  // ---------------------------------------------------------------- big (a beach ball, a melon)
  card('big', { id: 'sig-big-bigger', title: 'EVEN BIGGER', rule: 'Shots are much bigger', say: 'MUCH BIGGER · HARD TO MISS', budget: true, about: ['size'],
    gun: pr((p) => ({ size: clamp(p.size * 1.5, LIMITS.size) })), numbers: statRow('SIZE', (r) => r.projectile.size, ' M'), fits: (r) => r.projectile.size < 1.5 }),
  card('big', { id: 'sig-big-blow', title: 'BODY BLOW', rule: 'Hits shove enemies back hard', say: 'HITS SHOVE THEM BACK',
    gun: addRule(rule('onHit', 'push', 0.6, 1.5)), fits: (r) => room(r) && !hasEffect(r, 'push') }),
  card('big', { id: 'sig-big-heavier', title: 'HEAVIER', rule: 'Slower, hits much harder', say: 'SLOWER · HITS MUCH HARDER', budget: true, about: ['rate'],
    gun: em((e) => ({ rate: clamp(e.rate * 0.75, LIMITS.rate) })), numbers: statRow('DAMAGE', (r) => r.projectile.damage), fits: (r) => r.emitter.rate > 0.6 }),

  // ---------------------------------------------------------------- the plain pistol (and everyday things)
  card('pistol', { id: 'sig-pistol-deadeye', title: 'DEAD EYE', rule: 'Weak-point hits do much more', say: 'WEAK POINTS TAKE +100%', about: ['crit'],
    gun: em((e) => ({ critBonus: Math.min(2, (e.critBonus ?? 0) + 1) })), fits: (r) => (r.emitter.critBonus ?? 0) <= 1 }),
  card('pistol', { id: 'sig-pistol-fan', title: 'FAN THE HAMMER', rule: 'After a reload it fires much faster for a moment', say: 'AFTER A RELOAD · +60% RATE 3 S',
    gun: addRule(rule('onReload', 'rateBoost', 0.6, 1)), fits: (r) => room(r) && r.emitter.kind !== 'melee' && !hasRule(r, 'onReload', 'rateBoost') }),
  card('pistol', { id: 'sig-pistol-quick', title: 'QUICK DRAW', rule: 'A fresh magazine hits harder for its first seconds', say: 'FRESH MAG · +50% DMG 3 S',
    gun: addRule(rule('onFirstShot', 'damageBoost', 0.5, 1)), fits: (r) => room(r) && r.emitter.kind !== 'melee' && !hasRule(r, 'onFirstShot', 'damageBoost') }),
  card('pistol', { id: 'sig-pistol-steady', title: 'STEADY HAND', rule: 'Faster shots, a bigger magazine, a quicker reload', say: 'FASTER SHOTS · MORE ROUNDS', budget: true, about: ['mag', 'reload'],
    gun: both(pr((p) => ({ speed: clamp(p.speed * 1.2, LIMITS.speed) })), em((e) => ({ magazine: clamp(Math.round(e.magazine * 1.5), LIMITS.magazine), reloadS: clamp(e.reloadS * 0.8, LIMITS.reloadS) }))),
    numbers: statRow('MAG', (r) => r.emitter.magazine), fits: (r) => r.emitter.kind !== 'melee' && r.emitter.magazine < 100 }),

  // ---------------------------------------------------------------- shotgun
  card('shotgun', { id: 'sig-shotgun-pellets', title: 'MORE PELLETS', rule: 'Two more pellets every pull', say: (c) => `${c.after.emitter.count} PELLETS EVERY PULL`, budget: true, about: ['shots'],
    gun: moreShots(2, 0), numbers: statRow('PELLETS', (r) => r.emitter.count), fits: (r) => flies(r) && r.emitter.count <= 20 }),
  card('shotgun', { id: 'sig-shotgun-blast', title: 'BLOWBACK', rule: 'A blast shoves what it hits back', say: 'PELLETS SHOVE THEM BACK',
    gun: addRule(rule('onHit', 'push', 0.35, 1)), fits: (r) => room(r) && !hasEffect(r, 'push') }),
  card('shotgun', { id: 'sig-shotgun-buck', title: 'BUCKSHOT', rule: 'Tighter, heavier pellets', say: 'TIGHTER · HEAVIER PELLETS', budget: true, about: ['spread'],
    gun: em((e) => ({ spreadDeg: clamp(e.spreadDeg * 0.7, LIMITS.spreadDeg) })), numbers: statRow('SPREAD', (r) => r.emitter.spreadDeg, '°'), fits: (r) => r.emitter.spreadDeg > 6 }),

  // ---------------------------------------------------------------- smg, rifle, minigun
  card('smg', { id: 'sig-smg-drum', title: 'DRUM MAG', rule: 'A much deeper magazine, a quicker reload', say: '×2 ROUNDS · QUICKER RELOAD', budget: true, about: ['mag', 'reload'],
    gun: em((e) => ({ magazine: clamp(e.magazine * 2, LIMITS.magazine), reloadS: clamp(e.reloadS * 0.85, LIMITS.reloadS) })),
    numbers: statRow('MAG', (r) => r.emitter.magazine), fits: (r) => r.emitter.magazine < 150 }),
  card('smg', { id: 'sig-smg-hot', title: 'HOT BARREL', rule: 'Hits build up damage the longer you keep firing', say: 'KEEP FIRING · DAMAGE BUILDS',
    gun: addRule(rule('onHit', 'rampDamage', 0.4, 1)), fits: (r) => room(r) && !hasEffect(r, 'rampDamage') }),
  card('smg', { id: 'sig-smg-spray', title: 'SPRAY', rule: 'Fires faster', say: 'EVEN MORE SHOTS EVERY SECOND', budget: true, about: ['rate'],
    gun: em((e) => ({ rate: clamp(e.rate * 1.25, LIMITS.rate) })), numbers: statRow('RATE', (r) => r.emitter.rate, '/S'), fits: (r) => r.emitter.rate < 18 }),

  // ---------------------------------------------------------------- sniper, railgun
  card('sniper', { id: 'sig-sniper-first', title: 'FIRST SHOT', rule: 'A fresh magazine hits far harder for its first seconds', say: 'FRESH MAG · +80% DMG 3 S',
    gun: addRule(rule('onFirstShot', 'damageBoost', 0.8, 1)), fits: (r) => room(r) && !hasRule(r, 'onFirstShot', 'damageBoost') }),
  card('sniper', { id: 'sig-sniper-head', title: 'HEADHUNTER', rule: 'Weak-point hits do far more', say: 'WEAK POINTS TAKE +100%', about: ['crit'],
    gun: em((e) => ({ critBonus: Math.min(2, (e.critBonus ?? 0) + 1) })), fits: (r) => (r.emitter.critBonus ?? 0) <= 1 }),
  card('sniper', { id: 'sig-sniper-through', title: 'OVERPENETRATE', rule: 'The round goes through everything in a line', say: 'ROUNDS RUN THROUGH ENEMIES', units: ['flight:piercing'],
    gun: withFlight('piercing'), fits: (r) => flies(r) && !r.projectile.flight.includes('piercing') }),

  // ---------------------------------------------------------------- charge (a bow, a crossbow)
  card('charge', { id: 'sig-charge-overdraw', title: 'OVERDRAW', rule: 'A longer draw for a far harder shot', say: 'LONGER DRAW · FAR HARDER SHOT', budget: true, about: ['charge'],
    gun: em((e) => ({ chargeS: clamp(e.chargeS * 1.35, LIMITS.chargeS) })), numbers: statRow('DAMAGE', (r) => r.projectile.damage), fits: (r) => r.emitter.kind === 'charge' && r.emitter.chargeS < 2 }),
  card('charge', { id: 'sig-charge-volley', title: 'VOLLEY', rule: 'Each draw looses one more', say: (c) => `${c.after.emitter.count} EVERY DRAW`, budget: true, about: ['shots'],
    gun: moreShots(1, 4), numbers: statRow('SHOTS', (r) => r.emitter.count), fits: (r) => flies(r) && r.emitter.count <= 6 }),
  card('charge', { id: 'sig-charge-pin', title: 'PINNING SHOT', rule: 'A hit pins the enemy where it stands', say: 'HITS PIN THEM IN PLACE',
    gun: addRule(rule('onHit', 'glue', 0.7, 0.5, 3)), fits: (r) => room(r) && !hasEffect(r, 'glue') }),

  // ---------------------------------------------------------------- melee (a katana, a hammer, a fist)
  card('melee', { id: 'sig-melee-arc', title: 'WIDER ARC', rule: 'A wider swing', say: 'A WIDER SWING', about: ['spread'],
    gun: em((e) => ({ spreadDeg: clamp(e.spreadDeg + 10, LIMITS.spreadDeg) })), numbers: statRow('ARC', (r) => r.emitter.spreadDeg, '°'), fits: (r) => r.emitter.kind === 'melee' && r.emitter.spreadDeg >= 20 && r.emitter.spreadDeg < 55 }),
  card('melee', { id: 'sig-melee-lunge', title: 'LUNGE', rule: 'Each swing lunges further at what you aim at', say: (c) => `SWINGS LUNGE ${num(Math.max(3.5, c.after.emitter.lunge ?? 0))} M`,
    gun: em((e) => ({ lunge: clamp(Math.max(3.5, e.lunge ?? 0) + 2, LIMITS.lunge) })), numbers: statRow('LUNGE', (r) => Math.max(3.5, r.emitter.lunge ?? 0), ' M'), fits: (r) => r.emitter.kind === 'melee' && (r.emitter.lunge ?? 0) < 5 }),
  card('melee', { id: 'sig-melee-reach', title: 'LONG REACH', rule: 'The swing reaches further', say: 'THE SWING REACHES FURTHER', budget: true, about: ['reach'],
    gun: em((e) => ({ reach: clamp((e.reach ?? 3.2) * 1.35, LIMITS.reach) })), numbers: statRow('REACH', (r) => r.emitter.reach ?? 3.2, ' M'), fits: (r) => r.emitter.kind === 'melee' && (r.emitter.reach ?? 3.2) < 6 }),
  card('melee', { id: 'sig-melee-cleave', title: 'CLEAVE', rule: 'A kill knocks the enemies around it flat', say: 'KILLS KNOCK OTHERS FLAT · 3 M',
    gun: addRule(rule('onKill', 'knockDown', 0.4, 3)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'knockDown') }),

  // ---------------------------------------------------------------- beam, stream
  card('beam', { id: 'sig-beam-hot', title: 'SEARING', rule: 'The longer it holds on, the harder it hits', say: 'HOLD ON · DAMAGE BUILDS',
    gun: addRule(rule('onHit', 'rampDamage', 0.4, 1)), fits: (r) => room(r) && !hasEffect(r, 'rampDamage') }),
  card('beam', { id: 'sig-beam-wide', title: 'WIDER', rule: 'A much wider beam', say: 'A MUCH WIDER BEAM', budget: true, about: ['size'],
    gun: pr((p) => ({ size: clamp(p.size * 1.6, LIMITS.size) })), numbers: statRow('WIDTH', (r) => r.projectile.size, ' M'), fits: (r) => r.projectile.size < 1 }),
  card('beam', { id: 'sig-beam-long', title: 'LONGER', rule: 'The beam reaches further', say: 'THE BEAM REACHES FURTHER', budget: true, about: ['range'],
    gun: pr((p) => ({ lifeS: clamp(p.lifeS * 1.4, LIMITS.lifeS) })), fits: (r) => r.projectile.speed * r.projectile.lifeS < 250 }),

  // ---------------------------------------------------------------- launcher (a rocket, a grenade)
  card('launcher', { id: 'sig-launcher-big', title: 'BIGGER BLAST', rule: 'Its blasts reach further', say: 'BLASTS REACH FURTHER',
    gun: upRule('explode', 1.2, 1.35), numbers: (c) => statRow('BLAST', (r) => Math.max(0, ...r.rules.filter((x) => x.effect.kind === 'explode').map((x) => x.effect.radius)), ' M')(c), fits: (r) => explodes(r) }),
  card('launcher', { id: 'sig-launcher-napalm', title: 'NAPALM', rule: 'Blasts leave the floor burning', say: 'BLASTS LEAVE FIRE · 3 S',
    gun: addRule(rule('onHit', 'zone', 0.5, 2.5, 3)), fits: (r) => room(r) && !hasEffect(r, 'zone') }),
  card('launcher', { id: 'sig-launcher-shell', title: 'EXTRA SHELLS', rule: 'More shells, a quicker reload', say: 'MORE SHELLS · QUICKER RELOAD', budget: true, about: ['mag', 'reload'],
    gun: em((e) => ({ magazine: clamp(e.magazine + 2, LIMITS.magazine), reloadS: clamp(e.reloadS * 0.8, LIMITS.reloadS) })), numbers: statRow('MAG', (r) => r.emitter.magazine), fits: (r) => r.emitter.magazine < 20 }),

  // ---------------------------------------------------------------- twin (two guns)
  card('twin', { id: 'sig-twin-step', title: 'IN STEP', rule: 'The two hands keep a quicker rhythm', say: 'THE HANDS FIRE IN STEP · FASTER', budget: true, about: ['rate'],
    gun: em((e) => ({ rate: clamp(e.rate * 1.2, LIMITS.rate) })), numbers: statRow('RATE', (r) => r.emitter.rate, '/S'), fits: (r) => r.emitter.rate < 15 }),
  card('twin', { id: 'sig-twin-cross', title: 'CROSSFIRE', rule: 'Each hand marks for the other', say: 'HITS MARK · THE OTHER HAND CASHES',
    gun: addRule(rule('onHit', 'mark', 0.35, 1)), fits: (r) => room(r) && !hasEffect(r, 'mark') }),
  card('twin', { id: 'sig-twin-full', title: 'FULL CYLINDERS', rule: 'More rounds each hand, a quicker reload', say: 'MORE ROUNDS · QUICKER RELOAD', budget: true, about: ['mag', 'reload'],
    gun: em((e) => ({ magazine: clamp(Math.round(e.magazine * 1.5), LIMITS.magazine), reloadS: clamp(e.reloadS * 0.8, LIMITS.reloadS) })), numbers: statRow('MAG', (r) => r.emitter.magazine), fits: (r) => r.emitter.magazine < 100 }),

  // ================================================================ intrinsic effects
  card('fx:glue', { id: 'sig-glue-web', title: 'WEB', rule: 'A kill webs the enemies around it', say: 'KILLS WEB WHAT IS NEAR · 4 M',
    gun: addRule(rule('onKill', 'glue', 0.6, 4, 3)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'glue') }),
  card('fx:glue', { id: 'sig-glue-sticky', title: 'STICKIER', rule: 'The glue holds harder', say: 'GLUE HOLDS HARDER',
    gun: upRule('glue', 1.6, 1.3), numbers: () => ['SLOWER STUCK'], fits: (r) => onHitPower(r, 'glue') > 0 && onHitPower(r, 'glue') < 0.9 }),
  card('fx:knockDown', { id: 'sig-down-chain', title: 'POUNCE CHAIN', rule: 'A kill knocks the enemies around it down too', say: 'KILLS KNOCK OTHERS DOWN · 4 M',
    gun: addRule(rule('onKill', 'knockDown', 0.5, 4)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'knockDown') }),
  card('fx:knockDown', { id: 'sig-down-longer', title: 'HARDER POUNCE', rule: 'Knocked-down enemies stay down longer', say: 'THEY STAY DOWN LONGER',
    gun: upRule('knockDown', 1.8), numbers: upRows('knockDown'), fits: (r) => onHitPower(r, 'knockDown') > 0 && onHitPower(r, 'knockDown') < 0.9 }),
  card('fx:stunDance', { id: 'sig-dance-loud', title: 'LOUDER SQUEAK', rule: 'A kill squeaks: everything around it dances', say: 'KILLS SQUEAK · ALL 5 M DANCE',
    gun: addRule(rule('onKill', 'stunDance', 0.5, 5)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'stunDance') }),
  card('fx:stunDance', { id: 'sig-dance-long', title: 'LONGER DANCE', rule: 'Dancing enemies dance longer', say: 'THEY DANCE LONGER',
    gun: upRule('stunDance', 1.8), numbers: () => ['DANCE LONGER'], fits: (r) => onHitPower(r, 'stunDance') > 0 && onHitPower(r, 'stunDance') < 0.9 }),
  card('fx:poison', { id: 'sig-poison-venom', title: 'VENOM', rule: 'Poison bites harder with every stack', say: 'POISON BITES HARDER',
    gun: upRule('poison', 1.6, 1, 1.25), numbers: upRows('poison'), fits: (r) => onHitPower(r, 'poison') > 0 && onHitPower(r, 'poison') < 0.9 }),
  card('fx:poison', { id: 'sig-poison-spread', title: 'SPREADING VENOM', rule: 'A kill poisons the enemies around it', say: 'KILLS POISON WHAT IS NEAR · 4 M',
    gun: addRule(rule('onKill', 'poison', 0.4, 4, 4)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'poison') }),
  card('fx:freeze', { id: 'sig-freeze-shatter', title: 'SHATTER', rule: 'A kill shatters into a cold burst', say: 'KILLS SHATTER · 3 M BURST',
    gun: addRule(rule('onKill', 'explode', 0.45, 3)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'explode') }),
  card('fx:freeze', { id: 'sig-freeze-deep', title: 'DEEP FREEZE', rule: 'Frozen enemies stay frozen longer', say: 'THEY STAY FROZEN LONGER',
    gun: upRule('freeze', 1.6), numbers: upRows('freeze'), fits: (r) => onHitPower(r, 'freeze') > 0 && onHitPower(r, 'freeze') < 0.9 }),
  card('fx:burn', { id: 'sig-burn-hot', title: 'HOTTER', rule: 'Burns hurt more', say: 'BURNS HURT MORE',
    gun: upRule('burn', 1.6), numbers: upRows('burn'), fits: (r) => onHitPower(r, 'burn') > 0 && onHitPower(r, 'burn') < 0.9 }),
  card('fx:burn', { id: 'sig-burn-spread', title: 'SPREADING FIRE', rule: 'A kill sets the enemies around it alight', say: 'KILLS SPREAD FIRE · 4 M',
    gun: addRule(rule('onKill', 'burn', 0.6, 4)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'burn') }),
  card('fx:push', { id: 'sig-push-wave', title: 'SHOCKWAVE', rule: 'A kill shoves everything around it away', say: 'KILLS SHOVE ALL 5 M AWAY',
    gun: addRule(rule('onKill', 'push', 0.6, 5)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'push') }),
  card('fx:push', { id: 'sig-push-hard', title: 'HARDER SHOVE', rule: 'Hits shove much further', say: 'HITS SHOVE MUCH FURTHER',
    gun: upRule('push', 1.7, 1.3), numbers: upRows('push'), fits: (r) => onHitPower(r, 'push') > 0 && onHitPower(r, 'push') < 0.9 }),
  card('fx:pull', { id: 'sig-pull-vortex', title: 'VORTEX', rule: 'A kill drags everything around it in', say: 'KILLS DRAG ALL 6 M IN',
    gun: addRule(rule('onKill', 'pull', 0.6, 6)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'pull') }),
  card('fx:pull', { id: 'sig-pull-hard', title: 'STRONGER PULL', rule: 'Hits drag much harder', say: 'HITS DRAG MUCH HARDER',
    gun: upRule('pull', 1.6, 1.25), numbers: upRows('pull'), fits: (r) => onHitPower(r, 'pull') > 0 && onHitPower(r, 'pull') < 0.9 }),
  card('fx:eat', { id: 'sig-eat-bite', title: 'BIGGER BITES', rule: 'Each bite mends more', say: 'EACH BITE MENDS MORE',
    gun: upRule('eat', 1.6), numbers: () => ['MENDS MORE A BITE'], fits: (r) => onHitPower(r, 'eat') > 0 && onHitPower(r, 'eat') < 0.9 }),
  card('fx:eat', { id: 'sig-eat-gulp', title: 'GULP', rule: 'Hits knock the bitten enemy down', say: 'BITES KNOCK THEM DOWN',
    gun: addRule(rule('onHit', 'knockDown', 0.35, 1)), fits: (r) => room(r) && !hasEffect(r, 'knockDown') }),
  card('fx:leech', { id: 'sig-leech-deep', title: 'DEEPER DRAIN', rule: 'Damage dealt mends a little faster', say: 'DRAIN MENDS FASTER',
    gun: upRule('leech', 1.4), numbers: upRows('leech'), fits: (r) => onHitPower(r, 'leech') > 0 && onHitPower(r, 'leech') < 0.9 }),
  card('fx:leech', { id: 'sig-leech-mark', title: 'BLOODMARK', rule: 'Drained enemies take more damage', say: 'DRAINED ENEMIES TAKE MORE',
    gun: addRule(rule('onHit', 'mark', 0.3, 1)), fits: (r) => room(r) && !hasEffect(r, 'mark') }),
  card('fx:repelAura', { id: 'sig-repel-wide', title: 'WIDER STINK', rule: 'Its patch keeps enemies further off', say: 'THE PATCH REACHES FURTHER',
    gun: upRule('repelAura', 1.2, 1.4, 1.3), numbers: () => ['WIDER · LASTS LONGER'], fits: (r) => onHitPower(r, 'repelAura') > 0 && r.rules.some((x) => x.effect.kind === 'repelAura' && x.effect.radius < 6) }),
  card('fx:repelAura', { id: 'sig-repel-fear', title: 'TERROR', rule: 'A kill sends the enemies around it running', say: 'KILLS SCARE ALL 5 M AWAY',
    gun: addRule(rule('onKill', 'fear', 0.5, 5)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'fear') }),
  card('fx:explode', { id: 'sig-explode-big', title: 'WIDER BLAST', rule: 'Its blasts reach further', say: 'BLASTS REACH FURTHER',
    gun: upRule('explode', 1.2, 1.35), numbers: upRows('explode'), fits: (r) => explodes(r) }),
  card('fx:explode', { id: 'sig-explode-chain', title: 'CHAIN BLAST', rule: 'A kill blasts again', say: 'KILLS BLAST AGAIN · 3 M',
    gun: addRule(rule('onKill', 'explode', 0.5, 3)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'explode') }),
  card('fx:shock', { id: 'sig-shock-arc', title: 'LONGER ARC', rule: 'Shocks jump to more enemies', say: 'SHOCKS JUMP TO MORE',
    gun: (r) => ({ ...r, rules: r.rules.map((x) => (x.effect.kind === 'shock' ? { ...x, effect: { ...x.effect, count: Math.min(LIMITS.effectCount[1], x.effect.count + 2) } } : x)) }),
    numbers: upRows('shock'), fits: (r) => r.rules.some((x) => x.effect.kind === 'shock' && x.effect.count < 6) }),
  card('fx:shock', { id: 'sig-shock-kill', title: 'OVERLOAD', rule: 'A kill arcs to the enemies around it', say: 'KILLS ARC TO WHAT IS NEAR',
    gun: addRule(rule('onKill', 'shock', 0.5, 4, 2, 3)), fits: (r) => room(r) && !hasRule(r, 'onKill', 'shock') }),
  card('fx:flight:piercing', { id: 'sig-pierce-point', title: 'SHARPER', rule: 'Shots fly faster and hit weak points harder', say: 'FASTER · WEAK POINTS +50%', about: ['crit'],
    gun: both(pr((p) => ({ speed: clamp(p.speed * 1.2, LIMITS.speed) })), em((e) => ({ critBonus: Math.min(2, (e.critBonus ?? 0) + 0.5) }))), fits: (r) => (r.emitter.critBonus ?? 0) <= 1.5 }),
  card('fx:flight:piercing', { id: 'sig-pierce-bleed', title: 'RUN THROUGH', rule: 'Every enemy a shot passes through bleeds', say: 'PASSED-THROUGH ENEMIES BLEED',
    gun: addRule(rule('onHit', 'poison', 0.3, 1, 3)), fits: (r) => room(r) && !hasEffect(r, 'poison') }),
  card('fx:flight:bouncing', { id: 'sig-bounce-blast', title: 'BIG BOUNCE', rule: 'Every bounce bursts', say: 'EACH BOUNCE BURSTS · 2.5 M',
    gun: addRule(rule('onBounce', 'explode', 0.35, 2.5)), fits: (r) => room(r) && !r.rules.some((x) => x.trigger === 'onBounce') }),
  card('fx:flight:bouncing', { id: 'sig-bounce-more', title: 'BOUNCIER', rule: 'Shots bounce more times', say: 'SHOTS BOUNCE MORE',
    gun: pr((p) => ({ bounces: clamp((p.bounces ?? 2) + 3, LIMITS.bounces) })), numbers: statRow('BOUNCES', (r) => r.projectile.bounces ?? 4), fits: (r) => (r.projectile.bounces ?? 4) < 7 }),
];

export const SIG_BY_ID: ReadonlyMap<string, PickOption> = new Map(SIG_POOL.map((o) => [o.id, o]));
export const isSigId = (id: string): boolean => id.startsWith('sig-');

/** The signature cards for a run's start gun: its class's and its effect's. */
export function sigCardsFor(k: Pick<SigKeys, 'cls' | 'fx'>): PickOption[] {
  return SIG_POOL.filter((o) => o.sig === k.cls || (k.fx !== undefined && o.sig === `fx:${k.fx}`));
}
