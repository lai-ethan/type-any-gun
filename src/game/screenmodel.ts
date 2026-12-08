// What the between-run and between-room screens show, as plain data (screens.ts
// draws it): the hangar, PICK A CHANGE's tags, the act map, a perk draft, the workshop, the rest, the
// cache, the pause panel's perk line and the run-end sequence. Pure: everything
// comes from the save, the run's progress and the career's report.

import {
  ACT_SPECS, ARENA_MODIFIERS, BIOME_BY_ID, CHALLENGES, CHIPS, EMPTY_DRAFT_SCRAP, NODE_INFO, OBJECTIVES, PERK_BY_ID, START_BONUSES, STEPS_PER_ACT, TIERS, UNLOCK_TRACK,
  bossFor, bossNext, clockText, HEAT_SAY, heatRunLine, cannotBuy, curseLine, restBothPrice, tuneTarget, TUNE_EFFECT_MUL, TUNE_DAMAGE_MUL, waveGroups, rollArenaModifiers, roomSetup, dailyBoard, nextUnlock, nodeRisk, currentPrompt, dailySpec, mapChoices, workshopPrices, nextUnlockOf, priceOf, profileOf, twistsUpTo, validateLoadout,
  type MapNode, type NodeType, type Rarity, type RevealStep, type DailyBoardView, type RunProgress, type RunReport, type RunSummary, type SaveData, type TutorialContext, type WorkshopBuy,
} from './progress/index';

export const ROMAN = ['', 'I', 'II', 'III'] as const;

/**
 * Whether a running fight shows the pause panel: asked for (Esc in a fight, or debug.pause), whether or not the
 * pointer is locked; or, outside debug play, the pointer lock or the window's focus was lost.
 */
export function wantsPause(s: { asked: boolean; debugPlay: boolean; locked: boolean; focused: boolean }): boolean {
  return s.asked || (!s.debugPlay && (!s.locked || !s.focused));
}
export const RARITY_COLOR: Readonly<Record<Rarity, string>> = { common: '#c8d0dc', rare: '#4aa8ff', epic: '#c46aff', legendary: '#ffb02a' };
export const NODE_GLYPH: Readonly<Record<NodeType, string>> = { fight: '⚔', elite: '☠', challenge: '◎', cache: '▣', workshop: '⚙', rest: '✚', event: '❖' };

/** "Act II · step 3" from a depth (act × 10 + step); step 5 is the boss. */
export function depthText(depth: number): string {
  const act = Math.floor(depth / 10);
  const step = depth % 10;
  if (act <= 0) return '—';
  return step >= STEPS_PER_ACT ? `Act ${ROMAN[act] ?? act} · boss` : `Act ${ROMAN[act] ?? act} · room ${step + 1}`;
}

/**
 * Where the run is, for the top of every between-rooms screen: "Act I of 3 · room 2 of 5 · then the boss".
 * The room is the one being played (a shop, a rest) or, on the map, the one about to be picked.
 */
export function whereLine(p: Pick<RunProgress, 'act' | 'phase' | 'node' | 'path'>): string {
  const act = `Act ${ROMAN[p.act] ?? p.act} of 3`;
  if (p.phase === 'boss') return `${act} · boss`;
  // A stop between rooms says what it is; one off the map (the workshop after a boss) is not a room.
  const stop = p.phase === 'workshop' || p.phase === 'rest' || p.phase === 'event' || p.phase === 'cache' ? ` · ${p.phase}` : '';
  if (stop && !p.node) return `${act}${stop}`;
  const step = p.node ? p.node.step : Math.min(STEPS_PER_ACT, p.path.length);
  if (step >= STEPS_PER_ACT) return `${act} · boss next`;
  return `${act} · room ${step + 1} of ${STEPS_PER_ACT}${stop}`;
}

// ------------------------------------------------------------------ the words the game uses

/**
 * The game's words, each said once and the same way everywhere (the pause screen's How to play, the
 * first-time notes on each screen). Health is counted in bars ("3 health"), never in any other unit.
 */
export const HOW_TO_PLAY: readonly { term: string; text: string }[] = [
  { term: 'RUN', text: '3 acts · 5 rooms + a boss each · 0 health ends it' },
  { term: 'GUN', text: 'Type any gun once · one big idea now · the rest LATER' },
  { term: 'PICK', text: 'Pick 1 of 3 changes after each fight' },
  { term: 'PERK', text: 'Bonus for this run · caches, events, the Workshop' },
  { term: 'HEALTH', text: 'Bars bottom left · heal at rests, the Workshop, pickups' },
  { term: 'SCRAP', text: 'Money · earn in fights · spend at the Workshop' },
  { term: 'MAP', text: 'Pick a glowing room' },
  { term: 'UPGRADE ROOM', text: 'Big words fill the gun · a pick never weakens it' },
];

/** The controls, as shown in the first fight and on the pause screen. */
export const CONTROLS: readonly [string, string][] = [
  ['WASD', 'move'], ['Mouse', 'aim'], ['Left click', 'shoot'], ['R', 'reload'], ['Right click', 'zoom'],
  ['Shift', 'dash'], ['Space', 'jump'], ['C', 'crouch'], ['Enter', 'type gun'], ['Esc', 'pause'],
];

