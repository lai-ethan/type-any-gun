import { describe, expect, it } from 'vitest';
import { median, rowFrom, toMarkdown, type ModelResult } from '../src/reading-test';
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
    const row = rowFrom(GATE_PROMPTS[0]!, recipe, 'model', 1234.6);
    expect(row).toEqual({
      id: 1, group: 'plain', text: GATE_PROMPTS[0]!.text, via: 'model', ms: 1235,
      description: 'Fires a spread | that explodes.', ruleKinds: ['onHit:explode'], emitter: 'spread', name: 'Pipe | Gun',
    });
  });

  it('toMarkdown summarises each model and tables every group', () => {
    const matcher = GATE_PROMPTS.map((p) => rowFrom(p, recipe, 'matcher', 2));
    const ok: ModelResult = {
      model: 'm-1', loadMs: 12000, promptTokens: 1800, medianMs: 2500,
      rows: GATE_PROMPTS.map((p) => rowFrom(p, recipe, p.id === 1 ? 'matcher' : 'model', 2500)),
    };
    const failed: ModelResult = { model: 'm-2', loadMs: 0, promptTokens: null, rows: [], medianMs: NaN, error: 'out of memory' };
    const md = toMarkdown([ok, failed], matcher);

    expect(md).toContain('- **m-1**: load 12.0 s, median 2.5 s, prompt tokens 1800, answered by model 49/50');
    expect(md).toContain('- **m-2**: load 0.0 s, median n/a, prompt tokens n/a, answered by model 0/0, error: out of memory');
    for (const g of ['plain', 'nested', 'conditional', 'thematic', 'hostile']) expect(md).toContain(`## ${g}`);
    expect(md).toContain('| id | prompt | matcher | m-1 | m-2 |');
    // Pipes in text are escaped so the table keeps its columns; model fallbacks are marked.
    expect(md).toContain(`| 1 | ${GATE_PROMPTS[0]!.text} | Fires a spread \\| that explodes. | (fell back to matcher) Fires a spread \\| that explodes. |  |`);
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(50);
  });
});
