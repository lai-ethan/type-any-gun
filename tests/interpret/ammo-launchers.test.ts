// Thing vs ammo (ammo.ts): a weapon-ish ammo noun typed with no weapon builds its natural launcher, any typed effect
// on it built too; with a weapon named, the noun is what that weapon fires (the reader's); a noun that only looks
// like ammo ("lightning bolts") is not.

import { describe, expect, it } from 'vitest';
import { interpret, toName } from '../../src/interpret/index';

const read = (t: string) => interpret(t, undefined, {});

/** Typed → the launcher's frame (undefined: the frameless dart / nail / bubble guns), its class, a unit it must have. */
const TABLE: [string, string | undefined, string | undefined, string?][] = [
  ['missiles', 'launcher', 'launcher', 'flight:homing'],
  ['homing missiles', 'launcher', 'launcher', 'flight:homing'],
  ['a missile', 'launcher', 'launcher'],
  ['rockets', 'launcher', 'launcher', 'explode'],
  ['explosive rockets', 'launcher', 'launcher', 'explode'],
  ['a rocket', 'launcher', 'launcher'],
  ['icy rockets', 'launcher', 'launcher', 'freeze'],
  ['grenades', 'launcher', 'launcher', 'explode'],
  ['sticky grenades', 'launcher', 'launcher'],
  ['bombs', 'launcher', undefined, 'explode'],
  ['sticky bombs', 'launcher', undefined, 'explode'],
  ['torpedoes', 'launcher', undefined, 'explode'],
  ['fireworks', 'launcher', undefined, 'explode'],
  ['arrows', 'bow', 'bow'],
  ['flaming arrows', 'bow', 'bow', 'burn'],
  ['poison arrows', 'bow', 'bow', 'poison'],
  ['an arrow', 'bow', 'bow'],
  ['bolts', 'crossbow', 'bow'],
  ['exploding bolts', 'crossbow', 'bow', 'explode'],
  ['darts', undefined, 'nailgun'],
  ['poison darts', undefined, 'nailgun', 'poison'],
  ['nails', undefined, 'nailgun'],
  ['bouncy balls', 'launcher', 'launcher', 'flight:bouncing'],
  ['balls', 'launcher', 'launcher'],
  ['tennis balls', 'launcher', 'launcher'],
  ['cannonballs', 'launcher', 'cannon'],
  ['potatoes', 'launcher', 'cannon'],
  ['bubbles', undefined, undefined],
  ['shock darts', undefined, 'nailgun', 'shock'],
  ['frozen grenades', 'launcher', 'launcher', 'freeze'],
  ['homing rockets', 'launcher', 'launcher', 'flight:homing'],
  ['bouncing grenades', 'launcher', 'launcher', 'flight:bouncing'],
  ['tiny missiles', 'launcher', 'launcher'],
  ['giant rockets', 'launcher', 'launcher'],
  ['electric arrows', 'bow', 'bow', 'shock'],
  ['piercing bolts', 'crossbow', 'bow', 'flight:piercing'],
  ['toxic darts', undefined, 'nailgun', 'poison'],
  ['explosive arrows', 'bow', 'bow', 'explode'],
  ['big bombs', 'launcher', undefined, 'explode'],
  ['three rockets', 'launcher', 'launcher'],
];

describe('a lone ammo noun builds its launcher', () => {
  it('the table is 40 nouns', () => expect(TABLE.length).toBe(40));
  it.each(TABLE)('%s', async (t, frame, cls, unit) => {
    const r = (await read(t)).recipe;
    expect(r.look.frame, `${t} frame`).toBe(frame);
    if (cls) expect(r.cls, `${t} class`).toBe(cls);
    expect(r.look.name, t).not.toMatch(/^(?:Homing|Bouncy|Explosive) Gun$/);
    if (unit) expect([...toName(r), ...r.rules.map((x) => x.effect.kind)], t).toContain(unit);
  }, 30_000);
});

describe('with a weapon named, the noun is what it fires; a noun that only looks like ammo is not', () => {
  it.each([
    ['a gun that shoots rockets', undefined],
    ['shotgun that fires darts', 'pump'],
    ['pistol with poison arrows', 'pistol'],
  ] as const)('%s keeps its weapon', async (t, frame) => {
    const r = (await read(t)).recipe;
    expect(r.look.frame, t).toBe(frame);
  }, 30_000);
  it('lightning bolts are lightning, not a crossbow', async () => {
    const r = (await read('lightning bolts')).recipe;
    expect(r.look.frame).not.toBe('crossbow');
    expect(toName(r)).toContain('shock');
  }, 30_000);
});
