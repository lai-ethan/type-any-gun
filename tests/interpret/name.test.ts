import { describe, expect, it } from 'vitest';
import { matchRecipe } from '../../src/interpret/matcher';
import { NAMER_WORDS, payloadNoun } from '../../src/interpret/name';

describe('explosive gun names', () => {
  it.each([
    ['mines', 'Minelayer'],
    ['land mines', 'Minelayer'],
    ['gun that shoots mines', 'Minelayer'],
    ['c4', 'C4 Launcher'],
    ['sticky bombs', 'Sticky Bomb Launcher'],
    ['satchel charges', 'Satchel Charge Launcher'],
    ['nukes', 'Nuke Launcher'],
    ['cluster bombs', 'Cluster Bomber'],
    ['missiles', 'Missile Launcher'],
    ['homing missiles', 'Homing Missile Launcher'],
    ['molotovs', 'Molotov Lobber'],
    ['dynamite', 'Dynamite Launcher'],
    ['throws dynamite', 'Dynamite Launcher'],
    ['throws c4', 'C4 Launcher'],
    ['tnt', 'TNT Launcher'],
  ])('%s → %s', async (text, name) => {
    expect((await matchRecipe(text)).look.name).toBe(name);
  });

  it('a throwing verb never reads as a modifier', async () => {
    const name = (await matchRecipe('throws grenades')).look.name;
    expect(name.toLowerCase()).not.toContain('throw');
  });

  it('a weapon noun, a shot object or a child still names the gun before a payload does', async () => {
    expect((await matchRecipe('minigun that shoots bombs')).look.name).toBe('Bomb Minigun');
    expect((await matchRecipe('a gun that fires bombs')).look.name).toBe('Bomb Blaster');
    expect((await matchRecipe('rockets that explode into a cloud of bees')).look.name).toBe('Exploding Rocket Launcher');
  });

  it('payload nouns: * is the typed phrase in the singular; their words are namer words', () => {
    expect(payloadNoun('* Launcher', ['sticky', 'bombs'])).toEqual(['sticky', 'bomb', 'launcher']);
    expect(payloadNoun('Minelayer', ['mines'])).toEqual(['minelayer']);
    for (const w of ['minelayer', 'launcher', 'lobber', 'bomber', 'nuke']) expect(NAMER_WORDS.has(w)).toBe(true);
  });
});