/** The first fight's corner strip: what the tutorial line does not already teach. */
export const FIGHT_CONTROLS: readonly [string, string][] = [
  ['Click', 'shoot'], ['R', 'reload'], ['Right click', 'zoom'], ['Shift', 'dash'], ['C', 'crouch'], ['Esc', 'pause'],
];

export type HintKey = 'map' | 'pick' | 'draft' | 'workshop' | 'event' | 'cache' | 'rest' | 'hangar';
/** One line of "what this is", shown the first time each screen appears (dismissible, remembered in the save). */
export const SCREEN_HINTS: Readonly<Record<HintKey, string>> = {
  map: 'Pick the next room · boss after room 5',
  pick: 'TAKE ONE · IT STAYS FOR THE RUN',
  draft: 'Bonus for this run',
  workshop: 'Buy any, or none',
  event: 'Take one, or walk away free',
  cache: 'Free scrap, maybe a perk',
  rest: 'Heal now, or +1 max health',
  hangar: 'Level up to unlock chips',
};
const hintId = (k: HintKey) => `hint:${k}`;

/** The first-time line for screen `k`, or null once it has been seen (save.tutorial holds "hint:k"). */
export function screenHint(save: Pick<SaveData, 'tutorial'>, k: HintKey): string | null {
  return save.tutorial.includes(hintId(k)) ? null : SCREEN_HINTS[k];
}
/** The save's tutorial list with `k`'s hint marked seen (the same list when it already was). */
export function hintSeen(tutorial: readonly string[], k: HintKey): string[] {
  return tutorial.includes(hintId(k)) ? [...tutorial] : [...tutorial, hintId(k)];
}
/** The save's tutorial list with every screen hint (and the controls card) to be shown again. */
export function hintsReset(tutorial: readonly string[]): string[] {
  return tutorial.filter((t) => !t.startsWith('hint:'));
}

/** A first run (no run finished yet): the advanced readouts stay hidden until the basics are met. */
export function firstRun(save: Pick<SaveData, 'stats'>): boolean {
  return save.stats.runs === 0;
}

/** The map's legend: each kind of room in plain words. */
export const MAP_LEGEND: readonly { glyph: string; label: string }[] = [
  { glyph: '⚔', label: 'Fight' }, { glyph: '☠', label: 'Elite · hard fight' }, { glyph: '◎', label: 'Challenge · goal' },
  { glyph: '▣', label: 'Cache · free scrap' }, { glyph: '⚙', label: 'Workshop · shop' }, { glyph: '✚', label: 'Rest · heal' },
  { glyph: '❖', label: 'Event · trade' }, { glyph: '♛', label: 'Boss' },
];

// ------------------------------------------------------------------ map

export interface MapNodeView {
  id: string; step: number; lane: number; type: NodeType; label: string; glyph: string; blurb: string;
  /** done: on the path; choice: pickable now; open: still ahead; closed: no longer reachable this act. */
  state: 'done' | 'choice' | 'open' | 'closed';
  next: string[];
  /** Combat rooms: the modifiers the room will have (the run rolls the same: rooms.ts actModifiers), by name. */
  mods: string[];
  /** What the card's face says at any width: its risk and two or three short numbers (nodeFace). */
  face?: NodeFace;
}

// ------------------------------------------------------------------ map card faces

export type NodeRiskLevel = 'safe' | 'low' | 'med' | 'high';
/** The map card's face: a risk tag and short lines (each at most NODE_FACE_CHARS), so the card never needs its blurb to be read. */
export interface NodeFace { risk: NodeRiskLevel; riskText: string; lines: string[] }
/** The longest face line: a 569 px wide map still fits it on its card at 10 px. */
export const NODE_FACE_CHARS = 11;
/** A room whose threat is under this many times its act's first fight's is low risk; from RISK_HIGH_FROM, high. */
export const RISK_LOW_BELOW = 1.45;
export const RISK_HIGH_FROM = 2;
export const RISK_TEXT: Readonly<Record<NodeRiskLevel, string>> = { safe: 'NO FIGHT', low: 'LOW RISK', med: 'MED RISK', high: 'HIGH RISK' };

