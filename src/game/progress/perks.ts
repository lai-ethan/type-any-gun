// Perks: run bonuses bought at a workshop, found in caches and events, given by a start bonus, or granted by a
// PICK A CHANGE card (game/picks.ts; there is no free perk draft after a room any more). Every
// perk is data: a ModDelta, optional hooks (an action on a named event) and
// optional synergies (a delta while the typed gun has a tag). Rarity sets the
// draft weight; `pool` says which unlock makes it draftable; `requires` gates it
// on other perks or on the gun; `maxStacks` caps duplicates.
//
// Design intent:
// - common: small, always useful, stackable (the "+7%" layer).
// - rare: a new behaviour or a bigger number, usually 1–2 stacks.
// - epic: changes how a room is played (a hook loop, an extra option).
// - legendary: build-defining; one per run is the norm (pity guarantees one
//   epic-or-better every few drafts, legendaries stay rare).
// Synergy perks speak to what the player TYPED (burn, freeze, thrown, homing …):
// they are only offered when the gun has the tag, and they keep working only
// while it does, so a later change is a real decision.
//
// Pure data.

import type { GunQuery, Hook, ModDelta, Synergy } from './mods';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';
export const RARITIES: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary'];
export type PerkCategory = 'movement' | 'survival' | 'handling' | 'economy' | 'synergy';
/** Perk pools: base is always draftable; the others open on the unlock track (xp.ts). */
/** 'card': only a PICK A CHANGE card grants it (game/picks.ts); never on a shelf or in a draft. */
export type PerkPool = 'base' | 'kinetic' | 'arsenal' | 'salvage' | 'card';

export interface Perk {
  id: string;
  name: string;
  /** One line for the draft card. */
  blurb: string;
  rarity: Rarity;
  category: PerkCategory;
  pool: PerkPool;
  maxStacks: number;
  mods: ModDelta;
  hooks?: Hook[];
  synergies?: Synergy[];
  /** Offered only if the run owns ANY of these perks. */
  requiresPerk?: string[];
  /** Offered only if the gun in hand matches. */
  requiresGun?: GunQuery;
  /** Never offered while the run owns any of these. */
  excludes?: string[];
  /** Earliest act it may be drafted in (1–3). */
  minAct?: number;
  /** Build-defining: the draft card gets the gold frame. */
  defining?: boolean;
  /** Relative weight inside its rarity (default 1). */
  weight?: number;
}

const P = (p: Perk): Perk => p;

