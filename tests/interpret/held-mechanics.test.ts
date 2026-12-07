// The owner's phrasings for shields, melee, orbiters/boomerangs and ricochet read as exactly that
// mechanic (interpret/mechanics.ts and the lexicon), fresh and as an edit.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const read = async (t: string, prev?: Recipe): Promise<Recipe> => (await interpret(t, prev, {})).recipe;
const kinds = (r: Recipe): string[] => r.rules.map((x) => x.effect.kind);

describe('shields', () => {
  it.each(['shield', 'riot shield', 'energy shield gun', 'pistol with a shield', 'shield that blocks while I crouch'])('"%s" is a held shield, said with its raise rule', async (t) => {
    const r = await read(t);
    expect(r.emitter.guard).toBe(1);
    expect(kinds(r)).not.toContain('shield');
    expect(r.description).toMatch(/hold aim \(right mouse\) or crouch to raise a shield/);
  });
  it('"a shield that reflects bullets" sends them back', async () => {
    const r = await read('a shield that reflects bullets');
    expect(r.emitter.guard).toBe(2);
    expect(r.emitter.kind).toBe('melee');
    expect(kinds(r)).not.toContain('burn');
    expect(r.description).toMatch(/sends them back/);
  });
  it('"add a shield" on a pistol keeps the pistol and adds the held shield', async () => {
    const p = await read('pistol');
    const r = await read('add a shield', p);
    expect(r.emitter.kind).toBe('single');
    expect(r.emitter.guard).toBe(1);
    expect(r.projectile.damage).toBe(p.projectile.damage);
    const rb = (await interpret('add a shield', p, {})).readback ?? [];
    expect(JSON.stringify(rb)).toMatch(/HELD SHIELD · RIGHT MOUSE OR CROUCH/);
  });
  it('a shield on a trigger stays the shield effect', async () => {
    expect(kinds(await read('pistol that shields me when I reload'))).toContain('shield');
    expect((await read('pistol that shields me when I reload')).emitter.guard ?? 0).toBe(0);
  });
});

describe('melee weapons', () => {
  it('each has its own reach: fists short, sword mid, spear long, whip longest', async () => {
    const reach = async (t: string) => (await read(t)).emitter.reach ?? 3.2;
    expect(await reach('fists')).toBeLessThan(await reach('sword'));
    expect(await reach('sword')).toBeLessThan(await reach('spear'));
    expect(await reach('spear')).toBeLessThan(await reach('whip'));
    for (const t of ['katana', 'sword', 'baseball bat', 'chainsaw', 'giant hammer', 'spear', 'fists', 'whip', 'laser sword']) {
      expect((await read(t)).emitter.kind, t).toBe('melee');
    }
  });
  // One obvious effect per typed thing (owner ruling): a hammer knocks back.
  it('a hammer is slow and heavy, knocks back, and does not freeze', async () => {
    const r = await read('giant hammer');
    expect(r.emitter.rate).toBeLessThan(1.2);
    expect(kinds(r)).toEqual(['push']);
    expect(kinds(r)).not.toContain('freeze');
  });
  it('a chainsaw is continuous and does not bounce; a bat is drawn as a club', async () => {
    const c = await read('chainsaw');
    expect(c.emitter.rate).toBeGreaterThanOrEqual(8);
    expect(c.projectile.flight).not.toContain('bouncing');
    expect((await read('baseball bat')).look.body).toBe('hammer');
  });
  it.each(['shotgun with a bayonet', 'pistol that also slashes'])('"%s" keeps shooting and stabs up close (no burn)', async (t) => {
    const r = await read(t);
    expect(r.emitter.kind).not.toBe('melee');
    expect(r.emitter.bayonet).toBe(1);
    expect(kinds(r)).not.toContain('burn');
  });
});

describe('orbiters and boomerangs', () => {
  it.each([['a boomerang that circles around me', 3], ['orbiting boomerang', 3], ['blades that orbit me', 3], ['three fireballs circling me', 3], ['five blades that orbit me', 5]] as const)(
    '"%s" is a ring of the gun\'s own shots round the player', async (t, n) => {
      const r = await read(t);
      expect(r.projectile.flight).toContain('orbiting');
      expect(r.emitter.count).toBe(n);
      expect(kinds(r)).not.toContain('spawn');
      expect(kinds(r)).not.toContain('thorns');
      expect(r.description).toMatch(/circling you/);
    });
  it.each(['a boomerang', 'boomerang that returns and hits enemies on the way back'])('"%s" is one boomerang, thrown and caught', async (t) => {
    const r = await read(t);
    expect(r.projectile.flight).toContain('boomerang');
    expect(r.emitter.count).toBe(1);
    expect(r.projectile.speed).toBeLessThanOrEqual(25);
    expect(r.projectile.thing).toBe('boomerang');
    expect(r.description).toMatch(/throws again once it is back/);
  });
});

describe('effect sentences in edits', () => {
  it.each([
    ['add a freezing slow effect to every hit', ['freeze', 'slowEnemies']],
    ['make every hit freeze', ['freeze']],
    ['add a burning effect to every shot', ['burn']],
    ['add a poison effect to every hit', ['poison']],
    ['add a shock effect on hit', ['shock']],
    ['add a slowing effect', ['slowEnemies']],
  ] as const)('"%s" on a pistol adds exactly its effects on hit, nothing guessed', async (t, want) => {
    const p = await read('pistol');
    const res = await interpret(t, p, {});
    expect(res.recipe.rules.map((x) => `${x.trigger}:${x.effect.kind}`).sort()).toEqual(want.map((k) => `onHit:${k}`).sort());
    expect((res.readback ?? []).some((s) => s.status === 'guess')).toBe(false);
    expect(res.recipe.projectile.speed).toBe(p.projectile.speed);
  });
  it('"slow shots" is still about the shots', async () => {
    const p = await read('pistol');
    const r = await read('slow shots', p);
    expect(r.projectile.speed).toBeLessThan(p.projectile.speed);
    expect(kinds(r)).not.toContain('slowEnemies');
  });
});

describe('ricochet and bounces', () => {
  it('the typed number is the number of bounces, and "twice" is not a split', async () => {
    expect((await read('bounces 3 times')).projectile.bounces).toBe(3);
    const r = await read('shots bounce twice then explode');
    expect(r.projectile.bounces).toBe(2);
    expect(kinds(r)).not.toContain('split');
    expect(r.rules.filter((x) => x.effect.kind === 'explode').map((x) => x.trigger)).toEqual(['onExpire']);
  });
  it('"ricochets between enemies" hops enemy to enemy, not off walls', async () => {
    const r = await read('ricochets between enemies');
    expect(r.projectile.flight).not.toContain('bouncing');
    expect(r.rules.find((x) => x.effect.kind === 'ricochet')?.effect.count).toBe(3);
  });
  it('"bullets that bounce off walls" bounce off walls', async () => {
    expect((await read('bullets that bounce off walls')).projectile.flight).toContain('bouncing');
  });
});
