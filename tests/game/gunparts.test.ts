import { describe, expect, it } from 'vitest';
import { gunLayout } from '../../src/game/render/gunparts';
import { BODY_KINDS, EMITTER_KINDS, STARTER, type Emitter, type Look } from '../../src/recipe/schema';

// Unnamed: the body is the only hint (a name like 'Starter Pistol' would settle the family itself, gunfamily.ts).
const look = (body: Look['body']): Look => ({ ...STARTER.look, name: '', body });
const emitter = (e: Partial<Emitter> = {}): Emitter => ({ ...STARTER.emitter, ...e });
/** A comparable fingerprint of a layout's parts. */
const shapeKey = (body: Look['body'], e: Emitter) =>
  JSON.stringify(gunLayout(look(body), e).parts.map((p) => [p.shape, p.size, p.pos]));

describe('gunLayout', () => {
  it('builds a different gun for every body', () => {
    const keys = BODY_KINDS.map((b) => shapeKey(b, emitter()));
    expect(new Set(keys).size).toBe(BODY_KINDS.length);
    for (const b of BODY_KINDS) {
      const l = gunLayout(look(b), emitter());
      expect(l.parts.length).toBeGreaterThanOrEqual(4);
      expect(l.muzzle[2]).toBeLessThan(0);
    }
  });

  it('adds visible parts for every emitter kind but single', () => {
    const base = shapeKey('pistol', emitter({ kind: 'single' }));
    for (const kind of EMITTER_KINDS.filter((k) => k !== 'single')) {
      expect(shapeKey('pistol', emitter({ kind })), kind).not.toBe(base);
    }
  });

  it('gives a wide gun one barrel per shot, two to six', () => {
    const barrels = (count: number) =>
      gunLayout(look('wide'), emitter({ count })).parts.filter((p) => p.shape === 'cyl').length;
    expect(barrels(1)).toBe(2);
    expect(barrels(4)).toBe(4);
    expect(barrels(24)).toBe(6);
  });

  it('marks fast, hard-kicking and big-magazine guns', () => {
    const n = (e: Partial<Emitter>) => gunLayout(look('long'), emitter(e), undefined, 'rifle').parts.length;
    const plain = n({});
    expect(n({ rate: 15 })).toBeGreaterThan(plain);
    expect(n({ kick: 0.9 })).toBeGreaterThan(plain);
    expect(n({ magazine: 100 })).toBeGreaterThan(plain);
  });
});
