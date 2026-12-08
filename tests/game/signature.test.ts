// Signature cards (the judge's round: a fridge, a spider, a cat and a rubber chicken all ended as the same Homing +
// Pierce + Through walls + Bounce + Split gun): cards made by rule from what the start gun IS, its handling class and
// its one intrinsic effect, tagged with its noun ("YOUR FRIDGE"), one on every pick screen from the second on, priced
// inside the pool's own range. Also the pool's spread: no card on two screens running, flattening flights thin out.

import { describe, expect, it } from 'vitest';
import { Run } from '../../src/game/run';
import { FLATTENERS, PICK_BY_ID, PICK_POOL, SIG_FROM_SCREEN, historyBlock, offerable, offerPlan, type PickScreen } from '../../src/game/picks';
import { HANDLING_CLASSES, SIG_EFFECTS, SIG_POOL, handlingClass, intrinsicEffect, sigCardsFor, sigKeys, gunNoun } from '../../src/game/signature';
import { SAY_MAX } from '../../src/game/picksay';
import { interpret } from '../../src/interpret/index';
import { sustainedDps } from '../../src/balance/budget';
import { ledgerCost } from '../../src/balance/ledger';
import { fakeHud, makeSim } from './fakes';

const newRun = async (gun: string, seed = 3) => {
  const run = new Run({ hud: fakeHud(), interpretDeps: {}, makeSim });
  await run.start(seed, 0);
  await run.answer(gun);
  return run;
};

/** Opens pick screen `i` of a run (act by screen) and returns its cards. */
async function screenAt(run: Run, i: number) {
  const act = (i < 4 ? 1 : i < 7 ? 2 : 3) as 1 | 2 | 3;
  run.debugJump(act, 'fight', Math.min(4, i % 5));
  run.progress = { ...run.progress, phase: 'pick', pick: { source: 'room', step: i, draws: 0, left: 1 } };
  (run.state as { phase: string }).phase = 'between';
  (run as unknown as { drawCards(): void }).drawCards();
  return (await run.offersReady())!;
}

