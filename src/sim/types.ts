// Shared simulation types. Units: metres and seconds; y is up, the floor is y = 0.

import type { EffectKind, Recipe } from '../recipe/schema';

export type Vec3 = [number, number, number];
export interface AABB { min: Vec3; max: Vec3 }

export interface Target {
  id: number; kind: 'dummy' | 'chaser' | 'shooter' | 'shield' | 'swarm' | 'boss'; pos: Vec3; vel: Vec3;
  radius: number; hp: number; maxHp: number; alive: boolean; status: Record<string, number>; facing: Vec3;
}

export interface Shot {
  id: number; pos: Vec3; vel: Vec3; radius: number; age: number; damage: number; depth: number;
  recipe: Recipe; bounces: number; hitIds: number[]; hostile: boolean;
}

export interface PlayerState { pos: Vec3; vel: Vec3; aim: Vec3; pips: number; airborne: boolean; shieldS: number; invulnS: number }

export interface FireInput { held: boolean; pressed: boolean; reload: boolean }

export type SimEvent =
  | { t: 'fire'; kick: number } | { t: 'spawn'; shot: number } | { t: 'hit'; target: number; pos: Vec3; damage: number }
  | { t: 'kill'; target: number; pos: Vec3 } | { t: 'bounce'; pos: Vec3 } | { t: 'expire'; pos: Vec3 }
  | { t: 'effect'; kind: EffectKind; pos: Vec3; radius: number } | { t: 'reload'; s: number } | { t: 'empty' }
  | { t: 'playerHurt'; pips: number } | { t: 'playerMove'; pos: Vec3; vel: Vec3 } | { t: 'cull'; count: number };

/** What a contact or flight handler decides for a shot. */
export type ShotFate = 'keep' | 'remove';

/**
 * Where and why a rule trigger fired; passed to `Sim.onTrigger` (Task 8 hook).
 * `depth` is the nesting depth of the recipe whose rules are dispatched (1 = the gun).
 */
export interface TriggerCtx { pos: Vec3; dir: Vec3; target?: Target; shot?: Shot; depth: number }
