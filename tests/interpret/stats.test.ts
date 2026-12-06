// Stat edits (stats.ts): every comparative on every stat, both ways, as an edit and in a new gun, alone
// and joined to another change. Table-driven: one row per phrasing.
import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { readStats } from '../../src/interpret/stats';
import type { Recipe } from '../../src/recipe/schema';

type Stat = (r: Recipe) => number;
const S: Record<string, Stat> = {
  reload: (r) => r.emitter.reloadS,
  magazine: (r) => r.emitter.magazine,
  damage: (r) => r.projectile.damage,
  rate: (r) => r.emitter.rate,
  range: (r) => r.projectile.speed * r.projectile.lifeS,
  recoil: (r) => r.emitter.kick,
  spread: (r) => r.emitter.spreadDeg,
  speed: (r) => r.projectile.speed,
  charge: (r) => r.emitter.chargeS,
};

const read = async (t: string, prev?: Recipe) => (await interpret(t, prev, {})).recipe;

// [base gun, edit, stat, direction (+1 up, −1 down)]
const EDITS: [string, string, keyof typeof S, 1 | -1][] = [
  ['pistol', 'faster reload', 'reload', -1],
  ['pistol', 'quicker reload', 'reload', -1],
  ['pistol', 'reload faster', 'reload', -1],
  ['pistol', 'make the reload faster', 'reload', -1],
  ['pistol', 'shorter reload time', 'reload', -1],
  ['pistol', 'reduce the reload time', 'reload', -1],
  ['pistol', 'half the reload time', 'reload', -1],
  ['pistol', 'reloads way quicker', 'reload', -1],
  ['pistol', 'fast reload', 'reload', -1],
  ['pistol', 'slower reload', 'reload', 1],
  ['pistol', 'reload slower', 'reload', 1],
  ['pistol', 'longer reload', 'reload', 1],
  ['pistol', 'bigger magazine', 'magazine', 1],
  ['pistol', 'larger magazine', 'magazine', 1],
  ['pistol', 'double the magazine', 'magazine', 1],
  ['pistol', 'more ammo', 'magazine', 1],
  ['pistol', 'bigger mag', 'magazine', 1],
  ['pistol', 'increase the magazine size', 'magazine', 1],
  ['pistol', 'big magazine', 'magazine', 1],
  ['shotgun', 'double the magazine', 'magazine', 1],
  ['pistol', 'smaller magazine', 'magazine', -1],
  ['pistol', 'half the magazine', 'magazine', -1],
  ['pistol', 'smaller mag', 'magazine', -1],
  ['pistol', 'smaller clip', 'magazine', -1],
  ['pistol', 'more damage', 'damage', 1],
  ['pistol', 'increase the damage', 'damage', 1],
  ['pistol', 'double damage', 'damage', 1],
  ['pistol', 'hits harder', 'damage', 1],
  ['pistol', 'less damage', 'damage', -1],
  ['pistol', 'lower damage', 'damage', -1],
  ['pistol', 'faster fire rate', 'rate', 1],
  ['pistol', 'higher fire rate', 'rate', 1],
  ['pistol', 'fire faster', 'rate', 1],
  ['pistol', 'shoots faster', 'rate', 1],
  ['shotgun', 'make it shoot twice as fast', 'rate', 1],
  ['pistol', 'increase the rate of fire', 'rate', 1],
  ['pistol', 'slower fire rate', 'rate', -1],
  ['pistol', 'fire slower', 'rate', -1],
  ['pistol', 'lower rate of fire', 'rate', -1],
  ['pistol', 'longer range', 'range', 1],
  ['pistol', 'more range', 'range', 1],
  ['pistol', 'increase the range', 'range', 1],
  ['pistol', 'shorter range', 'range', -1],
  ['pistol', 'less range', 'range', -1],
  ['pistol', 'more recoil', 'recoil', 1],
  ['pistol', 'stronger recoil', 'recoil', 1],
  ['pistol', 'less recoil', 'recoil', -1],
  ['pistol', 'reduce recoil', 'recoil', -1],
  ['pistol', 'no recoil', 'recoil', -1],
  ['shotgun', 'more spread', 'spread', 1],
  ['shotgun', 'wider spread', 'spread', 1],
  ['shotgun', 'less accurate', 'spread', 1],
  ['shotgun', 'tighter spread', 'spread', -1],
  ['shotgun', 'less spread', 'spread', -1],
  ['shotgun', 'more accurate', 'spread', -1],
  ['pistol', 'faster bullets', 'speed', 1],
  ['pistol', 'faster projectiles', 'speed', 1],
  ['pistol', 'slower bullets', 'speed', -1],
  ['pistol', 'slower shots', 'speed', -1],
  ['pistol', 'heavier', 'damage', 1],
  ['pistol', 'lighter', 'damage', -1],
  ['pistol', 'lighter', 'rate', 1],
  ['railgun', 'shorter charge time', 'charge', -1],
  ['railgun', 'faster charge', 'charge', -1],
  ['railgun', 'charges up faster', 'charge', -1],
  ['railgun', 'longer charge', 'charge', 1],
  ['railgun', 'slower charge', 'charge', 1],
];