describe('signature cards exist for every gun', () => {
  it('every handling class has 3-4 cards and every intrinsic effect 2, with terse caps titles and lines', () => {
    for (const c of HANDLING_CLASSES) {
      const n = SIG_POOL.filter((o) => o.sig === c).length;
      expect(n, c).toBeGreaterThanOrEqual(3);
      expect(n, c).toBeLessThanOrEqual(4);
    }
    for (const fx of SIG_EFFECTS) expect(SIG_POOL.filter((o) => o.sig === `fx:${fx}`).length, fx).toBe(2);
    const ids = new Set<string>();
    for (const o of SIG_POOL) {
      expect(ids.has(o.id), o.id).toBe(false);
      ids.add(o.id);
      expect(o.id.startsWith('sig-'), o.id).toBe(true);
      expect(o.cat).toBe('sig');
      expect(o.title, o.id).toBe(o.title.toUpperCase());
      expect(o.title.length, o.id).toBeLessThanOrEqual(18);
      if (typeof o.say === 'string') {
        expect(o.say, o.id).toBe(o.say.toUpperCase());
        expect(o.say.length, o.id).toBeLessThanOrEqual(SAY_MAX);
      }
      expect(PICK_BY_ID.get(o.id)).toBe(o);
      // No power numbers on a card's face.
      expect(`${o.title}`, o.id).not.toMatch(/POWER/);
    }
  });

  it('reads a typed gun\'s class, effect and noun by rule', async () => {
    const want: [string, string, string | undefined, string][] = [
      ['fridge', 'heavy', undefined, 'FRIDGE'], ['spider', 'swarm', 'glue', 'SPIDER'], ['cat', 'pistol', 'knockDown', 'CAT'],
      ['rubber chicken', 'pistol', 'stunDance', 'RUBBER CHICKEN'], ['pistol', 'pistol', undefined, 'PISTOL'], ['katana', 'melee', undefined, 'KATANA'],
      ['pump shotgun', 'shotgun', undefined, 'SHOTGUN'], ['smg', 'smg', undefined, 'SMG'], ['bolt action sniper', 'sniper', undefined, 'SNIPER'],
      ['crossbow', 'charge', undefined, 'CROSSBOW'], ['laser beam', 'beam', undefined, 'BEAM'], ['rocket launcher', 'launcher', 'explode', 'ROCKET'],
      ['twin revolvers', 'twin', undefined, 'REVOLVER'], ['balloon', 'lobbed', undefined, 'BALLOON'], ['pencil', 'thin', undefined, 'PENCIL'],
      ['pebble', 'tiny', undefined, 'PEBBLE'], ['kite', 'big', undefined, 'KITE'], ['bee', 'swarm', 'poison', 'BEE'], ['anvil', 'heavy', 'push', 'ANVIL'],
    ];
    for (const [g, cls, fx, noun] of want) {
      const r = (await interpret(g, undefined, {})).recipe;
      expect(handlingClass(r), g).toBe(cls);
      expect(intrinsicEffect(r), g).toBe(fx);
      expect(gunNoun(r), g).toBe(noun);
    }
  });

  it('no signature card is an outlier: what it adds (damage a second, ledger) stays inside what the pool\'s own cards add to the same gun', async () => {
    const bad: string[] = [];
    for (const gun of ['fridge', 'spider', 'cat', 'pistol', 'katana', 'pump shotgun', 'smg', 'bolt action sniper', 'crossbow', 'twin revolvers', 'balloon',
      'rocket launcher', 'laser beam', 'pencil', 'bee', 'anvil', 'pebble', 'kite', 'rubber chicken', 'war hammer']) {
      const run = await newRun(gun);
      run.debugJump(2, 'fight', 1);
      const gain = async (o: (typeof PICK_POOL)[number]) => {
        if (!offerable(o, run.typedGun, 2, {})) return null;
        const t = await run.tryOption(o);
        return t ? { dps: sustainedDps(t.after) / sustainedDps(t.before), ledger: ledgerCost(t.after) / ledgerCost(t.before) } : null;
      };
      let maxDps = 1, maxLedger = 1;
      for (const o of PICK_POOL) {
        if (o.cat === 'shape' || o.perk) continue;
        const g = await gain(o);
        if (g) { maxDps = Math.max(maxDps, g.dps); maxLedger = Math.max(maxLedger, g.ledger); }
      }
      for (const o of sigCardsFor(run.sigKeys())) {
        const g = await gain(o);
        if (!g) continue;
        if (g.dps > maxDps + 0.02 || g.ledger > maxLedger + 0.02) bad.push(`${gun} ${o.id}: dps ×${g.dps.toFixed(2)} (pool ≤ ×${maxDps.toFixed(2)}), ledger ×${g.ledger.toFixed(2)} (pool ≤ ×${maxLedger.toFixed(2)})`);
        // A signature card never makes the gun weaker.
        if (g.dps < 0.999) bad.push(`${gun} ${o.id}: weaker ×${g.dps.toFixed(2)}`);
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  }, 300_000);
});

describe('the offer rule', () => {
  it('from the second screen on every screen shows one signature card while any remain, tagged with the gun\'s noun', async () => {
    for (const [gun, noun] of [['fridge', 'YOUR FRIDGE'], ['spider', 'YOUR SPIDER'], ['katana', 'YOUR KATANA']] as const) {
      for (const seed of [1, 2]) {
        const run = await newRun(gun, seed);
        for (let i = 0; i < 8; i++) {
          const cards = await screenAt(run, i);
          const sig = cards.filter((c) => c.cat === 'sig');
          const left = sigCardsFor(run.sigKeys()).filter((o) => historyBlock(o.id, run.pickHistory) === '' && offerable(o, run.typedGun, run.progress.act, run.progress.perks));
          if (i < SIG_FROM_SCREEN) expect(sig.length, `${gun} #${i}`).toBe(0);
          else if (left.length > 0) expect(sig.length, `${gun} s${seed} #${i}: ${cards.map((c) => c.id).join(',')}`).toBe(1);
          for (const c of sig) expect(c.tag).toBe(noun);
          // Take a card that is not the signature one: it stays on offer.
          run.pick(cards.findIndex((c) => c.cat !== 'sig'));
        }
      }
    }
  }, 300_000);

  it('a run of 10 picks that prefers them holds at least 3 signature cards (fridge, spider, cat, pistol, katana)', async () => {
    const lines: string[] = [];
    for (const gun of ['fridge', 'spider', 'cat', 'pistol', 'katana']) {
      for (const seed of [1, 2]) {
        const run = await newRun(gun, seed);
        let held = 0;
        for (let i = 0; i < 10; i++) {
          const cards = await screenAt(run, i);
          const k = cards.findIndex((c) => c.cat === 'sig');
          if (k >= 0) held++;
          run.pick(Math.max(0, k));
        }
        lines.push(`${gun} s${seed}: ${held} (${run.sim.recipe.look.name})`);
        expect(held, lines.join('\n')).toBeGreaterThanOrEqual(3);
      }
    }
  }, 300_000);

  it('no card comes up on two screens running (a reroll is a screen too), and a taken stat card rests', async () => {
    const bad: string[] = [];
    for (const gun of ['pistol', 'fridge', 'smg']) for (const seed of [1, 2, 3]) {
      const run = await newRun(gun, seed);
      let last: string[] = [];
      for (let i = 0; i < 10; i++) {
        const cards = await screenAt(run, i);
        const ids = cards.map((c) => c.id).filter((id) => !id.startsWith('held:'));
        for (const id of ids) if (last.includes(id)) bad.push(`${gun} s${seed} #${i}: ${id} again`);
        last = ids;
        run.pick(i % 3 === 0 ? 0 : cards.length - 1);
      }
    }
    expect(bad, bad.join('\n')).toEqual([]);
  }, 300_000);

  it('once two flattening flights are held, they come up less often', async () => {
    const gun = (await interpret('pistol', undefined, {})).recipe;
    const front = (history: PickScreen[]) => {
      let n = 0;
      for (let seed = 1; seed <= 200; seed++) {
        const p = offerPlan({ seed, act: 2, step: 1, source: 'room', draws: 0, gun, perks: {}, held: [], history, sig: sigKeys(gun) });
        const c = p.candidates.flight[0];
        if (c && c.cat !== 'held' && FLATTENERS.includes(c.option.id)) n++;
      }
      return n;
    };
    const quiet: PickScreen[] = [{ offered: ['mag', 'burn', 'echo'], taken: 'mag' }, { offered: ['burn', 'rate', 'pet'], taken: 'burn' }, { offered: ['reload', 'pet', 'thorns'], taken: 'pet' }, { offered: ['big', 'mark', 'magnet'], taken: 'magnet' }, { offered: ['big', 'mark', 'crit'], taken: 'crit' }];
    const flat: PickScreen[] = [{ offered: ['mag', 'homing', 'echo'], taken: 'homing' }, { offered: ['burn', 'phase', 'pet'], taken: 'phase' }, { offered: ['reload', 'pet', 'thorns'], taken: 'pet' }, { offered: ['big', 'mark', 'magnet'], taken: 'magnet' }, { offered: ['big', 'mark', 'crit'], taken: 'crit' }];
    expect(front(flat)).toBeLessThan(front(quiet) * 0.6);
  });
});
