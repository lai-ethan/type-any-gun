// The act map: five steps of 2–3 nodes each, then the boss. The player picks
// one node per step, moving only along edges. Seeded and deterministic.
//
// Guarantees (validateActMap checks them; generateActMap retries until they hold):
// - every step has 2 or 3 nodes; every node has an edge in and (but the last
//   step) at least TWO edges out, so every non-boss step is a real choice;
//   every last-step node leads to the boss;
// - variety: no step is all one node type (but act 1's step 0, the tutorial
//   fight the run picks for the player), and no node's options are all one type;
// - from EVERY first-step node, at least one Rest and at least one Workshop are
//   reachable (no early choice locks the player out of healing or shopping);
// - no edge joins two Elites within the first three steps (steps 0–2);
// - step 0 is never an Elite, and in act 1 it is always a Fight (the tutorial
//   teaches on a plain fight); act 1's first CALM_STEPS steps hold no Elite or
//   Challenge (a new player learns on plain fights first);
// - Challenge nodes only use objective kinds the player has unlocked;
// - every walk through the act meets at least MIN_PATH_FIGHTS combat rooms (a hurt player could once walk
//   act III through caches and workshops straight to its boss, as if the act were skipped).
//
// Pure: the rng is injected.

import { STEPS_PER_ACT, biomesFor, type ActNumber, type Biome } from './acts';
import { BASE_OBJECTIVES, type ObjectiveKind } from './objectives';
import { hashSeed, intIn, makeRng, pickWeighted, shuffled, type Rng } from './rng';

export type NodeType = 'fight' | 'elite' | 'cache' | 'workshop' | 'rest' | 'challenge' | 'event';
export const NODE_TYPES: readonly NodeType[] = ['fight', 'elite', 'cache', 'workshop', 'rest', 'challenge', 'event'];

/** Map labels and one-line explanations (the map screen's legend). */
export const NODE_INFO: Readonly<Record<NodeType, { label: string; blurb: string }>> = {
  fight: { label: 'Fight', blurb: 'A room of enemies. Pick a change after.' },
  elite: { label: 'Elite', blurb: 'A harder room with a mini-boss. A wild change and more scrap.' },
  cache: { label: 'Cache', blurb: 'Free scrap, sometimes a perk. No fight.' },
  workshop: { label: 'Workshop', blurb: 'A shop: spend scrap on health, perks or an extra pick.' },
  rest: { label: 'Rest', blurb: 'Heal 2 health, or +1 max health.' },
  challenge: { label: 'Challenge', blurb: 'A room with an objective. Complete it for a bonus.' },
  event: { label: 'Event', blurb: 'A stranger with an offer: trade health, scrap or a curse for a prize, or walk away.' },
};

/**
 * Node type weights per step (0–4). Intent: open on fights, put shops and rests
 * mid-act, lean elite and challenge late so the boss approach is a choice
 * between risk (reward) and recovery.
 */