/** `s` cut to `max` characters (an ellipsis takes the last), never longer. */
export function fitLine(s: string, max = NODE_FACE_CHARS): string {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length <= max ? t : `${t.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

/**
 * A map card's face from its type, its risk/reward line (`blurb`, nodetext.nodeRisk: the numbers are read from
 * it, so they stay the economy's), how many waves its room sends (`waves`, null when not a fight or unknown: the
 * same count as the fight's WAVE n/N line, a rough sense of how long it lasts) and
 * which way its modifiers lean. Fights: Elite is high risk, a Fight or Challenge medium (low on the act's first
 * step); a modifier that makes it harder raises it one, rooms whose modifiers only help lower it one.
 */
export function nodeFace(type: NodeType, step: number, blurb: string, waves: number | null, leans: readonly ('harder' | 'easier' | 'mixed')[] = [], danger?: number): NodeFace {
  const scrap = /(~?\d+(?:[–-]\d+)?) scrap/.exec(blurb)?.[1];
  const lines: string[] = [];
  let risk: NodeRiskLevel = 'safe';
  if (type === 'fight' || type === 'elite' || type === 'challenge') {
    const order: NodeRiskLevel[] = ['low', 'med', 'high'];
    // Danger (the room's threat over the act's first fight's): what the room really sends, when known.
    let r = type === 'elite' ? 2 : danger !== undefined ? (danger < RISK_LOW_BELOW ? 0 : danger < RISK_HIGH_FROM ? 1 : 2) : step <= 0 ? 0 : 1;
    if (leans.includes('harder')) r++;
    else if (leans.length > 0 && leans.every((l) => l === 'easier')) r--;
    risk = order[Math.max(0, Math.min(2, r))]!;
    if (waves !== null && waves > 0) lines.push(`${waves} wave${waves === 1 ? '' : 's'}`);
    if (type === 'challenge') { if (scrap) lines.push(`+${scrap.replace(/^[+~]/, '')} if won`); }
    else {
      lines.push(/wild/.test(blurb) ? 'wild change' : 'change');
      if (scrap) lines.push(`${scrap} scrap`);
    }
  } else if (type === 'cache') {
    if (scrap) lines.push(`${scrap} scrap`);
    lines.push(/perk/.test(blurb) ? 'maybe perk' : 'free scrap');
  } else if (type === 'rest') {
    const heal = /heal (\d+)/.exec(blurb)?.[1];
    lines.push(heal ? `+${heal} health` : 'heal', 'or +1 max');
  } else if (type === 'workshop') {
    lines.push('shop', 'spend scrap');
  } else {
    lines.push('trade');
  }
  return { risk, riskText: RISK_TEXT[risk], lines: lines.map((l) => fitLine(l)) };
}
export interface MapView {
  act: number; title: string; biome: string; biomeBlurb: string;
  steps: MapNodeView[][];
  boss: { name: string; title: string; next: boolean };
  pips: number; maxPips: number; scrap: number; perks: string;
  /** Where the run is (whereLine). */
  where: string;
  /** The curses on the run, each with its trade and the fights it still lasts (curseLine), or ''. */
  curses: string;
  /** The run's HEAT and exactly what it changes (heatRunLine), or null on HEAT 0. */
  heat: string | null;
  /** A workshop is one of the next rooms: the cheapest useful buy there with the scrap held ("WORKSHOP NEXT · HEAL 40"), else null. */
  shop: string | null;
}

/**
 * The cheapest useful buy at a workshop in act `act` for this run: a heal while hurt, else an EXTRA PICK, a TUNE-UP or a
 * common perk, whichever costs least; with its price.
 */
export function cheapestBuy(p: Pick<RunProgress, 'act' | 'mods' | 'health'>): { label: string; price: number } {
  const pr = workshopPrices(p.act, p.mods.priceMul);
  // A heal first while hurt (the first of equal prices is the one said).
  const opts: { label: string; price: number }[] = [
    ...(p.health.pips < p.health.maxPips ? [{ label: 'HEAL', price: pr.heal }] : []),
    { label: 'TUNE-UP', price: pr.tune }, { label: 'EXTRA PICK', price: pr.change }, { label: 'PERK', price: pr.perk.common },
  ];
  return opts.reduce((a, b) => (b.price < a.price ? b : a));
}

/** The map header's workshop line when a workshop is one of the next rooms ("WORKSHOP NEXT · HEAL 40 SCRAP"), else null. */
export function mapShopLine(p: RunProgress): string | null {
  if (!mapChoices(p).some((n) => n.type === 'workshop')) return null;
  const c = cheapestBuy(p);
  return `WORKSHOP NEXT · ${c.label} ${c.price} SCRAP${p.scrap >= c.price ? '' : ` · ${c.price - p.scrap} SHORT`}`;
}

export function mapView(p: RunProgress): MapView {
  const choices = new Set(mapChoices(p).map((n) => n.id));
  const path = new Set(p.path);
  const last = p.path.at(-1);
  const reach = new Set<string>();
  if (last) {
    // Everything reachable from the last pick (the rest of the act is greyed).
    const stack = [last];
    while (stack.length) {
      const id = stack.pop()!;
      for (const row of p.map.steps) for (const n of row) if (n.id === id) for (const x of n.next) if (!reach.has(x)) { reach.add(x); stack.push(x); }
    }
  }
  const bias = BIOME_BY_ID.get(p.map.biome)?.modifierBias;
  const view = (n: MapNode): MapNodeView => {
    const info = NODE_INFO[n.type];
    // The risk/reward line (nodetext.nodeRisk), with the run's scrap and rest numbers; the old blurb if it cannot be read.
    let blurb: string;
    try { blurb = nodeRisk(n, p.act, p.mods); } catch { blurb = n.type === 'challenge' && n.objective ? OBJECTIVES[n.objective].brief(OBJECTIVES[n.objective].goal(p.act)) : info.blurb; }
    const state = path.has(n.id) ? 'done' : choices.has(n.id) ? 'choice' : !last || reach.has(n.id) ? 'open' : 'closed';
    const combat = n.type === 'fight' || n.type === 'elite' || n.type === 'challenge';
    const rolled = combat ? rollArenaModifiers(p.seed, p.act, n.step, n.lane, false, bias, n.type === 'elite') : [];
    const mods = rolled.map((m) => ARENA_MODIFIERS[m]?.label ?? m);
    // How long the room is, roughly: its waves (the run's own room plan for this node; the fight's WAVE n/N counts the same rows).
    let waves: number | null = null;
    let danger: number | undefined;
    if (combat) {
      try {
        const plan = roomSetup({ ...p, phase: 'room', node: n }).plan;
        waves = waveGroups(plan.rows);
        danger = plan.threat / Math.max(1, ACT_SPECS[p.act].threat0);
      } catch { waves = null; }
    }
    const face = nodeFace(n.type, n.step, blurb, waves, rolled.map((m) => ARENA_MODIFIERS[m]?.leans ?? 'mixed'), danger);
    return { id: n.id, step: n.step, lane: n.lane, type: n.type, label: info.label, glyph: NODE_GLYPH[n.type], blurb, state, next: [...n.next], mods, face };
  };
  const biome = BIOME_BY_ID.get(p.map.biome);
  const b = bossFor(p.act);
  return {
    act: p.act, title: `Act ${ROMAN[p.act]} · ${biome?.name ?? ACT_SPECS[p.act].name}`, biome: biome?.name ?? p.map.biome, biomeBlurb: biome?.blurb ?? '',
    steps: p.map.steps.map((row) => row.map(view)),
    boss: { name: b.name, title: b.title, next: bossNext(p) },
    pips: p.health.pips, maxPips: p.health.maxPips, scrap: p.scrap, perks: perksLine(p.perks), where: whereLine(p), curses: curseLine(p.curses),
    heat: (p.tier ?? 0) > 0 ? heatRunLine(p.tier) : null,
    shop: mapShopLine(p),
  };
}

/** "Quick Feet ×2 · Scavenger" (the pause panel, the map header). */
export function perksLine(perks: Readonly<Record<string, number>>): string {
  return Object.entries(perks).filter(([, n]) => n > 0)
    .map(([id, n]) => `${PERK_BY_ID.get(id)?.name ?? id}${n > 1 ? ` ×${n}` : ''}`).join(' · ');
}

// ------------------------------------------------------------------ draft

export interface PerkCard {
  id: string; name: string; blurb: string; rarity: Rarity; color: string; category: string; defining: boolean;
  /** "2/3" when owned, else ''. */
  stacks: string;
  /** The gun tag a synergy card feeds ("explode"), else ''. */
  feeds: string;
}
export function perkCard(id: string, owned: Readonly<Record<string, number>>): PerkCard {
  const p = PERK_BY_ID.get(id);
  if (!p) return { id, name: id, blurb: '', rarity: 'common', color: RARITY_COLOR.common, category: '', defining: false, stacks: '', feeds: '' };
  const n = owned[id] ?? 0;
  const q = p.requiresGun ?? p.synergies?.[0]?.when;
  const feeds = q ? [...(q.emitter ?? []), ...(q.flight ?? []), ...(q.effect ?? []), ...(q.trigger ?? [])].join(' / ') : '';
  return {
    id, name: p.name, blurb: p.blurb, rarity: p.rarity, color: RARITY_COLOR[p.rarity], category: p.category, defining: !!p.defining,
    stacks: n > 0 ? `${n}/${p.maxStacks}` : '', feeds,
  };
}

/** The small print under a perk card, in plain words: how many you have, and what kind of gun it suits. */
export function perkCardMeta(c: Pick<PerkCard, 'stacks' | 'feeds'>): string {
  const [have, max] = c.stacks.split('/');
  return [
    c.stacks ? `OWNED ${have}/${max}` : '',
    c.feeds ? `FOR ${c.feeds.replace(/ \/ /g, '/').toUpperCase()} GUNS` : '',
  ].filter(Boolean).join(' · ');
}

export interface DraftView {
  header: string; cards: PerkCard[]; rerolls: number; skipScrap: number;
  /** What a perk is, and how it differs from typing a change to the gun (one line). */
  sub: string;
  /** Where the run is (whereLine). */
  where: string;
}
export const DRAFT_SUB = 'Bonus for this run';
export function draftView(p: RunProgress): DraftView | null {
  if (!p.draft) return null;
  // The floor holds for the first offer only (draft.ts), so the header says "one", and only when an offer
  // really is that rare (a locked pool may have none left).
  const rank = { common: 0, rare: 1, epic: 2, legendary: 3 } as const;
  const met = p.draftFloor !== null && p.draft.offers.some((id) => rank[PERK_BY_ID.get(id)?.rarity ?? 'common'] >= rank[p.draftFloor!]);
  const floor = !met ? '' : p.draftFloor === 'rare' ? ' · 1 rare+' : p.draftFloor === 'epic' ? ' · 1 epic+' : p.draftFloor === 'legendary' ? ' · 1 legendary' : '';
  return {
    header: `Pick a perk · run bonus${floor}`, cards: p.draft.offers.map((id) => perkCard(id, p.perks)), rerolls: p.rerolls,
    skipScrap: Math.round(EMPTY_DRAFT_SCRAP / 2), sub: DRAFT_SUB, where: whereLine(p),
  };
}

// ------------------------------------------------------------------ workshop, rest, cache

export interface ShopItem { key: string; buy: WorkshopBuy; label: string; blurb: string; price: number; why: string | null; card?: PerkCard }
export interface WorkshopView {
  scrap: number; items: ShopItem[]; pips: number; maxPips: number;
  /** Leaving with scrap enough for something useful: said once on the way out ("120 SCRAP LEFT · ENTER TO LEAVE"), else null. */
  leaveNote: string | null;
  /** What the Workshop is, how it differs from the perk pick, and where gun changes are typed. */
  sub: string;
  where: string;
}
export const WORKSHOP_SUB = 'Spend scrap';
/** The Workshop's extra pick, said where it is sold. */
export const CHANGE_BLURB = 'PICK 1 OF 3 NOW';
/** What a TUNE-UP does to the gun whose first effect is `effect` ("BURN +30% POWER", or "+15% DAMAGE" with none). */
export function tuneBlurb(effect: string | undefined): string {
  return effect ? `${effect.replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase()} +${Math.round((TUNE_EFFECT_MUL - 1) * 100)}% POWER` : `+${Math.round((TUNE_DAMAGE_MUL - 1) * 100)}% DAMAGE`;
}
export function workshopView(p: RunProgress): WorkshopView | null {
  const w = p.workshop;
  if (!w) return null;
  const item = (key: string, buy: WorkshopBuy, label: string, blurb: string, card?: PerkCard): ShopItem => ({
    key, buy, label, blurb, price: priceOf(w, buy), why: cannotBuy(w, buy, p.scrap, p.health.pips, p.health.maxPips), ...(card ? { card } : {}),
  });
  const perks: ShopItem[] = w.shelf.map((id, i) => {
    const c = perkCard(id, p.perks);
    return item(`perk${i}`, { t: 'perk', id, rarity: c.rarity }, c.name, c.blurb, c);
  });
  const services: ShopItem[] = [
    item('heal', { t: 'heal' }, 'Heal', `+1 HEALTH · ${w.healsLeft} LEFT`),
    item('fullHeal', { t: 'fullHeal' }, 'FULL HEAL', 'BACK TO FULL HEALTH · ONCE'),
    item('maxPip', { t: 'maxPip' }, 'Max health', '+1 MAX HEALTH'),
    item('change', { t: 'change' }, 'EXTRA PICK', CHANGE_BLURB),
    item('rarePick', { t: 'rarePick' }, 'RARE PICK', 'WILD AND FRAME CARDS · ONCE'),
    item('tune', { t: 'tune' }, 'TUNE-UP', tuneBlurb(tuneTarget(p.gun?.effects))),
    item('reroll', { t: 'reroll' }, 'New perks', 'SWAP THE PERKS ON SALE'),
  ];
  // A fixed order for the whole visit: an item bought or out of reach stays in its place as a disabled row, so
  // its key never moves (TUNE-UP is the same key before and after a buy).
  const all = [...perks, ...services];
  // Something useful still affordable (a new shelf is not): the way out says what is left, once.
  const useful = all.some((it) => it.why === null && it.buy.t !== 'reroll');
  return { scrap: p.scrap, items: all, pips: p.health.pips, maxPips: p.health.maxPips, sub: WORKSHOP_SUB, where: whereLine(p), leaveNote: leaveNote(p.scrap, useful) };
}

/** The workshop's way-out note: "120 SCRAP LEFT · ENTER TO LEAVE" while something useful is affordable, else null. */
export function leaveNote(scrap: number, useful: boolean): string | null {
  return useful && scrap > 0 ? `${scrap} SCRAP LEFT · ENTER TO LEAVE` : null;
}

export interface RestView {
  heal: number; pips: number; maxPips: number; scrap: number; where: string;
  /** Why healing is not offered (already full), or null. */
  healWhy: string | null;
  /** The option Enter takes: heal when it helps, else +1 max health. */
  primary: 'heal' | 'fortify';
  /** The paid third choice (heal and +1 max): its price, and why it cannot be bought now (or null). */
  bothPrice: number;
  bothWhy: string | null;
}
export function restView(p: RunProgress): RestView {
  const full = p.health.pips >= p.health.maxPips;
  const bothPrice = restBothPrice(p.act, p.mods.priceMul);
  // The heal says what it will mend (two at most, never more than is missing); at full health it is not offered, and
  // nor is heal-and-max (it would be +1 max for scrap).
  const heal = full ? Math.round(p.mods.restHeal) : Math.min(Math.round(p.mods.restHeal), p.health.maxPips - p.health.pips);
  return {
    heal, pips: p.health.pips, maxPips: p.health.maxPips, scrap: p.scrap, where: whereLine(p),
    healWhy: full ? 'HEALTH FULL' : null, primary: full ? 'fortify' : 'heal',
    bothPrice, bothWhy: full ? 'HEALTH FULL' : bothPrice > p.scrap ? 'Need scrap' : null,
  };
}

export function cacheView(p: RunProgress): { scrap: number; perk: string | null; where: string } | null {
  return p.cache ? { scrap: p.cache.scrap, perk: p.cache.perkFloor, where: whereLine(p) } : null;
}

/**
 * The cache's reveal (screens.ts cache): the crate opens, the scrap counts up to what it held, then the perk
 * inside shows in its rarity's colour, and the button says what comes next: a pick of three perks at that
 * rarity or better (the draft that follows), or back to the map.
 */
export interface CacheReveal {
  scrap: number;
  perk: { rarity: string; label: string; color: string } | null;
  button: string;
  note: string;
}
export function cacheReveal(v: { scrap: number; perk: string | null }): CacheReveal {
  const r = v.perk && v.perk in RARITY_COLOR ? (v.perk as Rarity) : null;
  return {
    scrap: Math.max(0, Math.round(v.scrap)),
    perk: r ? { rarity: r, label: r === 'legendary' ? 'LEGENDARY PERK' : `${r.toUpperCase()}+ PERK`, color: RARITY_COLOR[r] } : null,
    button: r ? 'Pick perk' : 'Map',
    note: r ? `Pick 1 of 3 · ${r === 'legendary' ? 'all legendary' : `${r}+`}` : 'Nothing else',
  };
}

/** The scrap counter `t01` (0-1) of the way through its count-up to `n`: eased out, whole numbers, `n` at the end. */
export function countUp(n: number, t01: number): number {
  const t = Math.max(0, Math.min(1, t01));
  return Math.round(n * (1 - (1 - t) ** 3));
}

// ------------------------------------------------------------------ hangar

/** lockedUntil: the level that unlocks it, 0 for a challenge reward, null when unlocked. */
export interface ChipView { id: string; name: string; blurb: string; cost: number; equipped: boolean; lockedUntil: number | null }
export interface HangarView {
  level: number; into: number; need: number; nextUnlock: string | null;
  chips: ChipView[]; used: number; slots: number; overclock: { available: boolean; on: boolean };
  bonuses: { id: string | null; name: string; blurb: string; on: boolean }[];
  tiers: { level: number; name: string; twist: string; locked: boolean; on: boolean; twists: string[] }[];
  features: { locker: boolean; challenges: boolean; daily: boolean };
  /** A new pilot (level 1, no run finished yet): the Hangar opens as a clean hero screen, the loadout tucked away. */
  newPilot: boolean;
}

/** The level a locked chip unlocks at (UNLOCK_TRACK), or null if never on the track. */
function chipLevel(id: string): number | null {
  for (const [lv, us] of Object.entries(UNLOCK_TRACK)) if (us.some((u) => u.kind === 'chip' && u.id === id)) return Number(lv);
  return null;
}

export function hangarView(save: SaveData): HangarView {
  const pr = profileOf(save);
  const lo = save.loadout;
  const next = nextUnlockOf(pr.level, 'chip') ?? nextUnlockOf(pr.level, 'slot') ?? nextUnlockOf(pr.level, 'feature');
  const canOc = pr.features.has('overclock');
  const check = validateLoadout(lo.chips, pr.chips, pr.slots, canOc && lo.overclock);
  return {
    level: pr.level, into: pr.into, need: pr.need, nextUnlock: next ? `Level ${next.level} · ${next.unlock.label}` : null,
    chips: CHIPS.map((c) => ({
      id: c.id, name: c.name, blurb: c.blurb, cost: c.cost, equipped: lo.chips.includes(c.id), lockedUntil: pr.chips.has(c.id) ? null : chipLevel(c.id) ?? 0,
    })),
    used: check.used, slots: pr.slots, overclock: { available: canOc, on: canOc && lo.overclock },
    bonuses: [
      { id: null, name: 'None', blurb: 'No bonus', on: lo.startBonus === null },
      ...START_BONUSES.filter((b) => pr.startBonuses.has(b.id)).map((b) => ({ id: b.id, name: b.name, blurb: b.blurb, on: lo.startBonus === b.id })),
    ],
    tiers: TIERS.map((t) => ({ level: t.level, name: t.name, twist: t.twist, locked: t.level > pr.maxTier, on: lo.tier === t.level, twists: twistsUpTo(t.level) })),
    // The daily gun is open from the first run: a fresh reason to come back every day.
    features: { locker: pr.features.has('locker'), challenges: pr.features.has('challenges'), daily: true },
    newPilot: pr.level <= 1 && save.stats.runs === 0,
  };
}

export interface ChallengeView { id: string; name: string; desc: string; xp: number; done: boolean; progress: string | null; reward: string | null }
export function challengesView(save: SaveData): ChallengeView[] {
  const done = new Set(save.achievements);
  return CHALLENGES.map((c) => {
    const d = done.has(c.id);
    const hide = c.hidden && !d;
    const pr = c.progress?.(save.stats);
    return {
      id: c.id, name: hide ? '???' : c.name, desc: hide ? 'Hidden' : c.desc, xp: c.xp, done: d,
      progress: pr && !d ? `${Math.min(pr.now, pr.goal)} / ${pr.goal}` : null, reward: c.unlock ? c.unlock.label : null,
    };
  });
}

export function statsLines(save: SaveData): [string, string][] {
  const s = save.stats;
  const m = Math.floor(s.fightS / 60);
  return [
    ['Runs', `${s.runs}`], ['Wins', `${s.wins}`], ['Kills', `${s.kills}`], ['Elites', `${s.elites}`],
    ['Best score', `${s.bestScore}`], ['Best combo', `${s.bestCombo}`], ['Furthest', depthText(s.bestDepth)],
    ['Guns typed', `${s.gunsTyped}`], ['Changes picked', `${s.changesTyped}`], ['Scrap earned', `${s.scrapEarned}`],
    ['Objectives won', `${s.objectivesWon}`], ['Time fighting', `${m} min`],
    // The records board (records.ts): the fastest win and wins per gun family.
    ['Fastest win', save.records?.fastestWinS != null ? clockText(save.records.fastestWinS) : '—'],
    ['Wins by gun', Object.entries(save.records?.winsByFamily ?? {}).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${f} ${n}`).join(' · ') || '—'],
  ];
}

