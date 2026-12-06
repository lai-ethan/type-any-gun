// The HUD's scale, its top-centre stack (the boss bar, the objective chip, the banner) and the banner queue.
import { describe, expect, it } from 'vitest';
import {
  BannerQueue, HUD_BOSS_H, HUD_BOSS_W, HUD_OBJ_H, HUD_TL_H, HUD_TL_W, bannerHoldS, hudLayout, hudScale, roomModsLine, type BannerItem,
} from '../../src/game/hudmodel';

const SIZES: [number, number][] = [[1280, 720], [1366, 768], [1600, 900], [1920, 1080], [2560, 1440], [1024, 768], [800, 600], [569, 640], [1280, 1024]];

describe('HUD scale', () => {
  it('is in proportion to a 16:9 window (1 at 1280 × 720, 1.25 at 1600 × 900, 1.5 at 1920 × 1080)', () => {
    expect(hudScale(1280, 720)).toBe(1);
    expect(hudScale(1600, 900)).toBe(1.25);
    expect(hudScale(1920, 1080)).toBe(1.5);
  });
  it('follows the short side of a wide or tall window, within its clamp', () => {
    expect(hudScale(2560, 720)).toBe(1);
    expect(hudScale(1280, 1400)).toBe(1);
    expect(hudScale(569, 640)).toBe(0.8);
    expect(hudScale(3840, 2160)).toBe(1.6);
    expect(hudScale(0, 0)).toBe(1);
  });
  it('never shrinks as the window grows', () => {
    let last = 0;
    for (let w = 400; w <= 4000; w += 40) {
      const k = hudScale(w, (w * 9) / 16);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });
});

describe('top-centre stack', () => {
  it('puts the boss bar beside the top-left block when both fit, else below it; never over it', () => {
    for (const [w, h] of SIZES) {
      const L = hudLayout(w, h, true);
      const left = w / 2 - (HUD_BOSS_W * L.k) / 2;
      if (L.below) expect(L.bossTop).toBeGreaterThanOrEqual(12 + HUD_TL_H * L.k);
      else expect(left).toBeGreaterThan(12 + HUD_TL_W * L.k);
    }
    expect(hudLayout(1280, 720, true).below).toBe(false);
    expect(hudLayout(1600, 900, true).below).toBe(false);
    expect(hudLayout(1920, 1080, true).below).toBe(false);
    expect(hudLayout(569, 640, true).below).toBe(true);
  });
  it('stacks the boss bar, the objective chip, the banner card and the banner line without overlap', () => {
    for (const [w, h] of SIZES) {
      for (const boss of [true, false]) {
        const L = hudLayout(w, h, boss);
        if (boss) expect(L.objTop).toBeGreaterThanOrEqual(L.bossTop + HUD_BOSS_H * L.k);
        expect(L.modsTop).toBeGreaterThanOrEqual(L.objTop + HUD_OBJ_H * L.k);
        expect(L.bannerTop).toBeGreaterThanOrEqual(L.objTop + HUD_OBJ_H * L.k);
        // The boss intro card sits under the boss bar, not on it.
        if (boss) expect(L.modsTop).toBeGreaterThan(L.bossTop + HUD_BOSS_H * L.k);
        // And it stays in the top half.
        expect(L.modsTop).toBeLessThan(h / 2);
      }
    }
  });
  it('lays out the same, in proportion, at 1280 × 720, 1600 × 900 and 1920 × 1080', () => {
    const a = hudLayout(1280, 720, true), b = hudLayout(1600, 900, true), c = hudLayout(1920, 1080, true);
    for (const key of ['bossTop', 'objTop', 'modsTop', 'bannerTop'] as const) {
      expect(Math.abs(b[key] / 900 - a[key] / 720)).toBeLessThan(0.004);
      expect(Math.abs(c[key] / 1080 - a[key] / 720)).toBeLessThan(0.004);
    }
  });
});

describe('banner queue', () => {
  const boss: BannerItem = { label: 'THE WARDEN', blurb: 'Keeper', boss: true };
  const mods: BannerItem[] = [{ label: 'PLATED', blurb: '' }, { label: 'OVERCLOCKED', blurb: '' }, { label: 'POWDER KEG', blurb: '' }];

  it('shows one card at a time, in order, each for its hold, then nothing', () => {
    const q = new BannerQueue();
    q.set([boss, ...mods]);
    const seen: string[] = [];
    let last: BannerItem | null = null;
    for (let t = 0; t < 20; t += 0.05) {
      if (q.current !== last) { last = q.current; if (last) seen.push(last.label); }
      q.step(0.05);
    }
    expect(seen).toEqual(['THE WARDEN', 'PLATED', 'OVERCLOCKED', 'POWDER KEG']);
    expect(q.current).toBeNull();
  });
  it('holds the boss intro longest, and shortens the rest when many wait', () => {
    expect(bannerHoldS(boss, 4)).toBeGreaterThan(bannerHoldS(mods[0]!, 1));
    expect(bannerHoldS(mods[0]!, 5)).toBeLessThan(bannerHoldS(mods[0]!, 1));
    expect(bannerHoldS(mods[0]!, 20)).toBeGreaterThanOrEqual(1.1);
  });
  it('a new room replaces what is left; clear empties it; the version moves with what shows', () => {
    const q = new BannerQueue();
    q.set(mods);
    const v = q.version;
    expect(q.current?.label).toBe('PLATED');
    expect(q.waiting).toBe(2);
    q.set([boss]);
    expect(q.current).toBe(boss);
    expect(q.waiting).toBe(0);
    expect(q.version).toBeGreaterThan(v);
    q.clear();
    expect(q.current).toBeNull();
    q.set([]);
    expect(q.current).toBeNull();
  });
  it('keeps the modifiers on a small line, without the boss intro', () => {
    expect(roomModsLine([boss, ...mods])).toBe('PLATED · OVERCLOCKED · POWDER KEG');
    expect(roomModsLine([boss])).toBe('');
  });
});
