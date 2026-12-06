// Words heard but built as nothing ("flavour only", "not built") are drawn quietly, not as "not understood".

import { describe, expect, it } from 'vitest';
import { arm } from '../../src/game/arm';
import { budgetPanel, quietSaid } from '../../src/game/hudmodel';
import { interpret } from '../../src/interpret/index';

describe('quiet readback rows', () => {
  it('quietSaid: flavour only and not built are quiet; not understood is not', () => {
    expect(quietSaid('flavour only: "swiss army" (there is no multi-tool gun; it is a plain gun)')).toBe(true);
    expect(quietSaid('not built: jams (no mechanic), free')).toBe(true);
    expect(quietSaid('not built: "zorp" (not understood; it changed nothing and costs nothing)')).toBe(false);
    expect(quietSaid('burn on hit')).toBe(false);
  });

  it.each(['swiss army pistol', 'pistol that jams if it overheats'])('%s: the free words are quiet in the sentence, not "not understood"', async (t) => {
    const r = await interpret(t, undefined, {});
    const p = budgetPanel(r, t, null, arm(r.recipe))!;
    const quiet = p.sentence.filter((s) => s.quiet);
    expect(quiet.length, JSON.stringify(p.sentence)).toBeGreaterThan(0);
    for (const q of quiet) expect(p.unknown).not.toContain(q.text);
  }, 30_000);
});
