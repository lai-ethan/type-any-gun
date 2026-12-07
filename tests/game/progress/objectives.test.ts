import { describe, expect, it } from 'vitest';
import {
  BASE_OBJECTIVES, OBJECTIVES, UNLOCKABLE_OBJECTIVES, endsRoomOnWin, objectiveLine, startObjective, stepAll, stepObjective, type ObjectiveEvent,
} from '../../../src/game/progress/objectives';

const tick = (dt: number, n = 1): ObjectiveEvent[] => Array.from({ length: n }, () => ({ t: 'time', dt }));

describe('objectives', () => {
  it('every kind is specified, with goals that grow (or shrink, for timers) by act', () => {
    for (const k of [...BASE_OBJECTIVES, ...UNLOCKABLE_OBJECTIVES]) {
      const s = OBJECTIVES[k];
      expect(s.kind).toBe(k);
      for (const a of [1, 2, 3]) expect(s.goal(a)).toBeGreaterThan(0);
      expect(s.brief(s.goal(1)).length).toBeGreaterThan(5);
    }
    expect(OBJECTIVES.survive.goal(3)).toBeGreaterThan(OBJECTIVES.survive.goal(1));
    expect(OBJECTIVES.carrier.goal(3)).toBeLessThan(OBJECTIVES.carrier.goal(1));
  });

  it('survive: won when the timer runs out; ends the room; hits do not matter', () => {
    let s = startObjective('survive', 1);
    s = stepAll(s, [...tick(1, OBJECTIVES.survive.goal(1) - 1), { t: 'hurt' }]);
    expect(s.status).toBe('active');
    expect(objectiveLine(s)).toBe('SURVIVE · 1 S LEFT');
    s = stepObjective(s, { t: 'time', dt: 1 });
    expect(s.status).toBe('won');
    expect(endsRoomOnWin(s)).toBe(true);
  });

  it('endless rooms end when everything sent is dead: survive is won, a pad not held is lost (the bonus, not the run)', () => {
    expect(stepAll(startObjective('survive', 2), [...tick(1, 10), { t: 'clear' }]).status).toBe('won');
    const pad = stepAll(startObjective('holdPad', 2), [{ t: 'pad', on: true }, ...tick(1, 5), { t: 'clear' }]);
    expect(pad.status).toBe('failed');
    expect(endsRoomOnWin(pad)).toBe(false);
  });

  it('map cards and banners say the goal in caps: STAND ON THE PAD · 15 S, SURVIVE · 25 S, TAKE NO HITS FOR BONUS', () => {
    expect(OBJECTIVES.holdPad.brief(OBJECTIVES.holdPad.goal(1))).toBe('STAND ON THE PAD · 15 S');
    expect(OBJECTIVES.survive.brief(OBJECTIVES.survive.goal(1))).toBe('SURVIVE · 25 S');
    expect(OBJECTIVES.noHit.brief(1)).toBe('TAKE NO HITS FOR BONUS');
    for (const k of [...BASE_OBJECTIVES, ...UNLOCKABLE_OBJECTIVES]) for (const a of [1, 2, 3]) {
      const b = OBJECTIVES[k].brief(OBJECTIVES[k].goal(a));
      expect(b, k).toBe(b.toUpperCase());
    }
    // A later act's clock is a little longer, never a whole minute.
    expect(OBJECTIVES.survive.goal(3)).toBeLessThanOrEqual(35);
    expect(OBJECTIVES.holdPad.goal(3)).toBeLessThanOrEqual(20);
  });

  it('noHit: fails on the first hurt, wins on clear', () => {
    expect(stepAll(startObjective('noHit', 2), [...tick(5, 3), { t: 'clear' }]).status).toBe('won');
    const f = stepAll(startObjective('noHit', 2), [{ t: 'hurt' }, { t: 'clear' }]);
    expect(f.status).toBe('failed');
    expect(endsRoomOnWin(f)).toBe(false);
  });

  it('carrier: kill wins; escape or timeout fails; other kills do nothing', () => {
    expect(stepAll(startObjective('carrier', 1), [{ t: 'kill' }, ...tick(1, 5), { t: 'kill', carrier: true }]).status).toBe('won');
    expect(stepAll(startObjective('carrier', 1), [{ t: 'carrierEscaped' }]).status).toBe('failed');
    expect(stepAll(startObjective('carrier', 1), tick(1, 28)).status).toBe('failed');
  });

  it('holdPad: fills on the pad, drains at half speed off it, never below zero', () => {
    let s = startObjective('holdPad', 1); // 20 s
    s = stepAll(s, [{ t: 'pad', on: true }, ...tick(1, 10), { t: 'pad', on: false }, ...tick(1, 4)]);
    expect(s.progress).toBeCloseTo(8, 10);
    s = stepAll(s, tick(1, 30));
    expect(s.progress).toBe(0);
    expect(s.status).toBe('active');
    s = stepAll(s, [{ t: 'pad', on: true }, ...tick(0.5, 40)]);
    expect(s.status).toBe('won');
  });

  it('headhunter and combo: reach the goal before the clear', () => {
    const goal = OBJECTIVES.headhunter.goal(1);
    const kills: ObjectiveEvent[] = Array.from({ length: goal }, () => ({ t: 'kill', headshot: true }));
    expect(stepAll(startObjective('headhunter', 1), kills).status).toBe('won');
    expect(stepAll(startObjective('headhunter', 1), [...kills.slice(1), { t: 'kill' }, { t: 'clear' }]).status).toBe('failed');
    expect(stepAll(startObjective('combo', 1), [{ t: 'combo', n: 14 }, { t: 'combo', n: 3 }, { t: 'clear' }]).status).toBe('failed');
    expect(stepAll(startObjective('combo', 1), [{ t: 'combo', n: 15 }]).status).toBe('won');
  });

  it('speedrun: clear inside the time wins; running over fails at once', () => {
    expect(stepAll(startObjective('speedrun', 1), [...tick(1, 50), { t: 'clear' }]).status).toBe('won');
    expect(stepAll(startObjective('speedrun', 1), tick(1, 56)).status).toBe('failed');
  });

  it('won and failed are final; bad dt is ignored; the input state is not changed', () => {
    const s0 = startObjective('noHit', 1);
    const f = stepObjective(s0, { t: 'hurt' });
    expect(stepObjective(f, { t: 'clear' }).status).toBe('failed');
    expect(s0.status).toBe('active');
    expect(stepObjective(startObjective('survive', 1), { t: 'time', dt: NaN }).elapsedS).toBe(0);
    expect(stepObjective(startObjective('survive', 1), { t: 'time', dt: -5 }).elapsedS).toBe(0);
  });

  it('the HUD line says the result', () => {
    expect(objectiveLine(stepObjective(startObjective('noHit', 1), { t: 'hurt' }))).toBe('HIT TAKEN · NO BONUS');
    expect(objectiveLine(stepObjective(startObjective('carrier', 1), { t: 'carrierEscaped' }))).toBe('CARRIER ESCAPED · NO BONUS');
    expect(OBJECTIVES.carrier.brief(25)).toBe('KILL THE CARRIER · 25 S');
    expect(objectiveLine(stepAll(startObjective('combo', 1), [{ t: 'combo', n: 99 }]))).toBe('CHAIN DONE');
  });

  it('the win line names the reward when it is known', () => {
    const won = stepAll(startObjective('combo', 1), [{ t: 'combo', n: 99 }]);
    expect(objectiveLine(won, 24)).toBe('CHAIN DONE · +24 SCRAP');
    expect(objectiveLine(stepObjective(startObjective('noHit', 1), { t: 'hurt' }), 24)).toBe('HIT TAKEN · NO BONUS');
  });
});
