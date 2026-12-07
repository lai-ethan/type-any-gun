import { describe, expect, it } from 'vitest';
import { BAR_SHOW_S, barShows, easeOutBack, windup } from '../../../src/game/render/robots';
import type { EnemyAI, Target } from '../../../src/sim/types';
import { CONTACT_WINDUP_S } from '../../../src/sim/enemies';

function enemy(kind: Target['kind'], ai: Partial<EnemyAI>, variant?: Target['variant']): Target {
  return {
    id: 1, kind, pos: [0, 1, 0], vel: [0, 0, 0], radius: 0.5, hp: 10, maxHp: 10, alive: true, status: {}, facing: [0, 0, 1],
    statusPower: {}, variant,
    ai: { room: 1, fireS: 5, spawnS: 5, strafe: 1, bursts: 0, recoilS: 0, safeX: 0, safeZ: 0, contactS: 0, ...ai },
  };
}

describe('windup', () => {
  it('rises as a shooter nears its shot', () => {
    expect(windup(enemy('shooter', { fireS: 2 }))).toBe(0);
    expect(windup(enemy('shooter', { fireS: 0.4 }))).toBeCloseTo(0.5);
    expect(windup(enemy('shooter', { fireS: 0.01 }))).toBeGreaterThan(0.95);
  });

  it('follows contact wind-up and telling actions', () => {
    expect(windup(enemy('swarm', { contactS: 0.2 }))).toBeCloseTo(0.2 / CONTACT_WINDUP_S.swarm);
    expect(windup(enemy('chaser', { contactS: 0.2 }))).toBeCloseTo(0.2 / CONTACT_WINDUP_S.chaser); // every contact attack winds up (CONTACT_WINDUP_S)
    expect(windup(enemy('shooter', { contactS: 0.4, fireS: 2 }))).toBe(1);
    expect(windup(enemy('chaser', { act: 1, actS: 0 }))).toBe(1);
    expect(windup(enemy('chaser', { act: 1, actS: 0.4 }, 'charger'))).toBeGreaterThan(0.3);
  });

  it('is 0 for dummies', () => {
    expect(windup({ ...enemy('dummy', {}), ai: undefined })).toBe(0);
  });
});

describe('easeOutBack', () => {
  it('starts at 0, ends at 1 and overshoots on the way', () => {
    expect(easeOutBack(0)).toBeCloseTo(0);
    expect(easeOutBack(1)).toBeCloseTo(1);
    let peak = 0;
    for (let u = 0; u <= 1; u += 0.01) peak = Math.max(peak, easeOutBack(u));
    expect(peak).toBeGreaterThan(1.02);
    expect(easeOutBack(2)).toBeCloseTo(1);
  });
});

describe('health bars', () => {
  const t = (hp: number, rank?: Target['rank'], kind: Target['kind'] = 'chaser') => ({ kind, hp, maxHp: 10, rank });
  it('a hurt enemy shows its bar for a few seconds after a hit, then it goes', () => {
    expect(barShows(t(10), 0)).toBe(false);
    expect(barShows(t(6), 0.5)).toBe(true);
    expect(barShows(t(6), BAR_SHOW_S + 0.1)).toBe(false);
    expect(BAR_SHOW_S).toBeGreaterThanOrEqual(2);
  });
  it('elites and mini-bosses always show theirs; the boss has its own bar at the top', () => {
    expect(barShows(t(10, 'elite'), 99)).toBe(true);
    expect(barShows(t(10, 'miniboss'), 99)).toBe(true);
    expect(barShows(t(5, undefined, 'boss'), 0)).toBe(false);
    expect(barShows(t(0, 'elite'), 0)).toBe(false);
  });
});
