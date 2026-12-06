import { describe, expect, it } from 'vitest';
import { CHANGE_ROWS_MAX, changeRow, changeRows, lostFlights, payLine, roomLeft, statName } from '../../src/game/gundiff';
import { statDiff } from '../../src/balance/ledger';
import { STARTER, normalize } from '../../src/recipe/schema';

describe('the change diff rows', () => {
  it('names stats in the HUD words, effects split from camel case', () => {
    expect(statName('rate')).toBe('FIRE RATE');
    expect(statName('mag')).toBe('AMMO');
    expect(statName('slowEnemies')).toBe('SLOW ENEMIES');
  });

  it('says a stat as before → after, a thing gained with +, a thing lost with −', () => {
    expect(changeRow({ label: 'damage', from: '12', to: '15', better: true })).toBe('DAMAGE 12 → 15');
    expect(changeRow({ label: 'rate', from: '4/s', to: '3/s', better: false })).toBe('FIRE RATE 4/s → 3/s');
    expect(changeRow({ label: 'burn', from: '—', to: 'new', better: true })).toBe('+ BURN');
    expect(changeRow({ label: 'bouncing', from: 'had', to: 'gone', better: false })).toBe('− BOUNCE');
  });

  it('puts the biggest changes first and keeps at most five rows', () => {
    const rows = changeRows([
      { label: 'reload', from: '1.2s', to: '1.1s', better: true },
      { label: 'damage', from: '10', to: '20', better: true },
      { label: 'burn', from: '—', to: 'new', better: true },
      { label: 'rate', from: '4/s', to: '3/s', better: false },
      { label: 'mag', from: '12', to: '13', better: true },
      { label: 'range', from: '40m', to: '41m', better: true },
    ]);
    expect(rows).toHaveLength(CHANGE_ROWS_MAX);
    expect(rows.map((r) => r.text).slice(0, 3)).toEqual(['+ BURN', 'DAMAGE 10 → 20', 'FIRE RATE 4/s → 3/s']);
    expect(rows[2]!.better).toBe(false);
  });

  it('reads real guns: a bigger magazine and a lost bounce', () => {
    const a = normalize({ ...STARTER, projectile: { ...STARTER.projectile, flight: ['bouncing'] } });
    const b = normalize({ ...STARTER, emitter: { ...STARTER.emitter, magazine: 24 } });
    const rows = changeRows([...statDiff(a, b), ...lostFlights(a, b)]).map((r) => r.text);
    expect(rows).toContain(`AMMO ${a.emitter.magazine} → 24`);
    expect(rows).toContain('− BOUNCE');
  });

  it('says what paid for a change in stats, never budget points', () => {
    const line = payLine([{ label: 'damage', from: '18', to: '12', better: false }, { label: 'homing', from: '—', to: 'new', better: true }]);
    expect(line).toBe('DAMAGE 18 → 12 FOR HOMING');
    expect(payLine([{ label: 'damage', from: '1', to: '2', better: true }])).toBe('');
  });

  it('room left is a word from the base gun share', () => {
    expect(roomLeft([{ cost: 100, base: true }])).toBe('LOTS');
    expect(roomLeft([{ cost: 40, base: true }, { cost: 60 }])).toBe('SOME');
    expect(roomLeft([{ cost: 15, base: true }, { cost: 85 }])).toBe('LOW');
  });
});