export function dailyView(save: SaveData, date: string): {
  date: string; twist: string; blurb: string; board: { score: number; depth: string; gun: string }[];
  /** The day's gun prompt (everyone plays it), and the day's best so far (null before a run). */
  gun: string; best: number | null;
  /** The ranked board (daily.dailyBoard): today's lines with times, the personal best, yesterday's best, the next target. */
  ranked: DailyBoardView | null;
} {
  const d = dailySpec(date);
  return {
    date, twist: d.twist.name, blurb: d.twist.blurb, gun: d.gun,
    best: (save.daily[date] ?? []).reduce<number | null>((m, e) => (m === null || e.score > m ? e.score : m), null),
    board: (save.daily[date] ?? []).map((e) => ({ score: e.score, depth: depthText(e.depth), gun: e.gun })),
    ranked: (() => { try { return dailyBoard(save.daily, date); } catch { return null; } })(),
  };
}

// ------------------------------------------------------------------ run end

export interface RunEndView {
  title: string; depth: string; score: number; kills: number;
  xp: { lines: { label: string; xp: number }[]; total: number; challengeXp: number };
  level: { before: number; after: number; into: number; need: number };
  levelUps: { level: number; unlocks: string[] }[];
  challenges: { name: string; xp: number; reward: string | null }[];
  newTier: string | null; lockerBest: boolean; dailyRank: string | null;
  /** The gun's record line ("GUN BEST · 12400"), shown apart from the unlocks; null when none. */
  record: string | null;
  /** The XP reveal, line by line (each moves the level bar and names the levels it crossed). */
  reveal: RevealStep[];
  /** "Level 6: Chip slot" after the run, or null at the top. */
  nextUnlock: string | null;
  /** The build recap: the gun's name, the typed words, every pick taken, and one line of numbers. */
  recap?: RunRecap;
  /** The records this run beat ("BEST SCORE · FASTEST WIN"), or none. */
  beat?: string[];
}

