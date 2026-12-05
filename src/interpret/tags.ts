// Tagger mode: the in-browser model reads the text into a few tags chosen from fixed
// lists, and mergeTags lays them over the matcher's reading. The matcher's reading
// wins wherever it understood something; tags fill the gaps.
// Pure data code: no three.js, no DOM.

import { describe } from '../recipe/describe';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../recipe/parts';
import {
  EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, LIMITS, STARTER, TRIGGER_KINDS, normalize,
  type EffectKind, type EmitterKind, type Flight, type Recipe, type Trigger,
} from '../recipe/schema';
import { ARCHETYPES, fx } from './lexicon';
import type { KnobStats, MatchDetail } from './matcher';

export const COLOR_NAMES = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'white', 'black', 'gold', 'silver'] as const;
export type ColorName = typeof COLOR_NAMES[number];

export interface TagRule { when: Trigger; do: EffectKind }
export interface TagRead {
  /** 'none' = the text names no way of firing. */
  emitter: EmitterKind | 'none';
  /** Without 'straight'; at most 3. */
  flights: Flight[];
  /** At most 4. */
  rules: TagRule[];
  /** 'smaller' = shots release smaller copies of the gun; an effect kind = shots release things that do that. */
  child: 'none' | 'smaller' | TagRule['do'];
  /** 3 = normal. */
  power: Level; rate: Level; size: Level; speed: Level;
  /** At most 40 characters; '' for none. */
  name: string;
  /** One emoji for the shots, or ''. */
  emoji: string;
  /** '' = no colour: only parseTags produces it, for a reply whose colour was not on the list. */
  color: ColorName | '';
}
export type Level = 1 | 2 | 3 | 4 | 5;

const MAX_FLIGHTS = 3;
const MAX_RULES = 4;
const NAME_MAX = 40;
const LEVELS: readonly Level[] = [1, 2, 3, 4, 5];
/** Multiplier per knob level. */
const KNOB_SCALE: Record<Level, number> = { 1: 0.5, 2: 0.75, 3: 1, 4: 1.5, 5: 2.2 };
/** At or above this coverage the matcher read the text well, so the tags add at most one flight. */
const WELL_READ = 0.5;
const CHILD_SCALE = 0.5;
const CHILD_SHOTS = 3;

export const TAG_FLIGHTS: readonly Flight[] = FLIGHT_KINDS.filter((f) => f !== 'straight');
export const TAG_EMITTERS: readonly TagRead['emitter'][] = [...EMITTER_KINDS, 'none'];
export const TAG_CHILDREN: readonly TagRead['child'][] = ['none', 'smaller', ...EFFECT_KINDS];

export const COLOR_HEX: Record<ColorName, string> = {
  red: '#e0262b', orange: '#ff8a1f', yellow: '#ffe032', green: '#2fbf4a', teal: '#19d3c5', blue: '#2f6bff',
  purple: '#8b3dff', pink: '#ff5aa8', white: '#f5f5f5', black: '#1a1a1a', gold: '#ffc83d', silver: '#c0c4cc',
};

// ── Glosses for the prompt ───────────────────────────────────────────────────

/**
 * Short glosses where the catalogue meaning does not cut down to a few clear words;
 * every other value uses the first words of its parts.ts meaning.
 */
const SHORT: Record<string, string> = {
  // Emitters have no catalogue meanings.
  single: 'one shot at a time', burst: 'quick bursts', spread: 'fan of pellets', beam: 'steady stream',
  charge: 'charge up, one big shot', thrown: 'lobbed in an arc', none: 'no way of firing named',
  homing: 'seeks enemies', bouncing: 'bounces off walls', orbiting: 'circles the player', boomerang: 'flies out and back',
  piercing: 'passes through enemies',
  onFire: 'each shot', onHit: 'shot hits an enemy', onBounce: 'shot bounces', onKill: 'shot kills an enemy',
  onExpire: 'shot fades out', onTimer: 'every second or so', whileHeld: 'while fire is held', onReload: 'on reload',
  onEmpty: 'magazine runs empty', whenLowHealth: 'player low on health', whenAirborne: 'player in the air',
  onDamaged: 'player gets hurt',
  spawn: 'releases more shots', explode: 'explodes in an area', burn: 'sets on fire', shock: 'chains lightning', pull: 'pulls enemies in',
  push: 'knocks enemies away', swap: 'player and target swap', shrink: 'shrinks the target', grow: 'shot grows',
  shield: 'shields the player', slowTime: 'slows all enemies', split: 'splits into pieces', teleport: 'teleports the player', zone: 'leaves a damaging area',
  charm: 'turns enemies to allies', damageBoost: 'more damage', rateBoost: 'fires faster', recoilJump: 'launches the player back',
  ricochet: 'redirects to an enemy', leech: 'steals health', mark: 'target takes more damage', gravityFlip: 'enemies float',
  confetti: 'harmless confetti',
};

