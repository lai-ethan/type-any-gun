// A typed thing plays like what it is (the owner: what you type matters). A bare thing ("spider", "fridge",
// "rubber chicken") brings two kinds of identity:
//   - HANDLING from its physical nature, by rule from the knowledge base's properties (size, mass, shape, traits),
//     never hand-set per thing: heavy things are slow, few and hit hard with a big arcing shot; swarm things are
//     fast, many and light; long thin things fly fast and straight; round bouncy things are lobbed; and so on;
//   - its ONE obvious intrinsic effect (allow.ts THING), built when the readers made none (a spider's web, a cat's
//     pounce, a rubber chicken's squeak). A thing with no obvious effect brings none.
// Only a gun the thing alone shapes is changed: no weapon noun, no class, nothing the player set (typed numbers
// are read after this and scale what it gives). The fitting scales the gun's power to the budget afterwards, so a
// heavy shot's damage is paid for by its rate. Pure.

import { LIMITS, normalize, type Effect, type Recipe, type Rule } from '../recipe/schema';
import type { Props } from './concepts/ontology';
import { THING, withoutNotElement } from './allow';
import { EFFECT_FLIGHTS } from './trace';

/** The kinds of handling a thing's nature gives, in the order they are tried. */
export type NatureKind = 'heavy' | 'swarm' | 'thin' | 'tiny' | 'lobbed' | 'big' | 'slow' | 'small' | 'quick' | 'light';

export interface Nature {
  kind: NatureKind;
  /** The row's words for it, terse caps ("HEAVY · SLOW · HITS HARD"). */
  say: string;
  /** What the gun becomes (absolute numbers; a typed stat scales them later). */
  emitter: { rate: number; magazine: number; reloadS: number; kick: number };
  projectile: { speed: number; size: number; gravity: number; damage: number; lifeS: number };
}

/** The plain pistol's numbers (recipe STARTER): what a thing changes from. */
const PISTOL = { rate: 4, magazine: 12, reloadS: 1.2, kick: 0.3, speed: 60, size: 0.15, gravity: 0, damage: 12, lifeS: 2 };
/** A shot's radius by the thing's size (1 tiny … 5 huge). */
const SIZE_SHOT = [0.08, 0.11, 0.15, 0.22, 0.3] as const;
/** What a pull of the pistol deals per second: each kind keeps about this, so the fitting has little to move. */
const PISTOL_DPS = PISTOL.rate * PISTOL.damage;

/** Each kind's handling, relative to the plain pistol: rate, magazine, shot speed, shot size, drop, and how it says it. */
const KINDS: Readonly<Record<NatureKind, { rate: number; mag: number; speed: number; size: number; gravity: number; reload: number; kick: number; dps: number; say: string }>> = {
  heavy: { rate: 0.375, mag: 0.5, speed: 0.5, size: 2.2, gravity: 0.7, reload: 1.25, kick: 2, dps: 0.95, say: 'HEAVY · SLOW · HITS HARD' },
  swarm: { rate: 2, mag: 2.5, speed: 1.1, size: 0.8, gravity: 0, reload: 1.15, kick: 0.3, dps: 1, say: 'SWARM · FAST · LIGHT' },
  thin: { rate: 0.75, mag: 0.85, speed: 1.8, size: 0.8, gravity: 0, reload: 1, kick: 1.2, dps: 1, say: 'LONG · FAST SHOTS · STRAIGHT' },
  tiny: { rate: 1.75, mag: 2, speed: 1.1, size: 0.8, gravity: 0, reload: 1, kick: 0.5, dps: 1, say: 'TINY · FAST · LIGHT' },
  lobbed: { rate: 0.65, mag: 0.85, speed: 0.5, size: 1.5, gravity: 0.8, reload: 1.1, kick: 1.2, dps: 1, say: 'ROUND · LOBBED · ARCS' },
  big: { rate: 0.6, mag: 0.7, speed: 0.75, size: 1.5, gravity: 0.25, reload: 1.25, kick: 1.6, dps: 1, say: 'BIG · SLOWER · BIGGER HITS' },
  slow: { rate: 0.75, mag: 1, speed: 0.5, size: 1, gravity: 0, reload: 1, kick: 1.2, dps: 1, say: 'SLOW SHOTS · HITS HARD' },
  small: { rate: 1.4, mag: 1.5, speed: 1.1, size: 0.9, gravity: 0, reload: 1, kick: 0.7, dps: 1, say: 'SMALL · QUICK · LIGHT' },
  quick: { rate: 1.25, mag: 1.25, speed: 1.35, size: 1, gravity: 0, reload: 1, kick: 0.8, dps: 1, say: 'QUICK · FAST SHOTS' },
  light: { rate: 1.2, mag: 1.2, speed: 1, size: 1, gravity: 0, reload: 1, kick: 0.8, dps: 1, say: 'LIGHT · QUICK' },
};

