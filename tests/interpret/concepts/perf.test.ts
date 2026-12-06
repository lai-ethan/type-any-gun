// Speed and laziness: understand() under 2 ms on average; the data is parsed on first use.
import { describe, expect, it } from 'vitest';
import { knowledgeLoaded } from '../../../src/interpret/concepts/knowledge';
import { understand } from '../../../src/interpret/concepts';
import { combos } from './corpus';

describe('performance', () => {
  it('does not parse the knowledge base at import time', () => {
    expect(knowledgeLoaded()).toBe(false);
  });

  it('understand() averages under 2 ms (after the one-off parse)', () => {
    const t0 = performance.now();
    understand('warm up the knowledge base');
    const firstMs = performance.now() - t0;
    expect(knowledgeLoaded()).toBe(true);
    expect(firstMs).toBeLessThan(400);
    const texts = combos().slice(0, 1000);
    const t1 = performance.now();
    for (const t of texts) understand(t);
    const avg = (performance.now() - t1) / texts.length;
    expect(avg).toBeLessThan(2);
  });
});
