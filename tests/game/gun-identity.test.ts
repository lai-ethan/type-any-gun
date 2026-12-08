// The typed thing stays in the gun's shown name all run; the held cards group the gun's own (YOUR ...) first; the
// text box keeps every typed character in view; the boss's touch has a floor ring from the sim's own reach.

import { describe, expect, it } from 'vitest';
import {
  BOX_MAX_LINES, BOX_TYPE, PROMPT_COUNT_FROM, PROMPT_MAX, boxHeight, boxStep, describedWithNoun, gunNoun, promptCounter, shownGunName,
} from '../../src/game/hudmodel';
import { cardGroups, recapOf } from '../../src/game/screenmodel';
import { CONTACT_RING_HOT, CONTACT_RING_NEAR_M, CONTACT_RING_WARN, bossContactReach, contactRingLook } from '../../src/game/render/robots';
import { BOSS_GAP_EXTRA, CONTACT_SLACK, MIN_GAP, PLAYER_RADIUS } from '../../src/sim/enemies';

const g = (name: string, thing?: string, object?: string) => ({ look: { name, ...(object ? { object } : {}) }, projectile: thing ? { thing } : {} });

describe('the typed thing in the gun name', () => {
  it('reads the noun from the start gun: its shot, its object, or its name less its role word', () => {
    expect(gunNoun(g('Fridge Launcher', 'fridge', 'fridge'))).toBe('fridge');
    expect(gunNoun(g('Rubber Chicken', undefined, 'rubber chicken'))).toBe('rubber chicken');
    expect(gunNoun(g('Bowling Ball Launcher'))).toBe('bowling ball');
    expect(gunNoun(g('Pistol'))).toBeUndefined();
    expect(gunNoun(g('Sniper Rifle'))).toBeUndefined();
  });
  it('never drops it after a frame card, and tidies a role word left mid-name', () => {
    expect(shownGunName('Launcher Grenade Launcher', 'fridge')).toBe('Fridge Grenade Launcher');
    expect(shownGunName('Launcher Rocket Launcher', 'spider')).toBe('Spider Rocket Launcher');
    expect(shownGunName('Fridge Launcher Shotgun', 'fridge')).toBe('Fridge Shotgun');
    expect(shownGunName('Fridge Launcher Mortar', 'fridge')).toBe('Fridge Mortar');
    expect(shownGunName('Chicken Grenade Launcher', 'rubber chicken')).toBe('Chicken Grenade Launcher');
    expect(shownGunName('Homing Fridge Launcher', 'fridge')).toBe('Homing Fridge Launcher');
    expect(shownGunName('Bee Launcher', 'bee')).toBe('Bee Launcher');
  });
  it('keeps a grown creature and leaves plain guns and two-word names alone', () => {
    expect(shownGunName('Tarantula Launcher', 'spider', 'tarantula')).toBe('Tarantula Launcher');
    expect(shownGunName('Shotgun', undefined)).toBe('Shotgun');
    expect(shownGunName('Ray Gun', undefined)).toBe('Ray Gun');
    expect(shownGunName('Blaster Rifle', undefined)).toBe('Blaster Rifle');
  });
  it('fixes the fight corner line and leaves a build in progress alone', () => {
    expect(describedWithNoun('Launcher Grenade Launcher · THROWN · EXPLODE', 'fridge')).toBe('Fridge Grenade Launcher · THROWN · EXPLODE');
    expect(describedWithNoun('BUILDING FRIDGE LAUNCHER…', 'fridge')).toBe('BUILDING FRIDGE LAUNCHER…');
    expect(describedWithNoun('Pistol · SINGLE', undefined)).toBe('Pistol · SINGLE');
  });
});

