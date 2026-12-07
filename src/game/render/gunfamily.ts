// Which kind of weapon the first-person model is: the gun's *family*. The look's
// `body` is only a hint (the model picks it from words, and often picks 'pistol'
// for a rocket launcher); what the gun does decides first: its name, its emitter
// and, when the caller has it, its rules (an exploding shot is a launcher).
//
//   pistol · smg · rifle · sniper · shotgun · launcher · beam · rail · thrown · orb · heavy · blade
//
// Families are open strings: another system (a melee emitter, say) registers its
// own with `registerGunFamily(name, ...)` in gunparts.ts and is picked here when
// the emitter's kind or the gun's name says so. Pure: no three.js.

import type { Emitter, Look, Recipe } from '../../recipe/schema';

export type BuiltinFamily = 'pistol' | 'smg' | 'rifle' | 'sniper' | 'shotgun' | 'launcher' | 'beam' | 'rail' | 'thrown' | 'orb' | 'heavy' | 'blade';
export type GunFamily = BuiltinFamily | (string & {});

export const BUILTIN_FAMILIES: readonly BuiltinFamily[] = ['pistol', 'smg', 'rifle', 'sniper', 'shotgun', 'launcher', 'beam', 'rail', 'thrown', 'orb', 'heavy', 'blade'];

/** Words in a gun's name that settle its family (checked in this order: the first family with a hit wins). */
export const FAMILY_WORDS: readonly (readonly [GunFamily, RegExp])[] = [
  ['blade', /\b(blade|sword|katana|knife|knives|dagger|axe|machete|saber|sabre|scythe|cleaver|glaive|melee|bat|hammer|spear)\b/i],
  ['launcher', /\b(rocket|rockets|launcher|bazooka|rpg|missile|missiles|mortar|grenade launcher|artillery|nuke|torpedo)\b/i],
  ['thrown', /\b(grenade|grenades|throw|thrown|throwing|bomb|bombs|molotov|shuriken|javelin|boomerang)\b/i],
  ['shotgun', /\b(shotgun|scattergun|blunderbuss|boomstick|buckshot|scatter)\b/i],
  ['sniper', /\b(sniper|marksman|longshot|long rifle|anti-?material|deadeye)\b/i],
  ['rail', /\b(rail|railgun|gauss|coil ?gun|lance|accelerator)\b/i],
  ['beam', /\b(laser|beam|ray|lightning|tesla|flamethrower|flame thrower)\b/i],
  ['smg', /\b(smg|uzi|submachine|sub-machine|machine pistol|bullet hose|minigun|gatling|chaingun|lmg|machine ?gun)\b/i],
  ['rifle', /\b(rifle|carbine|assault|ar|repeater|battle rifle)\b/i],
  ['pistol', /\b(pistol|revolver|handgun|sidearm|blaster|derringer|six-?shooter)\b/i],
];

/** Families registered at runtime (gunparts.registerGunFamily): the emitter kinds that pick them. */
const EMITTER_FAMILY = new Map<string, GunFamily>([['melee', 'blade'], ['blade', 'blade'], ['swing', 'blade']]);

/** Makes emitter kind `kind` (e.g. 'melee') pick `family`. */
export function familyForEmitterKind(kind: string, family: GunFamily): void {
  EMITTER_FAMILY.set(kind, family);
}

/** Look bodies that are melee weapons, each its own family (gunparts.ts). */
const MELEE_BODIES: ReadonlySet<string> = new Set(['blade', 'hammer', 'fist', 'saw']);

/** Name words registered at runtime (registerFamilyWords): checked before everything else but the emitter kind. */
const WORD_FAMILY: [GunFamily, RegExp][] = [];

/** Makes a gun whose name matches `re` pick `family` (hold families: a spray can, a hose, a mouth...). */
export function registerFamilyWords(family: GunFamily, re: RegExp): void {
  const i = WORD_FAMILY.findIndex(([f]) => f === family);
  if (i >= 0) WORD_FAMILY[i] = [family, re];
  else WORD_FAMILY.push([family, re]);
}

/** The families a name may pick for each emitter kind (thrown and beam are settled before names). */
const NAME_OK: Partial<Record<string, readonly BuiltinFamily[]>> = {
  spread: ['shotgun', 'launcher', 'smg', 'heavy'],
  charge: ['rail', 'sniper', 'launcher', 'beam', 'heavy', 'orb'],
  single: ['pistol', 'smg', 'rifle', 'sniper', 'launcher', 'rail', 'beam', 'shotgun', 'heavy', 'orb'],
  burst: ['pistol', 'smg', 'rifle', 'sniper', 'launcher', 'rail', 'beam', 'shotgun', 'heavy', 'orb'],
};

