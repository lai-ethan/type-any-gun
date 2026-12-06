// Knowledge base integrity: every row parses, every code is valid, no duplicates,
// parents resolve, the sizes the brief asks for.
import { describe, expect, it } from 'vitest';
import { kbStats, knowledge, lookup, parseText, stemsOf, type KbError } from '../../../src/interpret/concepts/knowledge';
import { DATA_FILES } from '../../../src/interpret/concepts/data';
import { DELIVERIES } from '../../../src/interpret/concepts/ontology';

describe('knowledge base', () => {
  it('parses with no errors (codes, duplicates, parents, implied nouns)', () => {
    expect(knowledge().errors.map((e) => `${e.file}:${e.line} ${e.msg}`)).toEqual([]);
  });

  it('has at least 2,500 nouns, 400 verbs and 300 adjectives (headwords)', () => {
    const s = kbStats();
    expect(s.n.headwords).toBeGreaterThanOrEqual(2500);
    expect(s.v.headwords).toBeGreaterThanOrEqual(400);
    expect(s.a.headwords).toBeGreaterThanOrEqual(300);
  });

  it('rejects bad rows', () => {
    const errors: KbError[] = [];
    parseText('thing @wobble\nok s9\nbad #12345\nfine<thing +alive', 'n', 't', errors);
    expect(errors.length).toBe(3);
  });

  it('every verb and weapon head says how it is delivered', () => {
    for (const pos of ['v', 'w'] as const) {
      for (const e of knowledge().byPos[pos].values()) expect(DELIVERIES).toContain(e.delivery);
    }
  });

  it('inherits along hypernym chains', () => {
    const poodle = lookup('poodle', 'n')!.entry;
    expect(poodle.chain).toEqual(expect.arrayContaining(['dog', 'pet', 'mammal', 'animal', 'creature']));
    expect(poodle.props.traits).toContain('alive');
  });

  it('handles plurals, -ing and multi-word names', () => {
    expect(stemsOf('puppies')).toContain('puppy');
    expect(lookup('knives', 'n')?.entry).toBeDefined();
    expect(lookup('ice cream', 'n')?.entry.word).toBe('ice cream');
    expect(lookup('bananas', 'n')?.entry.word).toBe('banana');
    expect(lookup('throwing', 'v')?.entry.word).toBe('throw');
  });

  it('every noun has a shape and a colour after inheritance', () => {
    const missing = [...knowledge().byPos.n.values()].filter((e) => !e.props.shape || e.props.colors.length === 0);
    expect(missing.map((e) => e.word)).toEqual([]);
  });

  it('holds no brand or franchise names', () => {
    const BRANDS = /\b(mario|luigi|koopa|lego|pokemon|pikachu|nerf|frisbee|kleenex|jello|slinky|coke|pepsi|oreo|skittles?|band ?aid|q ?tip|batman|superman|spiderman|yoda|jedi|lightsaber|godzilla|minecraft|fortnite|zelda|sonic the|nutella|tupperware|sharpie|ipad|iphone|airpods|post it|hoover|velcro|jacuzzi|trump)\b/;
    const names = DATA_FILES.flatMap((d) => Object.values(d.sections).join('\n').split('\n'))
      .map((l) => l.replace(/#\s.*$/, '').split(/[\s<]/)[0]!.replace(/_/g, ' ')).join(',');
    expect(names.split(',').filter((n) => BRANDS.test(n))).toEqual([]);
  });
});
