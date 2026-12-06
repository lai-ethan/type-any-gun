// A typed thing flies as its own model whatever its flight (thrown, orbiting, coming back), in its own
// colours unless the player typed a colour.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../../src/interpret/index';
import { playerLookOf, thingTint } from '../../../src/game/render/shots';
import { shotPayloadModel, thingShotModel } from '../../../src/game/render/conceptlook';
import { findShotModel } from '../../../src/game/render/shotmodels';
import '../../../src/game/render/shotmodeltable';

const gun = async (t: string) => (await interpret(t, undefined, {})).recipe;

describe('typed things in flight', () => {
  it('orbiting swords are drawn as the sword model, as a thrown sword is', async () => {
    const orbit = await gun('orbiting swords');
    expect(orbit.projectile.flight).toContain('orbiting');
    expect(playerLookOf(orbit).style).toBe('glyph');
    expect(shotPayloadModel(orbit)).toBe(findShotModel('sword'));
  }, 30_000);

  it('a boomerang is the boomerang model, not a saw blade, in wood (not its seeded look colours)', async () => {
    for (const t of ['wooden boomerang', 'throws a boomerang']) {
      const r = await gun(t);
      expect(playerLookOf(r).style).toBe('glyph');
      expect(thingShotModel(r)).toBe(findShotModel('boomerang'));
      expect(thingTint(r)?.getHexString()).toBe('e8d2a8');
    }
  }, 30_000);

  it('a typed colour still paints the thing', async () => {
    const r = await gun('red boomerang');
    expect(r.look.paint).toBe(1);
    expect(thingTint(r)).toBeNull();
  }, 30_000);
});
