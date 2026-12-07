// A melee weapon or a thing the gun is, with no hand-made model, is drawn as what it is (a rolling pin is a roller
// with a handle at each end, an axe a haft and a blade), never as a fist, a pistol or a launcher. A thing the gun
// shoots or is made of is not the gun ("a gun that shoots bricks" stays a gun).

import { describe, expect, it } from 'vitest';
import { interpret } from '../../../src/interpret/index';
import '../../../src/game/render/holdfamilies';
import '../../../src/game/render/gunframes';
import { gunFamily, setPlayerTyped } from '../../../src/game/render/gunfamily';
import { gunLayout } from '../../../src/game/render/gunparts';

async function drawn(t: string) {
  const r = (await interpret(t, undefined, {})).recipe;
  setPlayerTyped(r.look.name ?? '', t);
  const family = gunFamily(r.look, r.emitter, r);
  return { family, parts: gunLayout(r.look, r.emitter, undefined, family).parts };
}

describe('held things are drawn as what they are', () => {
  it('a rolling pin: a roller with a handle at each end', async () => {
    const { family, parts } = await drawn('a rolling pin');
    expect(family).toBe('held-pin');
    const handles = parts.filter((p) => p.shape === 'cyl' && p.paint === 'secondary');
    const roller = parts.filter((p) => p.shape === 'cyl' && p.paint === 'primary');
    expect(handles.length).toBeGreaterThanOrEqual(2);
    expect(roller.length).toBe(1);
  });

  it('an axe: a haft and a metal blade', async () => {
    for (const t of ['a boomerang axe', 'a battle axe', 'a fire axe', 'a hatchet']) {
      const { family, parts } = await drawn(t);
      expect(family, t).toBe('held-axe');
      expect(parts.some((p) => p.shape === 'cyl' && p.paint === 'primary'), t).toBe(true);
      expect(parts.some((p) => p.shape === 'box' && p.paint === 'metal'), t).toBe(true);
    }
  });

  it.each([
    ['a broom', 'held-broom'], ['a mop', 'held-mop'], ['a shovel', 'held-shovel'], ['a baseball bat', 'held-stick'],
    ['a frying pan', 'held-pan'], ['a pickaxe', 'held-pickaxe'], ['a log', 'held-stick'],
    // A jar of something is the gun itself, big in hand (round 10: a held jar read as a tiny blob on a pistol).
    ['a jar of honey', 'objectgun'], ['a jar of angry wasps', 'objectgun'], ['a cup of tea', 'held-cup'], ['a bucket of paint', 'held-can'], ['a bottle', 'held-bottle'],
    ['a bowling ball', 'held-bowling'], ['a brick', 'held-brick'],
    // A violin has a hand-made model of its own now (thingmodels.ts): it is drawn as it.
    ['a violin', 'objectgun'], ['a violin that shoots notes', 'objectgun'], ['a drum', 'held-drum'], ['a torch', 'held-torch'], ['a candle', 'held-torch'],
  ])('%s is drawn as %s', async (t, family) => {
    const d = await drawn(t);
    expect(d.family, t).toBe(family);
    expect(d.parts.length, t).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['a gun that shoots bricks', /^(?!held-)/], ['a gun that fires bricks', /^(?!held-)/], ['a snowball gun', /^(?!held-)/],
    ['a brick launcher', /^launcher$/], ['a bowling ball launcher', /^launcher$/], ['a cannon that fires bowling balls', /^launcher$/],
    ['a gun made of bricks', /^(?!held-)/], ['a pistol with a torch on it', /^pistol$/], ['a shotgun with a drum magazine', /^pump$/],
    ['a sword', /^blade$/], ['a hammer', /^hammer$/], ['a pistol', /^pistol$/], ['a rocket launcher', /^launcher$/],
    ['a guitar', /^objectgun$/], ['a tornado in a bottle', /^objectgun$/], ['a fire extinguisher', /^(?!held-)/],
  ])('%s keeps its own family (the thing is its ammo, its material, or it has a model)', async (t, family) => {
    expect((await drawn(t)).family, t).toMatch(family);
  });
});