/** The first three words of a catalogue meaning, lower case, without its full stop. */
function shorten(meaning: string): string {
  return meaning.replace(/\.$/, '').split(/[,;(]/)[0]!.trim().split(/\s+/).slice(0, 3).join(' ').toLowerCase();
}

/** A 2-5 word meaning for any tag value. */
export function gloss(value: string): string {
  if (Object.hasOwn(SHORT, value)) return SHORT[value]!;
  const part = (EFFECTS as Record<string, { meaning: string }>)[value]
    ?? (TRIGGERS as Record<string, { meaning: string }>)[value]
    ?? (FLIGHTS as Record<string, { meaning: string }>)[value];
  return part ? shorten(part.meaning) : value;
}

// ── Schema ───────────────────────────────────────────────────────────────────

const strings = (values: readonly string[]) => ({ type: 'string', enum: [...values] });
const level = { type: 'integer', enum: [...LEVELS] };
const STR = { type: 'string' };

function obj(properties: Record<string, object>): object {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

/**
 * JSON Schema for TagRead: enums only, no $ref, keys in TagRead's order (the grammar
 * writes them in this order). List lengths and the name length are not in the schema;
 * parseTags enforces them.
 */
export const TAG_SCHEMA: object = obj({
  emitter: strings(TAG_EMITTERS),
  flights: { type: 'array', items: strings(TAG_FLIGHTS) },
  rules: { type: 'array', items: obj({ when: strings(TRIGGER_KINDS), do: strings(EFFECT_KINDS) }) },
  child: strings(TAG_CHILDREN),
  power: level, rate: level, size: level, speed: level,
  name: STR, emoji: STR,
  color: strings(COLOR_NAMES),
});

// ── Parsing ──────────────────────────────────────────────────────────────────

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const KEYS = Object.keys((TAG_SCHEMA as { properties: Obj }).properties);

function pick<T>(x: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(x as T) ? (x as T) : fallback;
}

function levelOf(x: unknown): Level {
  const n = typeof x === 'string' && x.trim() !== '' ? Number(x) : x;
  return pick(n, LEVELS, 3);
}

function firstEmoji(x: unknown): string {
  return typeof x === 'string' ? /\p{Extended_Pictographic}️?/u.exec(x)?.[0] ?? '' : '';
}

/**
 * Reads the model's reply: an object, or a JSON string of one. Unknown enum values are
 * dropped (to the neutral value: 'none', 3, '' or left out of a list), lists are cut to
 * their limits. Null when the reply is not an object or has none of the tag keys.
 */
export function parseTags(value: unknown): TagRead | null {
  let v = value;
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch { return null; }
  }
  if (!isObj(v) || !KEYS.some((k) => k in v)) return null;

  const flights: Flight[] = [];
  for (const f of Array.isArray(v.flights) ? v.flights : []) {
    if (TAG_FLIGHTS.includes(f as Flight) && !flights.includes(f as Flight)) flights.push(f as Flight);
  }
  const rules: TagRule[] = [];
  for (const r of Array.isArray(v.rules) ? v.rules : []) {
    if (!isObj(r) || !TRIGGER_KINDS.includes(r.when as Trigger) || !EFFECT_KINDS.includes(r.do as EffectKind)) continue;
    if (rules.some((x) => x.when === r.when && x.do === r.do)) continue;
    rules.push({ when: r.when as Trigger, do: r.do as EffectKind });
  }
  return {
    emitter: pick(v.emitter, TAG_EMITTERS, 'none'),
    flights: flights.slice(0, MAX_FLIGHTS),
    rules: rules.slice(0, MAX_RULES),
    child: pick(v.child, TAG_CHILDREN, 'none'),
    power: levelOf(v.power), rate: levelOf(v.rate), size: levelOf(v.size), speed: levelOf(v.speed),
    name: typeof v.name === 'string' ? Array.from(v.name.trim()).slice(0, NAME_MAX).join('').trim() : '',
    emoji: firstEmoji(v.emoji),
    color: pick(v.color, COLOR_NAMES, ''),
  };
}

// ── Merging ──────────────────────────────────────────────────────────────────

/** Every level gets its description from describe(). */
function withDescriptions(r: Recipe): Recipe {
  for (const rule of r.rules) {
    if (rule.effect.child) rule.effect.child = withDescriptions(rule.effect.child);
  }
  r.description = describe(r);
  return r;
}

const statsOf = (r: Recipe): KnobStats => ({
  damage: r.projectile.damage, rate: r.emitter.rate, size: r.projectile.size, speed: r.projectile.speed,
});

/**
 * Gives a gun with no weapon noun the archetype of `kind`: the first weapon noun of that
 * kind with no rules of its own. A number, shape or look field takes the archetype's
 * value only where it still has STARTER's, so whatever the matcher's words set stays.
 * Returns the archetype's knob numbers on STARTER.
 */
function applyArchetype(r: Recipe, kind: EmitterKind): KnobStats {
  const a = ARCHETYPES.find((x) => x.apply.emitter?.kind === kind && !x.apply.addRules?.length)?.apply ?? {};
  r.emitter.kind = kind;
  for (const [k, v] of Object.entries(a.emitter ?? {})) {
    const key = k as keyof Recipe['emitter'];
    if (key !== 'kind' && r.emitter[key] === STARTER.emitter[key]) (r.emitter as unknown as Obj)[key] = v;
  }
  for (const [k, v] of Object.entries(a.projectile ?? {})) {
    const key = k as keyof Recipe['projectile'];
    if (key === 'flight') r.projectile.flight = [...new Set([...r.projectile.flight, ...(v as Flight[])])];
    else if (r.projectile[key] === STARTER.projectile[key]) (r.projectile as unknown as Obj)[key] = v;
  }
  for (const [k, v] of Object.entries(a.look ?? {})) {
    const key = k as keyof Recipe['look'];
    if (r.look[key] === STARTER.look[key]) (r.look as unknown as Obj)[key] = v;
  }
  return statsOf(normalize({ ...STARTER, emitter: { ...STARTER.emitter, ...a.emitter }, projectile: { ...STARTER.projectile, ...a.projectile } }));
}

/** Scales each knob's number unless the matcher already changed it from `untouched`. */
function applyKnobs(r: Recipe, tags: TagRead, untouched: KnobStats): void {
  if (r.projectile.damage === untouched.damage) r.projectile.damage *= KNOB_SCALE[tags.power];
  if (r.emitter.rate === untouched.rate) r.emitter.rate *= KNOB_SCALE[tags.rate];
  if (r.projectile.size === untouched.size) r.projectile.size *= KNOB_SCALE[tags.size];
  if (r.projectile.speed === untouched.speed) r.projectile.speed *= KNOB_SCALE[tags.speed];
}

/** A smaller copy of `r`'s shots: its emitter (or one shot at a time) and projectile at half size and damage. */
function childOf(r: Recipe, oneShot: boolean, rules: Recipe['rules']): Recipe {
  return normalize({
    ...r,
    emitter: oneShot ? { ...r.emitter, kind: 'single', count: 1, spreadDeg: 0 } : r.emitter,
    projectile: { ...r.projectile, size: r.projectile.size * CHILD_SCALE, damage: r.projectile.damage * CHILD_SCALE },
    rules,
  });
}

/**
 * Lays the model's tags over the matcher's reading (`base`). The matcher wins where it
 * understood something: its weapon, the numbers its words changed, its rules, its colour
 * word and its glyph. With `previous` (an edit) the tags only add rules, at most one
 * flight and a child. Returns a normalized recipe with descriptions regenerated; the
 * inputs are not changed.
 */
export function mergeTags(base: MatchDetail, tags: TagRead, previous?: Recipe): Recipe {
  const r = normalize(base.recipe);
  const editing = previous !== undefined;

  if (!editing) {
    let untouched = base.archetypeStats ?? statsOf(normalize(STARTER));
    if (!base.archetypeFound && tags.emitter !== 'none') untouched = applyArchetype(r, tags.emitter);
    applyKnobs(r, tags, untouched);
  }

  const flights = new Set(r.projectile.flight);
  const maxNew = editing || base.coverage >= WELL_READ ? 1 : MAX_FLIGHTS;
  for (const f of tags.flights.filter((x) => !flights.has(x)).slice(0, maxNew)) flights.add(f);
  if (flights.size > 1) flights.delete('straight');
  r.projectile.flight = [...flights];

  const seen = new Set(r.rules.map((x) => `${x.trigger}/${x.effect.kind}`));
  for (const t of tags.rules) {
    if (r.rules.length >= LIMITS.maxRules) break;
    if (seen.has(`${t.when}/${t.do}`)) continue;
    seen.add(`${t.when}/${t.do}`);
    r.rules.push(fx(t.do, t.when));
  }

  if (tags.child !== 'none' && r.rules.length < LIMITS.maxRules && !r.rules.some((x) => x.effect.kind === 'spawn')) {
    const smaller = tags.child === 'smaller' || tags.child === 'spawn';
    const rule = fx('spawn', 'onHit', smaller ? {} : { count: CHILD_SHOTS });
    rule.effect.child = smaller ? childOf(r, false, []) : childOf(r, true, [fx(tags.child as EffectKind, 'onHit')]);
    r.rules.push(rule);
  }

  if (!editing) {
    if (tags.name) r.look.name = tags.name;
    // A single letter is the matcher's last-resort glyph (the first word it did not know), so an emoji replaces it.
    const letterGlyph = /^\p{L}$/u.test(r.projectile.glyph);
    if (tags.emoji && (r.projectile.shape !== 'glyph' || letterGlyph)) {
      r.projectile.shape = 'glyph';
      r.projectile.glyph = tags.emoji;
    }
    if (tags.color && !base.colourWord) r.look.primary = COLOR_HEX[tags.color];
  }

  return withDescriptions(normalize(r));
}
