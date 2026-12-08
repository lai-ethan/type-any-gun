// PICK A CHANGE: the option pool (one data table) and how offers are drawn. Every option is applied through the
// run's edit path on many different start guns: it never throws, never changes nothing, and never lowers the
// gun's damage a second unless the card states a trade.

import { describe, expect, it } from 'vitest';
import { CATEGORY_WEIGHTS, PICK_BY_ID, PICK_CATEGORIES, PICK_POOL, offerPlan, offerable, type PickCategory, type PickScreen } from '../../src/game/picks';
import { SAY_MAX } from '../../src/game/picksay';
import { SIG_POOL } from '../../src/game/signature';
import { PERK_BY_ID } from '../../src/game/progress/perks';
import { Run } from '../../src/game/run';
import { sustainedDps } from '../../src/balance/budget';
import { interpret } from '../../src/interpret/index';
import type { HeldIdea } from '../../src/interpret/startcap';
import type { Recipe } from '../../src/recipe/schema';
import { fakeHud, makeSim } from './fakes';

/** Start guns of every kind: guns of each class, things, melee, a beam, a stream, a thrown thing, a shield. */
export const BASE_GUNS: readonly string[] = [
  'pistol', 'revolver', 'smg', 'assault rifle', 'pump shotgun', 'bolt action sniper', 'rocket launcher', 'grenade launcher', 'bow',
  'crossbow', 'minigun', 'railgun', 'nail gun', 'flamethrower', 'laser beam', 'katana', 'spear', 'cat launcher', 'bee gun',
  'boomerang', 'freezing pistol', 'akimbo pistols', 'water pistol', 'pistol with a shield',
];

describe('the pick pool', () => {
  it('has at least sixty options, unique ids, each in a category, terse caps titles, perks that exist', () => {
    expect(PICK_POOL.length).toBeGreaterThanOrEqual(60);
    // The pool's cards and the signature cards (signature.ts).
    expect(PICK_BY_ID.size).toBe(PICK_POOL.length + SIG_POOL.length);
    for (const o of PICK_POOL) {
      expect(PICK_CATEGORIES, o.id).toContain(o.cat);
      expect(o.cat, o.id).not.toBe('held');
      expect(o.title, o.id).toBe(o.title.toUpperCase());
      expect(o.title.length, o.id).toBeLessThanOrEqual(40);
      expect(o.title, o.id).not.toMatch(/[.!?]/);
      expect(o.edit !== undefined || o.gun !== undefined || o.perk !== undefined, o.id).toBe(true);
      if (o.perk) expect(PERK_BY_ID.has(o.perk), o.id).toBe(true);
    }
    for (const c of ['effect', 'flight', 'more', 'shape', 'wild'] as const) expect(PICK_POOL.filter((o) => o.cat === c).length, c).toBeGreaterThanOrEqual(8);
  });

  it('every option has its own short caps line of what it does, and a trade names its cost', async () => {
    const gun = (await interpret('pistol', undefined, {})).recipe;
    for (const o of PICK_POOL) {
      const say = typeof o.say === 'string' ? o.say : o.say({ before: gun, after: gun });
      expect(say.trim(), o.id).not.toBe('');
      expect(say, o.id).toBe(say.toUpperCase());
      expect(say, o.id).not.toBe(o.title);
      expect(say.length, `${o.id}: ${say}`).toBeLessThanOrEqual(SAY_MAX);
      expect(say, o.id).not.toMatch(/[.!?]$/);
      // A trade states its cost: a fixed one, or what it lowers on the gun (run.ts planChange).
      if (o.trade && o.id !== 'twin') expect(o.cost ?? '', o.id).toMatch(/^−/);
    }
  });

  it(`every option applies cleanly on ${BASE_GUNS.length} start guns: no throw, no no-op, no lower damage a second (but a stated trade)`, async () => {
    const fits = new Map<string, number>();
    const bad: string[] = [];
    for (const g of BASE_GUNS) {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(1, 0);
      await run.answer(g);
      for (const o of PICK_POOL) {
        if (!offerable(o, run.typedGun, 3, {})) continue;
        fits.set(o.id, (fits.get(o.id) ?? 0) + 1);
        let r: Awaited<ReturnType<Run['tryOption']>>;
        try { r = await run.tryOption(o); } catch (err) { bad.push(`${g} · ${o.id}: threw ${String(err)}`); continue; }
        // A shape that cannot keep what was typed (or would hit softer) is left out on purpose.
        if (!r) { if (o.cat !== 'shape') bad.push(`${g} · ${o.id}: no change`); continue; }
        // The card says what it does: one short caps line, not the title again (the stat rows may be none).
        if (r.say.trim() === '' || r.say === o.title || r.say.length > SAY_MAX || r.say !== r.say.toUpperCase()) bad.push(`${g} · ${o.id}: says "${r.say}"`);
        const raw = typeof o.say === 'string' ? o.say : o.say({ before: r.before, after: r.after });
        if (raw.length > SAY_MAX) bad.push(`${g} · ${o.id}: "${raw}" is ${raw.length} long`);
        if (r.rows.some((x) => /^\+ /.test(x.text))) bad.push(`${g} · ${o.id}: a "+ X" row`);
        if (!o.trade && !o.perk && sustainedDps(r.after) < sustainedDps(r.before) * 0.999) bad.push(`${g} · ${o.id}: dps ${sustainedDps(r.before).toFixed(1)} → ${sustainedDps(r.after).toFixed(1)}`);
      }
    }
    expect(bad).toEqual([]);
    // Every option fits some start gun. All but the shape-shifts (each related to a few guns) and the tighter
    // spread (guns with pellets) fit at least two in three of them; the ones about shots in flight fit every gun
    // whose shots fly (not a blade, a beam, a stream).
    for (const o of PICK_POOL) {
      const n = fits.get(o.id) ?? 0;
      expect(n, o.id).toBeGreaterThanOrEqual(1);
      if (o.cat !== 'shape' && o.id !== 'spread') expect(n, o.id).toBeGreaterThanOrEqual(16);
    }
  }, 120_000);
});

