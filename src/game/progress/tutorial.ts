// Onboarding as progression: the first run teaches one thing at a time through
// short contextual prompts. A step shows only when every earlier step is done
// AND its context is current (no "pick a perk" prompt during a fight). A step
// is done when its event happens, even out of order (a player who changes
// their gun before being told to has learned it). Done steps live in the save.
//
// Pure.

export type TutorialStep = 'move' | 'typeGun' | 'clear' | 'change' | 'perk' | 'map' | 'workshop' | 'hangar';

/**
 * What the game is showing (the integration passes the current one). 'intro': the first run's opening
 * seconds in room 1 before the gun box opens (the integration holds the box until the player has moved
 * a few metres or 6 s pass).
 */
export type TutorialContext = 'intro' | 'fighting' | 'typingGun' | 'typingChange' | 'draft' | 'map' | 'workshop' | 'hangar' | 'other';

/** What the player did (the integration reports these). */
export type TutorialEvent = 'moved' | 'gunBuilt' | 'roomCleared' | 'changeTyped' | 'perkTaken' | 'nodeChosen' | 'workshopUsed' | 'chipEquipped';

export interface TutorialSpec {
  step: TutorialStep;
  /** Shown while the context matches. Keep it under ~60 characters. */
  text: string;
  context: TutorialContext;
  doneOn: TutorialEvent;
  /** Optional steps never block later ones (the first-run six are required). */
  optional?: boolean;
}

/** The order is the lesson plan. */
export const TUTORIAL: readonly TutorialSpec[] = [
  { step: 'move', text: 'WASD MOVE · MOUSE AIM · SPACE JUMP', context: 'intro', doneOn: 'moved' },
  { step: 'typeGun', text: 'TYPE ANY GUN · ENTER', context: 'typingGun', doneOn: 'gunBuilt' },
  { step: 'clear', text: 'CLEAR THE ROOM', context: 'fighting', doneOn: 'roomCleared' },
  { step: 'change', text: 'TYPE A CHANGE · EMPTY KEEPS GUN', context: 'typingChange', doneOn: 'changeTyped' },
  { step: 'perk', text: 'PICK A PERK · LASTS THIS RUN', context: 'draft', doneOn: 'perkTaken' },
  { step: 'map', text: 'PICK A GLOWING ROOM', context: 'map', doneOn: 'nodeChosen' },
  { step: 'workshop', text: 'SPEND SCRAP', context: 'workshop', doneOn: 'workshopUsed', optional: true },
  { step: 'hangar', text: 'EQUIP A CHIP', context: 'hangar', doneOn: 'chipEquipped', optional: true },
];

/** The prompt to show now, or null. */
export function currentPrompt(done: ReadonlySet<string>, context: TutorialContext): TutorialSpec | null {
  for (const s of TUTORIAL) {
    if (done.has(s.step)) continue;
    if (s.context === context) return s;
    if (!s.optional) return null; // an earlier required step is still owed
  }
  return null;
}

/** The done set after `event` (a new set; unchanged when nothing new). */
export function completeTutorial(done: ReadonlySet<string>, event: TutorialEvent): Set<string> {
  const out = new Set(done);
  for (const s of TUTORIAL) if (s.doneOn === event) out.add(s.step);
  return out;
}

/** True once every required step is done (the first run's teaching is over). */
export function tutorialFinished(done: ReadonlySet<string>): boolean {
  return TUTORIAL.every((s) => s.optional || done.has(s.step));
}