const has = <T extends string>(list: readonly T[], x: string) => (list as readonly string[]).includes(x);

/** The kind of handling a thing of these properties has, or undefined for an everyday hand-sized thing (the pistol's). */
export function natureKind(p: Props): NatureKind | undefined {
  const size = p.size ?? 3;
  const mass = p.mass ?? 3;
  const alive = has(p.traits, 'alive');
  const gas = p.material === 'gas' || p.material === 'smoke' || p.material === 'liquid' || p.shape === 'cloud';
  // A gas or a liquid is sprayed or poured; a bomb is thrown as bombs are (a popped kernel is no bomb).
  if (gas || (has(p.traits, 'explosive') && mass >= 2)) return undefined;
  if (mass >= 4) return 'heavy';
  if (has(p.traits, 'swarm')) return 'swarm';
  const long = p.shape === 'stick' || p.shape === 'blade' || p.shape === 'shard';
  if (long && (alive || has(p.surface, 'hard') || has(p.surface, 'sharp'))) return 'thin';
  if (size <= 1) return 'tiny';
  const round = p.shape === 'ball' || p.shape === 'blob';
  if (round && !alive && (has(p.surface, 'bouncy') || has(p.traits, 'floaty') || p.material === 'rubber')) return 'lobbed';
  if (size >= 4) return 'big';
  if (has(p.traits, 'slow')) return 'slow';
  if (size <= 2) return 'small';
  if (has(p.traits, 'fast')) return 'quick';
  if (mass <= 2) return 'light';
  return undefined;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const clamp = (x: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, x));

/** A thing's handling (see the header), or undefined when it plays like the pistol. */
export function natureOf(p: Props): Nature | undefined {
  const kind = natureKind(p);
  if (!kind) return undefined;
  const k = KINDS[kind];
  const size = p.size ?? 3;
  const mass = p.mass ?? 3;
  // The heaviest things are slower still (an anvil, a piano), and hit harder for it; a quicker reload keeps them pulling
  // the trigger about as often as balance's handling floor asks of a start gun (balance/handling.ts PULL_FLOOR).
  const heavier = kind === 'heavy' && mass >= 5 ? 0.87 : 1;
  const rate = r2(clamp(PISTOL.rate * k.rate * heavier, LIMITS.rate));
  const shot = Math.max(SIZE_SHOT[size - 1]! * k.size, kind === 'heavy' ? 0.3 : 0.06);
  return {
    kind,
    say: k.say,
    emitter: {
      rate,
      magazine: Math.max(3, Math.round(PISTOL.magazine * k.mag * heavier)),
      reloadS: r2(PISTOL.reloadS * k.reload * (heavier < 1 ? 0.8 : 1)),
      kick: r2(clamp(PISTOL.kick * k.kick, LIMITS.kick)),
    },
    projectile: {
      speed: r2(clamp(PISTOL.speed * k.speed * (kind === 'heavy' ? heavier : 1), LIMITS.speed)),
      size: r2(clamp(shot, LIMITS.size)),
      gravity: r2(k.gravity + (kind === 'heavy' && mass >= 5 ? 0.1 : 0)),
      damage: Math.round((PISTOL_DPS * k.dps / rate) * 10) / 10,
      lifeS: k.gravity > 0 || k.speed < 0.8 ? 3 : PISTOL.lifeS,
    },
  };
}