describe('drawing an offer', () => {
  const gunOf = async (t: string): Promise<Recipe> => (await interpret(t, undefined, {})).recipe;
  const held: HeldIdea[] = [{ text: 'homing', say: 'HOMING', units: ['flight:homing'] }];

  it('is the same for the same seed and room, and differs by draw (a reroll)', async () => {
    const gun = await gunOf('pistol');
    const ctx = { seed: 7, act: 1, step: 2, source: 'room', draws: 0, gun, perks: {}, held: [] };
    const a = offerPlan(ctx), b = offerPlan(ctx);
    expect(a.order).toEqual(b.order);
    expect(a.candidates.effect.map((c) => (c.cat === 'held' ? '' : c.option.id))).toEqual(b.candidates.effect.map((c) => (c.cat === 'held' ? '' : c.option.id)));
    const other = Array.from({ length: 6 }, (_, d) => JSON.stringify(offerPlan({ ...ctx, draws: d + 1 }).order));
    expect(other.some((o) => o !== JSON.stringify(a.order))).toBe(true);
  });

  it('puts a held-back idea first while any remain, a wild card first after an elite or a boss', async () => {
    const gun = await gunOf('pistol');
    for (let s = 0; s < 30; s++) {
      expect(offerPlan({ seed: s, act: 1, step: 1, source: 'room', draws: 0, gun, perks: {}, held }).order[0]).toBe('held');
      expect(offerPlan({ seed: s, act: 2, step: 1, source: 'elite', draws: 0, gun, perks: {}, held: [] }).order[0]).toBe('wild');
      expect(offerPlan({ seed: s, act: 2, step: 5, source: 'boss', draws: 0, gun, perks: {}, held }).order.slice(0, 2)).toEqual(['held', 'wild']);
    }
  });

  it('wild cards come often in every act and more later; a shape only where one may come (one screen in four)', async () => {
    const gun = await gunOf('pistol');
    // Four screens with no shape before: a shape may come on this one.
    const open: PickScreen[] = Array.from({ length: 4 }, () => ({ offered: [], taken: null }));
    const share = (act: number) => {
      const n: Record<string, number> = {};
      for (let s = 0; s < 400; s++) for (const c of offerPlan({ seed: s, act, step: 1, source: 'room', draws: 0, gun, perks: {}, held: [], history: open }).order.slice(0, 3)) n[c] = (n[c] ?? 0) + 1;
      return n;
    };
    const one = share(1), three = share(3);
    const all = (n: Record<string, number>) => Object.values(n).reduce((x, y) => x + y, 0);
    expect(((one.wild ?? 0) + (one.shape ?? 0)) / all(one)).toBeGreaterThan(0.3);
    expect((three.wild ?? 0) + (three.shape ?? 0)).toBeGreaterThan((one.wild ?? 0) + (one.shape ?? 0));
    // A screen right after a shape screen has no shape in its order at all.
    const after: PickScreen[] = [...open, { offered: ['shape-crossbow'], taken: null }];
    for (let s = 0; s < 50; s++) expect(offerPlan({ seed: s, act: 2, step: 1, source: 'room', draws: 0, gun, perks: {}, held: [], history: after }).order).not.toContain('shape');
    expect(CATEGORY_WEIGHTS[1]!.wild).toBeLessThan(CATEGORY_WEIGHTS[3]!.wild);
  });

  it('offers nothing the gun already has', async () => {
    const homing = await gunOf('homing pistol that burns');
    const ids = (cat: PickCategory) => offerPlan({ seed: 1, act: 3, step: 1, source: 'room', draws: 0, gun: homing, perks: {}, held: [] }).candidates[cat]
      .map((c) => (c.cat === 'held' ? '' : c.option.id));
    expect(ids('flight')).not.toContain('homing');
    expect(ids('effect')).not.toContain('burn');
  });

  it('does not offer from the pool what a held-back idea brings (its YOU TYPED card does)', async () => {
    const gun = await gunOf('shotgun');
    const heldBoth: HeldIdea[] = [{ text: 'teleport', say: 'BLINK', units: ['blink'] }, { text: 'freezes', say: 'FREEZE', units: ['freeze'] }];
    for (let s = 0; s < 20; s++) {
      const p = offerPlan({ seed: s, act: 2, step: 1, source: 'room', draws: 0, gun, perks: {}, held: heldBoth });
      const ids = [...p.candidates.effect, ...p.candidates.flight].map((c) => (c.cat === 'held' ? '' : c.option.id));
      expect(ids).not.toContain('freeze');
      expect(ids).not.toContain('blink');
    }
  });
});

