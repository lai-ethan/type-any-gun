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
/**
 * How much the tags may add, by the matcher's coverage. Small models over-add mechanics,
 * so the better the matcher read the text, the less the tags add.
 * - At or above READ_WELL: no rules, flights or child.
 * - At or above READ_HALF: one rule.
 * - Below READ_HALF: two rules.
 * - Below READ_POORLY with no weapon noun: the tags may also choose the emitter.
 */
const READ_WELL = 0.67;
const READ_HALF = 0.34;
const READ_POORLY = 0.5;
const MAX_NEW_FLIGHTS = 1;

/** Rules the tags may add at this coverage. */
function ruleBudget(coverage: number): number {
  return coverage >= READ_WELL ? 0 : coverage >= READ_HALF ? 1 : 2;
}
const CHILD_SCALE = 0.5;
const CHILD_SHOTS = 3;

/** Every flight but straight and airdrop (airdrop is for strikes the matcher builds; a model asking for it would mean the gun's own shots fall 12 m ahead). */
export const TAG_FLIGHTS: readonly Flight[] = FLIGHT_KINDS.filter((f) => f !== 'straight' && f !== 'airdrop' && f !== 'sliding');
/**
 * The triggers and effects the model may pick: the core ones plus a handful of the movement,
 * buff and companion ones, so the prompt stays near 2,000 characters. The matcher reads every
 * kind from words; the tags only fill gaps, so a smaller enum costs little.
 */
export const TAG_TRIGGERS: readonly Trigger[] = ['onFire', 'onHit', 'onBounce', 'onKill', 'onExpire', 'onTimer', 'whileHeld',
  'onReload', 'onEmpty', 'whenLowHealth', 'whenAirborne', 'onDamaged', 'onDash', 'always'];
export const TAG_EFFECTS: readonly EffectKind[] = ['spawn', 'explode', 'freeze', 'burn', 'shock', 'pull', 'push', 'swap',
  'shrink', 'grow', 'slowTime', 'split', 'teleport', 'heal', 'shield', 'zone', 'charm', 'damageBoost', 'rateBoost',
  'recoilJump', 'ricochet', 'leech', 'mark', 'gravityFlip', 'confetti', 'speedBoost', 'summonDrone', 'polymorph'];
export const TAG_EMITTERS: readonly TagRead['emitter'][] = [...EMITTER_KINDS.filter((k) => k !== 'stream'), 'none'];
export const TAG_CHILDREN: readonly TagRead['child'][] = ['none', 'smaller', ...TAG_EFFECTS];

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
  charge: 'charge up, one big shot', thrown: 'lobbed in an arc', melee: 'close swing', none: 'no way of firing named',
  homing: 'seeks enemies', bouncing: 'bounces off walls', orbiting: 'circles you', boomerang: 'flies back',
  piercing: 'through enemies', sticky: 'lands, waits', phasing: 'through walls', accelerating: 'speeds up',
  onFire: 'each shot', onHit: 'shot hits an enemy', onBounce: 'shot bounces', onKill: 'shot kills',
  onExpire: 'shot ends', onTimer: 'every second', whileHeld: 'fire held', onReload: 'on reload',
  onEmpty: 'magazine empty', whenLowHealth: 'low health', whenAirborne: 'player airborne',
  onDamaged: 'player hurt',
  spawn: 'more shots', explode: 'area explosion', burn: 'sets on fire', shock: 'chains lightning', pull: 'pulls enemies in',
  push: 'knocks enemies away', swap: 'swaps places', shrink: 'shrinks the target', grow: 'shot grows',
  shield: 'shields the player', slowTime: 'slows all enemies', split: 'splits into pieces', teleport: 'player teleports', zone: 'damaging area',
  charm: 'enemies become allies', damageBoost: 'more damage', rateBoost: 'fires faster', recoilJump: 'knocks player back',
  ricochet: 'jumps to enemies', leech: 'steals health', mark: 'target weakened', gravityFlip: 'enemies float',
  confetti: 'harmless confetti',
  onDash: 'player dashes', always: 'all the time',
  speedBoost: 'player runs faster', summonDrone: 'helper drone', polymorph: 'enemies become critters',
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
  rules: { type: 'array', items: obj({ when: strings(TAG_TRIGGERS), do: strings(TAG_EFFECTS) }) },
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