/** Emitter numbers a thing's reading starts from before its nature (the plain shot, a launcher's lob, a caller's). */
const UNTOUCHED: readonly { rate: number; magazine: number; reloadS: number }[] = [
  { rate: 4, magazine: 12, reloadS: 1.2 }, { rate: 1.2, magazine: 6, reloadS: 1.8 }, { rate: 0.5, magazine: 3, reloadS: 2.5 },
];

/** Flights whose own way of moving the nature's speed and drop would spoil. */
const OWN_MOTION = new Set(['sliding', 'airdrop', 'orbiting', 'boomerang', 'sticky']);

/** True when `r` is a gun the thing alone shaped: one plain shot at a delivery's own numbers, no class, no companion. */
export function untouched(r: Recipe): boolean {
  const e = r.emitter;
  if (r.cls !== undefined || e.kind !== 'single' || e.count !== 1 || e.trap || (e.hands ?? 1) > 1 || e.ring || e.rear) return false;
  if (r.look.companion !== undefined || r.look.hold === 'whistle' || r.look.frame !== undefined) return false;
  // A caller's numbers are its own (a summoned pet), and so are a cluster's.
  if (r.rules.some((x) => /^summon/.test(x.effect.kind) || x.effect.kind === 'spawn')) return false;
  if (r.projectile.flight.some((f) => OWN_MOTION.has(f)) || r.projectile.shape === 'wave') return false;
  // The rate may carry a reader's nudge for a trait ("fast", "angry"); the magazine and reload are the delivery's own.
  return UNTOUCHED.some((u) => u.magazine === e.magazine && u.reloadS === e.reloadS && e.rate >= u.rate * 0.8 && e.rate <= u.rate * 1.4);
}

/** `r` with the nature's handling (its look, rules and flights stay as they are). */
export function withNature(r: Recipe, n: Nature): Recipe {
  // A big thing's shot never shrinks and a small thing's never grows from what the reading drew (a meteor stays a
  // meteor's size); a shot that already drops keeps its drop.
  const grows = n.projectile.size >= PISTOL.size;
  const size = grows ? Math.max(r.projectile.size, n.projectile.size) : Math.min(r.projectile.size, n.projectile.size);
  const gravity = n.projectile.gravity > 0 ? Math.max(r.projectile.gravity, n.projectile.gravity) : n.projectile.gravity;
  return normalize({
    ...r,
    emitter: { ...r.emitter, ...n.emitter },
    projectile: { ...r.projectile, ...n.projectile, size, gravity },
  });
}

