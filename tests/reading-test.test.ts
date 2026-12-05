import { describe, expect, it } from 'vitest';
import { confidentAtFrom, median, modelStats, rowFrom, toMarkdown, type ModelResult } from '../src/reading-test';
import { normalize } from '../src/recipe/schema';
import { GATE_PROMPTS } from './fixtures/prompts';

const recipe = normalize({
  emitter: { kind: 'spread' },
  rules: [{ trigger: 'onHit', effect: { kind: 'explode' } }],
  look: { name: 'Pipe | Gun' },
});
recipe.description = 'Fires a spread | that explodes.';

describe('reading test helpers', () => {
  it('median handles odd, even and empty lists', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  it('rowFrom keeps the summary fields, not the recipe', () => {
    const row = rowFrom(GATE_PROMPTS[0]!, recipe, 'model', 1234.6, 0.6667, 980.4);
    expect(row).toEqual({
      id: 1, group: 'plain', text: GATE_PROMPTS[0]!.text, via: 'model', ms: 1235, coverage: 0.67, modelMs: 980,
      description: 'Fires a spread | that explodes.', ruleKinds: ['onHit:explode'], emitter: 'spread', name: 'Pipe | Gun',
    });
    expect(rowFrom(GATE_PROMPTS[0]!, recipe, 'matcher', 2, 1, null).modelMs).toBeNull();
  });

  it('modelStats counts prompts sent to the model and times only those', () => {
    const rows = GATE_PROMPTS.slice(0, 4).map((p, i) => rowFrom(p, recipe, i === 0 ? 'matcher' : 'model', 100, 0.5, [null, 1000, 3000, 2000][i]!));
    expect(modelStats(rows)).toEqual({ sent: 3, medianMs: 2000, slowestMs: 3000 });
    expect(modelStats([])).toEqual({ sent: 0, medianMs: NaN, slowestMs: NaN });
  });

  it('confidentAtFrom reads ?confidentAt=, ignoring junk', () => {
    expect(confidentAtFrom('?confidentAt=0')).toBe(0);
    expect(confidentAtFrom('?models=a&confidentAt=0.65')).toBe(0.65);
    expect(confidentAtFrom('?confidentAt=abc')).toBeUndefined();
    expect(confidentAtFrom('?confidentAt=')).toBeUndefined();
    expect(confidentAtFrom('')).toBeUndefined();
  });

  it('toMarkdown summarises each model and tables every group', () => {
    const matcher = GATE_PROMPTS.map((p) => rowFrom(p, recipe, 'matcher', 2, 0.5, null));
    const ok: ModelResult = {
      model: 'm-1', loadMs: 12000, promptTokens: 900, medianMs: 2500,
      // Prompt 1: the matcher answered alone. Prompt 2: the model was asked and failed. The rest: the model answered.
      rows: GATE_PROMPTS.map((p) => rowFrom(p, recipe, p.id <= 2 ? 'matcher' : 'model', 2500, 0.5, p.id === 1 ? null : p.id === 50 ? 9000 : 2500)),
    };
    const failed: ModelResult = { model: 'm-2', loadMs: 0, promptTokens: null, rows: [], medianMs: NaN, error: 'out of memory' };
    const md = toMarkdown([ok, failed], matcher);

    expect(md).toContain('- **m-1**: load 12.0 s, median 2.5 s, sent to model 49/50, model median 2.5 s, model slowest 9.0 s, '
      + 'prompt tokens 900, answered by model 48/50');
    expect(md).toContain('- **m-2**: load 0.0 s, median n/a, sent to model 0/0, model median n/a, model slowest n/a, '
      + 'prompt tokens n/a, answered by model 0/0, error: out of memory');
    for (const g of ['plain', 'nested', 'conditional', 'thematic', 'hostile']) expect(md).toContain(`## ${g}`);
    expect(md).toContain('| id | prompt | matcher | m-1 | m-2 |');
    // Pipes in text are escaped so the table keeps its columns; coverage, model time and how each answer came are shown.
    expect(md).toContain(`| 1 | ${GATE_PROMPTS[0]!.text} | Fires a spread \\| that explodes. (coverage 0.5) | (matcher alone) Fires a spread \\| that explodes. |  |`);
    expect(md).toContain(`| 2 | ${GATE_PROMPTS[1]!.text} | Fires a spread \\| that explodes. (coverage 0.5) | (fell back to matcher after 2.5 s) Fires a spread \\| that explodes. |  |`);
    expect(md).toContain(`| 3 | ${GATE_PROMPTS[2]!.text} | Fires a spread \\| that explodes. (coverage 0.5) | Fires a spread \\| that explodes. (model 2.5 s) |  |`);
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(50);
  });
});
