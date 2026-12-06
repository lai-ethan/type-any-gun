// The standing ruling: a typed thing brings its look and at most ONE obvious intrinsic effect (fire burns, ice
// freezes, heavy knocks back, bees sting). Checked over every noun in the object, animal and food data: the
// noun alone, fired from a gun, gets at most one behaviour from its own nature (a rule or a flight).
import { describe, expect, it } from 'vitest';
import { understand } from '../../../src/interpret/concepts';
import { DATA_FILES } from '../../../src/interpret/concepts/data';

const PAYLOAD_FROM = /^(surface|trait|element|material|mass|size|shape|chain):/;

function nouns(file: string): string[] {
  const text = DATA_FILES.find((f) => f.file === file)!.sections.NOUNS ?? '';
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split(/[<,\s]/)[0]!.replace(/_/g, ' ')).filter(Boolean);
}

describe('one intrinsic effect per typed noun', () => {
  for (const file of ['objects', 'animals', 'food']) {
    it(`every ${file} noun shot from a gun brings at most one behaviour of its own`, () => {
      const over: string[] = [];
      for (const n of nouns(file)) {
        const u = understand(`gun that shoots ${n}`);
        // A name the reader splits into a noun and describing words ("four leaf clover charm") is several words.
        const w = u.payloads[0]?.words;
        if (n.includes(' ') || (w && (w.mods.length > 0 || w.donors.length > 0))) continue;
        const own = u.behaviours.filter((b) => (b.part.startsWith('rule:') || b.part.startsWith('flight:')) && PAYLOAD_FROM.test(b.from)
          && !/^rule:[^:]+:summon/.test(b.part));
        if (own.length > 1) over.push(`${n}: ${own.map((b) => `${b.part} (${b.from})`).join(', ')}`);
      }
      expect(over).toEqual([]);
    });
  }

  it('describing words typed with it still say what they do ("explosive", "melted")', () => {
    const u = understand('gun that shoots explosive bananas');
    expect(u.parts.rules.some((r) => r.effect.kind === 'explode')).toBe(true);
  });
});
