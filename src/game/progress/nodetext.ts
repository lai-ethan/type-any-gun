// One line of risk and reward per map node, for the map buttons ("Elite:
// tougher fight with a mini-boss · rare+ perk + ~22 scrap"). The numbers come
// from the economy, so a retune keeps the text honest.
//
// Pure.

import type { ActNumber } from './acts';
import { CLEAN_SCRAP, CLEAR_SCRAP, INCOME_PER_ACT, KILL_SCRAP, RANK_SCRAP, objectiveScrap } from './economy';
import type { ModNumbers } from './mods';
import { OBJECTIVES } from './objectives';
import type { MapNode, NodeType } from './runmap';

type Mods = Pick<ModNumbers, 'scrapMul' | 'restHeal'>;
const NEUTRAL: Mods = { scrapMul: 1, restHeal: 2 };

const income = (act: ActNumber) => 1 + INCOME_PER_ACT * (act - 1);
const round = (x: number) => Math.max(0, Math.round(x));

/** Scrap a clean clear of a combat node pays (the mini-boss's kill counted for an Elite). */
function clearPay(type: 'fight' | 'elite' | 'challenge', act: ActNumber, scrapMul: number): number {
  const kill = type === 'elite' ? (KILL_SCRAP.charger ?? 1) + RANK_SCRAP.miniboss : 0;
  return round(((CLEAR_SCRAP[type] + CLEAN_SCRAP) * income(act) + kill) * scrapMul);
}

/** The map button's risk/reward line for `node` in `act` (scrap with the run's scrapMul, rests with its restHeal). */
export function nodeRisk(node: Pick<MapNode, 'type' | 'objective'>, act: ActNumber, mods: Mods = NEUTRAL): string {
  const t: NodeType = node.type;
  switch (t) {
    case 'fight': return `Fight: a room of enemies · a perk + ~${clearPay('fight', act, mods.scrapMul)} scrap`;
    case 'elite': return `Elite: a harder fight with a mini-boss · a rare-or-better perk + ~${clearPay('elite', act, mods.scrapMul)} scrap`;
    case 'challenge': {
      const o = node.objective ? OBJECTIVES[node.objective] : null;
      const what = o ? o.brief(o.goal(act)) : 'an objective';
      return `Challenge: ${what} · +${objectiveScrap(act, mods.scrapMul)} scrap if done`;
    }
    case 'cache': return `Cache: no fight · ${round(30 * income(act) * mods.scrapMul)}–${round(45 * income(act) * mods.scrapMul)} scrap, maybe a perk`;
    case 'workshop': return 'Workshop: no fight · a shop: spend scrap on health, perks or an extra gun change';
    case 'rest': return `Rest: no fight · heal ${Math.round(mods.restHeal)} health or +1 max health`;
    case 'event': return 'Event: no fight · a stranger’s offer: trade health, scrap or a curse for a prize';
  }
}
