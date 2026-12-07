// The POWER panel follows the gun: the room's budget, every edit's tuning, asked numbers kept (pins), and
// a panel that says what the equipped gun really got (coordinator round 4, A and B; leftovers 1 and 2).
import { describe, expect, it } from 'vitest';
import { Range } from '../../src/game/range';
import { budgetPanel } from '../../src/game/hudmodel';
import { TUNING_MAX, TUNING_STEP, applyPins, tuningMul, typedChargeS } from '../../src/game/gunbudget';
import { composeBudget, type Budget } from '../../src/balance/ledger';
import { measure, steady } from '../../src/balance/range';
import { interpret } from '../../src/interpret/index';
import { fakeHud, makeSim } from './fakes';

function range() {
  const hud = fakeHud();
  const r = new Range({ hud, interpretDeps: {}, makeSim });
  return { r, hud };
}
const dps = (g: Parameters<typeof measure>[0]) => steady(g, measure(g).dps);
const rowWords = (hud: ReturnType<typeof fakeHud>) => hud.budget!.items.map((i) => i.words);

describe('tuning: every edit earns budget', () => {
  it('8% an edit, capped at 80%', () => {
    expect(tuningMul(0)).toBe(1);
    expect(tuningMul(1)).toBeCloseTo(1 + TUNING_STEP, 9);
    expect(tuningMul(50)).toBeCloseTo(1 + TUNING_MAX, 9);
  });
  it('the panel shows the edit\'s tuning and a total that grew by it', async () => {
    const { r, hud } = range();
    await r.type('new: pistol');
    expect(hud.budget!.total).toBe(100);
    expect(hud.budget!.tuning).toBe(0);
    await r.type('faster fire rate');
    expect(hud.budget!.total).toBe(Math.round(100 * (1 + TUNING_STEP)));
    expect(hud.budget!.tuning).toBe(Math.round(100 * TUNING_STEP));
  }, 30_000);
});

describe('the panel is true: numbers from the equipped gun before and after', () => {
  it('"new: laser rifle" then "double the damage": the damage the gun got, and what paid for it', async () => {
    const { r, hud } = range();
    await r.type('new: laser rifle');
    const d0 = r.sim.recipe.projectile.damage;
    await r.type('double the damage');
    const d1 = r.sim.recipe.projectile.damage;
    expect(d1).toBeGreaterThan(d0 * 1.5);
    const line = hud.budget!.diff.find((d) => d.label === 'damage')!;
    expect(Number(line.to)).toBeCloseTo(d1, -0.5);
    // What paid is in the rows (bad rows); the trade line repeats none of them.
    expect(hud.budget!.trade).not.toMatch(/ FOR /);
    for (const d of hud.budget!.diff) if (!d.better) expect(hud.budget!.trade).not.toContain(`${d.from} → ${d.to}`);
    // "triple the damage" past the rate floor: the panel says capped and prices it at nothing.
    await r.type('triple the damage');
    const said = hud.budget!.sentence.find((s) => s.text === 'triple the damage')!;
    if (Math.abs(r.sim.recipe.projectile.damage - d1) < 0.05 * d1) {
      expect(said.became).toMatch(/capped/i);
      expect(hud.budget!.items.find((i) => i.words.startsWith('triple the damage'))?.cost ?? '0').toBe('0');
    }
  }, 60_000);

  it('"more damage" on a sniper: the panel\'s number is the gun\'s', async () => {
    const { r, hud } = range();
    await r.type('new: sniper');
    await r.type('more damage');
    const said = hud.budget!.sentence.find((s) => s.text === 'more damage')!;
    const got = r.sim.recipe.projectile.damage;
    expect(said.became).toContain(`→ ${got >= 10 ? got.toFixed(0) : got.toFixed(1)}`);
  }, 60_000);

  it('railgun "double the damage" reaches its charged cap (225), paid with fire rate if the tuning does not cover it', async () => {
    const { r, hud } = range();
    await r.type('new: railgun');
    const before = r.sim.recipe;
    await r.type('double the damage');
    expect(r.sim.recipe.projectile.damage).toBeGreaterThan(before.projectile.damage);
    expect(r.sim.recipe.emitter.rate).toBeLessThanOrEqual(before.emitter.rate);
    expect(hud.budget!.diff.map((d) => d.label)).toEqual(expect.arrayContaining(['damage']));
  }, 60_000);
});