/** Single shots at or above this rate read as an automatic: smg from SMG_RATE, rifle below it. */
const AUTO_RATE = 6;
const SMG_RATE = 10;

/** True when the recipe's shots blow up (an explode rule on hit / expire / bounce, big enough to matter). */
export function explosive(r: Pick<Recipe, 'rules'> | undefined): boolean {
  if (!r) return false;
  return r.rules.some((x) => x.effect.kind === 'explode' && x.effect.radius >= 1.2
    && (x.trigger === 'onHit' || x.trigger === 'onExpire' || x.trigger === 'onBounce'));
}

/** What the player typed for the gun in hand, by its name (main sets it whenever the gun changes): the view, its shots and its hold read it. */
let player: { name: string; typed: string } | null = null;
export function setPlayerTyped(name: string, typed: string): void {
  player = typed.trim() ? { name, typed: typed.trim() } : null;
}
let shownCompanion = '';
/** The creature the gun in hand summons (Look.companion; GunView.build sets it): its companions are drawn as it. */
export function setShownCompanion(c: string | undefined): void {
  shownCompanion = c ?? '';
}
export function shownCompanionNow(): string {
  return shownCompanion;
}
/** Everything typed for the player's gun in hand ('' before any): companions and traps theme from it. */
export function playerTypedNow(): string {
  return player?.typed ?? '';
}
/** The words typed for the player's gun named `name` (undefined for any other name). */
export function playerTyped(name: string | undefined): string | undefined {
  return player && name === player.name ? player.typed : undefined;
}

/** Words that name a companion, and weapon words that keep a gun a gun ("a gun that summons a dog"). */
const COMPANION_WORDS = /\b(pets?|dogs?|doggos?|pupp(y|ies)|pups?|retrievers?|golden|hounds?|sharks?|drones?|turrets?|sentry|sentries|companions?|summon\w*|minions?|buddy|sidekicks?|ally|allies|decoys?|holograms?)\b/i;
const WEAPON_WORDS = /\b(gun|guns|rifle|pistol|shotgun|launcher|cannon|blaster|bow|sword|smg|minigun|sniper|revolver|grenades?|bombs?|missiles?|rockets?|lasers?|beam|knife|axe|hammer|shoots?|fires?)\b/i;
const SUMMONS: Record<string, 'whistle' | 'remote'> = { summonPet: 'whistle', summonDrone: 'remote', summonTurret: 'remote', summonDecoy: 'remote', summonOrbs: 'remote' };

/**
 * 'whistle' (a pet) or 'remote' (a drone, a turret, a decoy) when the gun IS its companion: its rules
 * summon one and what was typed names the companion with no weapon word; undefined otherwise.
 */
export function companionHold(look: Partial<Pick<Look, 'name'>>, recipe?: Pick<Recipe, 'rules'>): 'whistle' | 'remote' | undefined {
  if (!recipe?.rules?.length) return undefined;
  let hold: 'whistle' | 'remote' | undefined;
  for (const r of recipe.rules) {
    const h = SUMMONS[r.effect.kind];
    if (h && (r.trigger === 'onRoomStart' || r.trigger === 'always' || r.trigger === 'onReload')) { hold = h; break; }
  }
  if (!hold) return undefined;
  const typed = playerTyped(look.name);
  const words = typed ?? (look.name ?? '').replace(/\b(gun|caller)\s*$/i, '');
  if (!COMPANION_WORDS.test(words) || WEAPON_WORDS.test(words) || /\bhot ?-?dogs?\b/i.test(words)) return undefined;
  return hold;
}

/** The family a named weapon class or a thing the gun is (Look.frame / Look.object) is drawn as (gunframes.ts registers it). */
let frameFamily: ((look: Partial<Look>) => GunFamily | undefined) | null = null;
export function registerFrameFamilies(f: (look: Partial<Look>) => GunFamily | undefined): void {
  frameFamily = f;
}

