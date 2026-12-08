// The fight HUD says the typed gun once: in a fight the gun corner is brief (the typed words clamped above, the gun's
// name, its key rows), the full build panel only off the fight (paused, typing, a held screen); the gun box grows to
// wrap a long prompt; Esc (or debug.pause) opens the pause panel in a fight whether or not the pointer is locked.

import { describe, expect, it } from 'vitest';
import { BOX_MAX_LINES, BRIEF_ROWS, boxHeight, briefRows, cornerMode } from '../../src/game/hudmodel';
import { wantsPause } from '../../src/game/screenmodel';

interface Fs { readFileSync(p: URL, enc: 'utf8'): string }
const fsModule = 'node:fs';
const { readFileSync } = (await import(/* @vite-ignore */ fsModule)) as Fs;

describe('the gun corner in a fight', () => {
  it('is brief right after a build or change, quiet after, full only paused, typing or held', () => {
    const f = { fresh: false, held: false, paused: false, typing: false };
    expect(cornerMode({ ...f, fresh: true })).toBe('brief');
    expect(cornerMode(f)).toBe('quiet');
    expect(cornerMode({ ...f, fresh: true, paused: true })).toBe('full');
    expect(cornerMode({ ...f, typing: true })).toBe('full');
    expect(cornerMode({ ...f, held: true })).toBe('full');
  });

  it('keeps only the key rows, never the base row that repeats the typed words', () => {
    const rows = [{ base: true }, { base: false }, { base: false }, { base: false }, { base: false }];
    const keep = briefRows(rows);
    expect(keep).toEqual([false, true, true, true, false]);
    expect(keep.filter(Boolean).length).toBe(BRIEF_ROWS);
    // A plain gun ("assault rifle"): its one row is the base, the typed words again: left out.
    expect(briefRows([{ base: true }])).toEqual([false]);
    expect(briefRows([])).toEqual([]);
  });

  it('the brief corner hides the typed sentence, the notes and the held line, and clamps the typed words to two lines', () => {
    const css = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    expect(css).toMatch(/\.hud-corner\.brief \.hud-budget\.open \.hud-budget-said/);
    expect(css).toMatch(/\.hud-corner\.brief \.hud-budget\.open \.hud-budget-note/);
    expect(css).toMatch(/\.hud-corner\.brief \.hud-budget\.open \.hud-budget-later/);
    expect(css).toMatch(/\.hud-corner\.brief \.hud-budget-row\.brief-out/);
    // The unclamped (full) prompt is never the brief one.
    expect(css).toMatch(/\.hud-corner:not\(\.quiet\):not\(\.brief\) \.hud-prompts div:first-child/);
    expect(css).toMatch(/\.hud-prompts div:first-child \{[^}]*-webkit-line-clamp: 2/);
  });
});

describe('the gun box', () => {
  it('grows to wrap a long prompt, up to BOX_MAX_LINES, then scrolls', () => {
    const line = 24, pad = 16, border = 2;
    expect(boxHeight(line + pad, line, pad, border)).toEqual({ px: line + pad + border, scroll: false });
    expect(boxHeight(3 * line + pad, line, pad, border)).toEqual({ px: 3 * line + pad + border, scroll: false });
    const many = boxHeight(9 * line + pad, line, pad, border);
    expect(many.px).toBe(BOX_MAX_LINES * line + pad + border);
    expect(many.scroll).toBe(true);
    expect(BOX_MAX_LINES).toBeGreaterThanOrEqual(4);
    // Empty: one line.
    expect(boxHeight(0, line, pad, border).px).toBe(line + pad + border);
  });
});

describe('pause', () => {
  it('Esc (or debug.pause) pauses a fight whatever the pointer lock, debug play included', () => {
    for (const locked of [true, false]) for (const debugPlay of [true, false]) {
      expect(wantsPause({ asked: true, debugPlay, locked, focused: true })).toBe(true);
    }
  });

  it('otherwise a lost pointer lock or focus pauses, except in debug play', () => {
    expect(wantsPause({ asked: false, debugPlay: false, locked: false, focused: true })).toBe(true);
    expect(wantsPause({ asked: false, debugPlay: false, locked: true, focused: false })).toBe(true);
    expect(wantsPause({ asked: false, debugPlay: false, locked: true, focused: true })).toBe(false);
    expect(wantsPause({ asked: false, debugPlay: true, locked: false, focused: false })).toBe(false);
  });

  it('window.__tag.debug.pause is declared and wired', () => {
    const tag = readFileSync(new URL('../../src/game/tag.ts', import.meta.url), 'utf8');
    const main = readFileSync(new URL('../../src/game/main.ts', import.meta.url), 'utf8');
    expect(tag).toMatch(/pause\(\): boolean;/);
    expect(main).toMatch(/pause\(\) \{[\s\S]*?pauseAsked = true;/);
    // Esc asks for it in the window's key handler, pointer lock or not.
    expect(main).toMatch(/e\.key === 'Escape' && !screens\.open && canAskPause\(\)/);
  });
});