/** The end screen's build recap (recapOf). `feel` is how the gun played (feelline.ts); `groups` its cards (cardGroups). */
export interface RunRecap { gun: string; typed: string; picks: string[]; line: string; feel?: string; groups?: { head: string; titles: string[] }[] }

/** What the end card says about the gun beyond its name: how it plays now and the tag each card wore. */
export interface RecapExtras { feel?: string; tagOf?: (title: string) => string | undefined }

export function runEndView(report: RunReport, summary: RunSummary, gun?: string, extras: RecapExtras = {}): RunEndView {
  const pr = profileOf(report.save);
  const tier = report.newTier !== null ? TIERS[report.newTier] : undefined;
  return {
    title: summary.won ? 'Victory' : 'Game over', depth: depthText(summary.actReached * 10 + summary.stepReached), score: summary.score, kills: summary.kills,
    xp: { lines: report.xp.lines, total: report.xp.total, challengeXp: report.challengeXp },
    level: { before: report.levelBefore, after: report.levelAfter, into: pr.into, need: pr.need },
    levelUps: report.levelUps.map((l) => ({ level: l.level, unlocks: l.unlocks.map((u) => u.label) })),
    challenges: report.challenges.map((c) => ({ name: c.name, xp: c.xp, reward: c.unlock?.label ?? null })),
    newTier: tier ? `HEAT ${tier.level} OPEN · ${HEAT_SAY[tier.level] ?? tier.name.toUpperCase()}` : null,
    lockerBest: report.lockerBest,
    dailyRank: report.dailyRank !== null ? `DAILY #${report.dailyRank}` : null,
    // A best of nothing (a run that scored 0) is no record worth a line.
    record: typeof report.record === 'string' && !/·\s*0$/.test(report.record) ? report.record : null,
    reveal: Array.isArray(report.reveal) ? report.reveal : [],
    nextUnlock: (() => { const n = nextUnlock(report.levelAfter); return n ? `Level ${n.level} · ${n.name}` : null; })(),
    ...(gun ? { recap: recapOf(gun, summary, extras) } : {}),
    beat: Array.isArray(report.beat) ? report.beat : [],
  };
}

