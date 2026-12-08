// A gun that IS a known thing with no hand-made model is drawn by its class (gunframes.thingClass): never the stock
// pistol. A table of things → the held family they are drawn as.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../../src/interpret/index';
import '../../../src/game/render/holdfamilies';
import '../../../src/game/render/gunframes';
import { gunFamily, setPlayerTyped } from '../../../src/game/render/gunfamily';

const TABLE: [string, string][] = [
  ['chair', 'held-furniture'], ['a rocking chair', 'held-furniture'], ['tv remote', 'held-device'], ['microwave', 'held-appliance'],
  ['a dishwasher', 'held-appliance'], ['a bicycle', 'held-bike'], ['a submarine', 'held-boat'], ['a tank', 'held-tank'],
];

describe('a thing gun with no hand model is drawn by its class', () => {
  it.each(TABLE)('%s → %s', async (t, family) => {
    const r = (await interpret(t, undefined, {})).recipe;
    setPlayerTyped(r.look.name ?? '', t);
    expect(r.look.object, t).toBeDefined();
    expect(gunFamily(r.look, r.emitter, r), t).toBe(family);
  }, 30_000);
});
