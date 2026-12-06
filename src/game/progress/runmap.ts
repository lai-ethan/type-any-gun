// The act map: five steps of 2–3 nodes each, then the boss. The player picks
// one node per step, moving only along edges. Seeded and deterministic.
//
// Guarantees (validateActMap checks them; generateActMap retries until they hold):
// - every step has 2 or 3 nodes; every node has an edge in and (but the last
//   step) an edge out; every last-step node leads to the boss;
// - from EVERY first-step node, at least one Rest and at least one Workshop are
//   reachable (no early choice locks the player out of healing or shopping);
// - no edge joins two Elites within the first three steps (steps 0–2);
// - step 0 is never an Elite, and in act 1 it is always a Fight (the tutorial
//   teaches on a plain fight);
// - Challenge nodes only use objective kinds the player has unlocked.
//
// Pure: the rng is injected.

import { STEPS_PER_ACT, biomesFor, type ActNumber, type Biome } from './acts';
import { BASE_OBJECTIVES, type ObjectiveKind } from './objectives';
import { hashSeed, intIn, makeRng, pickWeighted, shuffled, type Rng } from './rng';

export type NodeType = 'fight' | 'elite' | 'cache' | 'workshop' | 'rest' | 'challenge';
export const NODE_TYPES: readonly NodeType[] = ['fight', 'elite', 'cache', 'workshop', 'rest', 'challenge'];

/** Map labels and one-line explanations (the map screen's legend). */
export const NODE_INFO: Readonly<Record<NodeType, { label: string; blurb: string }>> = {
  fight: { label: 'Fight', blurb: 'A room of enemies. Perk draft after.' },
  elite: { label: 'Elite', blurb: 'Harder room with a mini-boss. Better draft and more scrap.' },
  cache: { label: 'Cache', blurb: 'Free scrap, sometimes a perk. No fight.' },
  workshop: { label: 'Workshop', blurb: 'Spend scrap: heal, reroll, buy a perk or an extra gun change.' },
  rest: { label: 'Rest', blurb: 'Heal 2 pips, or +1 max pip.' },
  challenge: { label: 'Challenge', blurb: 'A room with an objective. Complete it for a bonus.' },
};

/**
 * Node type weights per step (0–4). Intent: open on fights, put shops and rests
 * mid-act, lean elite and challenge late so the boss approach is a choice
 * between risk (reward) and recovery.
 */
export const STEP_WEIGHTS: readonly Readonly<Record<NodeType, number>>[] = [
  { fight: 60, elite: 0, cache: 10, workshop: 5, rest: 0, challenge: 25 },
  { fight: 40, elite: 15, cache: 10, workshop: 15, rest: 5, challenge: 15 },
  { fight: 30, elite: 18, cache: 8, workshop: 18, rest: 14, challenge: 12 },
  { fight: 30, elite: 20, cache: 6, workshop: 14, rest: 16, challenge: 14 },
  { fight: 25, elite: 20, cache: 5, workshop: 15, rest: 25, challenge: 10 },
];

export interface MapNode {
  id: string;
  step: number;
  /** Position in its step, 0 = left. */
  lane: number;
  type: NodeType;
  /** Ids of nodes in the next step it leads to (empty on the last step: it leads to the boss). */
  next: string[];
  /** rooms.ts layout name for combat nodes. */
  layout: string;
  /** Challenge nodes: the objective. */
  objective?: ObjectiveKind;
  /** Seed for this node's room (composeRoom, cache roll, workshop stock). */
  seed: number;
}

export interface ActMap {
  act: ActNumber;
  seed: number;
  biome: string;
  /** steps[i] = the nodes of step i, left to right. */
  steps: MapNode[][];
  /** Attempts it took to satisfy every guarantee (1 normally). */
  attempts: number;
}

export interface MapOptions {
  /** Unlocked biome ids (acts.biomesFor). */
  biomes?: ReadonlySet<string>;
  /** Objective kinds available to Challenge nodes (default the base four). */
  objectives?: readonly ObjectiveKind[];
}

/** Gives up retrying after this many attempts and uses the fallback (never seen over 500 seeds × 3 acts). */
export const MAX_ATTEMPTS = 200;

const isCombat = (t: NodeType) => t === 'fight' || t === 'elite' || t === 'challenge';