/** The family a held thing is drawn as (gunframes.ts heldThingFamily: a rolling pin, an axe, a bottle...). */
let heldThing: ((look: Partial<Look>, e: Pick<Emitter, 'kind'>, said: string) => GunFamily | undefined) | null = null;
export function registerHeldThings(f: (look: Partial<Look>, e: Pick<Emitter, 'kind'>, said: string) => GunFamily | undefined): void {
  heldThing = f;
}
/** True for a held-thing family (drawn as the thing, swung or held out; never shelled or stretched). */
export const isHeldThing = (family: string): boolean => family.startsWith('held-');

const HOLD_FAMILIES = new Map<string, GunFamily>();
/** Set once holdfamilies.ts registers its trap hold (gunfamily stays usable on its own). */
const TRAP_FAMILY = new Set<string>();
/** A concept hold (Look.hold) and the family it is drawn as (holdfamilies.ts registers them). */
export function registerHoldFamily(hold: string, family: GunFamily): void {
  HOLD_FAMILIES.set(hold, family);
  if (family === 'trap') TRAP_FAMILY.add('trap');
}

/** The weapon family for a gun: the concept's hold first, then name words, then what it does, then the look's body. */
export function gunFamily(look: Pick<Look, 'body'> & Partial<Pick<Look, 'name' | 'hold' | 'frame' | 'object'>>, e: Pick<Emitter, 'kind' | 'rate' | 'kick' | 'count'> & Partial<Pick<Emitter, 'trap'>>,
  recipe?: Pick<Recipe, 'rules'>): GunFamily {
  // A gun that lays traps holds the trap it lays (a banana peel too, whatever hold its concept wished for).
  if (e.trap === 1 && TRAP_FAMILY.has('trap')) return 'trap';
  // A companion that is the whole gun ("pet dog", "drone", "turret") is called with a whistle or a remote, not shot.
  const calls = companionHold(look, recipe);
  if (calls) return calls;
  // A melee thing, or a thing the gun is with no model of its own, is drawn as what it is (a rolling pin, an axe, a jar).
  const thing = heldThing?.(look, e, `${look.name ?? ''} ${playerTyped(look.name) ?? ''}`);
  if (thing) return thing;
  // The weapon the player named, or the thing the gun is: its own silhouette (a melee swing keeps its weapon).
  const framed = e.kind !== 'melee' ? frameFamily?.(look) : undefined;
  if (framed) return framed;
  const held = look.hold ? HOLD_FAMILIES.get(look.hold) : undefined;
  // Bare hands that hit rather than throw are a fist.
  if (held === 'hands' && e.kind === 'melee') return 'fist';
  if (held) return held;
  const name = look.name ?? '';
  // Hold words count in what was typed too ("bear trap" may come back as a "Bear Launcher").
  const said = `${name} ${playerTyped(look.name) ?? ''}`;
  for (const [fam, re] of WORD_FAMILY) if (re.test(said)) return fam;
  // A melee body (a hammer, a fist, a chainsaw, a blade) is what is held, whatever it emits.
  if (MELEE_BODIES.has(look.body)) return look.body;
  const byEmitter = EMITTER_FAMILY.get(e.kind as string);
  if (byEmitter) return byEmitter;
  // Emitters that are unmistakable keep their family whatever the name says (a "laser shotgun" that is a beam is a beam).
  if (e.kind === 'beam') return 'beam';
  if (e.kind === 'thrown') return /\b(knife|knives|shuriken|axe|javelin|boomerang)\b/i.test(name) ? 'blade' : 'thrown';
  for (const [fam, re] of FAMILY_WORDS) {
    if (!re.test(name)) continue;
    // A name cannot make a spread a pistol, a charge gun a shotgun, or a gun a grenade or a sword.
    const ok = NAME_OK[e.kind];
    if (ok && !ok.includes(fam as BuiltinFamily)) continue;
    return fam;
  }
  if (explosive(recipe) && e.rate <= 3) return 'launcher';
  switch (e.kind) {
    case 'charge': return 'rail';
    case 'spread': return e.rate >= AUTO_RATE ? 'smg' : 'shotgun';
    case 'burst': return 'rifle';
    default: break;
  }
  if (e.rate >= SMG_RATE) return 'smg';
  if (e.rate >= AUTO_RATE) return look.body === 'pistol' ? 'smg' : 'rifle';
  if ((e.kick >= 0.65 && e.rate <= 1.5) || (look.body === 'long' && e.rate <= 1.2)) return 'sniper';
  switch (look.body) {
    case 'long': return 'rifle';
    case 'wide': return 'shotgun';
    case 'orb': return 'orb';
    case 'blocky': return 'heavy';
    default: return 'pistol';
  }
}
