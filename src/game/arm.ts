import { budgetForRoom } from '../balance/budget';
import { calibrate } from '../balance/range';
import type { Recipe } from '../recipe/schema';

/** The range has no rooms of its own; it prices guns as room 1 does. */
export const RANGE_ROOM = 1;

/** Fits a recipe to a power budget (calibrate() from balance/range, or a test's stand-in). */
export type Calibrator = (r: Recipe, budget: number) => Recipe;

/**
 * What a typed gun or typed change becomes before it is equipped, in the run and the
 * range alike: calibrated on the range against the room's budget, so its dps lands near
 * the room's target and its description says what it paid. The starting gun is equipped
 * as it is. `calibrator` defaults to calibrate(); tests pass a recording one.
 */
export function arm(r: Recipe, room: number = RANGE_ROOM, calibrator: Calibrator = calibrate): Recipe {
  return calibrator(r, budgetForRoom(room));
}

/** The progression's arm: a recipe fitted to an explicit power budget (roomSetup's budget, act × step × budgetMul). */
export function armFor(r: Recipe, budget: number, calibrator: Calibrator = calibrate): Recipe {
  return calibrator(r, budget);
}
