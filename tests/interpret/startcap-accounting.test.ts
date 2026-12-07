// Nothing typed at the start is silently dropped: every idea the reading recognised in an overloaded start gun
// (a count, an effect, a flight, a wild rule, a shield, a companion) ends in exactly one place on the panel:
// a priced row (built), a LATER row (held for a pick), or a note (built free, or a count the gun already fires).

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun, powerfulIdeas, typedCounts } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import { OVERLOADED } from './overloaded';

const read = (t: string) => interpret(t, undefined, {});
type Range = { start: number; end: number };
const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

describe('the start gun accounts for every typed idea', () => {
  it(`${OVERLOADED.length} overloaded prompts: each idea is built, LATER, or a note, exactly once`, async () => {
    const bad: string[] = [];
    for (const t of OVERLOADED) {
      const raw = await read(t);
      const { result, held } = await capStartGun(t, raw, read);
      const panel = budgetPanel(result, t, null, result.recipe)!;
      // The sentence's priced pieces, with where they sit in the text.
      const priced: Range[] = [];
      let at = 0;
      for (const p of panel.sentence) {
        if (p.cost !== undefined) priced.push({ start: at, end: at + p.text.length });
        at += p.text.length;
      }
      const ideas: { said: string; rows: Range[] }[] = powerfulIdeas(raw.recipe, raw.readback ?? [])
        .map((i) => ({ said: i.rows.map((r) => r.text).join(' '), rows: i.rows.map((r) => ({ start: r.start, end: r.end })) }));
      for (const c of typedCounts(t, raw.recipe)) {
        if (!ideas.some((i) => i.rows.some((r) => overlaps(r, c)))) ideas.push({ said: t.slice(c.start, c.end), rows: [{ start: c.start, end: c.end }] });
      }
      expect(ideas.length, t).toBeGreaterThan(0);
      for (const idea of ideas) {
        const words = idea.rows.map((r) => t.slice(r.start, r.end).toLowerCase());
        const places = [
          idea.rows.some((r) => priced.some((p) => overlaps(p, r))) ? 'row' : '',
          idea.rows.some((r) => (result.readback ?? []).some((s) => overlaps(s, r) && /^LATER\b/.test(s.became))) ? 'later' : '',
          panel.notes.some((n) => words.some((w) => n.words.toLowerCase().includes(w) || w.includes(n.words.toLowerCase()))) ? 'note' : '',
        ].filter(Boolean);
        if (places.length !== 1) bad.push(`${t} · "${idea.said}": ${places.length === 0 ? 'nowhere' : places.join(' + ')}`);
      }
      // Every held idea is said: its own LATER row, or a capped count's "NOW · MORE LATER".
      for (const h of held) {
        const shown = panel.later.some((l) => l === `LATER · ${h.say}` || (l.startsWith('LATER · ') && l.endsWith(` · ${h.say}`))) || [...panel.items.map((i) => i.said), ...panel.notes.map((n) => n.said)].some((s) => /(?:MORE|×\d+) LATER/.test(s));
        if (!shown) bad.push(`${t} · held ${h.say} not shown`);
      }
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('a count the shotgun already fires is said, not dropped', async () => {
    const t = 'homing teleport shotgun that freezes with 5 barrels';
    const { result, held } = await capStartGun(t, await read(t), read);
    const panel = budgetPanel(result, t, null, result.recipe)!;
    // A pellet gun's barrels say its pellets: one pull fires them all, from all its barrels.
    expect(panel.notes.map((n) => n.said)).toContain(`5 BARRELS · ${result.recipe.emitter.count} PELLETS A PULL`);
    expect(held.map((h) => h.say)).toEqual(['BLINK', 'FREEZE']);
  });

  it('a count the gun does not fire is held for a pick, in typed order', async () => {
    const t = 'grenade launcher with 3 barrels that poisons and pulls';
    const { result, held } = await capStartGun(t, await read(t), read);
    expect(held.map((h) => h.say)).toEqual(['×3 SHOTS', 'PULL']);
    expect(held[0]!.count).toBe(3);
    expect(budgetPanel(result, t, null, result.recipe)!.later).toContain('LATER · ×3 SHOTS');
  });

  it('two ideas read into one row stay two ideas (piercing is not swallowed by the shield)', async () => {
    const t = 'burning bouncing piercing rifle with a shield and a pet dog';
    const { result, held } = await capStartGun(t, await read(t), read);
    expect(held.map((h) => h.say)).toEqual(['BOUNCES', 'PIERCING', 'SHIELD', 'PET']);
    // The weapon between held words keeps its row.
    expect((result.readback ?? []).some((s) => s.text === 'rifle' && /BASE GUN/.test(s.became))).toBe(true);
  });
});
