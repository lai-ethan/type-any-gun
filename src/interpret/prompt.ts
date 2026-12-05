// What the language model is shown in tagger mode: a short system prompt listing the
// tag values with a few words each, five worked examples, then the player's text.
// The reply is held to TAG_SCHEMA (tags.ts). Pure data code: no three.js, no DOM.

import { describe } from '../recipe/describe';
import { EFFECT_KINDS, TRIGGER_KINDS, type Recipe } from '../recipe/schema';
import { COLOR_NAMES, TAG_EMITTERS, TAG_FLIGHTS, gloss, type TagRead } from './tags';

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

const glossed = (values: readonly string[]): string => values.map((v) => `${v}=${gloss(v)}`).join('; ');

function systemPrompt(): string {
  return [
    'Read a player\'s gun description and answer with tags. For anything odd pick the nearest meaning; '
      + 'leave lists empty when nothing fits. Never add homing unless the text says shots seek, follow or chase.',
    'Use the fewest rules that capture the idea (0 to 2). child is none unless the shots release other shots or things.',
    `emitter: ${glossed(TAG_EMITTERS)}`,
    `flights (up to 3): ${glossed(TAG_FLIGHTS)}`,
    `rules (up to 4) {when, do}. when: ${glossed(TRIGGER_KINDS)}`,
    `do: ${glossed(EFFECT_KINDS)}`,
    'child: none; smaller=shots release small copies of the gun; or a do value=shots release things that do it',
    'power, rate, size, speed: 1-5, 3=normal',
    'name: a short gun name. emoji: one emoji for the shots, or "". '
      + `color: ${COLOR_NAMES.join(', ')}`,
  ].join('\n');
}

/** Every key, in TAG_SCHEMA's order: the grammar writes keys in that order. */
function reply(t: TagRead): string {
  return JSON.stringify(t);
}

const EXAMPLES: [string, TagRead][] = [
  ['a heavy revolver', {
    emitter: 'single', flights: [], rules: [], child: 'none',
    power: 4, rate: 2, size: 3, speed: 4, name: 'Old Thunder', emoji: '', color: 'silver',
  }],
  ['a shotgun that fires tiny shotguns', {
    emitter: 'spread', flights: [], rules: [], child: 'smaller',
    power: 3, rate: 3, size: 3, speed: 3, name: 'Shotgun Nest', emoji: '', color: 'black',
  }],
  ['gets stronger when I\'m hurt', {
    emitter: 'none', flights: [], rules: [{ when: 'whenLowHealth', do: 'damageBoost' }], child: 'none',
    power: 3, rate: 3, size: 3, speed: 3, name: 'Last Stand', emoji: '', color: 'red',
  }],
  ['the wrath of the ocean', {
    emitter: 'beam', flights: [], rules: [{ when: 'onHit', do: 'push' }], child: 'none',
    power: 3, rate: 3, size: 4, speed: 3, name: 'Ocean\'s Wrath', emoji: '🌊', color: 'blue',
  }],
  ['one shot deletes any enemy', {
    emitter: 'charge', flights: ['piercing'], rules: [], child: 'none',
    power: 5, rate: 1, size: 4, speed: 5, name: 'Delete Key', emoji: '', color: 'black',
  }],
];

function freshMessage(text: string): string {
  return `Gun: ${text}`;
}

function editMessage(text: string, previous: Recipe): string {
  return `Current gun: ${describe(previous)}\nChange: ${text}`;
}

/**
 * The full conversation for one request: the system prompt, the five examples as
 * user/assistant turns, then the player's text. With `previous`, the last turn also
 * says in one line what the current gun does.
 */
export function buildTagMessages(text: string, previous?: Recipe): ChatMessage[] {
  const out: ChatMessage[] = [{ role: 'system', content: systemPrompt() }];
  for (const [t, tags] of EXAMPLES) {
    out.push({ role: 'user', content: freshMessage(t) });
    out.push({ role: 'assistant', content: reply(tags) });
  }
  out.push({ role: 'user', content: previous ? editMessage(text, previous) : freshMessage(text) });
  return out;
}
