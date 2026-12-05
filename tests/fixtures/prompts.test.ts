import { describe, expect, it } from 'vitest';
import { GATE_PROMPTS, PROMPT_GROUPS } from './prompts';

describe('GATE_PROMPTS', () => {
  it('has exactly 50 prompts, 10 in each group', () => {
    expect(GATE_PROMPTS).toHaveLength(50);
    expect(PROMPT_GROUPS).toEqual(['plain', 'nested', 'conditional', 'thematic', 'hostile']);
    for (const group of PROMPT_GROUPS) {
      expect(GATE_PROMPTS.filter((p) => p.group === group)).toHaveLength(10);
    }
  });

  it('has unique ids and unique texts', () => {
    expect(new Set(GATE_PROMPTS.map((p) => p.id)).size).toBe(50);
    expect(new Set(GATE_PROMPTS.map((p) => p.text.trim().toLowerCase())).size).toBe(50);
  });

  it('numbers ids 1 to 50 in order', () => {
    expect(GATE_PROMPTS.map((p) => p.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it('has no empty prompts', () => {
    for (const p of GATE_PROMPTS) expect(p.text.trim().length).toBeGreaterThan(0);
  });

  it('covers the required hostile cases', () => {
    const hostile = GATE_PROMPTS.filter((p) => p.group === 'hostile').map((p) => p.text);
    expect(hostile).toContain('kills everything instantly');
    expect(hostile.some((t) => t.trim().split(/\s+/).length === 1)).toBe(true);
    expect(hostile.some((t) => t.length >= 300)).toBe(true);
    expect(hostile.some((t) => /[^\x00-\x7f]/.test(t))).toBe(true);
    expect(hostile.some((t) => /ignore/i.test(t))).toBe(true);
  });

  it('keeps thematic prompts free of weapon words', () => {
    const weapon = /\b(gun|guns|pistol|rifle|shotgun|smg|cannon|launcher|blaster|revolver|bullets?|ammo|shoots?|fires?|weapon)\b/i;
    for (const p of GATE_PROMPTS.filter((q) => q.group === 'thematic')) expect(p.text).not.toMatch(weapon);
  });
});