describe('PICK A CHANGE in a run', () => {
  it('three cards of three categories, each with rows; taking one changes the gun as its rows said', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(5, 0);
    await run.answer('pistol');
    // As at a clear: a pick is opened.
    run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: 0, draws: 0, left: 1 } };
    (run.state as { phase: string }).phase = 'between';
    (run as unknown as { drawCards(): void }).drawCards();
    const cards = (await run.offersReady())!;
    expect(cards).toHaveLength(3);
    expect(new Set(cards.map((c) => c.cat)).size).toBe(3);
    const before = run.sim.recipe;
    run.pick(cards.findIndex((c) => c.cat !== 'wild') >= 0 ? cards.findIndex((c) => c.cat !== 'wild') : 0);
    expect(run.sim.recipe).not.toEqual(before);
    expect(run.progress.phase).toBe('map');
  });

  it('a held-back idea comes back as a YOURS card and leaves the list once taken', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(5, 0);
    await run.answer('freezing bouncy pistol');
    expect(run.heldBack.map((h) => h.say)).toEqual(['BOUNCES']);
    run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: 0, draws: 0, left: 1 } };
    (run.state as { phase: string }).phase = 'between';
    (run as unknown as { drawCards(): void }).drawCards();
    const cards = (await run.offersReady())!;
    const i = cards.findIndex((c) => c.cat === 'held');
    expect(i).toBe(0);
    expect(cards[0]!.title).toBe('BOUNCES');
    expect(cards[0]!.say).toMatch(/^SHOTS BOUNCE OFF WALLS ×\d+$/);
    run.pick(i);
    expect(run.sim.recipe.projectile.flight).toContain('bouncing');
    expect(run.heldBack).toEqual([]);
  });
});

describe('YOU TYPED cards', () => {
  it('say their own numbers and at most the damage row, never a stat that only moved with the budget', async () => {
    for (const typed of ['burning shotgun that explodes and splits', 'fire pistol that explodes, bounces, splits and blinks']) {
      const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
      await run.start(5, 0);
      await run.answer(typed);
      const seen: string[] = [];
      for (let k = 0; k < 6 && run.heldBack.length > 0; k++) {
        run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: 0, draws: 0, left: 1 } };
        (run.state as { phase: string }).phase = 'between';
        (run as unknown as { drawCards(): void }).drawCards();
        const cards = (await run.offersReady())!;
        const i = cards.findIndex((c) => c.cat === 'held');
        if (i < 0) break;
        const rows = cards[i]!.rows.map((r) => r.text);
        seen.push(`${cards[i]!.title}: ${rows.join(' ; ')}`);
        // No row from another effect or a stat the pick did not touch (the judge saw BURN on EXPLODES, RELOAD on SPLIT).
        for (const r of rows) expect(r, seen.join('\n')).not.toMatch(/^(BURN|RELOAD|MAG|FIRE RATE|RANGE|SPREAD)\b/);
        expect(rows.filter((r) => /^DAMAGE/.test(r)).length, seen.join('\n')).toBeLessThanOrEqual(1);
        // Every held card says at least two numbers (its own, or its own and the damage).
        expect(rows.length, seen.join('\n')).toBeGreaterThanOrEqual(2);
        run.pick(i);
      }
      expect(seen.length).toBeGreaterThan(0);
    }
  }, 120_000);
});

describe('rerolls from an event', () => {
  it('the Wandering Tinkerer\'s +2 rerolls are there on the next pick screen', async () => {
    const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
    await run.start(3, 0);
    await run.answer('pistol');
    run.debugJump(1, 'event', 2);
    run.progress = { ...run.progress, event: 'tinkerer' };
    const before = run.progress.rerolls;
    run.chooseEvent(0);
    expect(run.progress.rerolls).toBe(before + 2);
    // Through a room to its pick: the rerolls are still there and the screen offers them free.
    const p = run.progress;
    expect(p.phase).toBe('map');
    run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: 3, draws: 0, left: 1 } };
    (run as unknown as { drawCards(): void }).drawCards();
    await run.offersReady();
    expect(run.pickRerollCost()).toBe(0);
    run.rerollPick();
    expect(run.progress.rerolls).toBe(before + 1);
    expect(run.pickRerollCost()).toBe(0);
  });
});

describe('the start gun\'s panel', () => {
  it('shows each held-back idea as its own LATER row', async () => {
    const hud = fakeHud();
    const run = new Run({ hud, interpretDeps: {}, makeSim });
    await run.start(5, 0);
    await run.answer('freezing bouncy pistol');
    expect(hud.budget!.later).toEqual(['LATER · BOUNCES']);
  });
});
