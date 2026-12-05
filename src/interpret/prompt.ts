// What the language model is shown: a small system prompt generated from the parts
// catalogue, six worked examples, and a JSON Schema its output is held to.
// Pure data code: no three.js, no DOM.

import { applyEdit } from '../recipe/edit';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../recipe/parts';
import {
  BODY_KINDS, EFFECT_KINDS, EMITTER_KINDS, FLIGHT_KINDS, LIMITS, RECOIL_KINDS, SHAPE_KINDS, SOUND_KINDS, STARTER,
  TRIGGER_KINDS, normalize, type Recipe,
} from '../recipe/schema';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

// ---------------------------------------------------------------------------
// Schema

const NUM = { type: 'number' } as const;
const INT = { type: 'integer' } as const;
const STR = { type: 'string' } as const;
const oneOf = (values: readonly string[]) => ({ type: 'string', enum: [...values] });

function obj(properties: Record<string, object>, required: string[] = []): object {
  return { type: 'object', properties, required, additionalProperties: false };
}

/**
 * Loose on purpose: numbers have types but no ranges (normalize clamps them), and only
 * the fields that carry the idea are required, so the model can leave the rest at the
 * plain-pistol defaults and write less. `depth` 1 is the gun itself; its spawn children
 * are depth 2 and have no children of their own.
 */
function recipeSchema(depth: 1 | 2): object {
  const effect: Record<string, object> = { kind: oneOf(EFFECT_KINDS), power: NUM, radius: NUM, durationS: NUM, count: INT };
  if (depth === 1) effect.child = recipeSchema(2);
  return obj({
    emitter: obj({
      kind: oneOf(EMITTER_KINDS), rate: NUM, count: INT, spreadDeg: NUM, magazine: INT,
      reloadS: NUM, chargeS: NUM, kick: NUM, selfDamage: NUM,
    }, ['kind']),
    projectile: obj({
      shape: oneOf(SHAPE_KINDS), glyph: STR, speed: NUM, size: NUM, gravity: NUM, lifeS: NUM, damage: NUM,
      flight: { type: 'array', items: oneOf(FLIGHT_KINDS) },
    }),
    rules: { type: 'array', items: obj({ trigger: oneOf(TRIGGER_KINDS), effect: obj(effect, ['kind']), everyS: NUM }, ['trigger', 'effect']) },
    look: obj({
      name: STR, primary: STR, secondary: STR,
      sound: oneOf(SOUND_KINDS), recoil: oneOf(RECOIL_KINDS), body: oneOf(BODY_KINDS),
    }),
  }, depth === 1 ? ['emitter', 'projectile', 'rules', 'look'] : ['emitter', 'projectile']);
}

/** JSON Schema for the model's output: a Recipe with spawn children unrolled to depth 2, no $ref. */
export const LOOSE_SCHEMA: object = recipeSchema(1);

// ---------------------------------------------------------------------------
// System prompt

/** Only the emitter kinds whose names do not say what they do. */
const EMITTER_NOTES = 'spread: count shots at once in a fan; burst: count shots in quick succession; '
  + 'charge: waits chargeS, then fires; thrown: lobbed, falls under gravity';

const range = ([lo, hi]: readonly [number, number]): string => `${lo}-${hi}`;
const list = (values: readonly string[]): string => values.join('|');

