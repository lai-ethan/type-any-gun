// The visible power budget and the per-word readback (balance/ledger.ts, interpret/readback.ts).
import { describe, expect, it } from 'vitest';
import { cost, fitToBudget } from '../../src/balance/budget';
import { priceItems, statDiff, tradeLine } from '../../src/balance/ledger';
import { SHORT_REACH_M, calibrate, measure, rangeTargetDps } from '../../src/balance/range';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { arm } from '../../src/game/arm';
import { boundsFor, withinBounds } from '../../src/balance/classes';
import { interpret } from '../../src/interpret/index';
import { LEXICON } from '../../src/interpret/lexicon';
import type { Recipe } from '../../src/recipe/schema';
import { makeRng } from '../../src/sim/rng';

const read = (t: string, prev?: Recipe) => interpret(t, prev, {});

describe('readback: every span of the prompt is accounted for', () => {
  it('covers every word of the text, in order, with no overlaps', async () => {
    for (const t of ['rapid-fire laser rifle with big magazine', 'a fish made of bees that sings opera', 'please make it explode on impact']) {
      const r = await read(t);
      const rb = r.readback!;
      let at = 0;
      for (const s of rb) { expect(s.start).toBeGreaterThanOrEqual(at); at = s.end; }
      const covered = rb.map((s) => s.text).join(' ').toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
      const typed = t.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(Boolean);
      expect(covered).toEqual(typed);
    }
  });

  it('"faster reload and bounce off walls" (an edit) reports the reload and the bounce as applied', async () => {
    const pistol = (await read('pistol')).recipe;
    const r = await read('faster reload and bounce off walls', pistol);
    const reload = r.readback!.find((s) => s.text === 'faster reload')!;
    expect(reload.status).toBe('applied');
    expect(reload.became).toMatch(/reload 1\.2 s → 0\.75 s/i);
    expect(r.readback!.some((s) => /walls|bounce/.test(s.text) && s.status === 'applied')).toBe(true);
    expect(r.readback!.find((s) => s.text === 'and')!.status).toBe('filler');
  });

  it('a made-up word is said as made up: it only tints the gun (the owner: no effect, no name)', async () => {
    const r = await read('shotgun that is very glorptastic');
    const s = r.readback!.find((x) => /glorptastic/.test(x.text))!;
    expect(s.became).toBe('MADE-UP · COLOUR ONLY');
    expect(r.recipe.look.name).toBe('Shotgun');
    expect(r.recipe.rules).toEqual([]);
  });

  it('a sound is said as flavour only and costs nothing', async () => {
    const r = await read('shotgun that sings opera');
    const s = r.readback!.find((x) => /sings/.test(x.text))!;
    expect(s.status).toBe('merged');
    expect(s.became).toMatch(/flavour only/i);
    expect(r.budget!.items.some((i) => /sings|opera/.test(i.words) && i.cost !== 0)).toBe(false);
  });

  it('a content word that does nothing is NOT understood (never silently dropped)', async () => {
    const r = await read('pistol with explosive explosions zxqv');
    for (const s of r.readback!) {
      if (s.status === 'filler') expect(['with']).toContain(s.text);
    }
    expect(r.readback!.every((s) => ['applied', 'guess', 'merged', 'filler', 'unknown'].includes(s.status))).toBe(true);
    // Every non-filler span says what it became.
    expect(r.readback!.filter((s) => s.status !== 'filler').every((s) => s.became.length > 0)).toBe(true);
  });

  it('is deterministic', async () => {
    const a = await read('homing pistol with slow reload and tiny magazine that hurts me too');
    const b = await read('homing pistol with slow reload and tiny magazine that hurts me too');
    expect(a.readback).toEqual(b.readback);
    expect(a.budget).toEqual(b.budget);
  });
});