describe('held cards grouped by the gun they belong to', () => {
  const tags: Record<string, string> = { 'FRIDGE FREEZE': 'YOUR FRIDGE', 'COLD SNAP': 'YOUR FRIDGE', HOMING: 'FLIGHT', 'GRENADE LAUNCHER FRAME': 'SHAPE' };
  const tagOf = (t: string) => tags[t];
  it('puts YOUR … cards under their tag first, the rest under CARDS', () => {
    expect(cardGroups(['HOMING', 'FRIDGE FREEZE', 'GRENADE LAUNCHER FRAME', 'COLD SNAP'], tagOf)).toEqual([
      { head: 'YOUR FRIDGE', titles: ['FRIDGE FREEZE', 'COLD SNAP'] },
      { head: 'CARDS', titles: ['HOMING', 'GRENADE LAUNCHER FRAME'] },
    ]);
  });
  it('reads any YOUR tag, not card ids, and lists plainly when none is the gun\'s own', () => {
    expect(cardGroups(['A'], () => 'your spider')[0]!.head).toBe('YOUR SPIDER');
    expect(cardGroups(['HOMING', 'X'], tagOf)).toEqual([{ head: '', titles: ['HOMING', 'X'] }]);
    expect(cardGroups([], tagOf)).toEqual([]);
  });
  it('the end card recap carries the feel line and the groups only when given', () => {
    const s = { prompts: ['fridge', 'HOMING', 'FRIDGE FREEZE'], kills: 3, fightS: 60, score: 10, tier: 0, daily: false } as unknown as Parameters<typeof recapOf>[1];
    const plain = recapOf('Fridge Launcher', s);
    expect(plain.feel).toBeUndefined();
    expect(plain.groups).toBeUndefined();
    const rich = recapOf('Fridge Launcher', s, { feel: 'HEAVY · SLOW', tagOf });
    expect(rich.feel).toBe('HEAVY · SLOW');
    expect(rich.groups?.[0]).toEqual({ head: 'YOUR FRIDGE', titles: ['FRIDGE FREEZE'] });
  });
});

describe('the gun text box shows the whole prompt', () => {
  it('steps the type down as the text grows, then grows the box at the smallest', () => {
    expect(boxStep([1])).toBe(0);
    expect(boxStep([BOX_MAX_LINES])).toBe(0);
    expect(boxStep([BOX_MAX_LINES + 1, BOX_MAX_LINES])).toBe(1);
    expect(boxStep([9, 8, 7, 6])).toBe(BOX_TYPE.length - 1);
    for (let i = 1; i < BOX_TYPE.length; i++) expect(BOX_TYPE[i]!.font).toBeLessThan(BOX_TYPE[i - 1]!.font);
  });
  it('grows past BOX_MAX_LINES when asked, without scrolling', () => {
    const h = boxHeight(7 * 16 + 18, 16, 18, 2, 7);
    expect(h).toEqual({ px: 7 * 16 + 18 + 2, scroll: false });
  });
  it('has a stated limit and counts toward it once the prompt is long', () => {
    expect(PROMPT_MAX).toBe(300);
    expect(promptCounter(10)).toBe('');
    expect(promptCounter(PROMPT_COUNT_FROM)).toBe(`${PROMPT_COUNT_FROM}/300`);
    expect(promptCounter(300)).toBe('300/300');
  });
});

describe('the boss contact ring', () => {
  it('has the sim\'s reach', () => {
    expect(bossContactReach(1.5)).toBeCloseTo(PLAYER_RADIUS + 1.5 + MIN_GAP + BOSS_GAP_EXTRA + CONTACT_SLACK);
  });
  it('hides far away, is faint near, brighter inside and hot as the touch nears', () => {
    const reach = 4;
    expect(contactRingLook(reach + CONTACT_RING_NEAR_M + 1, reach, 0, false, 0).opacity).toBe(0);
    const edge = contactRingLook(reach + 1, reach, 0, false, 0);
    const inside = contactRingLook(reach - 1, reach, 0, false, 0);
    expect(edge.opacity).toBeGreaterThan(0);
    expect(inside.opacity).toBeGreaterThan(edge.opacity);
    expect(inside.color).toBe(CONTACT_RING_WARN);
    const hot = contactRingLook(reach - 1, reach, 0.9, false, 0);
    expect(hot.color).toBe(CONTACT_RING_HOT);
    expect(contactRingLook(reach - 1, reach, 0, true, 0).opacity).toBeLessThan(inside.opacity);
  });
});
