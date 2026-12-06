import { describe, expect, it } from 'vitest';
import { buildTagMessages } from '../../src/interpret/prompt';
import { COLOR_NAMES, TAG_CHILDREN, TAG_EFFECTS, TAG_EMITTERS, TAG_FLIGHTS, TAG_SCHEMA, TAG_TRIGGERS, gloss, parseTags } from '../../src/interpret/tags';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { EFFECT_KINDS, STARTER, TRIGGER_KINDS, normalize } from '../../src/recipe/schema';

describe('buildTagMessages', () => {
  const messages = buildTagMessages('a laser sword gun');
  const system = messages[0]!.content;
  const replies = messages.filter((m) => m.role === 'assistant').map((m) => JSON.parse(m.content) as Record<string, unknown>);

  it('the system prompt names every enum value', () => {
    const values = [...TAG_EMITTERS, ...TAG_FLIGHTS, ...TAG_TRIGGERS, ...TAG_EFFECTS, ...TAG_CHILDREN, ...COLOR_NAMES];
    for (const v of values) expect(system, v).toMatch(new RegExp(`\\b${v}\\b`));
    expect(system).not.toMatch(/\bstraight\b/);
  });

  it('each value has a 2-5 word gloss', () => {
    for (const v of [...TAG_EMITTERS, ...TAG_FLIGHTS, ...TAG_TRIGGERS, ...TAG_EFFECTS]) {
      const words = gloss(v).split(' ').length;
      expect(words, `${v}: ${gloss(v)}`).toBeGreaterThanOrEqual(2);
      expect(words, `${v}: ${gloss(v)}`).toBeLessThanOrEqual(5);
      expect(system).toContain(`${v}=${gloss(v)}`);
    }
  });

  it('the tag enums are subsets of the full trigger and effect lists', () => {
    for (const t of TAG_TRIGGERS) expect(TRIGGER_KINDS).toContain(t);
    for (const e of TAG_EFFECTS) expect(EFFECT_KINDS).toContain(e);
  });

  it('the system prompt stays under 2,000 characters (about 600 tokens)', () => {
    expect(system.length).toBeLessThan(2000);
  });

  it('asks for the fewest rules and no child unless shots release things', () => {
    expect(system).toContain('fewest rules');
    expect(system).toContain('child is none unless');
  });

  it('says not to add homing unless the text asks for it', () => {
    expect(system).toMatch(/homing/);
    expect(system).toMatch(/seek|follow|chase/);
  });

  it('is a system prompt, five worked examples, then the player text', () => {
    expect(messages).toHaveLength(12);
    expect(messages[0]!.role).toBe('system');
    for (let i = 1; i < 11; i++) expect(messages[i]!.role).toBe(i % 2 === 1 ? 'user' : 'assistant');
    expect(messages[11]).toEqual({ role: 'user', content: 'Gun: a laser sword gun' });
  });

  it('every example reply fits TAG_SCHEMA, keys in schema order (the grammar enforces order)', () => {
    type Node = { type?: string; properties?: Record<string, Node>; required?: string[]; items?: Node; enum?: unknown[] };
    function check(value: unknown, schema: Node, path: string): void {
      if (schema.enum) { expect(schema.enum, path).toContain(value); return; }
      if (schema.type === 'array') {
        expect(Array.isArray(value), path).toBe(true);
        (value as unknown[]).forEach((v, i) => check(v, schema.items!, `${path}[${i}]`));
        return;
      }
      if (schema.type === 'object') {
        const keys = Object.keys(value as object);
        const order = Object.keys(schema.properties!);
        for (const k of schema.required ?? []) expect(keys, `${path} needs ${k}`).toContain(k);
        expect(keys.map((k) => order.indexOf(k)), `${path} key order`).toEqual(
          [...keys.map((k) => order.indexOf(k))].sort((a, b) => a - b));
        expect(keys.every((k) => order.includes(k)), `${path} unknown key`).toBe(true);
        for (const k of keys) check((value as Record<string, unknown>)[k], schema.properties![k]!, `${path}.${k}`);
        return;
      }
      if (schema.type === 'integer') expect(Number.isInteger(value), path).toBe(true);
      else expect(typeof value, path).toBe(schema.type);
    }
    for (const reply of replies) check(reply, TAG_SCHEMA as Node, 'reply');
  });

  it('every example reply parses back to itself', () => {
    for (const reply of replies) expect(parseTags(reply)).toEqual(reply);
  });

  it('the examples cover a nested child, a condition, a gun with no emitter and an overpowered wish', () => {
    expect(replies.some((r) => r.child === 'smaller')).toBe(true);
    expect(replies.some((r) => (r.rules as { when: string; do: string }[])
      .some((x) => x.when === 'whenLowHealth' && x.do === 'damageBoost'))).toBe(true);
    expect(replies.some((r) => r.emitter === 'none')).toBe(true);
    expect(replies.some((r) => r.power === 5)).toBe(true);
    // Small models over-add homing; the examples never show it.
    expect(replies.every((r) => !(r.flights as string[]).includes('homing'))).toBe(true);
  });

  it('with previous, the last turn describes the current gun and asks for the change', () => {
    // The description is written fresh, so a stale or hostile one is never shown.
    const previous = normalize({ ...STARTER, emitter: { ...STARTER.emitter, kind: 'spread' }, description: 'SECRET' });
    const last = buildTagMessages('make it bounce', previous).at(-1)!;
    expect(last).toEqual({ role: 'user', content: `Current gun: ${describeRecipe(previous)}\nChange: make it bounce` });
  });
});