// New guns: [prompt, plain gun it is compared with, stat, direction].
const NEW: [string, string, keyof typeof S, 1 | -1][] = [
  ['pistol with faster reload', 'pistol', 'reload', -1],
  ['pistol with slower reload', 'pistol', 'reload', 1],
  ['pistol with a bigger magazine', 'pistol', 'magazine', 1],
  ['pistol with a smaller magazine', 'pistol', 'magazine', -1],
  ['pistol with more damage', 'pistol', 'damage', 1],
  ['pistol with less damage', 'pistol', 'damage', -1],
  ['pistol with faster fire rate', 'pistol', 'rate', 1],
  ['pistol with slower fire rate', 'pistol', 'rate', -1],
  ['pistol with longer range', 'pistol', 'range', 1],
  ['pistol with shorter range', 'pistol', 'range', -1],
  ['pistol with less recoil', 'pistol', 'recoil', -1],
  ['pistol with more recoil', 'pistol', 'recoil', 1],
  ['shotgun with tighter spread', 'shotgun', 'spread', -1],
  ['shotgun with wider spread', 'shotgun', 'spread', 1],
  ['pistol with faster bullets', 'pistol', 'speed', 1],
  ['pistol with slower bullets', 'pistol', 'speed', -1],
  ['heavier pistol', 'pistol', 'damage', 1],
  ['railgun with a shorter charge', 'railgun', 'charge', -1],
];

describe('stat edits: every stat, both ways', () => {
  it.each(EDITS)('%s >> %s moves %s (%i)', async (base, edit, stat, dir) => {
    const b = await read(base);
    const a = await read(edit, b);
    const before = S[stat]!(b);
    const after = S[stat]!(a);
    if (dir > 0) expect(after, `${edit}: ${before} → ${after}`).toBeGreaterThan(before);
    else expect(after, `${edit}: ${before} → ${after}`).toBeLessThan(before);
  });

  it.each(NEW)('new gun "%s" vs %s moves %s (%i)', async (prompt, plain, stat, dir) => {
    const b = await read(plain);
    const a = await read(prompt);
    if (dir > 0) expect(S[stat]!(a), prompt).toBeGreaterThan(S[stat]!(b));
    else expect(S[stat]!(a), prompt).toBeLessThan(S[stat]!(b));
  });

  it('has at least 60 phrasings', () => {
    expect(EDITS.length + NEW.length).toBeGreaterThanOrEqual(60);
  });
});

