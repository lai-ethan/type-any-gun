// Overloaded start guns made by machine (5-8 ideas, random but seeded): every word typed is in a row the panel
// shows, a LATER row or the NOT BUILT line; the head noun (the last weapon noun) is the BASE row; a word is
// never both built and NOT BUILT; and every effect row or LATER row names the typed word behind it.

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';

const EFFECTS = ['exploding', 'teleporting', 'homing', 'bouncing', 'freezing', 'burning', 'poison', 'piercing', 'vampire', 'electric', 'sticky'];
const COUNTS = ['triple', 'double', 'quintuple barrel', 'two-barrel', 'thirteen barrel'];
const LOOKS = ['rainbow', 'golden', 'purple', 'glass', 'wooden', 'neon', 'silver', 'invisible', 'cursed', 'red'];
const THINGS = ['dragon', 'shark', 'bee', 'penguin', 'pizza', 'ghost', 'banana', 'octopus'];
const NOUNS = ['laser', 'cannon', 'shotgun', 'pistol', 'crossbow', 'minigun', 'sniper', 'revolver', 'harpoon', 'gatling'];

/** A small seeded generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;

export function overloaded(n: number, seed = 7): string[] {
  const r = rng(seed);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const k = 4 + Math.floor(r() * 4);
    const words = new Set<string>();
    while (words.size < k) {
      const pool = pick(r, [EFFECTS, EFFECTS, LOOKS, LOOKS, THINGS, COUNTS]);
      const w = pick(r, pool);
      // One count at most ("triple thirteen barrel" is nothing anyone types).
      if (COUNTS.includes(w) && [...words].some((x) => COUNTS.includes(x))) continue;
      words.add(w);
    }
    // The counts go first, then looks and effects, then a thing, then the weapon noun.
    const ws = [...words].sort((a, b) => order(a) - order(b));
    out.push(`${ws.join(' ')} ${pick(r, NOUNS)}`);
  }
  return out;
}
const order = (w: string) => (COUNTS.includes(w) ? 0 : EFFECTS.includes(w) ? 1 : LOOKS.includes(w) ? 2 : 3);

const read = (t: string) => interpret(t, undefined, {});

describe('overloaded prompts lose no word', () => {
  const prompts = overloaded(40);
  it(`${prompts.length} generated prompts of 5-8 ideas`, async () => {
    const bad: string[] = [];
    for (const t of prompts) {
      const { result } = await capStartGun(t, await read(t), read);
      const rows = result.readback ?? [];
      const panel = budgetPanel(result, t, null, result.recipe)!;
      const shown = [...panel.items.map((i) => `${i.words} | ${i.said}`), ...panel.notes.map((n) => `${n.words} | ${n.said}`), ...panel.later].join(' ;; ').toUpperCase();
      const line = panel.unknown.join(' ').toLowerCase();
      for (const m of t.matchAll(/[\p{L}\p{N}-]+/gu)) {
        const w = m[0];
        const row = rows.find((s) => s.start <= m.index! && m.index! < s.end);
        if (!row) { bad.push(`${t} :: "${w}" has no row`); continue; }
        if (row.status === 'filler') { bad.push(`${t} :: "${w}" read as filler`); continue; }
        const notBuilt = row.status === 'unknown' || /^(?:NOT BUILT|FLAVOUR ONLY)/.test(row.became);
        if (notBuilt) {
          if (!line.includes(w.toLowerCase()) && !/\+\d+ more/.test(line)) bad.push(`${t} :: "${w}" NOT BUILT but not on the line`);
          if (shown.includes(`${row.text.toUpperCase()} |`)) bad.push(`${t} :: "${w}" both built and NOT BUILT`);
          continue;
        }
        if (/^LATER\b/.test(row.became)) {
          if (!panel.later.some((l) => l === row.became.toUpperCase())) bad.push(`${t} :: "${w}" LATER row not shown`);
          continue;
        }
        if (row.status === 'merged') continue;
        const onPanel = shown.includes(row.text.toUpperCase()) || panel.sentence.some((p) => p.cost !== undefined && p.text.toLowerCase() === row.text.toLowerCase());
        if (!onPanel) bad.push(`${t} :: "${w}" (${row.became}) not on the panel`);
      }
      // The head noun is the base.
      const noun = t.split(' ').at(-1)!;
      if (!panel.items.some((i) => i.base && i.words.toLowerCase().includes(noun))) bad.push(`${t} :: base is not "${noun}" (${panel.items.find((i) => i.base)?.words})`);
      // Each LATER row names its word.
      for (const s of rows) {
        if (!/^LATER\b/.test(s.became)) continue;
        const ws = s.text.toUpperCase().split(/[\s-]+/);
        if (!ws.some((x) => s.became.toUpperCase().includes(/^\d+$/.test(x) ? x : x.slice(0, 4)))) bad.push(`${t} :: LATER row "${s.became}" does not name "${s.text}"`);
      }
    }
    expect(bad).toEqual([]);
  }, 900_000);
});
