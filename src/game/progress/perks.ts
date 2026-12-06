// Perks: what the player drafts (pick 1 of 3) after each cleared room. Every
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
export type PerkPool = 'base' | 'kinetic' | 'arsenal' | 'salvage';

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
  P({ id: 'spring-soles', name: 'Spring Soles', blurb: '+8% jump height', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 2,
    mods: { jumpMul: 1.08 } }),
  P({ id: 'tailwind', name: 'Tailwind', blurb: '+6% move speed', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 3,
    mods: { speedMul: 1.06 } }),
  P({ id: 'quickstep', name: 'Quickstep', blurb: 'Dash recharges 15% faster', rarity: 'common', category: 'movement', pool: 'base', maxStacks: 2,
    mods: { dashCooldownMul: 0.85 } }),
  P({ id: 'second-charge', name: 'Second Charge', blurb: 'Store one more dash', rarity: 'rare', category: 'movement', pool: 'base', maxStacks: 1,
    mods: { dashCharges: 1 } }),
  P({ id: 'ghost-step', name: 'Ghost Step', blurb: 'Dash invulnerability lasts 60% longer', rarity: 'rare', category: 'movement', pool: 'base', maxStacks: 1,
    mods: { dashGraceMul: 1.6 } }),
  P({ id: 'updraft', name: 'Updraft', blurb: 'Jump once more in mid-air', rarity: 'rare', category: 'movement', pool: 'kinetic', maxStacks: 1,
    mods: { airJumps: 1 } }),
  P({ id: 'slipstream', name: 'Slipstream', blurb: 'Kills have a 35% chance to refill a dash', rarity: 'epic', category: 'movement', pool: 'kinetic', maxStacks: 1,
    mods: {}, hooks: [{ on: 'kill', do: 'dashRefill', amount: 1, chance: 0.35, cooldownS: 1 }] }),
  P({ id: 'momentum-engine', name: 'Momentum Engine', blurb: 'Sliding gives +30% damage for 2.5 s; +10% speed', rarity: 'legendary', category: 'movement', pool: 'kinetic',
    maxStacks: 1, defining: true, minAct: 2,
    mods: { speedMul: 1.1 }, hooks: [{ on: 'slide', do: 'damageBuff', amount: 0.3, durationS: 2.5, cooldownS: 0.5 }] }),

  // ---------------------------------------------------------------- survival
  P({ id: 'spare-plating', name: 'Spare Plating', blurb: '+1 max health (and fills it)', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { maxPips: 1 } }),
  P({ id: 'patch-kit', name: 'Patch Kit', blurb: 'Clearing a room heals 1/6 health more', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { healOnClear: 1 / 6 } }),
  P({ id: 'field-medic', name: 'Field Medic', blurb: 'Rests heal 1 more health', rarity: 'common', category: 'survival', pool: 'base', maxStacks: 1,
    mods: { restHeal: 1 } }),
  P({ id: 'bulwark', name: 'Bulwark', blurb: 'Start every room with a shield charge', rarity: 'rare', category: 'survival', pool: 'base', maxStacks: 2,
    mods: { startShield: 1 } }),
  P({ id: 'scrap-leech', name: 'Scrap Leech', blurb: 'Elite kills have a 25% chance to heal 1 health (once per room)', rarity: 'rare', category: 'survival', pool: 'base',
    maxStacks: 1, mods: {}, hooks: [{ on: 'eliteKill', do: 'heal', amount: 1, chance: 0.25, perRoom: 1 }] }),
  P({ id: 'last-stand', name: 'Last Stand', blurb: 'Dropping to 1 health slows time and makes you untouchable for 2 s (once per room)', rarity: 'rare',
    category: 'survival', pool: 'base', maxStacks: 1, mods: {},
    hooks: [{ on: 'lowHealth', do: 'invuln', amount: 2, perRoom: 1 }, { on: 'lowHealth', do: 'slowTime', amount: 0.5, durationS: 1.5, perRoom: 1 }] }),
  P({ id: 'reactive-plate', name: 'Reactive Plate', blurb: 'Taking a hit sets off a 6 m blast around you', rarity: 'epic', category: 'survival', pool: 'base', maxStacks: 1,
    mods: {}, hooks: [{ on: 'hurt', do: 'blast', amount: 60, radius: 6 }, { on: 'hurt', do: 'invuln', amount: 0.5 }] }),
  P({ id: 'second-ignition', name: 'Second Ignition', blurb: 'Once per run, a killing hit revives you at 2 health', rarity: 'legendary', category: 'survival', pool: 'salvage',
    maxStacks: 1, defining: true, mods: {}, hooks: [{ on: 'lethal', do: 'revive', amount: 2, perRun: 1 }] }),

  // ---------------------------------------------------------------- gun handling
  P({ id: 'quick-hands', name: 'Quick Hands', blurb: 'Reload 15% faster', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { reloadSpeedMul: 1.15 } }),
  P({ id: 'deep-magazine', name: 'Deep Magazine', blurb: '+20% magazine', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { magazineMul: 1.2 } }),
  P({ id: 'hair-trigger', name: 'Hair Trigger', blurb: '+7% fire rate', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { fireRateMul: 1.07 } }),
  P({ id: 'steady-grip', name: 'Steady Grip', blurb: '15% tighter spread', rarity: 'common', category: 'handling', pool: 'base', maxStacks: 2,
    mods: { spreadMul: 0.85 } }),
  P({ id: 'weak-spot-optics', name: 'Weak-Spot Optics', blurb: 'Weak-point hits deal 20% more', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 2,
    mods: { critMul: 1.2 } }),
  P({ id: 'overbuilt', name: 'Overbuilt', blurb: 'Your gun gets 8% more power budget', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 3,
    mods: { budgetMul: 1.08 } }),
  P({ id: 'fresh-mag', name: 'Fresh Mag', blurb: 'Each reload gives +20% damage for 2 s', rarity: 'rare', category: 'handling', pool: 'base', maxStacks: 1,
    mods: {}, hooks: [{ on: 'reload', do: 'damageBuff', amount: 0.2, durationS: 2 }] }),
  P({ id: 'executioner', name: 'Executioner', blurb: 'Weak-point kills reload you instantly', rarity: 'epic', category: 'handling', pool: 'base', maxStacks: 1,
    mods: { critMul: 1.1 }, hooks: [{ on: 'headshotKill', do: 'reloadInstant', amount: 1 }] }),
  P({ id: 'overdrive-core', name: 'Overdrive Core', blurb: 'Your gun gets 25% more power; −1 max health', rarity: 'legendary', category: 'handling',
    pool: 'arsenal', maxStacks: 1, defining: true, mods: { budgetMul: 1.25, maxPips: -1 } }),

  // ---------------------------------------------------------------- economy
  P({ id: 'scrap-magnet', name: 'Scrap Magnet', blurb: '+15% scrap', rarity: 'common', category: 'economy', pool: 'base', maxStacks: 3,
    mods: { scrapMul: 1.15 } }),
  P({ id: 'haggler', name: 'Haggler', blurb: 'Workshop prices −10%', rarity: 'common', category: 'economy', pool: 'base', maxStacks: 2,
    mods: { priceMul: 0.9 } }),
  P({ id: 'bounty-board', name: 'Bounty Board', blurb: 'Elite kills pay 6 scrap', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 2,
    mods: {}, hooks: [{ on: 'eliteKill', do: 'scrap', amount: 6, stackAmount: true }] }),
  P({ id: 'combo-dividend', name: 'Combo Dividend', blurb: 'Every 10 combo pays 4 scrap', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 2,
    mods: {}, hooks: [{ on: 'comboTier', do: 'scrap', amount: 4, stackAmount: true }] }),
  P({ id: 'loaded-dice', name: 'Loaded Dice', blurb: '2 free draft rerolls', rarity: 'rare', category: 'economy', pool: 'base', maxStacks: 1,
    mods: { draftRerolls: 2 } }),
  P({ id: 'fourth-option', name: 'Fourth Option', blurb: 'Drafts show 4 perks', rarity: 'epic', category: 'economy', pool: 'salvage', maxStacks: 1,
    mods: { draftChoices: 1 } }),
  P({ id: 'second-draft', name: 'Second Draft', blurb: 'Type two changes after every room', rarity: 'epic', category: 'economy', pool: 'salvage', maxStacks: 1,
    defining: true, mods: { extraChanges: 1 } }),

  // ---------------------------------------------------------------- synergy with typed mechanics
  P({ id: 'kindling', name: 'Kindling', blurb: 'Burning effects 30% stronger', rarity: 'common', category: 'synergy', pool: 'base', maxStacks: 2,
    requiresGun: { effect: ['burn', 'zone'] }, mods: {}, synergies: [{ when: { effect: ['burn', 'zone'] }, mods: { effectPowerMul: 1.3 } }] }),
  P({ id: 'volley-doctrine', name: 'Volley Doctrine', blurb: 'Spread and burst guns: 15% tighter, 8% harder', rarity: 'common', category: 'synergy', pool: 'base',
    maxStacks: 2, requiresGun: { emitter: ['spread', 'burst'] },
    mods: {}, synergies: [{ when: { emitter: ['spread', 'burst'] }, mods: { spreadMul: 0.85, damageMul: 1.08 } }] }),
  P({ id: 'rubber-rounds', name: 'Rubber Rounds', blurb: 'Bouncing and ricochet shots fly 20% faster and hit 12% harder', rarity: 'common', category: 'synergy',
    pool: 'base', maxStacks: 2, requiresGun: { flight: ['bouncing'], effect: ['ricochet'] },
    mods: {}, synergies: [{ when: { flight: ['bouncing'], effect: ['ricochet'] }, mods: { shotSpeedMul: 1.2, damageMul: 1.12 } }] }),
  P({ id: 'permafrost', name: 'Permafrost', blurb: 'Freezing effects 20% stronger and 25% wider', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['freeze', 'freezeTime', 'slowEnemies'] },
    mods: {}, synergies: [{ when: { effect: ['freeze', 'freezeTime', 'slowEnemies'] }, mods: { effectPowerMul: 1.2, effectRadiusMul: 1.25 } }] }),
  P({ id: 'conductor', name: 'Conductor', blurb: 'Shock and chain effects 35% stronger', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['shock', 'chainOnDeath'] },
    mods: {}, synergies: [{ when: { effect: ['shock', 'chainOnDeath'] }, mods: { effectPowerMul: 1.35 } }] }),
  P({ id: 'seeker-firmware', name: 'Seeker Firmware', blurb: 'Homing guns: +10% fire rate and damage', rarity: 'rare', category: 'synergy', pool: 'base',
    maxStacks: 1, requiresGun: { flight: ['homing'] },
    mods: {}, synergies: [{ when: { flight: ['homing'] }, mods: { fireRateMul: 1.1, damageMul: 1.1 } }] }),
  P({ id: 'demolition-permit', name: 'Demolition Permit', blurb: 'Explosions 25% wider', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 1,
    requiresGun: { effect: ['explode', 'corpseExplode'] },
    mods: {}, synergies: [{ when: { effect: ['explode', 'corpseExplode'] }, mods: { effectRadiusMul: 1.25 } }] }),
  P({ id: 'capacitor', name: 'Capacitor', blurb: 'Charge and beam guns hit 15% harder', rarity: 'rare', category: 'synergy', pool: 'base', maxStacks: 2,
    requiresGun: { emitter: ['charge', 'beam'] },
    mods: {}, synergies: [{ when: { emitter: ['charge', 'beam'] }, mods: { damageMul: 1.15 } }] }),
  P({ id: 'handler', name: 'Handler', blurb: 'Summoned companions 40% stronger', rarity: 'epic', category: 'synergy', pool: 'arsenal', maxStacks: 1,
    requiresGun: { effect: ['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy'] },
    mods: {}, synergies: [{ when: { effect: ['summonDrone', 'summonPet', 'summonTurret', 'summonOrbs', 'summonDecoy'] }, mods: { effectPowerMul: 1.4 } }] }),
  P({ id: 'fastball', name: 'Fastball', blurb: 'Thrown guns hit 35% harder and come back 30% sooner', rarity: 'epic', category: 'synergy', pool: 'arsenal',
    maxStacks: 1, requiresGun: { emitter: ['thrown'] },
    mods: {}, synergies: [{ when: { emitter: ['thrown'] }, mods: { damageMul: 1.35, reloadSpeedMul: 1.3 } }] }),
  P({ id: 'chain-reaction', name: 'Chain Reaction', blurb: 'Kills have a 30% chance to burst for 25 damage (3 m)', rarity: 'legendary', category: 'synergy',
    pool: 'salvage', maxStacks: 1, defining: true, requiresPerk: ['demolition-permit', 'kindling', 'conductor'],
    mods: {}, hooks: [{ on: 'kill', do: 'blast', amount: 25, radius: 3, chance: 0.3 }] }),
  P({ id: 'echo-chamber', name: 'Echo Chamber', blurb: 'Every 5th shot fires twice', rarity: 'legendary', category: 'synergy', pool: 'arsenal', maxStacks: 1,
    defining: true, minAct: 2, mods: {}, hooks: [{ on: 'fire', do: 'echoShot', amount: 1, every: 5 }] }),
];

export const PERK_BY_ID: ReadonlyMap<string, Perk> = new Map(PERKS.map((p) => [p.id, p]));

/** Pools open at the start (the rest are on the unlock track). */
export const BASE_POOLS: readonly PerkPool[] = ['base'];
