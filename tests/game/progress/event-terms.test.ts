// Every event trade says exactly what it gives and what it takes, from its data, in terse caps.

import { describe, expect, it } from 'vitest';
import { EVENTS, EVENT_BY_ID, eventScrap, optionBlocked, optionTerms } from '../../../src/game/progress/events';
import { CURSES } from '../../../src/game/progress/curses';

describe('event option terms', () => {
  it('every option but Leave gives something; every cost in its data is said', () => {
    for (const e of EVENTS) {
      e.options.forEach((o, i) => {
        const last = i === e.options.length - 1;
        const t = optionTerms(o, 1, 100);
        if (last) { expect(t, e.id).toEqual({ gets: [], costs: [] }); return; }
        expect(t.gets.length, `${e.id} ${o.label}`).toBeGreaterThan(0);
        const priced = (o.cost.pips ? 1 : 0) + (o.cost.maxPip ? 1 : 0) + (o.cost.scrap ? 1 : 0) + (o.cost.curse ? 1 : 0) + (o.gain.gamble ? 1 : 0);
        expect(t.costs.length, `${e.id} ${o.label}`).toBe(priced);
        for (const s of [...t.gets, ...t.costs]) {
          expect(s, e.id).toBe(s.toUpperCase());
          expect(s.length, s).toBeLessThanOrEqual(40);
        }
        if (o.cost.curse) {
          const c = CURSES[o.cost.curse.id];
          expect(t.costs.join(' '), e.id).toContain(c.name.toUpperCase());
          expect(t.costs.join(' '), e.id).toContain(c.blurb);
          expect(t.costs.join(' '), e.id).toContain(`${o.cost.curse.rooms} FIGHT`);
        }
      });
    }
  });

  it('the Black Pact says its price plainly before the choice: −1 MAX HEALTH · FOREVER', () => {
    const o = EVENT_BY_ID.get('pact')!.options[0]!;
    expect(optionTerms(o, 1)).toEqual({ gets: ['LEGENDARY PERK'], costs: ['−1 MAX HEALTH · FOREVER'] });
    expect(optionBlocked(o, 1, { pips: 2, scrap: 0, maxPips: 2 })).toBe('Need max health');
    expect(optionBlocked(o, 1, { pips: 1, scrap: 0, maxPips: 5 })).toBeNull();
  });

  it('scrap follows the act; a bet names its stake', () => {
    const o = EVENT_BY_ID.get('broker')!.options[1]!;
    expect(optionTerms(o, 2).costs).toEqual([`−${eventScrap(50, 2)} SCRAP`]);
    const bet = EVENT_BY_ID.get('dice')!.options[0]!;
    expect(optionTerms(bet, 1, 41)).toEqual({ gets: ['50%: +40 SCRAP · +1 PICK'], costs: ['50%: −40 SCRAP'] });
    const half = EVENT_BY_ID.get('dice')!.options[1]!;
    expect(optionTerms(half, 1, 101)).toEqual({ gets: ['50%: +50 SCRAP'], costs: ['50%: −50 SCRAP'] });
  });
});
