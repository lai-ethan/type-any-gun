// Counts said every way (numbers.ts): digits, number words, "a dozen", multiplicatives, hyphens and misspellings
// are one number, and the gun built says the same number its row does. Generated over many forms and nouns.

import { describe, expect, it } from 'vitest';
import { canonCounts, countPhrase, countWord } from '../../src/interpret/numbers';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import { normalize } from '../../src/recipe/schema';
import { FRAME_BARRELS } from '../../src/interpret/frame';

const read = (t: string) => interpret(t, undefined, {});

describe('one number parser', () => {
  it('reads digits, words, compounds, dozens and multiplicatives, misspelt or not', () => {
    expect(countWord('13')).toBe(13);
    expect(countWord('thirteen')).toBe(13);
    expect(countWord('thirten')).toBe(13);
    expect(countPhrase('twenty-five')).toBe(25);
    expect(countPhrase('twenty five')).toBe(25);
    expect(countPhrase('a dozen')).toBe(12);
    expect(countPhrase('a couple of')).toBe(2);
    expect(countPhrase('a hundred')).toBe(100);
    for (const [w, n] of [['single', 1], ['double', 2], ['dubble', 2], ['twin', 2], ['dual', 2], ['triple', 3], ['tripple', 3], ['quad', 4],
      ['quadruple', 4], ['quadrupel', 4], ['quintuple', 5], ['sextuple', 6], ['septuple', 7], ['octuple', 8]] as const) expect(countWord(w)).toBe(n);
    expect(countWord('pistol')).toBeUndefined();
  });

  it('says each count the one way the reader reads', () => {
    expect(canonCounts('quintuple barrel pizza shotgun').text).toBe('5-barrel pizza shotgun');
    expect(canonCounts('thirteen barrel rainbow gatling').text).toBe('13-barrel rainbow gatling');
    expect(canonCounts('two-barrel frozen trombone').text).toBe('2-barrel frozen trombone');
    expect(canonCounts('a dozen barrels').text).toBe('12-barrel');
    expect(canonCounts('3-shot pistol').text).toBe('3 shot pistol');
    expect(canonCounts('thirteen bees').text).toBe('13 bees');
    expect(canonCounts('a tiny tiny tiny gun').text).toBe('a very tiny gun');
    expect(canonCounts('tripple shotgun').text).toBe('triple shotgun');
    expect(canonCounts('double barrel shotgun').text).toBe('double barrel shotgun');
    expect(canonCounts('a pistol').fixes).toEqual([]);
  });
});

/** Ways of saying n, each with n. */
const FORMS: readonly (readonly [string, number])[] = [
  ['2', 2], ['3', 3], ['5', 5], ['13', 13], ['two', 2], ['three', 3], ['five', 5], ['seven', 7], ['thirteen', 13], ['twenty-five', 25],
  ['a dozen', 12], ['a couple of', 2], ['twin', 2], ['dual', 2], ['triple', 3], ['tripple', 3], ['quad', 4], ['quadruple', 4],
  ['quadrupel', 4], ['quintuple', 5], ['sextuple', 6], ['3-', 3], ['two-', 2], ['five-', 5],
];
const join = (f: string, noun: string) => (f.endsWith('-') ? `${f}${noun}` : `${f} ${noun}`);

/** The rows that cover the count's words. */
async function readCount(t: string) {
  const { result } = await capStartGun(t, await read(t), read);
  const panel = budgetPanel(result, t, null, result.recipe);
  const shown = panel ? [...panel.items.map((i) => i.said), ...panel.notes.map((n) => n.said), ...panel.later, ...panel.unknown].join(' ; ') : '';
  return { r: normalize(result.recipe), rows: result.readback ?? [], shown };
}

