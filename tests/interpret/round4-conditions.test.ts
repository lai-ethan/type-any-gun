// Round-4 typing judge, items D, E and G: each phrase is a literal test.
import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

const read = async (t: string, prev?: Recipe) => (await interpret(t, prev, {})).recipe;
const edit = async (base: string, t: string) => read(t, await read(base));
const radii = (r: Recipe) => r.rules.filter((x) => x.effect.kind === 'explode').map((x) => (x.effect as { radius?: number }).radius ?? 0);

describe('E: conditions', () => {
  it('"shoots a heart when I land": landing spawns a heart', async () => {
    const r = await read('shoots a heart when I land');
    const land = r.rules.find((x) => x.trigger === 'onLand' && x.effect.kind === 'spawn');
    expect(land?.effect.child).toBeDefined();
  });
  it('"pistol that drops a landmine every third shot": a pistol that lays a mine on the 3rd shot', async () => {
    const r = await read('pistol that drops a landmine every third shot');
    expect(r.emitter.kind).toBe('single');
    const nth = r.rules.find((x) => x.trigger === 'everyNthShot' && x.effect.kind === 'spawn');
    expect(nth?.n).toBe(3);
    expect(nth?.effect.child).toBeDefined();
  });
  it('"every 5th shot fires a nuke": every fifth shot spawns the payload', async () => {
    const r = await read('every 5th shot fires a nuke');
    const nth = r.rules.find((x) => x.trigger === 'everyNthShot' && x.effect.kind === 'spawn');
    expect(nth?.n).toBe(5);
  });
  it('"shotgun every third shot is a rocket": the rocket is the 3rd shot, not every pellet', async () => {
    const r = await read('shotgun every third shot is a rocket');
    expect(r.emitter.count).toBeGreaterThan(1);
    expect(r.projectile.glyph ?? '').not.toBe('🚀');
    const nth = r.rules.find((x) => x.trigger === 'everyNthShot' && x.effect.kind === 'spawn');
    expect(nth?.n).toBe(3);
    expect(nth?.effect.child?.projectile.glyph ?? nth?.effect.child?.projectile.model).toBeTruthy();
  });
  it('"double jump when I land a kill": a kill gives the jump, not a landing', async () => {
    const r = await read('double jump when I land a kill');
    expect(r.rules.some((x) => x.trigger === 'onKill')).toBe(true);
    expect(r.rules.some((x) => x.trigger === 'onLand')).toBe(false);
  });
  it('"gun that shoots in a circle around me": a ring emitter', async () => {
    const r = await read('gun that shoots in a circle around me');
    expect(r.emitter.ring).toBe(1);
    expect(r.emitter.count).toBeGreaterThanOrEqual(8);
  });
});

describe('G: edits add, never replace', () => {
  it('"more pellets" on a shotgun adds pellets', async () => {
    const r = await edit('shotgun', 'more pellets');
    expect(r.emitter.count).toBeGreaterThan(8);
  });
  it('"make the explosion bigger" grows the blast', async () => {
    const a = await read('rocket launcher');
    const b = await read('make the explosion bigger', a);
    expect(Math.max(...radii(b))).toBeGreaterThan(Math.max(...radii(a)));
  });
  it('"add a laser" keeps the gun and adds a sight', async () => {
    const a = await read('pistol');
    const b = await read('add a laser', a);
    expect(b.look.name).toBe(a.look.name);
    expect(b.emitter.aimAssist ?? 0).toBeGreaterThan(a.emitter.aimAssist ?? 0);
  });
  it('"shoot 3 rockets at once" keeps the rockets', async () => {
    const r = await edit('rocket launcher', 'shoot 3 rockets at once');
    expect(r.emitter.count).toBe(3);
    expect(r.rules.some((x) => x.effect.kind === 'explode')).toBe(true);
    expect(r.look.name).toMatch(/Rocket/);
  });
});

describe('D: names', () => {
  it('"every trigger pull fires a banana" is not named after "pull"', async () => {
    const r = await read('every trigger pull fires a banana');
    expect(r.look.name).not.toMatch(/Pull|Trigger/);
  });
  it('"add guiidance" (a typo) is homing', async () => {
    const r = await edit('pistol', 'add guiidance');
    expect(r.look.name).toMatch(/Homing/);
  });
});
