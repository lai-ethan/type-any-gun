import { describe, expect, it } from 'vitest';
import { LOOSE_SCHEMA, buildMessages } from '../../src/interpret/prompt';
import { EFFECTS, FLIGHTS, TRIGGERS } from '../../src/recipe/parts';
import { EFFECT_KINDS, STARTER, TRIGGER_KINDS, normalize } from '../../src/recipe/schema';

type Schema = { properties: Record<string, Schema>; items: Schema; enum?: string[] };
const s = LOOSE_SCHEMA as unknown as Schema;
const effectOf = (recipe: Schema): Schema => recipe.properties.rules!.items.properties.effect!;

describe('LOOSE_SCHEMA', () => {
  it('LOOSE_SCHEMA has no $ref and lists all 25 effects and 12 triggers', () => {
    expect(JSON.stringify(LOOSE_SCHEMA)).not.toContain('$ref');
    const effectEnum = effectOf(s).properties.kind!.enum!;
    const triggerEnum = s.properties.rules!.items.properties.trigger!.enum!;
    expect(effectEnum).toHaveLength(25);
    expect(new Set(effectEnum)).toEqual(new Set(EFFECT_KINDS));
    expect(triggerEnum).toHaveLength(12);
    expect(new Set(triggerEnum)).toEqual(new Set(TRIGGER_KINDS));
  });

  it('unrolls spawn children to depth 2 and stops there', () => {
    const child = effectOf(s).properties.child!;
    expect(child).toBeDefined();
    expect(effectOf(child).properties.kind!.enum).toHaveLength(25);
    expect(effectOf(child).properties.child).toBeUndefined();
  });

  it('is plain JSON', () => {
    expect(JSON.parse(JSON.stringify(LOOSE_SCHEMA))).toEqual(LOOSE_SCHEMA);
  });
});

describe('buildMessages', () => {
  const messages = buildMessages('a laser sword gun');
  const system = messages[0]!.content;

  it('system prompt mentions every part meaning', () => {
    for (const part of [...Object.values(EFFECTS), ...Object.values(TRIGGERS), ...Object.values(FLIGHTS)]) {
      expect(system).toContain(part.meaning);
    }
    for (const kind of [...EFFECT_KINDS, ...TRIGGER_KINDS]) expect(system).toContain(`\n${kind}: `);
  });

  it('is a system prompt, six worked examples, then the player text', () => {
    expect(messages).toHaveLength(14);
    expect(messages[0]!.role).toBe('system');
    for (let i = 1; i < 13; i++) expect(messages[i]!.role).toBe(i % 2 === 1 ? 'user' : 'assistant');
    expect(messages[13]).toEqual({ role: 'user', content: 'Gun: a laser sword gun' });
  });

  it('every example reply is JSON that normalizes to a gun with mechanics', () => {
    const replies = messages.filter((m) => m.role === 'assistant').map((m) => JSON.parse(m.content) as unknown);
    for (const reply of replies) {
      const r = normalize(reply);
      const plain = r.rules.length === 0
        && JSON.stringify(r.emitter) === JSON.stringify(STARTER.emitter)
        && JSON.stringify(r.projectile) === JSON.stringify(STARTER.projectile);
      expect(plain).toBe(false);
    }
  });

  it('every example reply fits LOOSE_SCHEMA, keys in schema order (the grammar enforces order)', () => {
    type Node = { type?: string; properties?: Record<string, Node>; required?: string[]; items?: Node; enum?: string[] };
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
    for (const m of messages.filter((x) => x.role === 'assistant')) check(JSON.parse(m.content), LOOSE_SCHEMA as Node, 'reply');
  });

  it('the examples include a nested spawn and an edit of a previous gun', () => {
    const replies = messages.filter((m) => m.role === 'assistant').map((m) => normalize(JSON.parse(m.content)));
    expect(replies.some((r) => r.rules.some((x) => x.effect.kind === 'spawn' && x.effect.child))).toBe(true);
    expect(messages.some((m) => m.role === 'user' && m.content.startsWith('Current gun: {'))).toBe(true);
  });

  it('stays small: system prompt and examples under about 1,800 tokens', () => {
    // An estimate, not a tokenizer count: this mix of short English lines and compact
    // JSON runs about 3.5 characters per token or more, so 6,300 characters is about 1,800 tokens.
    const chars = messages.slice(0, 13).reduce((n, m) => n + m.content.length, 0);
    expect(chars).toBeLessThanOrEqual(6300);
  });

  it('with previous, the last turn carries it as compact JSON without description', () => {
    const previous = { ...STARTER, description: 'SECRET DESCRIPTION' };
    const last = buildMessages('make it bigger', previous).at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content).toContain('Change: make it bigger');
    const json = /^Current gun: (\{.*\})\n/.exec(last.content)![1]!;
    expect(JSON.stringify(JSON.parse(json))).toBe(json);
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.emitter).toEqual(STARTER.emitter);
    expect(parsed.rules).toEqual([]);
    expect(last.content).not.toContain('SECRET DESCRIPTION');
  });
});
