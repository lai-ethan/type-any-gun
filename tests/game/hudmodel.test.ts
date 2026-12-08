import { describe, expect, it } from 'vitest';
import {
  hurtTag,
  CROSS_MAX_PX, CROSS_MIN_PX, ENEMY_NAMES, FEED_LIFE_S, FEED_MAX, KillFeed, comboMilestone, coolHeat, crosshairGap, feedText,
  adsZoomStep, buffLine, fireHeat, hurtAngle, killLine, modelStatusLine, reloadProgress, screenPoint, toastFor, viewSpace, zoomedFov, type ScreenPoint,
} from '../../src/game/hudmodel';
import { ENEMY_KINDS } from '../../src/sim/enemies';
import type { Vec3 } from '../../src/sim/types';

const point = (): ScreenPoint => ({ onScreen: false, x: 0, y: 0, angle: 0, dist: 0 });
const EYE: Vec3 = [0, 1.6, 0];

describe('kill feed', () => {
  it('names every kind, marks elites, mini-bosses and the boss', () => {
    for (const k of ENEMY_KINDS) expect(ENEMY_NAMES[k].length).toBeGreaterThan(0);
    expect(killLine('shooter')).toEqual({ text: 'SPOTTER', tone: 'plain' });
    expect(killLine('sniper', 'elite')).toEqual({ text: 'ELITE LONGSHOT', tone: 'elite' });
    expect(killLine('charger', 'miniboss')).toEqual({ text: 'MINIBOSS RAM', tone: 'miniboss' });
    expect(killLine('boss').tone).toBe('boss');
    // Every variant reads differently from the body it borrows.
    expect(killLine('bomber').text).not.toBe(killLine('shooter').text);
    expect(killLine('splitling').text).not.toBe(killLine('swarm').text);
  });

  it('keeps the newest few, newest first, and drops lines as they age', () => {
    const f = new KillFeed();
    for (let i = 0; i < FEED_MAX + 3; i++) { f.push(`K${i}`, 'plain'); f.step(1.1); }
    expect(f.lines.length).toBeLessThanOrEqual(FEED_MAX);
    expect(f.lines[0]!.text).toBe(`K${FEED_MAX + 2}`);
    const v = f.version;
    f.step(FEED_LIFE_S);
    expect(f.lines).toHaveLength(0);
    expect(f.version).toBeGreaterThan(v);
    // Nothing changed: the version stays, so nothing is redrawn.
    const w = f.version;
    f.step(0.1);
    expect(f.version).toBe(w);
  });

  it('stacks a run of the same kill into one line', () => {
    const f = new KillFeed();
    for (let i = 0; i < 4; i++) { f.push('MITE', 'plain'); f.step(0.2); }
    expect(f.lines).toHaveLength(1);
    expect(feedText(f.lines[0]!)).toBe('MITE ×4');
    f.step(1.5);
    f.push('MITE', 'plain');
    expect(f.lines).toHaveLength(2);
  });
});

describe('crosshair', () => {
  it('rests tight, opens with spread, fire, speed and air, within its bounds', () => {
    const rest = crosshairGap(0, 0, 0, false);
    expect(rest).toBe(CROSS_MIN_PX);
    expect(crosshairGap(20, 0, 0, false)).toBeGreaterThan(rest);
    expect(crosshairGap(0, 0.8, 0, false)).toBeGreaterThan(rest);
    expect(crosshairGap(0, 0, 1, false)).toBeGreaterThan(rest);
    expect(crosshairGap(0, 0, 0, true)).toBeGreaterThan(rest);
    expect(crosshairGap(60, 1, 2, true)).toBe(CROSS_MAX_PX);
  });

  it('heats with each shot (more for a hard kicker) and cools back to zero', () => {
    const soft = fireHeat(0, 0.1, 10);
    const hard = fireHeat(0, 1, 1);
    expect(hard).toBeGreaterThan(soft);
    let h = 0;
    for (let i = 0; i < 30; i++) h = fireHeat(h, 1, 1);
    expect(h).toBe(1);
    for (let i = 0; i < 60; i++) h = coolHeat(h, 1 / 60);
    expect(h).toBe(0);
  });
});