function buildEdges(rng: Rng, steps: MapNode[][]): void {
  for (let s = 0; s < steps.length - 1; s++) {
    const a = steps[s]!;
    const b = steps[s + 1]!;
    // Each node links to the node(s) at its relative position; then every node in b gets an incoming edge.
    for (const n of a) {
      const pos = a.length === 1 ? 0.5 : n.lane / (a.length - 1);
      const centre = Math.round(pos * (b.length - 1));
      n.next = [b[centre]!.id];
      if (rng.next() < 0.55) {
        const side = centre + (rng.next() < 0.5 ? -1 : 1);
        const other = b[Math.max(0, Math.min(b.length - 1, side))]!;
        if (!n.next.includes(other.id)) n.next.push(other.id);
      }
    }
    for (const m of b) {
      if (a.some((n) => n.next.includes(m.id))) continue;
      // Nearest node in a by relative position.
      const pos = b.length === 1 ? 0.5 : m.lane / (b.length - 1);
      const near = a[Math.round(pos * (a.length - 1))]!;
      near.next.push(m.id);
    }
    for (const n of a) n.next.sort((x, y) => steps[s + 1]!.findIndex((q) => q.id === x) - steps[s + 1]!.findIndex((q) => q.id === y));
  }
}

/** Ids reachable from `start` (itself included). */
export function reachableFrom(map: ActMap, startId: string): Set<string> {
  const byId = new Map(map.steps.flat().map((n) => [n.id, n]));
  const seen = new Set<string>([startId]);
  const stack = [startId];
  while (stack.length) {
    const n = byId.get(stack.pop()!)!;
    for (const id of n.next) if (!seen.has(id)) { seen.add(id); stack.push(id); }
  }
  return seen;
}

/** Every broken guarantee, as text (empty when the map is valid). */
export function validateActMap(map: ActMap, opts: MapOptions = {}): string[] {
  const errs: string[] = [];
  const allowed = new Set(opts.objectives ?? BASE_OBJECTIVES);
  const byId = new Map(map.steps.flat().map((n) => [n.id, n]));
  if (map.steps.length !== STEPS_PER_ACT) errs.push(`has ${map.steps.length} steps`);
  map.steps.forEach((step, s) => {
    if (step.length < 2 || step.length > 3) errs.push(`step ${s} has ${step.length} nodes`);
    for (const n of step) {
      if (s < map.steps.length - 1 && n.next.length === 0) errs.push(`${n.id} leads nowhere`);
      if (s === map.steps.length - 1 && n.next.length !== 0) errs.push(`${n.id} on the last step has edges`);
      for (const id of n.next) if (byId.get(id)?.step !== s + 1) errs.push(`${n.id} → ${id} skips a step`);
      if (s > 0 && !map.steps[s - 1]!.some((p) => p.next.includes(n.id))) errs.push(`${n.id} has no way in`);
      if (n.type === 'challenge' && (!n.objective || !allowed.has(n.objective))) errs.push(`${n.id} has objective ${n.objective}`);
      if (s <= 1 && n.type === 'elite') {
        for (const id of n.next) if (byId.get(id)?.type === 'elite' && s + 1 <= 2) errs.push(`elites in a row: ${n.id} → ${id}`);
      }
    }
  });
  const first = map.steps[0] ?? [];
  for (const n of first) {
    if (n.type === 'elite') errs.push(`${n.id}: elite on step 0`);
    if (map.act === 1 && n.type !== 'fight') errs.push(`${n.id}: act 1 opens with ${n.type}`);
    const r = reachableFrom(map, n.id);
    const types = new Set([...r].map((id) => byId.get(id)!.type));
    if (!types.has('rest')) errs.push(`no Rest reachable from ${n.id}`);
    if (!types.has('workshop')) errs.push(`no Workshop reachable from ${n.id}`);
  }
  return errs;
}

function attempt(rng: Rng, act: ActNumber, biome: Biome, seed: number, objectives: readonly ObjectiveKind[]): ActMap {
  const steps: MapNode[][] = [];
  for (let s = 0; s < STEPS_PER_ACT; s++) {
    const count = intIn(rng, 2, 3);
    const row: MapNode[] = [];
    for (let lane = 0; lane < count; lane++) {
      const weights = { ...STEP_WEIGHTS[s]! };
      if (s === 0 && act === 1) for (const t of Object.keys(weights) as NodeType[]) if (t !== 'fight') weights[t] = 0;
      const type = pickWeighted(rng, Object.keys(weights) as NodeType[], (t) => weights[t])!;
      const nodeSeed = hashSeed(seed, act, s, lane);
      const node: MapNode = {
        id: `a${act}s${s}n${lane}`, step: s, lane, type, next: [], seed: nodeSeed,
        layout: biome.layouts[Math.floor(rng.next() * biome.layouts.length)]!,
      };
      if (type === 'challenge') node.objective = objectives[Math.floor(rng.next() * objectives.length)];
      row.push(node);
    }
    // Two of the same non-combat type side by side is a wasted choice: make the second a fight.
    for (let i = 1; i < row.length; i++) {
      const n = row[i]!;
      if (!isCombat(n.type) && row.slice(0, i).some((m) => m.type === n.type)) { n.type = 'fight'; delete n.objective; }
    }
    steps.push(row);
  }
  buildEdges(rng, steps);
  return { act, seed, biome: biome.id, steps, attempts: 1 };
}