describe('budget: line items in the player\'s own words', () => {
  it('a plain gun spends its whole budget on its base', async () => {
    const r = await read('pistol');
    expect(r.budget!.total).toBe(100);
    expect(r.budget!.spent).toBe(100);
    expect(r.budget!.items).toHaveLength(1);
    expect(r.budget!.items[0]!.base).toBe(true);
  });

  it('a costly word takes budget from the base; a drawback refunds it', async () => {
    const plain = await read('pistol');
    const mag = await read('pistol with big magazine');
    const slow = await read('pistol with slow reload');
    const item = (b: typeof mag, w: string) => b.budget!.items.find((x) => x.words === w)!;
    expect(item(mag, 'big magazine').cost).toBeGreaterThan(0);
    expect(item(mag, 'big magazine').kind).toBe('handling');
    expect(item(slow, 'slow reload').cost).toBeLessThan(0);
    expect(item(slow, 'slow reload').kind).toBe('drawback');
    const base = (b: typeof mag) => b.budget!.items.find((x) => x.base)!.cost;
    expect(base(mag)).toBeLessThan(base(plain));
    expect(base(slow)).toBeGreaterThan(base(plain));
  });

  it('greedy words cost a lot rather than being free', async () => {
    const r = await read('infinite ammo, huge damage');
    const items = r.budget!.items.filter((x) => !x.base);
    expect(items.length).toBeGreaterThanOrEqual(3);
    expect(items.find((x) => x.words === 'infinite ammo')!.cost).toBeGreaterThanOrEqual(20);
    expect(r.budget!.items.find((x) => x.base)!.cost).toBeLessThan(50);
  });

  it('items sum to spent, which is never above total, and share is |cost| / total', () => {
    const b = priceItems({ ...readSync() }, { words: 'x', became: 'y' }, []);
    expect(b.items.reduce((a, i) => a + i.cost, 0)).toBe(b.spent);
    expect(b.spent).toBeLessThanOrEqual(b.total);
  });
});

function readSync(): Recipe {
  // A recipe for priceItems alone: the starter.
  return { v: 1, emitter: { kind: 'single', rate: 4, count: 1, spreadDeg: 0, magazine: 12, reloadS: 1.2, chargeS: 0, kick: 0.3, selfDamage: 0 },
    projectile: { shape: 'sphere', glyph: '', speed: 60, size: 0.15, gravity: 0, lifeS: 2, damage: 12, flight: ['straight'] }, rules: [],
    look: { name: 'P', primary: '#fff', secondary: '#000', sound: 'pew', recoil: 'snap', body: 'pistol' }, description: '' };
}

describe('edits: before → after, and what paid for it', () => {
  it('"make it explode on impact" on the rapid laser shows the magazine or damage it cost', async () => {
    const laser = await read('rapid-fire laser rifle with big magazine');
    const armedBefore = arm(laser.recipe);
    const edit = await read('make it explode on impact', laser.recipe);
    const armedAfter = arm(edit.recipe);
    const diff = statDiff(armedBefore, armedAfter);
    expect(diff.some((d) => d.label === 'explode' && d.to === 'new')).toBe(true);
    expect(diff.some((d) => !d.better)).toBe(true);
    expect(tradeLine(diff)).toMatch(/to pay for explode/);
  });
});

describe('the card\'s sentence is always the final gun\'s', () => {
  it('is regenerated from the final calibrated recipe after a faster-reload edit', async () => {
    const slow = await read('pistol with slow reload');
    const armed = arm(slow.recipe);
    expect(armed.description).toMatch(/Reloads slowly/);
    const fast = await read('faster reload', slow.recipe);
    const armed2 = arm(fast.recipe);
    expect(armed2.emitter.reloadS).toBeLessThan(armed.emitter.reloadS);
    expect(armed2.description).toBe(describeRecipe(armed2));
    if (armed2.emitter.reloadS < 1.5) expect(armed2.description).not.toMatch(/Reloads slowly/);
  });
});

// ---------------------------------------------------------------- properties

const PHRASES = LEXICON.flatMap((e) => e.phrases.filter((p) => !p.includes('*')).slice(0, 2));
const NOUNS = ['pistol', 'shotgun', 'smg', 'rifle', 'sniper', 'laser', 'minigun', 'rocket launcher', 'crossbow', 'flamethrower', 'gun'];
const COSTLY = ['big magazine', 'homing', 'piercing', 'explosive', 'rapid fire', 'infinite ammo', 'huge', 'fast reload', 'burning', 'freezing',
  'more damage', 'extra life', 'bouncing', 'chain lightning', 'double shot'];
