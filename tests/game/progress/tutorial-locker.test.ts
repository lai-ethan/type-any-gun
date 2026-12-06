import { describe, expect, it } from 'vitest';
import { TUTORIAL, completeTutorial, currentPrompt, tutorialFinished, type TutorialEvent } from '../../../src/game/progress/tutorial';
import { LOCKER_SIZE, MAX_PINNED, gunKey, recordGun, setPinned, type GunResult, type LockerEntry } from '../../../src/game/progress/locker';

describe('tutorial', () => {
  it('teaches in the planned order', () => {
    expect(TUTORIAL.filter((s) => !s.optional).map((s) => s.step)).toEqual(['move', 'typeGun', 'clear', 'change', 'perk', 'map']);
    for (const s of TUTORIAL) expect(s.text.length).toBeLessThanOrEqual(60);
  });

  it('shows one prompt at a time, only in its context, only after earlier steps', () => {
    let done = new Set<string>();
    expect(currentPrompt(done, 'intro')!.step).toBe('move');
    expect(currentPrompt(done, 'typingGun')).toBeNull();
    expect(currentPrompt(done, 'draft')).toBeNull();
    const flow: [TutorialEvent, Parameters<typeof currentPrompt>[1], string | null][] = [
      ['moved', 'typingGun', 'typeGun'], ['gunBuilt', 'fighting', 'clear'], ['roomCleared', 'typingChange', 'change'],
      ['changeTyped', 'draft', 'perk'], ['perkTaken', 'map', 'map'], ['nodeChosen', 'map', null],
    ];
    for (const [ev, ctx, want] of flow) {
      done = completeTutorial(done, ev);
      expect(currentPrompt(done, ctx)?.step ?? null, ev).toBe(want);
    }
    expect(tutorialFinished(done)).toBe(true);
    // Optional steps still show in their own context later.
    expect(currentPrompt(done, 'workshop')!.step).toBe('workshop');
  });

  it('out-of-order actions count; finishing is not required for optional steps', () => {
    const done = completeTutorial(new Set(['move', 'typeGun', 'clear']), 'perkTaken');
    expect(done.has('perk')).toBe(true);
    expect(currentPrompt(done, 'typingChange')!.step).toBe('change');
    expect(currentPrompt(done, 'draft')).toBeNull();
    expect(tutorialFinished(done)).toBe(false);
  });
});

const G = (prompts: string[], score: number, runNumber: number, over: Partial<GunResult> = {}): GunResult => ({
  name: prompts[0]!, prompts, description: '', score, depth: 12, won: false, runNumber, ...over,
});

describe('gun locker', () => {
  it('keys guns by their normalised prompt chain', () => {
    expect(gunKey(['  Laser   that SPLITS ', '', 'faster'])).toBe('laser that splits | faster');
    expect(gunKey(['', ' '])).toBe('');
  });

  it('updates a card\'s best, counts runs and wins', () => {
    let { locker } = recordGun([], G(['laser'], 100, 1));
    let r = recordGun(locker, G(['Laser'], 50, 2, { won: true, depth: 35 }));
    locker = r.locker;
    expect(r.isNewBest).toBe(false);
    expect(locker).toHaveLength(1);
    expect(locker[0]).toMatchObject({ bestScore: 100, bestDepth: 35, runs: 2, wins: 1, lastRun: 2 });
    r = recordGun(locker, G(['laser'], 900, 3));
    expect(r.isNewBest).toBe(true);
    expect(recordGun(locker, G([' '], 1, 4)).locker).toEqual(locker);
  });

  it('keeps the best LOCKER_SIZE plus pinned cards', () => {
    let locker: LockerEntry[] = [];
    for (let i = 0; i < 40; i++) locker = recordGun(locker, G([`gun ${i}`], i, i)).locker;
    expect(locker.length).toBe(LOCKER_SIZE);
    expect(locker.some((e) => e.key === 'gun 0')).toBe(false);
    locker = setPinned(locker, 'gun 20', true);
    for (let i = 40; i < 80; i++) locker = recordGun(locker, G([`gun ${i}`], i, i)).locker;
    expect(locker.some((e) => e.key === 'gun 20' && e.pinned)).toBe(true);
    for (let i = 0; i < 20; i++) locker = setPinned(locker, locker[i]!.key, true);
    expect(locker.filter((e) => e.pinned).length).toBe(MAX_PINNED);
  });
});