function systemPrompt(): string {
  const L = LIMITS;
  const e = STARTER.emitter;
  const p = STARTER.projectile;
  return [
    'You design guns for a game. Reply with one JSON recipe for the player\'s idea, nothing else.',
    `emitter: kind (${list(EMITTER_KINDS)}; ${EMITTER_NOTES}), rate ${range(L.rate)} shots/s, `
      + `count ${range(L.count)}, spreadDeg ${range(L.spreadDeg)}, magazine ${range(L.magazine)}, reloadS ${range(L.reloadS)}, `
      + `chargeS ${range(L.chargeS)}, kick ${range(L.kick)}, selfDamage ${range(L.selfDamage)}.`,
    `projectile: shape (${list(SHAPE_KINDS)}), glyph (an emoji, for shape glyph), speed ${range(L.speed)}, `
      + `size ${range(L.size)}, gravity ${range(L.gravity)}, lifeS ${range(L.lifeS)}, damage ${range(L.damage)}, flight (list).`,
    `rules: up to ${L.maxRules} of {trigger, effect: {kind, power ${range(L.power)}, radius ${range(L.radius)}, `
      + `durationS ${range(L.durationS)}, count ${range(L.effectCount)}, child}, everyS ${range(L.everyS)}}. `
      + 'child is only for spawn: the smaller gun it fires.',
    `look: name (max 40 chars), primary and secondary (#rrggbb), sound (${list(SOUND_KINDS)}), `
      + `recoil (${list(RECOIL_KINDS)}), body (${list(BODY_KINDS)}).`,
    `Left-out fields stay as a plain pistol: rate ${e.rate}, magazine ${e.magazine}, reloadS ${e.reloadS}, `
      + `kick ${e.kick}, speed ${p.speed}, size ${p.size}, lifeS ${p.lifeS}, damage ${p.damage}.`,
    'Triggers:',
    ...TRIGGER_KINDS.map((t) => `${t}: ${TRIGGERS[t].meaning}`),
    'Effects:',
    ...EFFECT_KINDS.map((k) => `${k}: ${EFFECTS[k].meaning}`),
    'Flights:',
    ...FLIGHT_KINDS.map((f) => `${f}: ${FLIGHTS[f].meaning}`),
    'For anything the parts cannot do exactly, pick the nearest mechanics. Theme the look freely. '
      + 'When given a current gun, return the whole changed recipe, keeping everything the player did not ask to change.',
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Worked examples

/** A recipe as the model reads and writes it: no version, no description. */
function forModel(r: Recipe): string {
  const { v: _v, description: _d, ...rest } = r;
  return JSON.stringify(rest);
}

function freshMessage(text: string): string {
  return `Gun: ${text}`;
}

function editMessage(text: string, previous: Recipe): string {
  return `Current gun: ${forModel(previous)}\nChange: ${text}`;
}

const REVOLVER = {
  emitter: { kind: 'single', rate: 2, magazine: 6, kick: 0.6 },
  projectile: { speed: 90, damage: 30 },
  rules: [],
  look: { name: 'Old Revolver', primary: '#6b4f2a', secondary: '#c0c0c0', sound: 'boom', recoil: 'heavy', body: 'pistol' },
};

/** The previous gun in the edit example, as the game would pass it. */
const EDIT_BEFORE: Recipe = normalize(REVOLVER);
const EDIT_AFTER: Recipe = applyEdit(EDIT_BEFORE, {
  projectile: { flight: ['bouncing'] },
  addRules: [{ trigger: 'onHit', effect: { kind: 'freeze', power: 0.6, radius: 3, durationS: 2, count: 1 }, everyS: 1 }],
});

/** [player text, previous gun or undefined, model reply]. Keys follow the schema's order: the grammar enforces it. */
const EXAMPLES: [string, Recipe | undefined, string][] = [
  ['a revolver', undefined, JSON.stringify(REVOLVER)],
  ['a shotgun that fires smaller shotguns', undefined, JSON.stringify({
    emitter: { kind: 'spread', rate: 1.2, count: 6, spreadDeg: 25, magazine: 4, kick: 0.7 },
    projectile: { lifeS: 0.8, damage: 8 },
    rules: [{ trigger: 'onHit', effect: { kind: 'spawn', count: 2, child: {
      emitter: { kind: 'spread', count: 3, spreadDeg: 20 }, projectile: { size: 0.08, damage: 4 },
    } } }],
    look: { name: 'Shotgun Nest', primary: '#3a3a3a', secondary: '#d4a017', sound: 'boom', recoil: 'heavy', body: 'long' },
  })],
  ['gets stronger when I am low on health', undefined, JSON.stringify({
    emitter: { kind: 'single' },
    projectile: {},
    rules: [{ trigger: 'whenLowHealth', effect: { kind: 'damageBoost', power: 0.8 } }],
    look: { name: 'Last Stand', primary: '#7a0010', secondary: '#ff3b3b', sound: 'thump', recoil: 'snap', body: 'pistol' },
  })],
  ['a gun that shoots angry bees', undefined, JSON.stringify({
    emitter: { kind: 'single', rate: 8 },
    projectile: { shape: 'glyph', glyph: '🐝', speed: 25, damage: 4, flight: ['homing'] },
    rules: [{ trigger: 'onHit', effect: { kind: 'burn', power: 0.3 } }],
    look: { name: 'Hive Blaster', primary: '#f5c518', secondary: '#1a1a1a', sound: 'whir', recoil: 'float', body: 'orb' },
  })],
  ['kills everything instantly', undefined, JSON.stringify({
    emitter: { kind: 'charge', magazine: 1, chargeS: 6, kick: 1 },
    projectile: { size: 0.6, damage: 100, flight: ['piercing'] },
    rules: [{ trigger: 'onHit', effect: { kind: 'explode', power: 1, radius: 6 } }],
    look: { name: 'The End', primary: '#111111', secondary: '#9b30ff', sound: 'boom', recoil: 'heavy', body: 'long' },
  })],
  ['make it bounce and freeze what it hits', EDIT_BEFORE, forModel(EDIT_AFTER)],
];

/**
 * The full conversation for one request: the system prompt, the six examples as
 * user/assistant turns, then the player's text. With `previous`, the last turn also
 * carries the current gun as compact JSON.
 */
export function buildMessages(text: string, previous?: Recipe): ChatMessage[] {
  const out: ChatMessage[] = [{ role: 'system', content: systemPrompt() }];
  for (const [t, prev, reply] of EXAMPLES) {
    out.push({ role: 'user', content: prev ? editMessage(t, prev) : freshMessage(t) });
    out.push({ role: 'assistant', content: reply });
  }
  out.push({ role: 'user', content: previous ? editMessage(text, previous) : freshMessage(text) });
  return out;
}
