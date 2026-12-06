// Sentence → roles.
import { describe, expect, it } from 'vitest';
import { parse, tokenize } from '../../../src/interpret/concepts/parse';
import { understand } from '../../../src/interpret/concepts';

describe('parse', () => {
  it('tokenizes contractions, hyphens and punctuation', () => {
    expect(tokenize("It's a fart-o-matic!! I'm done")).toEqual(['it', 'is', 'a', 'fart', 'o', 'matic', ',', 'i', 'am', 'done']);
  });

  it('"X launcher": X is the payload, launcher the head', () => {
    const p = parse('poop launcher');
    expect(p.heads.map((h) => h.word)).toEqual(['launcher']);
    expect(p.payloads[0]!.noun.via[0]).toBe('poop');
  });

  it('"gun that shoots X": the head and the payload', () => {
    const u = understand('gun that shoots bees');
    expect(u.delivery).toBe('shoot');
    expect(u.payloads[0]!.noun).toBe('bee');
  });

  it('"throw X at them": the target is dropped', () => {
    const p = parse('throw rocks at them');
    expect(p.verbs[0]!.via[0]).toBe('throw');
    expect(p.payloads.map((x) => x.noun.via[0])).toEqual(['rock']);
  });

  it('"bite with my mouth": verb and body part, no payload', () => {
    const p = parse('bite with my mouth');
    expect(p.body?.part).toBe('mouth');
    expect(p.payloads).toEqual([]);
  });

  it('"my farts are deadly": a possessed bodily thing plus a predicate modifier', () => {
    const p = parse('my farts are deadly');
    expect(p.payloads[0]!.mine).toBe(true);
    expect(p.payloads[0]!.noun.via[0]).toBe('fart');
    expect([...p.payloads[0]!.mods, ...p.looseMods].map((m) => m.word)).toContain('deadly');
  });

  it('"sword made of cheese": cheese donates the material', () => {
    const u = understand('sword made of cheese');
    expect(u.delivery).toBe('swing');
    expect(u.payloads[0]!.props.material).toBe('food');
    expect(u.name).toBe('Cheese Sword');
  });

  it('"cats wearing tiny hats": the cats are thrown, the hats are what they wear', () => {
    for (const [t, noun] of [['a cannon that fires very angry cats wearing tiny hats', 'cats'], ['throw a dog holding a balloon', 'dog'], ['bees carrying swords', 'bees']] as const) {
      const u = understand(t);
      expect(u.payloads.map((p) => p.words.noun), t).toEqual([noun]);
    }
  });

  it('"give me …" only asks for it: nothing is summoned', () => {
    const u = understand('give me a hose that sprays warm chicken soup everywhere');
    expect(u.delivery).toBe('stream');
    expect(u.payloads.map((p) => p.words.noun)).toEqual(['chicken soup']);
    expect(understand('make me a poop launcher').delivery).toBe(understand('poop launcher').delivery);
  });

  it('"X but Y": Y modifies X', () => {
    const u = understand('fart spray but it is on fire');
    expect(u.payloads[0]!.props.element).toBe('fire');
  });

  it('lists give several payloads', () => {
    const u = understand('throw rocks, eggs and bananas');
    expect(u.payloads.map((x) => x.noun)).toEqual(['rock', 'egg', 'banana']);
  });

  it('counts', () => {
    expect(understand('shoots 5 cats').parts.emitter.count).toBe(5);
    expect(understand('three frogs launcher').parts.emitter.count).toBe(3);
  });

  it('typos and slang', () => {
    expect(understand('chiken launcher').payloads[0]!.noun).toBe('chicken');
    expect(understand('dookie launcher').payloads[0]!.props.traits).toContain('gross');
    expect(understand('yeet bananas').delivery).toBe('throw');
  });

  it('explicit mechanics are left for the matcher', () => {
    expect(understand('chickens that explode when I dash').leftovers).toEqual(['that explode when i dash']);
    expect(understand('bee gun, every third shot freezes').leftovers).toEqual(['every third shot freezes']);
    expect(understand('homing bees').leftovers).toEqual([]);
  });

  it('a bare noun: a living pet is summoned, a thing is fired', () => {
    expect(understand('a cat').delivery).toBe('summon');
    expect(understand('a dragon').delivery).toBe('summon');
    expect(understand('bees').delivery).toBe('shoot');
    expect(understand('a brick').payloads[0]!.noun).toBe('brick');
  });
});
