// Test doubles for the run and the range: a HUD that records what it was told, an
// interpreter that names the gun after the prompt, and the real Sim on a layout.

import type { Hud } from '../../src/game/hud';
import { ARENA_BOUNDS, type Layout } from '../../src/game/rooms';
import type { InterpretDeps, InterpretResult } from '../../src/interpret/index';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import type { Run } from '../../src/game/run';
import { openEvent, mapChoices } from '../../src/game/progress/index';

export interface FakeHud extends Hud {
  room: string; lines: string[]; description: string; readNotes: string[]; budget: import('../../src/game/hudmodel').BudgetPanel | null; budgetMode: string; enemies: number | null; banner: string | null; pips: number;
}

export function fakeHud(): FakeHud {
  const h: FakeHud = {
    room: '', lines: [], description: '', readNotes: [], budget: null, budgetMode: '', enemies: null, banner: null, pips: -1,
    asking: false,
    askForGun: async () => null,
    cancelAsk() {},
    setPrompts(lines) { h.lines = [...lines]; },
    setPips(n) { h.pips = n; },
    setRoom(text) { h.room = text; },
    setAmmo() {},
    setDescription(s) { h.description = s; },
    setBudget(p, mode = 'fresh') {
      h.budget = p;
      h.budgetMode = mode;
      // What the panel's sentence says each guessed or read-as word became (the old read notes' job).
      h.readNotes = p ? p.sentence.filter((x) => x.status === 'guess' || (x.status === 'merged' && x.became.startsWith('read as'))).map((x) => `${x.text.toLowerCase()} → ${x.became.replace(/^read as /, '')}`) : [];
    },
    setModelStatus() {},
    setBuffs() {},
    setPaused() {},
    showCard() {},
    hideCard() {},
    setEnemies(n) { h.enemies = n; },
    setBanner(text) { h.banner = text; },
  };
  return h;
}

/** A rule the fake adds for prompts containing "explod", so rule sets can be checked. */
const EXPLODE = { trigger: 'onHit', effect: { kind: 'explode', power: 0.5, radius: 3, durationS: 2, count: 1 }, everyS: 1 } as const;

export interface FakeInterpreter {
  calls: { text: string; previous: string | undefined }[];
  fn(text: string, previous: Recipe | undefined, deps: InterpretDeps): Promise<InterpretResult>;
}

/** Names the gun after the prompt (previous gun's numbers and rules kept), records each call. */
export function fakeInterpreter(): FakeInterpreter {
  const f: FakeInterpreter = {
    calls: [],
    async fn(text, previous) {
      f.calls.push({ text, previous: previous?.look.name });
      const base = previous ?? STARTER;
      const rules = text.includes('explod') ? [...base.rules, EXPLODE] : base.rules;
      const recipe = normalize({ ...base, rules, look: { ...base.look, name: text || base.look.name } });
      return { recipe, via: 'matcher', ms: 0, coverage: 1, modelMs: null, unreadWords: [], readNotes: [] };
    },
  };
  return f;
}

export function makeSim(layout: Layout, seed: number): Sim {
  return new Sim({ seed, bounds: ARENA_BOUNDS, solids: layout.solids });
}

/**
 * Between rooms, takes the first perk offered, leaves any shop, heals at a rest and
 * picks a map node (the first of `prefer` on offer, else the first choice; the boss
 * when it is next) until the run is in a room again.
 */
export async function toNextRoom(run: Run, prefer: readonly string[] = ['fight', 'elite', 'challenge']): Promise<void> {
  for (let i = 0; i < 20 && run.state.phase === 'between'; i++) {
    const p = run.progress;
    switch (p.phase) {
      case 'pick': await run.offersReady(); run.pick(0); break;
      case 'draft': run.pickPerk(p.draft!.offers[0]!); break;
      case 'workshop': run.leaveWorkshop(); break;
      case 'rest': run.rest('heal'); break;
      case 'cache': run.leaveCache(); break;
      case 'event': run.chooseEvent(openEvent(p)!.options.length - 1); break;
      case 'map': {
        if (run.bossNext()) { run.enterBoss(); break; }
        const c = mapChoices(p);
        const pick = prefer.map((t) => c.find((n) => n.type === t)).find((n) => n) ?? c[0]!;
        run.chooseNode(pick.id);
        break;
      }
      default: throw new Error(`unexpected progress phase ${p.phase}`);
    }
  }
}