describe('every count form, on every noun, is one consistent row', () => {
  it(`${FORMS.length} forms × barrels: the row says the number and the gun draws it (8 at most)`, async () => {
    const bad: string[] = [];
    for (const [f, n] of FORMS) {
      for (const gun of ['shotgun', 'pistol', 'gatling']) {
        const t = `${join(f, 'barrel')} ${gun}`;
        const { r, rows, shown } = await readCount(t);
        const row = rows.find((s) => s.start === 0);
        if (!row || row.status === 'filler' || row.status === 'unknown') { bad.push(`${t} :: count has no row (${row?.became})`); continue; }
        if (!new RegExp(`\\b${n} BARRELS?\\b`).test(row.became)) bad.push(`${t} :: row "${row.became}" does not say ${n} BARRELS`);
        if (!shown.includes(`${n} BARREL`)) bad.push(`${t} :: panel [${shown}] does not say ${n} barrels`);
        const drawn = r.look.barrels ?? (r.look.frame ? FRAME_BARRELS[r.look.frame] : 1);
        if (drawn !== Math.min(n, 8) && !(n === 2 && r.look.frame === 'double')) bad.push(`${t} :: draws ${drawn} barrels for ${n}`);
        // A NOW count is what fires now.
        const now = /×(\d+) NOW/.exec(row.became);
        if (now && Number(now[1]) !== r.emitter.count) bad.push(`${t} :: says ×${now[1]} NOW, fires ${r.emitter.count}`);
        // A pellet gun's row says its pellets (never a number it does not fire).
        if (r.emitter.kind === 'spread' && !/PELLETS/.test(row.became)) bad.push(`${t} :: pellet gun row "${row.became}" says nothing of its pellets`);
        if (/PELLETS/.test(row.became) && !new RegExp(`\\b${r.emitter.count} PELLETS`).test(row.became)) bad.push(`${t} :: "${row.became}" but ${r.emitter.count} pellets`);
      }
    }
    expect(bad).toEqual([]);
  }, 600_000);

  it(`${FORMS.length} forms × shots: a row says the number, and its NOW count is what fires`, async () => {
    const bad: string[] = [];
    for (const [f, n] of FORMS) {
      // A multiplicative before "round" is no count anyone says ("twin round rifle"): numbers only.
      for (const tail of isNaN(Number(f.replace(/-$/, ''))) && /^(?:twin|dual|triple|tripple|quad|quadruple|quadrupel|quintuple|sextuple)$/.test(f) ? ['shot pistol'] : ['shot pistol', 'round rifle']) {
        const t = join(f, tail);
        const { r, rows } = await readCount(t);
        const over = rows.filter((s) => s.start < f.replace(/-$/, '').length + 1);
        const said = over.map((s) => s.became).join(' · ');
        if (over.length === 0 || over.every((s) => s.status === 'filler' || s.status === 'unknown')) { bad.push(`${t} :: count has no row`); continue; }
        // Round 12 (the judge): "10 round rifle" is a magazine of 10, said on its row, never a shot count.
        if (tail === 'round rifle') {
          if (n > 1 && r.emitter.magazine !== Math.min(n, 200)) bad.push(`${t} :: magazine ${r.emitter.magazine}, not ${n}`);
          if (n > 1 && !new RegExp(`\\b${Math.min(n, 200)}\\b`).test(said)) bad.push(`${t} :: "${said}" does not say ${n}`);
          if (r.emitter.count !== 3) bad.push(`${t} :: fires ${r.emitter.count} (a rifle's own burst is 3)`);
          continue;
        }
        if (!new RegExp(`(?:×${n}\\b|\\b${n} (?:SHOTS?|ROUNDS?)\\b|SHOTS \\d+ → ${n}\\b|×${Math.min(n, 24)} (?:MAX )?LATER)`).test(said) && n > 1) bad.push(`${t} :: "${said}" does not say ${n}`);
        const now = /×(\d+) NOW/.exec(said) ?? /SHOTS \d+ → (\d+) NOW/.exec(said);
        if (now && Number(now[1]) !== r.emitter.count) bad.push(`${t} :: says ${now[1]} now, fires ${r.emitter.count}`);
        if (!now && /→ (\d+)$/.test(said) && Number(/→ (\d+)$/.exec(said)![1]) !== r.emitter.count) bad.push(`${t} :: "${said}" but fires ${r.emitter.count}`);
      }
    }
    expect(bad).toEqual([]);
  }, 600_000);

  it('a multiplicative before a gun noun is a row with its number', async () => {
    const bad: string[] = [];
    for (const [w, n] of [['triple', 3], ['tripple', 3], ['quad', 4], ['quadruple', 4], ['quintuple', 5], ['sextuple', 6]] as const) {
      for (const gun of ['pistol', 'shotgun', 'rifle']) {
        const t = `${w} ${gun}`;
        const { r, rows } = await readCount(t);
        const row = rows.find((s) => s.start === 0);
        if (!row || row.status === 'filler' || row.status === 'unknown') { bad.push(`${t} :: no row`); continue; }
        const now = /×(\d+) NOW/.exec(row.became) ?? /SHOTS \d+ → (\d+)/.exec(row.became);
        if (!now) { bad.push(`${t} :: "${row.became}" says no count`); continue; }
        if (Number(now[1]) !== r.emitter.count) bad.push(`${t} :: says ${now[1]}, fires ${r.emitter.count}`);
        if (!new RegExp(`×${n}\\b|×${n * (gun === 'shotgun' ? 8 : 1)}\\b|×\\d+ (?:MAX )?LATER|→ ${n}\\b`).test(row.became)) bad.push(`${t} :: "${row.became}" does not say ${n}`);
      }
    }
    expect(bad).toEqual([]);
  }, 600_000);

  it('a word said again is one row that says how many times', async () => {
    for (const [t, w, k] of [['a tiny tiny tiny gun', 'TINY', 3], ['big big shotgun', 'BIG', 2], ['fast fast fast pistol', 'FAST', 3],
      ['a pistol that shoots bees bees bees', 'BEES', 3], ['a huge huge rifle', 'HUGE', 2]] as const) {
      const { rows, shown } = await readCount(t);
      const row = rows.find((s) => new RegExp(`${w} ×${k}`).test(s.became));
      expect(row, `${t}: ${rows.map((s) => `${s.text}=${s.became}`).join(' | ')}`).toBeDefined();
      expect(row!.text.toUpperCase()).toBe(Array(k).fill(w).join(' '));
      void t;
      expect(shown, t).toMatch(new RegExp(`${w} ×${k}`));
    }
  }, 120_000);
});