export const STEP_WEIGHTS: readonly Readonly<Record<NodeType, number>>[] = [
  { fight: 60, elite: 0, cache: 10, workshop: 5, rest: 0, challenge: 25, event: 0 },
  { fight: 40, elite: 15, cache: 8, workshop: 15, rest: 5, challenge: 15, event: 10 },
  { fight: 30, elite: 18, cache: 6, workshop: 18, rest: 14, challenge: 12, event: 10 },
  { fight: 30, elite: 20, cache: 5, workshop: 14, rest: 16, challenge: 14, event: 10 },
  { fight: 25, elite: 20, cache: 5, workshop: 15, rest: 25, challenge: 10, event: 6 },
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

/** Act 1's first this-many steps (rooms 1–3) never hold an Elite or a Challenge. */
export const CALM_STEPS = 3;
const calm = (act: ActNumber, s: number) => act === 1 && s < CALM_STEPS;

const isCombat = (t: NodeType) => t === 'fight' || t === 'elite' || t === 'challenge';

/** Every walk through an act (step 0 to the boss) meets at least this many combat rooms. */
export const MIN_PATH_FIGHTS = 2;

/**
 * The fewest combat rooms any walk through the act meets, and one such walk (node ids, step 0 first).
 */
export function fewestFights(map: ActMap): { fights: number; path: string[] } {
  // best[id]: the fewest combat rooms from this node to the boss (itself included), and the walk.
  const best = new Map<string, { n: number; path: string[] }>();
  for (let s = map.steps.length - 1; s >= 0; s--) {
    for (const node of map.steps[s]!) {
      const own = isCombat(node.type) ? 1 : 0;
      let tail: { n: number; path: string[] } = { n: 0, path: [] };
      if (node.next.length > 0) {
        tail = { n: Infinity, path: [] };
        for (const id of node.next) { const b = best.get(id); if (b && b.n < tail.n) tail = b; }
        if (!Number.isFinite(tail.n)) tail = { n: 0, path: [] };
      }
      best.set(node.id, { n: own + tail.n, path: [node.id, ...tail.path] });
    }
  }
  let out = { fights: Infinity, path: [] as string[] };
  for (const n of map.steps[0] ?? []) { const b = best.get(n.id)!; if (b.n < out.fights) out = { fights: b.n, path: b.path }; }
  return Number.isFinite(out.fights) ? out : { fights: 0, path: [] };
}

function buildEdges(rng: Rng, steps: MapNode[][]): void {
  for (let s = 0; s < steps.length - 1; s++) {
    const a = steps[s]!;
    const b = steps[s + 1]!;
    // Each node links to the node at its relative position and to a neighbour of it (every
    // step has at least two nodes, so every node has at least two ways on).
    for (const n of a) {
      const pos = a.length === 1 ? 0.5 : n.lane / (a.length - 1);
      const centre = Math.round(pos * (b.length - 1));
      n.next = [b[centre]!.id];
      const sides = [centre - 1, centre + 1].filter((i) => i >= 0 && i < b.length);
      const side = sides.length === 1 ? sides[0]! : sides[rng.next() < 0.5 ? 0 : 1]!;
      n.next.push(b[side]!.id);
      // A middle node of three sometimes reaches all three.
      if (sides.length === 2 && rng.next() < 0.3) n.next.push(b[sides.find((i) => i !== side)!]!.id);
    }
    for (const m of b) {
      if (a.some((n) => n.next.includes(m.id))) continue;
      // Nearest node in a by relative position.
      const pos = b.length === 1 ? 0.5 : m.lane / (b.length - 1);
      const near = a[Math.round(pos * (a.length - 1))]!;
      near.next.push(m.id);
    }
    // Options of one kind only are no choice: add the nearest node of another kind.
    for (const n of a) {
      const kinds = new Set(n.next.map((id) => b.find((q) => q.id === id)!.type));
      if (kinds.size > 1) continue;
      const other = b.filter((q) => !kinds.has(q.type)).sort((x, y) => Math.abs(x.lane - n.lane) - Math.abs(y.lane - n.lane))[0];
      if (other) n.next.push(other.id);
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
    if (!(map.act === 1 && s === 0) && new Set(step.map((n) => n.type)).size < 2) errs.push(`step ${s} is all ${step[0]?.type}`);
    for (const n of step) {
      if (s < map.steps.length - 1 && n.next.length === 0) errs.push(`${n.id} leads nowhere`);
      if (s < map.steps.length - 1 && n.next.length === 1) errs.push(`${n.id} offers one way on`);
      if (s < map.steps.length - 1 && map.steps[s + 1]!.some((q) => q.type !== byId.get(n.next[0]!)?.type)
        && new Set(n.next.map((id) => byId.get(id)?.type)).size === 1) errs.push(`${n.id} offers one kind of node`);
      if (s === map.steps.length - 1 && n.next.length !== 0) errs.push(`${n.id} on the last step has edges`);
      for (const id of n.next) if (byId.get(id)?.step !== s + 1) errs.push(`${n.id} → ${id} skips a step`);
      if (s > 0 && !map.steps[s - 1]!.some((p) => p.next.includes(n.id))) errs.push(`${n.id} has no way in`);
      if (n.type === 'challenge' && (!n.objective || !allowed.has(n.objective))) errs.push(`${n.id} has objective ${n.objective}`);
      if (calm(map.act, s) && (n.type === 'elite' || n.type === 'challenge')) errs.push(`${n.id}: ${n.type} in act 1's first ${CALM_STEPS} steps`);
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
  const few = fewestFights(map);
  if (map.steps.length > 0 && few.fights < MIN_PATH_FIGHTS) errs.push(`a walk meets ${few.fights} fights: ${few.path.join(' → ')}`);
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
      if (calm(act, s)) { weights.elite = 0; weights.challenge = 0; }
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
    // A step of one type is no choice (but act 1's opening fight): the last node becomes another type.
    if (!(s === 0 && act === 1) && row.every((n) => n.type === row[0]!.type)) {
      const last = row[row.length - 1]!;
      const weights = { ...STEP_WEIGHTS[s]! };
      weights[last.type] = 0;
      if (calm(act, s)) { weights.elite = 0; weights.challenge = 0; }
      for (const t of Object.keys(weights) as NodeType[]) if (!isCombat(t) && row.some((m) => m.type === t)) weights[t] = 0;
      last.type = pickWeighted(rng, Object.keys(weights) as NodeType[], (t) => weights[t]) ?? 'fight';
      delete last.objective;
      if (last.type === 'challenge') last.objective = objectives[Math.floor(rng.next() * objectives.length)];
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
  // A walk with too few fights: its first event, then cache, becomes a fight (rests and workshops stay).
  for (let k = 0; k < 4; k++) {
    const few = fewestFights(map);
    if (few.fights >= MIN_PATH_FIGHTS) break;
    const nodes = few.path.map((id) => byId.get(id)!);
    const n = nodes.find((x) => x.type === 'event') ?? nodes.find((x) => x.type === 'cache');
    if (!n) break;
    n.type = 'fight';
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
    // Step 3 is all combat, so with step 0 (or step 1) every walk meets MIN_PATH_FIGHTS fights.
    act === 1 ? ['fight', 'fight', 'fight'] : ['fight', 'cache', 'fight'], ['workshop', 'fight'], shuffled(rng, [act === 1 ? 'rest' : 'elite', 'fight', 'cache']), ['elite', 'fight'], shuffled(rng, ['fight', 'rest', 'workshop']),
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