export const PERKS: readonly Perk[] = [
  // ---------------------------------------------------------------- movement
  P({ id: 'spring-soles', name: 'Spring Soles', blurb: '+8% JUMP', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 2,
    mods: { jumpMul: 1.08 } }),
  P({ id: 'tailwind', name: 'Tailwind', blurb: '+6% SPEED', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 3,
    mods: { speedMul: 1.06 } }),
  P({ id: 'quickstep', name: 'Quickstep', blurb: 'DASH RECHARGE 15% FASTER', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 2,
    mods: { dashCooldownMul: 0.85 } }),
  P({ id: 'second-charge', name: 'Second Charge', blurb: '+1 DASH CHARGE', rarity: 'rare', category: 'movement', pool: 'base', maxStacks: 1,
    mods: { dashCharges: 1 } }),
  P({ id: 'ghost-step', name: 'Ghost Step', blurb: 'DASH SAFE TIME +60%', rarity: 'rare', category: 'movement', pool: 'base', maxStacks: 1,
    mods: { dashGraceMul: 1.6 } }),
  P({ id: 'updraft', name: 'Updraft', blurb: '+1 AIR JUMP', rarity: 'rare', category: 'movement', pool: 'kinetic', maxStacks: 1,
    mods: { airJumps: 1 } }),
  P({ id: 'slipstream', name: 'Slipstream', blurb: 'KILL · 35% DASH REFILL', rarity: 'epic', category: 'movement', pool: 'kinetic', maxStacks: 1,
    mods: {}, hooks: [{ on: 'kill', do: 'dashRefill', amount: 1, chance: 0.35, cooldownS: 1 }] }),
  P({ id: 'momentum-engine', name: 'Momentum Engine', blurb: 'SLIDE · +30% DAMAGE 2.5S · +10% SPEED', rarity: 'legendary', category: 'movement', pool: 'kinetic',
    maxStacks: 1, defining: true, minAct: 2,
    mods: { speedMul: 1.1 }, hooks: [{ on: 'slide', do: 'damageBuff', amount: 0.3, durationS: 2.5, cooldownS: 0.5 }] }),

  // ---------------------------------------------------------------- survival
  P({ id: 'spare-plating', name: 'Spare Plating', blurb: '+1 MAX HEALTH', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { maxPips: 1 } }),
  P({ id: 'patch-kit', name: 'Patch Kit', blurb: 'ROOM CLEAR · HEAL +1/6 MORE', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { healOnClear: 1 / 6 } }),
  P({ id: 'field-medic', name: 'Field Medic', blurb: 'REST · +1 HEALTH', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 1,
    mods: { restHeal: 1 } }),
  P({ id: 'bulwark', name: 'Bulwark', blurb: '+1 SHIELD AT ROOM START', rarity: 'rare', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { startShield: 1 } }),
  P({ id: 'scrap-leech', name: 'Scrap Leech', blurb: 'ELITE KILL · 25% +1 HEALTH · 1/ROOM', rarity: 'rare', category: 'survival', pool: 'base',
    maxStacks: 1, mods: {}, hooks: [{ on: 'eliteKill', do: 'heal', amount: 1, chance: 0.25, perRoom: 1 }] }),
  P({ id: 'last-stand', name: 'Last Stand', blurb: 'AT 1 HEALTH · 2S SAFE + SLOW TIME · 1/ROOM', rarity: 'rare',
    category: 'survival', pool: 'base', maxStacks: 1, mods: {},
    hooks: [{ on: 'lowHealth', do: 'invuln', amount: 2, perRoom: 1 }, { on: 'lowHealth', do: 'slowTime', amount: 0.5, durationS: 1.5, perRoom: 1 }] }),
  P({ id: 'reactive-plate', name: 'Reactive Plate', blurb: 'WHEN HIT · 60 DAMAGE BLAST 6M', rarity: 'epic', category: 'survival', pool: 'base', maxStacks: 1,
    mods: {}, hooks: [{ on: 'hurt', do: 'blast', amount: 60, radius: 6 }, { on: 'hurt', do: 'invuln', amount: 0.5 }] }),
  P({ id: 'second-ignition', name: 'Second Ignition', blurb: 'REVIVE AT 2 HEALTH · 1/RUN', rarity: 'legendary', category: 'survival', pool: 'salvage',
    maxStacks: 1, defining: true, mods: {}, hooks: [{ on: 'lethal', do: 'revive', amount: 2, perRun: 1 }] }),

  // ---------------------------------------------------------------- gun handling
  P({ id: 'quick-hands', name: 'Quick Hands', blurb: 'RELOAD 15% FASTER', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { reloadSpeedMul: 1.15 } }),
  P({ id: 'deep-magazine', name: 'Deep Magazine', blurb: '+20% AMMO', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { magazineMul: 1.2 } }),
  P({ id: 'hair-trigger', name: 'Hair Trigger', blurb: '+7% FIRE RATE', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { fireRateMul: 1.07 } }),
  P({ id: 'steady-grip', name: 'Steady Grip', blurb: '−15% SPREAD', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 2,
    mods: { spreadMul: 0.85 } }),
  P({ id: 'weak-spot-optics', name: 'Weak-Spot Optics', blurb: '+20% WEAK-POINT DAMAGE', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 2,
    mods: { critMul: 1.2 } }),
  P({ id: 'overbuilt', name: 'Overbuilt', blurb: '+8% ALL GUN STATS', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { budgetMul: 1.08 } }),
  P({ id: 'fresh-mag', name: 'Fresh Mag', blurb: 'RELOAD · +20% DAMAGE 2S', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 1,
    mods: {}, hooks: [{ on: 'reload', do: 'damageBuff', amount: 0.2, durationS: 2 }] }),
  P({ id: 'executioner', name: 'Executioner', blurb: 'WEAK-POINT KILL · INSTANT RELOAD · +10% WEAK-POINT DAMAGE', rarity: 'epic', category: 'handling', pool: 'base', maxStacks: 1,
    mods: { critMul: 1.1 }, hooks: [{ on: 'headshotKill', do: 'reloadInstant', amount: 1 }] }),
  P({ id: 'overdrive-core', name: 'Overdrive Core', blurb: '+25% ALL GUN STATS · −1 MAX HEALTH', rarity: 'legendary', category: 'handling',
    pool: 'arsenal', maxStacks: 1, defining: true, mods: { budgetMul: 1.25, maxPips: -1 } }),

  // ---------------------------------------------------------------- economy
  P({ id: 'scrap-magnet', name: 'Scrap Magnet', blurb: '+15% SCRAP', rarity: 'common', category: 'economy', pool: 'base', maxStacks: 3,
    mods: { scrapMul: 1.15 } }),
  P({ id: 'haggler', name: 'Haggler', blurb: 'WORKSHOP −10%', rarity: 'common', category: 'economy', pool: 'base', maxStacks: 2,
    mods: { priceMul: 0.9 } }),
  P({ id: 'bounty-board', name: 'Bounty Board', blurb: 'ELITE KILL · +6 SCRAP', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 2,
    mods: {}, hooks: [{ on: 'eliteKill', do: 'scrap', amount: 6, stackAmount: true }] }),
  P({ id: 'combo-dividend', name: 'Combo Dividend', blurb: 'EVERY 10 COMBO · +4 SCRAP', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 2,
    mods: {}, hooks: [{ on: 'comboTier', do: 'scrap', amount: 4, stackAmount: true }] }),
  P({ id: 'loaded-dice', name: 'Loaded Dice', blurb: '+2 FREE REROLLS', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 1,
    mods: { draftRerolls: 2 } }),
  P({ id: 'fourth-option', name: 'Fourth Option', blurb: '4 CARDS PER PICK', rarity: 'epic', category: 'economy', pool: 'salvage', maxStacks: 1,
    mods: { draftChoices: 1 } }),

  // ---------------------------------------------------------------- synergy with typed mechanics
  P({ id: 'kindling', name: 'Kindling', blurb: '+30% BURN', rarity: 'common', category: 'synergy', pool: 'base', maxStacks: 2,
    requiresGun: { effect: ['burn', 'zone'] }, mods: {}, synergies: [{ when: { effect: ['burn', 'zone'] }, mods: { effectPowerMul: 1.3 } }] }),
  P({ id: 'volley-doctrine', name: 'Volley Doctrine', blurb: 'SPREAD/BURST · −15% SPREAD · +8% DAMAGE', rarity: 'common', category: 'synergy', pool: 'base',
    maxStacks: 2, requiresGun: { emitter: ['spread', 'burst'] },
    mods: {}, synergies: [{ when: { emitter: ['spread', 'burst'] }, mods: { spreadMul: 0.85, damageMul: 1.08 } }] }),
  P({ id: 'rubber-rounds', name: 'Rubber Rounds', blurb: 'BOUNCE · +20% SHOT SPEED · +12% DAMAGE', rarity: 'common', category: 'synergy',
    pool: 'base', maxStacks: 2, requiresGun: { flight: ['bouncing'], effect: ['ricochet'] },
    mods: {}, synergies: [{ when: { flight: ['bouncing'], effect: ['ricochet'] }, mods: { shotSpeedMul: 1.2, damageMul: 1.12 } }] }),
  P({ id: 'permafrost', name: 'Permafrost', blurb: 'FREEZE · +20% POWER · +25% SIZE', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['freeze', 'freezeTime', 'slowEnemies'] },
    mods: {}, synergies: [{ when: { effect: ['freeze', 'freezeTime', 'slowEnemies'] }, mods: { effectPowerMul: 1.2, effectRadiusMul: 1.25 } }] }),
  P({ id: 'conductor', name: 'Conductor', blurb: '+35% SHOCK', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['shock', 'chainOnDeath'] },
    mods: {}, synergies: [{ when: { effect: ['shock', 'chainOnDeath'] }, mods: { effectPowerMul: 1.35 } }] }),
  P({ id: 'seeker-firmware', name: 'Seeker Firmware', blurb: 'HOMING · +10% FIRE RATE · +10% DAMAGE', rarity: 'rare', category: 'synergy', pool: 'base',
    maxStacks: 1, requiresGun: { flight: ['homing'] },
    mods: {}, synergies: [{ when: { flight: ['homing'] }, mods: { fireRateMul: 1.1, damageMul: 1.1 } }] }),
  P({ id: 'demolition-permit', name: 'Demolition Permit', blurb: '+25% BLAST SIZE', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['explode', 'corpseExplode'] },
    mods: {}, synergies: [{ when: { effect: ['explode', 'corpseExplode'] }, mods: { effectRadiusMul: 1.25 } }] }),
  P({ id: 'capacitor', name: 'Capacitor', blurb: 'CHARGE/BEAM · +15% DAMAGE', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 2,
    requiresGun: { emitter: ['charge', 'beam'] },
    mods: {}, synergies: [{ when: { emitter: ['charge', 'beam'] }, mods: { damageMul: 1.15 } }] }),
  P({ id: 'handler', name: 'Handler', blurb: '+40% COMPANIONS', rarity: 'epic', category: 'synergy', pool: 'arsenal', maxStacks: 1,
    requiresGun: { effect: ['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy'] },
    mods: {}, synergies: [{ when: { effect: ['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy'] }, mods: { effectPowerMul: 1.4 } }] }),
  P({ id: 'fastball', name: 'Fastball', blurb: 'THROWN · +35% DAMAGE · RETURN 30% FASTER', rarity: 'epic', category: 'synergy', pool: 'arsenal',
    maxStacks: 1, requiresGun: { emitter: ['thrown'] },
    mods: {}, synergies: [{ when: { emitter: ['thrown'] }, mods: { damageMul: 1.35, reloadSpeedMul: 1.3 } }] }),
  P({ id: 'chain-reaction', name: 'Chain Reaction', blurb: 'KILL · 30% 25 DAMAGE BLAST 3M', rarity: 'legendary', category: 'synergy',
    pool: 'salvage', maxStacks: 1, defining: true, requiresPerk: ['demolition-permit', 'kindling', 'conductor'],
    mods: {}, hooks: [{ on: 'kill', do: 'blast', amount: 25, radius: 3, chance: 0.3 }] }),
  P({ id: 'echo-chamber', name: 'Echo Chamber', blurb: 'EVERY 5TH SHOT FIRES TWICE', rarity: 'legendary', category: 'synergy', pool: 'arsenal', maxStacks: 1,
    defining: true, minAct: 2, mods: {}, hooks: [{ on: 'fire', do: 'echoShot', amount: 1, every: 5 }] }),
];

/** Perks only a PICK A CHANGE card grants (pool 'card'). */
export const CARD_PERKS: readonly Perk[] = [
  P({ id: 'glass-rounds', name: 'Glass Rounds', blurb: '+60% DAMAGE · −1 MAX HEALTH', rarity: 'epic', category: 'handling', pool: 'card', maxStacks: 1,
    mods: { damageMul: 1.6, maxPips: -1 } }),
];

export const PERK_BY_ID: ReadonlyMap<string, Perk> = new Map([...PERKS, ...CARD_PERKS].map((p) => [p.id, p]));

/** Pools open at the start (the rest are on the unlock track). */
export const BASE_POOLS: readonly PerkPool[] = ['base'];
