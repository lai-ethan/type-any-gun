import { budgetForRoom } from '../balance/budget';
import { calibrate } from '../balance/range';
import type { Recipe } from '../recipe/schema';

/** The range has no rooms of its own; it prices guns as room 1 does. */
export const RANGE_ROOM = 1;

/**
 * What a typed gun or typed change becomes before it is equipped: calibrated on the range
 * against the room's budget, so its dps lands near the room's target and its description
 * says what it paid. The starting gun is equipped as it is.
 */
export function arm(r: Recipe, room: number = RANGE_ROOM): Recipe {
  return calibrate(r, budgetForRoom(room));
}
