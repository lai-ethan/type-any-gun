// Reading words the knowledge base does not have.
import { describe, expect, it } from 'vitest';
import { correctTypo, guess, infer, modelPrompt, parseModelReply, askAbout } from '../../../src/interpret/concepts/infer';
import { understand, understandWithModel } from '../../../src/interpret/concepts';

describe('infer', () => {
  it.each([
    ['fartzooka', 'suffix', 'fart'],
    ['poopinator', 'suffix', 'poop'],
    ['snotcannon', 'suffix', 'snot'],
    ['poopoo', 'known', 'poopoo'],
    ['poooooop', 'stretched', 'poop'],
    ['fartttt', 'stretched', 'fart'],
    ['bannana', 'typo', 'banana'],
    ['chiken', 'typo', 'chicken'],
    ['megafart', 'prefix', 'fart'],
    ['boogerblaster', 'suffix', 'booger'],
  ])('%s → %s via %s', (w, how, via) => {
    const r = infer(w)!;
    expect(r.how).toBe(how);
    expect(r.via[0]).toBe(via);
  });

  it('a suffix compound carries its weapon head', () => {
    expect(infer('fartzooka')!.head?.delivery).toBe('launch');
    expect(infer('cheeseinator')!.head).toBeDefined();
  });

  it('typos need the same first letter and a close spelling', () => {
    expect(correctTypo('xqzzy')).toBeUndefined();
    expect(correctTypo('torpedoe')).toBe('torpedo');
  });

  it('the last-resort guess is stable and complete', () => {
    for (const w of ['blorp', 'zingwhack', 'quaffle', 'snerk', 'oobleck2', 'vexxor']) {
      const a = guess(w);
      expect(guess(w)).toEqual(a);
      expect(a.props.shape).toBeDefined();
      expect(a.props.material).toBeDefined();
      expect(a.props.colors.length).toBe(2);
      expect(a.how).toBe('guess');
    }
  });

  it('letter shapes steer the guess: round names are blobby, spiky names are sharp', () => {
    expect(guess('bloobloo').props.shape).toBe('blob');
    expect(guess('kritzik').props.surface).toContain('sharp');
  });

  it('parses a model reply strictly', () => {
    const f = parseModelReply('shape=ball material=rubber element=none surface=bouncy traits=funny,cute,flying size=2 mass=1 colors=#e04040,#ffffff')!;
    expect(f.shape).toBe('ball');
    expect(f.material).toBe('rubber');
    expect(f.surface).toEqual(['bouncy']);
    expect(f.traits).toEqual(['funny', 'cute', 'flying']);
    expect(f.colors).toEqual(['#e04040', '#ffffff']);
    expect(parseModelReply('I think it is a kind of fish')).toBeNull();
    expect(parseModelReply('shape=wibble material=moon')).toBeNull();
    expect(parseModelReply(42)).toBeNull();
    expect(modelPrompt('zorb').split('\n').length).toBeLessThanOrEqual(8);
  });

  it('uses an injected model for guessed words and survives a failing one', async () => {
    const asked: string[] = [];
    const ask = async (p: string) => { asked.push(p); return 'shape=creature material=flesh traits=alive,cute size=2 mass=1 colors=#80c0ff,#ffffff'; };
    const u = await understandWithModel('zorbleflap launcher', ask);
    expect(asked.length).toBe(1);
    expect(u.payloads[0]!.how).toBe('model');
    expect(u.payloads[0]!.props.traits).toContain('alive');
    const failing = async () => { throw new Error('no gpu'); };
    const v = await understandWithModel('zorbleflap launcher', failing);
    expect(v).toEqual(understand('zorbleflap launcher'));
    expect((await askAbout(['a', 'b', 'c', 'd'], ask)).size).toBe(3);
  });
});