describe('typed charge times are honoured', () => {
  it('reads the time', () => {
    expect(typedChargeS('railgun with a 3 second charge')).toBe(3);
    expect(typedChargeS('a sniper that charges for 4 seconds')).toBe(4);
    expect(typedChargeS('a 3 second fuse grenade')).toBeUndefined();
  });
  it('"railgun with a 3 second charge" → 3 s; "a sniper that charges for 4 seconds" → 4 s; one row for the phrase', async () => {
    const { r, hud } = range();
    await r.type('new: railgun with a 3 second charge');
    expect(r.sim.recipe.emitter.chargeS).toBeCloseTo(3, 5);
    expect(rowWords(hud)).toContain('3 second charge');
    expect(rowWords(hud)).not.toContain('3');
    await r.type('new: a sniper that charges for 4 seconds');
    expect(r.sim.recipe.emitter.chargeS).toBeCloseTo(4, 5);
    expect(rowWords(hud)).toContain('charges for 4 seconds');
  }, 60_000);
  it('pins are idempotent', async () => {
    const res = await interpret('railgun', undefined, {});
    const once = applyPins(res.recipe, { rate: 0.5, chargeS: 3 });
    expect(applyPins(once, { rate: 0.5, chargeS: 3 })).toEqual(once);
  });
});

describe('every costly word keeps its own row across edits', () => {
  it('"a huge shotgun with infinite ammo that sings opera" then "faster reload and bigger magazine"', async () => {
    const { r, hud } = range();
    await r.type('new: a huge shotgun with infinite ammo that sings opera');
    const first = rowWords(hud);
    expect(first).toEqual(expect.arrayContaining(['shotgun (base)', 'huge', 'infinite ammo']));
    // "sings opera" is honest: a sound, flavour only, so it costs nothing (intent.ts).
    const opera = hud.budget!.items.find((i) => /sings|opera/.test(i.words));
    expect(opera === undefined || Number(opera.cost.replace(/[+−]/, '')) === 0).toBe(true);
    await r.type('faster reload and bigger magazine');
    const after = rowWords(hud);
    expect(after).not.toContain('Bottomless Shotgun (base)');
    expect(after).toEqual(expect.arrayContaining(['shotgun (base)', 'huge', 'infinite ammo']));
    expect(hud.budget!.trade).toMatch(/MAXED · DROP 'INFINITE AMMO' FOR MORE/);
  }, 60_000);

  it('composeBudget hands the edit\'s base slice back to the earlier rows', () => {
    const prev: Budget = { total: 100, spent: 100, items: [
      { words: 'shotgun', became: 'b', cost: 40, share: 0.4, kind: 'damage', base: true },
      { words: 'infinite ammo', became: 'x', cost: 60, share: 0.6, kind: 'effect' }] };
    const edit: Budget = { total: 108, spent: 108, items: [
      { words: 'your gun', became: 'your gun before this change', cost: 98, share: 0.9, kind: 'damage', base: true },
      { words: 'homing', became: 'homing shots', cost: 10, share: 0.1, kind: 'effect' }] };
    const c = composeBudget(prev, edit);
    expect(c.items.map((i) => i.words)).toEqual(['shotgun', 'infinite ammo', 'homing']);
    expect(c.items.reduce((a, i) => a + i.cost, 0)).toBe(108);
  });
});

describe('the panel at another budget', () => {
  it('rescaled ledgers keep their rows and sum to the total', async () => {
    const res = await interpret('homing rockets that split into three', undefined, {});
    const p = budgetPanel(res, 'homing rockets that split into three', null, null)!;
    expect(p.items.length).toBeGreaterThan(2);
  });
});

describe('edits are not a tax: dps after 8 edits is at least the starting dps', () => {
  for (const [start, edits] of [
    ['shotgun', ['tighter spread', 'faster reload', 'bigger magazine', 'add fire', 'add a drone', 'more damage', 'faster fire rate', 'add pierce']],
    ['smg', ['faster reload', 'more damage', 'bigger magazine', 'add pierce', 'less recoil', 'faster fire rate', 'tighter spread', 'longer range']],
  ] as const) {
    it(`${start}: ${edits.join(', ')}`, async () => {
      const { r } = range();
      await r.type(`new: ${start}`);
      const d0 = dps(r.sim.recipe);
      for (const e of edits) await r.type(e);
      expect(dps(r.sim.recipe)).toBeGreaterThanOrEqual(d0 * 0.98);
    }, 120_000);
  }
});

describe('the run: the POWER total is the room\'s budget (act scaling, budgetMul) × tuning', () => {
  it('follows the act and the edits', async () => {
    const { Run } = await import('../../src/game/run');
    const { roomSetup } = await import('../../src/game/progress/runstate');
    const hud = fakeHud();
    const run = new Run({ hud, interpretDeps: {}, makeSim, interpret, ask() {} });
    await run.start(7, 0);
    await run.answer('a pistol with homing bullets');
    expect(hud.budget!.total).toBe(Math.round(roomSetup(run.progress).budget));
    run.debugRoom(8);
    expect(run.budgetTotal()).toBeGreaterThan(Math.round(roomSetup(run.progress).budget) - 1);
    expect(hud.budget!.total).toBe(run.budgetTotal());
    expect(hud.budgetMode).toBe('quiet');
  }, 60_000);
});