/** Every level gets its description from describe(); whatever was there is replaced. */
export function withDescriptions(r: Recipe): Recipe {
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
 * word and its glyph, and the better it read the text the less the tags add (see
 * READ_WELL). With `previous` (an edit) the tags only add rules, at most one flight and
 * a child, under the same budget, and only when the matcher read no part from the change
 * (`base.readParts`). Returns a normalized recipe with descriptions
 * regenerated; the inputs are not changed.
 *
 * Rules spend the budget first. A child needs a nesting cue in the text
 * (`base.nestingCue`), coverage under READ_WELL and no spawn or split rule on the gun
 * (a tag spawn rule counts); it is allowed even when the rules used the whole budget.
 */
export function mergeTags(base: MatchDetail, tags: TagRead, previous?: Recipe): Recipe {
  const r = normalize(base.recipe);
  const editing = previous !== undefined;

  // A thematic prompt's look and rule are only the matcher's fallback: what the tags read replaces them.
  if (!editing && base.themed) {
    if (tags.rules.length > 0 || tags.child !== 'none') r.rules = [];
    if (tags.emitter !== 'none') Object.assign(r.look, { body: STARTER.look.body, recoil: STARTER.look.recoil, sound: STARTER.look.sound });
  }

  if (!editing) {
    let untouched = base.archetypeStats ?? statsOf(normalize(STARTER));
    // A word that set how the gun fires ("bomb" throws) wins over the tags' emitter.
    if (!base.archetypeFound && !base.kindWord && base.coverage < READ_POORLY && tags.emitter !== 'none') {
      untouched = applyArchetype(r, tags.emitter);
    }
    applyKnobs(r, tags, untouched);

    // Look first, so a smaller child copies it. A weapon noun names the gun better than the tags do
    // ("Phase Railgun", not "Railgun Strike").
    if (tags.name && !base.archetypeFound && base.defaultName !== undefined && r.look.name === base.defaultName) r.look.name = tags.name;
    // A single letter is the matcher's last-resort glyph (the first word it did not know), so an emoji replaces it.
    const letterGlyph = /^\p{L}$/u.test(r.projectile.glyph);
    if (tags.emoji && (r.projectile.shape !== 'glyph' || letterGlyph || base.themed)) {
      r.projectile.shape = 'glyph';
      r.projectile.glyph = tags.emoji;
    }
    if (tags.color && !base.colourWord) r.look.primary = COLOR_HEX[tags.color];
  }

  // An edit whose words the matcher read ("calls an airstrike") is the matcher's: the tags add no
  // flight, rule or child to it (a model shown the gun echoes its parts or invents new ones).
  if (editing && base.readParts === true) return withDescriptions(normalize(r));

  if (base.coverage < READ_WELL) {
    const flights = new Set(r.projectile.flight);
    for (const f of tags.flights.filter((x) => !flights.has(x)).slice(0, MAX_NEW_FLIGHTS)) flights.add(f);
    if (flights.size > 1) flights.delete('straight');
    r.projectile.flight = [...flights];
  }

  const seen = new Set(r.rules.map((x) => `${x.trigger}/${x.effect.kind}`));
  let budget = ruleBudget(base.coverage);
  for (const t of tags.rules) {
    if (budget === 0 || r.rules.length >= LIMITS.maxRules) break;
    if (seen.has(`${t.when}/${t.do}`)) continue;
    seen.add(`${t.when}/${t.do}`);
    r.rules.push(fx(t.do, t.when));
    budget -= 1;
  }

  const nests = r.rules.some((x) => x.effect.kind === 'spawn' || x.effect.kind === 'split');
  if (tags.child !== 'none' && base.nestingCue === true && base.coverage < READ_WELL && !nests
    && r.rules.length < LIMITS.maxRules) {
    const smaller = tags.child === 'smaller' || tags.child === 'spawn';
    const rule = fx('spawn', 'onHit', smaller ? {} : { count: CHILD_SHOTS });
    rule.effect.child = smaller ? childOf(r, false, []) : childOf(r, true, [fx(tags.child as EffectKind, 'onHit')]);
    r.rules.push(rule);
  }

  return withDescriptions(normalize(r));
}