/**
 * The cards held, grouped for the pause screen and the end card: those of the gun's own (a tag that starts with YOUR,
 * "YOUR FRIDGE") under that tag first, then the rest under CARDS. One group with no head when none is the gun's own.
 * `tagOf` gives the tag a card wore when taken ('' when unknown).
 */
export function cardGroups(titles: readonly string[], tagOf: (title: string) => string | undefined): { head: string; titles: string[] }[] {
  const own = new Map<string, string[]>();
  const rest: string[] = [];
  for (const t of titles) {
    const tag = (tagOf(t) ?? '').trim().toUpperCase();
    if (/^YOUR\b/.test(tag)) own.set(tag, [...(own.get(tag) ?? []), t]);
    else rest.push(t);
  }
  if (own.size === 0) return titles.length ? [{ head: '', titles: [...titles] }] : [];
  const out = [...own].map(([head, ts]) => ({ head, titles: ts }));
  if (rest.length) out.push({ head: 'CARDS', titles: rest });
  return out;
}

/** The end screen's build recap: the gun, its typed words, the picks, kills, time and score (HEAT when above 0). */
export function recapOf(gun: string, s: RunSummary, extras: RecapExtras = {}): RunRecap {
  const [typed = '', ...picks] = s.prompts;
  const heat = s.tier > 0 ? ` · HEAT ${s.tier}` : '';
  const groups = extras.tagOf ? cardGroups(picks, extras.tagOf).map((g) => ({ head: g.head, titles: g.titles.map((p) => p.toUpperCase()) })) : undefined;
  return {
    gun: gun.toUpperCase(), typed: `“${typed}”`, picks: picks.map((p) => p.toUpperCase()),
    ...(extras.feel ? { feel: extras.feel } : {}),
    ...(groups && groups.some((g) => g.head !== '') ? { groups } : {}),
    line: `${s.kills} KILLS · ${clockText(s.fightS)} · ${s.score} PTS${s.scrapScore ? ` (SCRAP +${s.scrapScore})` : ''}${heat}${s.daily ? ' · DAILY' : ''}`,
  };
}