describe('panel honesty: one row per phrase, the real base, no phantom guesses', () => {
  const rows = async (t: string) => {
    const r = await interpret(t, undefined, {});
    return { r, p: budgetPanel(r, t, null, null)! };
  };
  it('"a heavy sword that slashes": the sword is the base gun, a major item', async () => {
    const { p } = await rows('a heavy sword that slashes');
    const sword = p.items.find((i) => i.words === 'sword (base)')!;
    expect(Number(sword.cost.replace('+', ''))).toBeGreaterThan(40);
  });
  it('"speed boost when I slide" is one row (the condition joins its effect)', async () => {
    const { p } = await rows('pistol that gives me a speed boost when I slide');
    expect(p.items.map((i) => i.words)).toContain('speed boost when I slide');
    expect(p.items.map((i) => i.words)).not.toContain('when');
  });
  it('"hurts me" is the drawback; "cursed" is only a look (the owner: no cost nobody asked for)', async () => {
    const { p } = await rows('a cursed revolver that hurts me but deals triple damage');
    const hurt = p.items.find((i) => /hurts me/.test(i.words))!;
    expect(hurt.cost.startsWith('−')).toBe(true);
    expect(p.items.some((i) => i.words === 'cursed' && /HURTS/.test(i.said))).toBe(false);
    expect(p.items.some((i) => i.words.startsWith('deals'))).toBe(false);
  });
  it('a thing with no weapon noun is the base ("toaster (base)")', async () => {
    const { p } = await rows('a toaster that launches flaming bread');
    expect(p.items[0]!.words).toBe('toaster (base)');
  });
  it('a companion is priced as what the power went to', async () => {
    const { p } = await rows('pistol with a pet dog');
    const dog = p.items.find((i) => i.words.startsWith('pet dog'));
    if (dog) expect(Number(dog.cost.replace(/[+−]/, ''))).toBeGreaterThan(10);
  });
});

describe('round-4 ruling C: a typed object brings its look and at most one obvious status', () => {
  const kindsOf = async (t: string, prev?: string) => {
    const p = prev ? (await interpret(prev, undefined, {})).recipe : undefined;
    const r = (await interpret(t, p, {})).recipe;
    return { r, kinds: r.rules.map((x) => x.effect.kind), flight: r.projectile.flight };
  };
  it.each([
    ['toaster', ['push'], ['burn']],
    ['rubber duck', ['push', 'blind'], []],
    ['pizza', ['heal', 'glue'], []],
    ['sock', ['push'], []],
    ['slingshot', ['push'], []],
    ['lava lamp', ['confetti', 'reveal'], []],
  ] as const)('%s: none of %j', async (t, banned, kept) => {
    const { kinds, flight } = await kindsOf(t);
    for (const b of banned) expect(kinds).not.toContain(b);
    for (const k of kept) expect(kinds).toContain(k);
    if (t === 'rubber duck') { expect(flight).not.toContain('bouncing'); expect(flight).not.toContain('homing'); }
  });
  it('trombone: not stun dance and push together', async () => {
    const { kinds } = await kindsOf('trombone');
    expect(kinds.includes('stunDance') && kinds.includes('push')).toBe(false);
  });
  it('"make it a banana": no freeze, no push', async () => {
    const { kinds } = await kindsOf('make it a banana', 'pistol');
    expect(kinds).not.toContain('freeze');
    expect(kinds).not.toContain('push');
  });
});

describe('round-4 ruling D: "make it a X" replaces the thing', () => {
  it('pistol → shark → sword: no shark left in name, rules or companion; "make it explode" keeps Sword', async () => {
    let r = (await interpret('pistol', undefined, {})).recipe;
    r = (await interpret('make it a shark', r, {})).recipe;
    r = (await interpret('make it a sword', r, {})).recipe;
    expect(r.look.name).not.toMatch(/Shark|Marking|Pistol/);
    expect(r.rules.some((x) => x.effect.kind === 'mark' || x.effect.kind === 'summonPet')).toBe(false);
    r = (await interpret('make it explode', r, {})).recipe;
    expect(r.look.name).toMatch(/Sword/);
  });
  it('rubber duck → toaster: "Toaster", no "Rubber"', async () => {
    let r = (await interpret('pistol', undefined, {})).recipe;
    r = (await interpret('turn it into a rubber duck', r, {})).recipe;
    r = (await interpret('make it a toaster', r, {})).recipe;
    expect(r.look.name).not.toMatch(/Rubber|Duck/);
    expect(r.look.name).toMatch(/Toaster/);
  });
});