describe('stat edits in conjunctions apply every part', () => {
  it('"faster reload and bounce off walls" applies both', async () => {
    const b = await read('pistol');
    const a = await read('faster reload and bounce off walls', b);
    expect(a.emitter.reloadS).toBeLessThan(b.emitter.reloadS);
    expect(a.projectile.flight).toContain('bouncing');
  });
  it('"faster reload and bigger magazine" applies both', async () => {
    const b = await read('pistol');
    const a = await read('faster reload and bigger magazine', b);
    expect(a.emitter.reloadS).toBeLessThan(b.emitter.reloadS);
    expect(a.emitter.magazine).toBeGreaterThan(b.emitter.magazine);
  });
  it('"make it fire faster and add a bounce" applies both', async () => {
    const b = await read('pistol');
    const a = await read('make it fire faster and add a bounce', b);
    expect(a.emitter.rate).toBeGreaterThan(b.emitter.rate);
    expect(a.projectile.flight).toContain('bouncing');
  });
  it('a new gun with two stat words and a mechanic reads all three', async () => {
    const plain = await read('smg');
    const a = await read('smg with faster reload, bigger magazine and homing bullets');
    expect(a.emitter.reloadS).toBeLessThan(plain.emitter.reloadS);
    expect(a.emitter.magazine).toBeGreaterThan(plain.emitter.magazine);
    expect(a.projectile.flight).toContain('homing');
  });
});

describe('stat nouns are never things (round-3 judge)', () => {
  it.each([['pistol', 'bigger magazine'], ['shotgun', 'double the magazine'], ['pistol', 'more ammo']])('%s >> %s keeps the shot and adds no rules', async (base, edit) => {
    const b = await read(base);
    const a = await read(edit, b);
    expect(a.projectile.model).toBe(b.projectile.model);
    expect(a.projectile.shape).toBe(b.projectile.shape);
    expect(a.rules.length).toBe(b.rules.length);
    expect(a.look.name).not.toMatch(/magazine|double|bigger/i);
  });
  it('"shorter charge time" on a railgun shortens it and adds no burn', async () => {
    const b = await read('railgun');
    const a = await read('shorter charge time', b);
    expect(a.emitter.chargeS).toBeLessThan(b.emitter.chargeS);
    expect(a.rules.map((x) => x.effect.kind)).not.toContain('burn');
  });
  it('"remove the charge" makes a charge gun fire on the pull', async () => {
    const b = await read('railgun');
    expect(b.emitter.kind).toBe('charge');
    const a = await read('remove the charge', b);
    expect(a.emitter.kind).not.toBe('charge');
  });
  it('"make it shoot twice as fast" on a shotgun doubles the rate and adds no split', async () => {
    const b = await read('shotgun');
    const a = await read('make it shoot twice as fast', b);
    expect(a.emitter.rate).toBeCloseTo(b.emitter.rate * 2, 5);
    expect(a.rules.map((x) => x.effect.kind)).not.toContain('split');
  });
  it('"make the flames last longer" lengthens the burn and adds no gravity flip', async () => {
    const b = await read('flamethrower');
    const a = await read('make the flames last longer', b);
    const burn = (r: Recipe) => r.rules.find((x) => x.effect.kind === 'burn')!.effect.durationS;
    expect(burn(a)).toBeGreaterThan(burn(b));
    expect(a.rules.map((x) => x.effect.kind)).not.toContain('gravityFlip');
  });
  it('"revolver 6 shots slow reload high damage" is a six-round magazine of single shots', async () => {
    const a = await read('revolver 6 shots slow reload high damage');
    expect(a.emitter.count).toBe(1);
    expect(a.emitter.magazine).toBe(6);
    expect(a.emitter.reloadS).toBeGreaterThan(1.2);
  });
  it('a condition after a comparative is left to the matcher as a rule', () => {
    expect(readStats('shoots faster at full health').ops).toEqual([]);
    expect(readStats('reloads faster when I kill').ops).toEqual([]);
  });
  it('an edit that cannot move the stat says why', async () => {
    const b = await read('pistol');
    const r = await interpret('remove the charge', b, {});
    expect(r.noChange).toMatch(/no charge/);
  });
});