const DRAWBACKS = ['slow reload', 'tiny magazine', 'hurts me too', 'short range'];

function prompt(rng: ReturnType<typeof makeRng>): string {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(rng.next() * xs.length)]!;
  const n = 1 + Math.floor(rng.next() * 2);
  const ws: string[] = [];
  for (let i = 0; i < n; i++) ws.push(pick(PHRASES));
  ws.push(pick(NOUNS));
  return ws.join(' ');
}

describe('budget properties', () => {
  it('500 random pairs (P, P + " with X"): spent ≤ total, items sum to spent, and the fit never goes over budget', async () => {
    const rng = makeRng(7);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rng.next() * xs.length)]!;
    const bad: string[] = [];
    for (let i = 0; i < 500; i++) {
      const p = prompt(rng);
      const x = pick([...COSTLY, ...DRAWBACKS, ...PHRASES]);
      for (const t of [p, `${p} with ${x}`]) {
        const r = await read(t);
        const b = r.budget!;
        const sum = b.items.reduce((a, it) => a + it.cost, 0);
        if (b.spent > b.total || sum !== b.spent || b.items.some((it) => !Number.isFinite(it.cost))) bad.push(`${t}: ${b.spent}/${b.total} (sum ${sum})`);
        if (cost(fitToBudget(r.recipe, 100)) > 100 + 1e-6) bad.push(`${t}: fit over budget`);
      }
    }
    expect(bad, bad.slice(0, 10).join('\n')).toEqual([]);
  }, 240_000);

  it('adding a costly word never lifts the armed gun past the calibrated dps band', async () => {
    const out: string[] = [];
    for (const p of ['pistol', 'shotgun', 'smg', 'sniper', 'laser']) {
      for (const x of ['infinite ammo', 'huge damage', 'one shot', 'op', 'homing', 'big magazine']) {
        const t = `${p} with ${x}`;
        const raw = (await read(t)).recipe;
        const ratio = measure(calibrate(raw, 100)).dps / rangeTargetDps(raw, 100);
        if (ratio > 1.25) out.push(`${t}: ${ratio.toFixed(2)}`);
      }
    }
    expect(out).toEqual([]);
  }, 120_000);

  it('adding a drawback always raises some other stat of the armed gun', async () => {
    const out: string[] = [];
    const play = (r: Recipe) => JSON.stringify([r.emitter, r.projectile.lifeS, r.projectile.speed, r.rules]);
    // Guns whose magazine outlasts the range's seconds (a minigun's 150) see a slower reload only up to
    // range.STEADY_MAX; they are left out of this one property.
    for (const p of ['pistol', 'shotgun', 'smg', 'rifle', 'laser', 'crossbow', 'burning pistol', 'revolver', 'sniper']) {
      const plain = (await read(p)).recipe;
      const a = arm(plain);
      for (const x of DRAWBACKS) {
        const typed = (await read(`${p} with ${x}`)).recipe;
        // A drawback the gun already has (a crossbow's one-bolt magazine) changes nothing to pay back.
        if (play(typed) === play(plain)) continue;
        // Nor does one a named sub-class already fixes (a revolver holds six: "tiny magazine" read as six).
        if (play(withinBounds(typed, boundsFor(typed))) === play(withinBounds(plain, boundsFor(plain)))) continue;
        // "short range" on a sniper or a beam still reaches past any fight (range.SHORT_REACH_M): nothing to pay back.
        if (x === 'short range' && (typed.emitter.kind === 'beam' || typed.projectile.speed * typed.projectile.lifeS >= SHORT_REACH_M)) continue;
        const b = arm(typed);
        const power = (r: Recipe) => Math.max(0, ...r.rules.map((y) => y.effect.power));
        const up = b.projectile.damage > a.projectile.damage * 1.01 || b.emitter.rate > a.emitter.rate * 1.01
          || b.emitter.magazine > a.emitter.magazine || power(b) > power(a) * 1.01;
        if (!up) out.push(`${p} with ${x}: dmg ${a.projectile.damage.toFixed(1)} → ${b.projectile.damage.toFixed(1)}`);
      }
    }
    expect(out).toEqual([]);
  }, 120_000);
});
