// Areas the gun leaves are drawn as what they are (Effect.thing → sim Zone.thing → hazards.ts AreaThingLayer).

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AREA_THING_WORDS } from '../../../src/interpret/frame';
import { AREA_THING_NAMES, AreaThingLayer, areaThingStyle } from '../../../src/game/render/hazards';
import { interpret } from '../../../src/interpret/index';
import { Sim } from '../../../src/sim/sim';
import { spawnEnemy } from '../../../src/sim/enemies';

describe('area things', () => {
  it('every area thing the interpreter can name has a style of its own, each distinct', () => {
    for (const w of AREA_THING_WORDS) expect(areaThingStyle(w), w).not.toBeNull();
    const keys = AREA_THING_NAMES.map((n) => JSON.stringify(areaThingStyle(n)));
    expect(new Set(keys).size).toBe(AREA_THING_NAMES.length);
    expect(areaThingStyle(undefined)).toBeNull();
    expect(areaThingStyle('puddle of soup')).toBeNull();
  });

  it('a black hole gun\'s zone carries its thing into the sim', async () => {
    const r = (await interpret('black hole gun', undefined, {})).recipe;
    const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 12, 30] }, solids: [] });
    s.setRecipe(r);
    spawnEnemy(s, 'chaser', [0, 0, -6], 1);
    for (let i = 0; i < 120 && s.zones.length === 0; i++) s.step({ held: true, pressed: i === 0, reload: false });
    expect(s.zones.length).toBeGreaterThan(0);
    expect(s.zones[0]!.thing).toBe('black hole');
  }, 30_000);

  it('the layer shows a slot per thing zone and hides the rest', () => {
    const scene = new THREE.Scene();
    const layer = new AreaThingLayer(scene, 4);
    const groups = scene.children.filter((c) => c instanceof THREE.Group);
    expect(groups).toHaveLength(4);
    layer.sync([{ pos: [0, 0, 0], radius: 3, secondsLeft: 2, thing: 'lava' }, { pos: [1, 0, 1], radius: 3, secondsLeft: 2 },
      { pos: [2, 0, 2], radius: 3, secondsLeft: 2, thing: 'black hole' }], 1 / 60);
    expect(groups.filter((g) => g.visible)).toHaveLength(2);
    layer.sync([], 1 / 60);
    expect(groups.filter((g) => g.visible)).toHaveLength(0);
  });
});