/** The one effect each intrinsic unit is built as when the readers made none (allow.ts THING names who has it). */
const BUILT: Readonly<Record<string, { trigger: Rule['trigger']; effect: Omit<Effect, 'child'> } | { flight: 'bouncing' | 'piercing' | 'homing'; bounces?: number }>> = {
  poison: { trigger: 'onHit', effect: { kind: 'poison', power: 0.4, radius: 1.5, durationS: 4, count: 1 } },
  glue: { trigger: 'onHit', effect: { kind: 'glue', power: 0.5, radius: 1.5, durationS: 3, count: 1 } },
  eat: { trigger: 'onHit', effect: { kind: 'eat', power: 0.5, radius: 3, durationS: 2, count: 1 } },
  knockDown: { trigger: 'onHit', effect: { kind: 'knockDown', power: 0.4, radius: 3, durationS: 2, count: 1 } },
  stunDance: { trigger: 'onHit', effect: { kind: 'stunDance', power: 0.4, radius: 2, durationS: 1.2, count: 1 } },
  push: { trigger: 'onHit', effect: { kind: 'push', power: 0.4, radius: 1.5, durationS: 2, count: 1 } },
  burn: { trigger: 'onHit', effect: { kind: 'burn', power: 0.5, radius: 3, durationS: 2, count: 1 } },
  freeze: { trigger: 'onHit', effect: { kind: 'freeze', power: 0.4, radius: 3, durationS: 2, count: 1 } },
  leech: { trigger: 'onHit', effect: { kind: 'leech', power: 0.3, radius: 3, durationS: 2, count: 1 } },
  pull: { trigger: 'onHit', effect: { kind: 'pull', power: 0.5, radius: 4, durationS: 2, count: 1 } },
  repelAura: { trigger: 'onHit', effect: { kind: 'repelAura', power: 0.35, radius: 2.5, durationS: 2, count: 1 } },
  'flight:piercing': { flight: 'piercing' },
  'flight:bouncing': { flight: 'bouncing' },
};

/** Things that hop rather than bounce. */
const HOPPERS = /\b(?:frogs?|toads?|kangaroos?|bunn(?:y|ies)|rabbits?)\b/i;

/** The intrinsic unit `text` names for a thing (allow.ts THING), among those this file can build, typed first. */
export function intrinsicOf(text: string): string | undefined {
  const t = withoutNotElement(text.toLowerCase().replace(/['’]/g, '').replace(/-/g, ' '));
  let best: { u: string; at: number; len: number } | undefined;
  for (const u of Object.keys(BUILT)) {
    const re = THING[u];
    if (!re) continue;
    const m = new RegExp(re.source, 'i').exec(t);
    // "rubber" says what a thing is made of ("rubber duck"): only a thing of its own bounces.
    if (m && m[0] === 'rubber' && /^\s+[a-z]/.test(t.slice(m.index + m[0].length))) continue;
    // The longer thing typed at the same place wins ("rubber chicken" squeaks; it is not just rubber).
    if (m && (!best || m.index < best.at || (m.index === best.at && m[0].length > best.len))) best = { u, at: m.index, len: m[0].length };
  }
  return best?.u;
}

/** True when `r` already does something of the thing's own (a rule of the thing's, an effect flight). */
const doesSomething = (r: Recipe) => r.rules.some((x) => x.of !== 'arch') || r.projectile.flight.some((f) => EFFECT_FLIGHTS.has(f));

/**
 * `r` with the thing's one intrinsic effect built, when the readers made none and the thing has one. `seen` is `r` as
 * the trace will leave it (what the readers made that nothing typed asked for goes): what it does is judged on that.
 */
export function withIntrinsic(r: Recipe, text: string, seen: Recipe = r): Recipe {
  if (doesSomething(seen) || r.emitter.kind === 'beam' || r.emitter.kind === 'stream') return r;
  // Only a thing on the owner's list has an effect of its own (a heavy thing knocks back only when it is listed:
  // an anvil, a boulder); its weight alone is its handling.
  const u = intrinsicOf(text);
  const b = u ? BUILT[u] : undefined;
  if (!b) return r;
  if ('flight' in b) {
    if (r.emitter.kind === 'melee') return r;
    // A hopping thing (a frog) hops once off the floor; a ball bounces on.
    const bounces = b.flight === 'bouncing' && HOPPERS.test(text) ? 1 : b.bounces;
    return normalize({ ...r, projectile: { ...r.projectile, flight: [...r.projectile.flight.filter((f) => f !== 'straight' && f !== b.flight), b.flight], ...(bounces ? { bounces } : {}) } });
  }
  if (r.rules.length >= LIMITS.maxRules) return r;
  return normalize({ ...r, rules: [...r.rules, { trigger: b.trigger, effect: { ...b.effect }, everyS: 1, of: 'thing' }] });
}