/**
 * A deterministic repair for the reachability guarantee: for each first-step
 * node missing a Rest (or Workshop), turn the latest reachable plain Fight on
 * steps 2–4 into one. Cheap and keeps most of the roll.
 */
function repair(map: ActMap): void {
  const byId = new Map(map.steps.flat().map((n) => [n.id, n]));
  for (const need of ['rest', 'workshop'] as const) {
    for (const start of map.steps[0]!) {
      const r = [...reachableFrom(map, start.id)].map((id) => byId.get(id)!);
      if (r.some((n) => n.type === need)) continue;
      const cand = r.filter((n) => n.step >= 2 && n.type === 'fight').sort((a, b) => b.step - a.step || a.lane - b.lane)[0];
      if (cand) { cand.type = need; delete cand.objective; }
    }
  }
}

/** The map of act `act` for a run seed. Same inputs, same map. */
export function generateActMap(runSeed: number, act: ActNumber, opts: MapOptions = {}): ActMap {
  const objectives = opts.objectives && opts.objectives.length > 0 ? opts.objectives : BASE_OBJECTIVES;
  const rng = makeRng(hashSeed(runSeed, 'map', act));
  const biomes = biomesFor(act, opts.biomes);
  const biome = biomes[Math.floor(rng.next() * biomes.length)]!;
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    const map = attempt(rng, act, biome, runSeed, objectives);
    map.attempts = i;
    if (validateActMap(map, { objectives }).length === 0) return map;
    repair(map);
    if (validateActMap(map, { objectives }).length === 0) return map;
  }
  return fallbackMap(runSeed, act, biome);
}

/** A fixed valid shape (3-2-3-2-3 lattice) with shuffled non-critical types, used only if every attempt failed. */
function fallbackMap(seed: number, act: ActNumber, biome: Biome): ActMap {
  const rng = makeRng(hashSeed(seed, 'fallback', act));
  const counts = [3, 2, 3, 2, 3];
  const types: NodeType[][] = [
    ['fight', 'fight', 'fight'], ['workshop', 'fight'], shuffled(rng, ['elite', 'fight', 'cache']), ['rest', 'fight'], shuffled(rng, ['fight', 'rest', 'workshop']),
  ];
  const steps: MapNode[][] = counts.map((c, s) => Array.from({ length: c }, (_, lane) => ({
    id: `a${act}s${s}n${lane}`, step: s, lane, type: types[s]![lane]!, next: [], seed: hashSeed(seed, act, s, lane),
    layout: biome.layouts[(s + lane) % biome.layouts.length]!,
  })));
  // Fully connect neighbouring steps: every path reaches everything.
  for (let s = 0; s < steps.length - 1; s++) for (const n of steps[s]!) n.next = steps[s + 1]!.map((m) => m.id);
  return { act, seed, biome: biome.id, steps, attempts: MAX_ATTEMPTS + 1 };
}

/** The node with `id`, or undefined. */
export function nodeById(map: ActMap, id: string): MapNode | undefined {
  return map.steps.flat().find((n) => n.id === id);
}

/** The nodes the player may pick next, given the nodes chosen so far this act (in order). */
export function choicesAfter(map: ActMap, path: readonly string[]): MapNode[] {
  if (path.length === 0) return [...map.steps[0]!];
  if (path.length >= map.steps.length) return [];
  const last = nodeById(map, path[path.length - 1]!);
  if (!last) return [];
  return map.steps[path.length]!.filter((n) => last.next.includes(n.id));
}

/** True when `path` is a legal walk from step 0 (a prefix or the whole act). */
export function isValidPath(map: ActMap, path: readonly string[]): boolean {
  if (path.length > map.steps.length) return false;
  for (let i = 0; i < path.length; i++) {
    if (!choicesAfter(map, path.slice(0, i)).some((n) => n.id === path[i])) return false;
  }
  return true;
}
