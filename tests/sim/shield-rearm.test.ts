// A gun's shield (a held shield's block: onFire → shield) blocks the next hit; once broken it cannot be
// raised again for SHIELD_REARM_S, so holding fire with a shield is a block every couple of seconds,
// never invulnerability. A shield pickup is not held back.

import { describe, expect, it } from 'vitest';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { DT, Sim } from '../../src/sim/sim';
import { PLAYER_INVULN_S, hitPlayer } from '../../src/sim/enemies';
import { SHIELD_REARM_S } from '../../src/sim/effect-handlers';
import type { FireInput, SimEvent } from '../../src/sim/types';

const HOLD: FireInput = { held: true, pressed: false, reload: false };

const SHIELD: Recipe = normalize({
  ...STARTER,
  look: { ...STARTER.look, name: 'Shield', hold: 'shield' },
  emitter: { ...STARTER.emitter, kind: 'melee', rate: 1.2, magazine: 200, reloadS: 0.2, spreadDeg: 60 },
  projectile: { ...STARTER.projectile, damage: 18, speed: 30, lifeS: 2 },
  rules: [{ trigger: 'onFire', effect: { kind: 'shield', power: 0.5 } }, { trigger: 'onHit', effect: { kind: 'push', power: 0.7 } }],
});

function sim(): Sim {
  const s = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
  s.setRecipe(SHIELD);
  s.player.pos = [0, 0, 0];
  return s;
}

describe('a held shield blocks, then re-arms', () => {
  it('blocks the next hit, then the following hits land until SHIELD_REARM_S has passed', () => {
    const s = sim();
    s.step({ held: true, pressed: true, reload: false });
    expect(s.player.shieldS).toBeGreaterThan(0);
    const ev: SimEvent[] = [];
    hitPlayer(s, ev);
    expect(ev.some((e) => e.t === 'playerHurt' && e.absorbed)).toBe(true);
    expect(s.player.pips).toBe(5);
    // Holding fire keeps swinging, but the block stays down for SHIELD_REARM_S.
    let lost = 0;
    for (let t = 0; t < SHIELD_REARM_S - 0.3; t += DT) {
      const before = s.player.pips;
      if (s.player.invulnS <= 0) hitPlayer(s, []);
      if (s.player.pips < before) lost++;
      s.step(HOLD);
    }
    expect(lost).toBeGreaterThanOrEqual(Math.floor((SHIELD_REARM_S - 0.3 - PLAYER_INVULN_S) / PLAYER_INVULN_S));
    // After it, the next swing raises it again.
    for (let t = 0; t < 1.5; t += DT) s.step(HOLD);
    expect(s.player.shieldS).toBeGreaterThan(0);
  });
});