describe('screen positions', () => {
  it('puts a point straight ahead at the centre, and right / up where they are', () => {
    const p = point();
    screenPoint(p, EYE, 0, 0, [0, 1.6, -10], 80, 16 / 9);
    expect(p.onScreen).toBe(true);
    expect(p.x).toBeCloseTo(0, 9);
    expect(p.y).toBeCloseTo(0, 9);
    expect(p.dist).toBeCloseTo(10, 9);
    screenPoint(p, EYE, 0, 0, [2, 2.6, -10], 80, 16 / 9);
    expect(p.x).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0);
  });

  it('follows yaw and pitch: turned left, a point ahead-left is centred', () => {
    const v: Vec3 = [0, 0, 0];
    // yaw π/2 faces -x.
    viewSpace(v, EYE, Math.PI / 2, 0, [-5, 1.6, 0]);
    expect(v[0]).toBeCloseTo(0, 9);
    expect(v[2]).toBeCloseTo(5, 9);
    // Pitched up 45°, a point up and ahead is centred.
    viewSpace(v, EYE, 0, Math.PI / 4, [0, 6.6, -5]);
    expect(v[1]).toBeCloseTo(0, 9);
  });

  it('pushes off-screen and behind points to the edge, pointing their way', () => {
    const p = point();
    screenPoint(p, EYE, 0, 0, [30, 1.6, -1], 80, 16 / 9);
    expect(p.onScreen).toBe(false);
    expect(p.x).toBeGreaterThan(0.8);
    expect(Math.abs(p.angle)).toBeLessThan(0.2);
    // Behind and to the left: the arrow sits on the left edge.
    screenPoint(p, EYE, 0, 0, [-10, 1.6, 10], 80, 16 / 9);
    expect(p.onScreen).toBe(false);
    expect(p.x).toBeLessThan(-0.8);
    // Directly behind: it points down.
    screenPoint(p, EYE, 0, 0, [0, 1.6, 10], 80, 16 / 9);
    expect(p.angle).toBeCloseTo(-Math.PI / 2, 9);
    expect(Math.hypot(p.x, p.y)).toBeLessThan(1);
  });

  it('gives hit directions relative to the facing', () => {
    expect(hurtAngle(0, 0, 0, 0, -5)).toBeCloseTo(0, 9); // ahead
    expect(hurtAngle(0, 0, 0, 5, 0)).toBeCloseTo(Math.PI / 2, 9); // right
    expect(Math.abs(hurtAngle(0, 0, 0, 0, 5))).toBeCloseTo(Math.PI, 9); // behind
    expect(hurtAngle(0, 0, Math.PI / 2, -5, 0)).toBeCloseTo(0, 9); // turned left, the hit from the left is ahead
  });
});

describe('combo and toasts', () => {
  it('fires a milestone once, as the count crosses it', () => {
    expect(comboMilestone(4, 5)).toBe(5);
    expect(comboMilestone(5, 6)).toBe(0);
    expect(comboMilestone(9, 11)).toBe(10);
    expect(comboMilestone(0, 1)).toBe(0);
  });

  it('toasts pickups, hazards and boss phases, and stays quiet for the rest', () => {
    expect(toastFor({ t: 'pickup', pos: [0, 0, 0], kind: 'pip' })!.tone).toBe('pip');
    expect(toastFor({ t: 'pickup', pos: [0, 0, 0], kind: 'overcharge' })!.text).toBe('OVERCHARGE');
    expect(toastFor({ t: 'hazard', pos: [0, 0, 0], kind: 'lava' })!.text).toBe('LAVA · MOVE');
    expect(toastFor({ t: 'phase', pos: [0, 0, 0], value: 3 })!.text).toContain('3');
    expect(toastFor({ t: 'blast', pos: [0, 0, 0] })).toBeNull();
    expect(toastFor({ t: 'split', pos: [0, 0, 0] })).toBeNull();
  });

  it('tags each health lost with what took it, in caps ("HIT · LASER")', () => {
    expect(hurtTag('LASER')).toBe('HIT · LASER');
    expect(hurtTag('charger')).toBe('HIT · CHARGER');
    expect(hurtTag(undefined)).toBe('HIT');
  });

  it('reads reload progress', () => {
    expect(reloadProgress(0, 2)).toBe(-1);
    expect(reloadProgress(2, 2)).toBe(0);
    expect(reloadProgress(0.5, 2)).toBeCloseTo(0.75, 9);
  });
});

describe('model status and buff timers', () => {
  it('the model line shows loading only until the first gun is in, then nothing; never stuck', () => {
    expect(modelStatusLine({ kind: 'loading', f: 0.42 }, false)).toBe('MODEL 42%');
    expect(modelStatusLine({ kind: 'loading', f: 0.42 }, true)).toBe('');
    expect(modelStatusLine({ kind: 'ready' }, false)).toBe('MODEL READY');
    expect(modelStatusLine({ kind: 'ready' }, true)).toBe('');
    expect(modelStatusLine({ kind: 'failed' }, false)).toBe('MODEL OFF');
    expect(modelStatusLine({ kind: 'failed' }, true)).toBe('');
  });

  it('the buff row lists what runs, longest first, in whole seconds; empty when nothing runs', () => {
    expect(buffLine([])).toBe('');
    expect(buffLine([{ name: 'speed', s: 3.2 }, { name: 'magnet', s: 12.01 }])).toBe('magnet 13s · speed 4s');
    // A gun's own on-hit boost (3 s, refreshed every hit) is named, not counted down.
    expect(buffLine([{ name: 'damage', s: 2.4 }, { name: 'magnet', s: 9 }])).toBe('magnet 9s · damage up');
    expect(buffLine([{ name: 'infiniteAmmo', s: 0.4 }])).toBe('infinite ammo 1s');
  });
});

describe('aiming down sights', () => {
  it('a scoped gun eases the view to its zoom while ADS is held and back when let go; an unscoped gun never zooms', () => {
    let z = 1;
    for (let i = 0; i < 60; i++) z = adsZoomStep(z, true, 3, 1 / 60);
    expect(z).toBeGreaterThan(2.9);
    expect(z).toBeLessThanOrEqual(3);
    for (let i = 0; i < 60; i++) z = adsZoomStep(z, false, 3, 1 / 60);
    expect(z).toBeLessThan(1.1);
    expect(z).toBeGreaterThanOrEqual(1);
    expect(adsZoomStep(1, true, 1, 1 / 60)).toBe(1);
    expect(adsZoomStep(1, true, undefined, 1 / 60)).toBe(1);
  });

  it('the zoomed field of view divides the view (and its speed kick) by the zoom', () => {
    expect(zoomedFov(80, 0, 1)).toBe(80);
    expect(zoomedFov(80, 10, 2)).toBe(45);
  });
});
