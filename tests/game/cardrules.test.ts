// PICK A CHANGE, the judge's round: shape cards wait two screens, never take an effect away and say how the new
// frame plays; every card states its own numbers (and only those); a declined card rests four screens and no card
// family is shown more than twice a run while the pool has others; the new cards exist and apply.

import { describe, expect, it } from 'vitest';
import {
  DECLINE_SCREENS, PICK_BY_ID, PICK_POOL, SHAPE_FROM_SCREEN, SHAPE_ROWS_MAX, SHAPE_ROWS_MIN, SHOWN_MAX, familyOf, grantsBudget, historyBlock, offerPlan, shapeLoses,
  type PickScreen,
} from '../../src/game/picks';
import { Run } from '../../src/game/run';
import { interpret } from '../../src/interpret/index';
import { makeRng } from '../../src/game/progress/rng';
import { normalize } from '../../src/recipe/schema';
import { fakeHud, makeSim } from './fakes';

const newRun = async (gun: string, seed = 3) => {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(seed, 0);
  await run.answer(gun);
  return run;
};

/** Ids a screen filled from worn families only because nothing else was left (the pool exhausted for this gun). */
const exhausted = new Set<string>();

/** One screen as the run fills it (run.ts planCards): per category in order, the first candidate whose family is not worn; then worn ones. */
function screenOf(plan: ReturnType<typeof offerPlan>, want = 3): string[] {
  const out: string[] = [];
  for (const cat of plan.order) {
    if (out.length >= want) break;
    const c = plan.candidates[cat].find((x) => x.cat !== 'held' && !plan.worn.has(familyOf(x.option)));
    if (c && c.cat !== 'held') out.push(c.option.id);
  }
  for (const cat of plan.order) {
    if (out.length >= want) break;
    if (out.some((id) => (PICK_BY_ID.get(id)!.cat as string) === cat)) continue;
    const c = plan.candidates[cat].find((x) => x.cat !== 'held');
    if (c && 'option' in c) { out.push(c.option.id); exhausted.add(`${out.length}:${c.option.id}`); }
  }
  return out;
}

describe('shape cards', () => {
  it('never come on the first two screens', async () => {
    const gun = (await interpret('pump shotgun', undefined, {})).recipe;
    for (let seed = 1; seed <= 100; seed++) {
      const hist: PickScreen[] = [];
      for (let s = 0; s < SHAPE_FROM_SCREEN; s++) {
        const plan = offerPlan({ seed, act: 1, step: s, source: 'room', draws: 0, gun, perks: {}, held: [], history: hist });
        expect(plan.candidates.shape, `seed ${seed} screen ${s}`).toEqual([]);
        hist.push({ offered: screenOf(plan), taken: null });
      }
    }
  });

  it('keep every effect the gun has (a rocket launcher made a crossbow still blasts) and say how they play in 2-3 rows', async () => {
    const shapes = PICK_POOL.filter((o) => o.cat === 'shape' && o.edit !== undefined);
    for (const g of ['rocket launcher', 'pump shotgun', 'pistol', 'burning revolver']) {
      const run = await newRun(g);
      let offered = 0;
      for (const o of shapes) {
        if (o.fits && !o.fits(run.typedGun)) continue;
        const t = await run.tryOption(o);
        if (!t) continue;
        offered++;
        // Nothing the gun had is gone: no effect, flight, shot or creature, the frame's own blast included.
        expect(shapeLoses(normalize(t.before), normalize(t.after)), `${g} → ${o.title}`).toBe('');
        expect(t.rows.some((r) => r.text.startsWith('−')), `${g} → ${o.title}: ${t.rows.map((r) => r.text).join(' ; ')}`).toBe(false);
        expect(t.rows.length, `${g} → ${o.title}`).toBeGreaterThanOrEqual(SHAPE_ROWS_MIN);
        expect(t.rows.length, `${g} → ${o.title}`).toBeLessThanOrEqual(SHAPE_ROWS_MAX);
        for (const r of t.rows) expect(r.text, `${g} → ${o.title}`).toMatch(/^(RATE|DAMAGE|PER PULL|SHOTS|MAG|RELOAD|SPREAD|CHARGE|BLAST) .+ → .+$/);
        // One caps line about how it plays ("SLOW · BIG BLAST").
        expect(t.say, o.id).toMatch(/^[A-Z0-9 ·+×%-]+$/);
        expect(t.say, o.id).toContain(' · ');
      }
      expect(offered, g).toBeGreaterThan(3);
    }
  }, 120_000);

  it('a rocket launcher made a crossbow keeps its blast', async () => {
    const run = await newRun('rocket launcher');
    const t = await run.tryOption(PICK_BY_ID.get('shape-crossbow')!);
    if (t) expect(t.after.rules.some((x) => x.effect.kind === 'explode')).toBe(true);
  });
});