/**
 * The records board in one caps line for the hangar's front (no tab, no key): "RECORDS · BEST 12400 · FASTEST WIN 14:02 ·
 * 3 WINS IN 9 RUNS · LAST WON · BEE SHOTGUN"; null before the first run ends.
 */
export function recordsLine(save: SaveData): string | null {
  const s = save.stats;
  if (s.runs <= 0) return null;
  const fast = save.records?.fastestWinS;
  const last = save.records?.recent?.[0];
  return ['RECORDS', `BEST ${s.bestScore}`, fast != null ? `FASTEST WIN ${clockText(fast)}` : `FURTHEST ${depthText(s.bestDepth).toUpperCase()}`,
    `${s.wins} WIN${s.wins === 1 ? '' : 'S'} IN ${s.runs} RUN${s.runs === 1 ? '' : 'S'}`,
    ...(last ? [`LAST ${last.won ? 'WON' : depthText(last.depth).toUpperCase()} · ${last.gun.toUpperCase()}`] : [])].join(' · ');
}

/** The records board's last runs, one line each: "WON · Bee Shotgun · 12400 · Act III boss · 14:02". */
export function recentLines(save: SaveData): string[] {
  return (save.records?.recent ?? []).map((r) => `${r.won ? 'WON' : depthText(r.depth).toUpperCase()} · ${r.gun} · ${r.score}${r.heat > 0 ? ` · HEAT ${r.heat}` : ''} · ${clockText(r.fightS)}`);
}

// ------------------------------------------------------------------ tutorial

/** The tutorial line for `context`, or null (the save's done steps). */
export function tutorialLine(save: SaveData, context: TutorialContext): string | null {
  return currentPrompt(new Set(save.tutorial), context)?.text ?? null;
}

/** The run-end "Unlocked" box, kept short enough to fit: at most NEWS_LINES lines and NEWS_UNLOCKS chips; `more` counts the rest. */
export const NEWS_LINES = 3;
export const NEWS_UNLOCKS = 6;
export interface RunNews { lines: string[]; unlocks: string[]; more: number }
export function runNews(v: Pick<RunEndView, 'levelUps' | 'challenges' | 'newTier' | 'dailyRank'>): RunNews {
  const lines: string[] = [];
  const ups = v.levelUps;
  if (ups.length === 1) lines.push(`LEVEL ${ups[0]!.level}`);
  else if (ups.length > 1) lines.push(`LEVEL ${ups[0]!.level} → ${ups[ups.length - 1]!.level}`);
  if (v.newTier) lines.push(v.newTier);
  if (v.dailyRank) lines.push(v.dailyRank);
  for (const c of v.challenges) lines.push(`${c.name.toUpperCase()} · +${c.xp} XP`);
  const unlocks = [...ups.flatMap((u) => u.unlocks), ...v.challenges.flatMap((c) => (c.reward ? [c.reward] : []))];
  const more = Math.max(0, lines.length - NEWS_LINES) + Math.max(0, unlocks.length - NEWS_UNLOCKS);
  return { lines: lines.slice(0, NEWS_LINES), unlocks: unlocks.slice(0, NEWS_UNLOCKS), more };
}