describe('every card says its own numbers', () => {
  it('effect, flight and wild cards: number rows of their own, never a damage row the budget moved', async () => {
    const bad: string[] = [];
    for (const g of ['pistol', 'pump shotgun', 'minigun', 'katana']) {
      const run = await newRun(g);
      for (const o of PICK_POOL) {
        if (o.cat !== 'effect' && o.cat !== 'flight' && o.cat !== 'wild') continue;
        if (o.fits && !o.fits(run.typedGun)) continue;
        const t = await run.tryOption(o);
        if (!t) continue;
        if (t.rows.length === 0) bad.push(`${g} ${o.title}: no rows`);
        for (const r of t.rows) {
          if (!o.perk && /^(DAMAGE|DAMAGE\/S|DPS) \S+ → /.test(r.text)) bad.push(`${g} ${o.title}: ${r.text}`);
          if (!/\d/.test(r.text) && !/^\+1 GUN$|^THROUGH ALL COVER$|^DROPS ON TARGET$|^FRONT ONLY$|^POINT BLANK$|^ONCE A |^EVERY ROOM$|^SAME DAMAGE$/.test(r.text)) bad.push(`${g} ${o.title}: "${r.text}" has no number`);
        }
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  }, 180_000);

  it('BLINK adds a blink and nothing else: the gun keeps its damage, the card shows the blink distance', async () => {
    const run = await newRun('pump shotgun');
    const t = (await run.tryOption(PICK_BY_ID.get('blink')!))!;
    // Its distance and how often it comes (a dash's cooldown): a one-number card says a second where one exists.
    expect(t.rows.map((r) => r.text)).toEqual(['BLINK 6 M', 'EVERY DASH · 1 S']);
    expect(t.after.projectile.damage).toBeLessThanOrEqual(t.before.projectile.damage * 1.12);
    expect(grantsBudget(PICK_BY_ID.get('blink')!)).toBe(false);
    expect(grantsBudget(PICK_BY_ID.get('damage')!)).toBe(true);
  });

  it('EXPLODE, SHOCK, TURRET and MOMENTUM say radius, damage, reach and duration', async () => {
    const run = await newRun('pistol');
    const rows = async (id: string) => (await run.tryOption(PICK_BY_ID.get(id)!))!.rows.map((r) => r.text).join(' ; ');
    expect(await rows('explode')).toMatch(/BLAST \d+ DMG ; RADIUS [\d.]+ M/);
    expect(await rows('shock')).toMatch(/ARCS TO \d ; ARC \d+% OF HIT ; REACH \d+ M/);
    expect(await rows('momentum')).toMatch(/\+30% DAMAGE ; LASTS 2.5 S/);
    run.progress = { ...run.progress, act: 2 };
    expect(await rows('turret')).toMatch(/DMG A SHOT ; [\d.]+ SHOTS\/S ; STAYS \d+ S/);
  });
});

describe('repetition over a 15-pick run', () => {
  it(`a declined card rests ${DECLINE_SCREENS} screens; no family is shown more than ${SHOWN_MAX} times; many distinct titles`, async () => {
    const report: string[] = [];
    for (const g of ['pistol', 'pump shotgun', 'katana']) {
      const gun = (await interpret(g, undefined, {})).recipe;
      let maxShown = 0;
      let distinct = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const rng = makeRng(seed * 31);
        const hist: PickScreen[] = [];
        const exhaustedOn = new Set<string>();
        for (let s = 0; s < 15; s++) {
          const act = 1 + Math.floor(s / 5);
          const plan = offerPlan({ seed, act, step: s % 5, source: s % 5 === 4 ? 'boss' : 'room', draws: 0, gun, perks: {}, held: [], history: hist });
          exhausted.clear();
          const offered = screenOf(plan);
          for (const x of exhausted) exhaustedOn.add(`${s}:${x}`);
          for (const id of offered) expect(historyBlock(id, hist), `${g} seed ${seed} screen ${s}: ${id}`).toBe('');
          for (const id of offered) for (let k = Math.max(0, s - DECLINE_SCREENS); k < s; k++) {
            expect(hist[k]!.offered.includes(id) && hist[k]!.taken !== id, `${g} seed ${seed} screen ${s}: ${id} declined on ${k}`).toBe(false);
          }
          hist.push({ offered, taken: offered[Math.floor(rng.next() * offered.length)] ?? null });
        }
        // Shown counts, leaving out what filled a screen only because the pool was exhausted for this gun.
        const shown = new Map<string, number>();
        for (const h of hist) for (const [i, id] of h.offered.entries()) {
          if (exhaustedOn.has(`${hist.indexOf(h)}:${i + 1}:${id}`)) continue;
          const f = familyOf(PICK_BY_ID.get(id)!);
          shown.set(f, (shown.get(f) ?? 0) + 1);
        }
        maxShown = Math.max(maxShown, ...shown.values());
        distinct += shown.size;
      }
      report.push(`${g}: max shown ${maxShown}, distinct families a run ${(distinct / 60).toFixed(1)}`);
      expect(maxShown, report.join('\n')).toBeLessThanOrEqual(SHOWN_MAX);
      expect(distinct / 60, report.join('\n')).toBeGreaterThanOrEqual(g === 'katana' ? 20 : 30);
    }
  });

  it('the pool holds the new cards, each in its category', () => {
    const fresh = ['pop', 'wildfire', 'vacuum', 'static', 'frost-nova', 'plague', 'skid', 'cluster', 'bounce-blast', 'drone', 'orbs', 'decoy',
      'time-stop', 'bullet-time', 'thorns', 'planted', 'unscathed', 'panic', 'pulse'];
    expect(fresh.length).toBeGreaterThanOrEqual(15);
    for (const id of fresh) expect(PICK_BY_ID.has(id), id).toBe(true);
    for (const c of ['effect', 'flight', 'wild'] as const) expect(fresh.filter((id) => PICK_BY_ID.get(id)!.cat === c).length, c).toBeGreaterThanOrEqual(3);
  });
});
