// Short gun names from what the matcher read: "a shotgun that fires smaller
// shotguns" → "Shotgun of Shotguns", "revolver that shoots lightning" →
// "Lightning Revolver". Deterministic; no randomness, no clock, no DOM.
//
// A name is a noun (the weapon noun, "<Thing> <Agent>" for a gun that shoots a
// thing, a weapon word, or a noun for the emitter) with at most two modifiers taken
// from the parts the matcher understood. With nothing to compose from (a thematic
// prompt), it is the prompt's own words with the filler dropped. Always at most
// MAX_WORDS words and MAX_CHARS characters, whole words only, never ending on a
// stop word.

import type { EffectKind, EmitterKind, Flight } from '../recipe/schema';
import { LEXICON, type LexiconEntry } from './lexicon';

export const MAX_WORDS = 4;
export const MAX_CHARS = 28;
const BREAK = '|';

/** One understood phrase: its position in the tokens and what it does. */
export interface NameHit { at: number; len: number; typed: readonly string[]; entry: LexiconEntry }

export interface NameParts {
  /** The prompt's tokens (lower case; clause punctuation is '|'). */
  toks: readonly string[];
  /** The weapon noun: its position, its canonical words and its entry. */
  noun?: { at: number; words: readonly string[]; entry: LexiconEntry };
  /** Position of the first weapon word ("gun", "weapon"), or -1. */
  gunWordAt: number;
  /** What the gun shoots, when the text says ("throws skulls"): the noun in singular, its position, the verb. */
  thing?: { at: number; word: string; verb: string };
  /** The first spawned child's weapon noun ("fires smaller shotguns"). */
  child?: { words: readonly string[]; entry: LexiconEntry };
  /** Understood parts, not the weapon noun, not negated. */
  hits: readonly NameHit[];
  kind: EmitterKind;
}

/** Adjective for an effect, used when the typed phrase does not read as a modifier ("that freezes" → "Freezing"). */
export const EFFECT_ADJ: Record<EffectKind, string> = {
  spawn: 'Cloning', explode: 'Exploding', freeze: 'Freezing', burn: 'Burning', shock: 'Shocking', pull: 'Magnetic',
  push: 'Knockback', swap: 'Swapping', shrink: 'Shrinking', grow: 'Growing', slowTime: 'Chrono', split: 'Splitting',
  teleport: 'Teleporting', heal: 'Healing', shield: 'Shielding', zone: 'Lingering', charm: 'Charming', damageBoost: 'Raging',
  rateBoost: 'Frenzied', recoilJump: 'Jumping', ricochet: 'Ricochet', leech: 'Vampiric', mark: 'Marking',
  gravityFlip: 'Floating', confetti: 'Party',
  speedBoost: 'Swift', jumpBoost: 'Bounding', lowGravitySelf: 'Featherweight', glide: 'Gliding', jetpack: 'Jetpack',
  dashReset: 'Dashing', dashBoost: 'Dashing', ammoRefill: 'Bottomless', reloadBoost: 'Quickload', maxPipUp: 'Hearty',
  extraLife: 'Phoenix', invisibility: 'Ghost', growSelf: 'Titan', shrinkSelf: 'Tiny', invulnerable: 'Invincible',
  magnet: 'Magnet', scoreMult: 'Golden', thorns: 'Thorned', armor: 'Armored', rampDamage: 'Escalating',
  rocketJump: 'Rocket-Jump', grapple: 'Grappling', blink: 'Blinking', dropPickup: 'Lucky', luck: 'Lucky',
  slowEnemies: 'Sluggish', stunDance: 'Disco', polymorph: 'Polymorph', fear: 'Terror', corpseExplode: 'Volatile',
  chainOnDeath: 'Contagious', gravityWorld: 'Lunar', freezeTime: 'Timestop', reveal: 'Seeing', enlarge: 'Bloating',
  launchEnemy: 'Launching', yank: 'Hooking', bounty: 'Bounty', summonDrone: 'Drone', summonPet: 'Beast',
  summonTurret: 'Turret', summonOrbs: 'Orbital', summonDecoy: 'Decoy',
  knockDown: 'Bowling', glue: 'Gluey', repelAura: 'Stinky', shatter: 'Shattering', puddle: 'Sloshing', gasCloud: 'Gassy',
  poison: 'Venomous', blind: 'Blinding', critter: 'Critter', eat: 'Hungry', slam: 'Slamming',
};
export const FLIGHT_ADJ: Record<Flight, string> = {
  straight: 'Straight', homing: 'Homing', bouncing: 'Bouncing', orbiting: 'Orbiting', boomerang: 'Boomerang', piercing: 'Piercing', sticky: 'Sticky',
  phasing: 'Phasing', accelerating: 'Accelerating', airdrop: 'Orbital', sliding: 'Sliding',
};
/** "<Thing> <Agent>" for a gun that shoots a thing. */
const AGENT: Record<string, string> = {
  fires: 'Blaster', shoots: 'Shooter', shoot: 'Shooter', launches: 'Launcher', launch: 'Launcher', spits: 'Spitter',
  spit: 'Spitter', throws: 'Thrower', spawns: 'Spawner', spawn: 'Spawner', releases: 'Launcher', summons: 'Summoner',
  deploys: 'Launcher',
};
/** A noun for the gun when the text names none. */
export const KIND_NOUN: Record<EmitterKind, string> = {
  single: 'Gun', burst: 'Gun', spread: 'Scattergun', beam: 'Ray', charge: 'Cannon', thrown: 'Launcher', melee: 'Blade', stream: 'Hose',
};
/** Written in capitals. */
const ACRONYMS = new Set(['smg', 'lmg', 'rpg', 'ak', 'ak47', 'm16', 'emp', 'tnt', 'c4', 'aoe', 'cqc', 'ufo', 'cd', 'op', 'uzi']);
/** Dropped from a name built from the prompt's own words. */
const FILLER = new Set(['a', 'an', 'the', 'that', 'which', 'it', 'its', 'my', 'your', 'our', 'their', 'this', 'these', 'those',
  'some', 'ok', 'so', 'um', 'uh', 'like', 'just', 'i', 'im', 'want']);
/** A name never ends on one of these. */
const STOP = new Set(`a an the that which who it its i im me my mine you your we us our they them their this these those is are was
  were be been am do does did have has had will would can could should to of in on at by for from with without into onto out up down
  over under about as than then so too very really just also and or but if when while every each all any some more most less much
  many few no not nor only off thing things stuff something anything everything enemy enemies bullet bullets shot shots round
  rounds kind sort type lot lots bit way get gets make makes made`.split(/\s+/).filter(Boolean));
/** Before a word, these make it a verb or a predicate ("that bounce", "it freezes"), not a modifier. */
const VERB_LEAD = new Set(['that', 'which', 'who', 'it', 'they', 'and', 'to', 'will', 'can', 'is', 'are', 'also']);

/** Verbs of throwing and shooting: they never read as a modifier ("throws grenades" is not a "Throws Grenade"). */
const VERB_WORDS = new Set(['throw', 'throws', 'thrown', 'throwing', 'toss', 'tosses', 'tossing', 'lob', 'lobs', 'lobbed', 'lobbing',
  'hurl', 'hurls', 'yeeted', ...Object.keys(AGENT)]);

/** Every word a name can contain that the prompt need not: adjectives, agents, kind nouns, payload nouns and "of". */
export const NAMER_WORDS: ReadonlySet<string> = new Set(
  [...Object.values(EFFECT_ADJ), ...Object.values(FLIGHT_ADJ), ...Object.values(AGENT), ...Object.values(KIND_NOUN), 'of',
    // Seeded guns' kind nouns (concept.ts SEEDED_NOUN) and shot-count prefixes (edits.ts).
    'blaster', 'scattergun', 'burster', 'lobber', 'hose', 'cannon', 'ray', 'blade', 'twin', 'triple', 'quad', 'trap',
    ...LEXICON.flatMap((e) => (e.name ? [e.name] : [])),
    ...LEXICON.flatMap((e) => (e.noun ? e.noun.split(' ').filter((w) => w !== '*') : []))].map((w) => w.toLowerCase()));

/** A payload's noun words for the phrase typed ("c4" with "* Launcher" → ["c4", "launcher"]). */
export function payloadNoun(template: string, typed: readonly string[]): string[] {
  const ws: string[] = [];
  for (const w of template.split(' ')) {
    if (w === '*') {
      typed.forEach((t, i) => ws.push(i === typed.length - 1 ? singular(t) : t));
    } else ws.push(w.toLowerCase());
  }
  return ws;
}

function title(w: string): string {
  if (w === 'of') return w;
  if (ACRONYMS.has(w)) return w.toUpperCase();
  // Words the reader joins up ("hot dog" → "hotdog") are shown as typed.
  if (w === 'hotdog' || w === 'hotdogs') return w === 'hotdog' ? 'Hot Dog' : 'Hot Dogs';
  if (w === 'yoyo' || w === 'yoyos') return w === 'yoyo' ? 'Yo-Yo' : 'Yo-Yos';
  // "yo-yo" → "Yo-Yo".
  return w.split('-').map((part) => { const [first = '', ...rest] = Array.from(part); return first.toUpperCase() + rest.join(''); }).join('-');
}

/** "spikes" → "spike", "flies" → "fly"; leaves "glass" and short words alone. */
/** Plurals in -ves whose singular ends in -f or -fe. */
const VES: Readonly<Record<string, string>> = {
  leaves: 'leaf', knives: 'knife', wolves: 'wolf', lives: 'life', halves: 'half', elves: 'elf', shelves: 'shelf', thieves: 'thief',
  loaves: 'loaf', calves: 'calf', scarves: 'scarf', wives: 'wife', hooves: 'hoof',
};

export function singular(w: string): string {
  if (Object.hasOwn(VES, w)) return VES[w]!;
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) return w.slice(0, -1);
  return w;
}

function plural(w: string): string {
  if (w.endsWith('s')) return w;
  if (/(?:sh|ch|x)$/.test(w)) return `${w}es`;
  return `${w}s`;
}

/** 3 for an effect, 2 for a flight, 1 for a number or shape, 0 for looks only. */
function priority(e: LexiconEntry): number {
  if (e.apply.addRules?.length) return 3;
  if (e.apply.projectile?.flight?.length) return 2;
  if (e.apply.emitter || e.apply.projectile) return 1;
  return 0;
}

/** The modifier a hit gives, or undefined when it reads as neither a modifier nor a known part. */
function modifier(h: NameHit, before: boolean, toks: readonly string[]): string[] | undefined {
  const typed = [...h.typed];
  if (typed.length === 0) return undefined;
  if (before) return typed;
  if (h.entry.name) return [h.entry.name.toLowerCase()];
  // After the noun a flight always reads as its adjective ("grenades bounce" → "Bouncing").
  const flight = h.entry.apply.projectile?.flight?.[0];
  if (flight && !h.entry.apply.addRules?.length) return [FLIGHT_ADJ[flight].toLowerCase()];
  const last = typed.at(-1)!;
  const verbish = typed.length > 1 || (last.endsWith('s') && !last.endsWith('ss')) || VERB_LEAD.has(toks[h.at - 1] ?? '');
  if (!verbish) return typed;
  const named = h.entry.name ?? (h.entry.apply.addRules?.[0] ? EFFECT_ADJ[h.entry.apply.addRules[0].effect.kind] : undefined)
    ?? (h.entry.apply.projectile?.flight?.[0] ? FLIGHT_ADJ[h.entry.apply.projectile.flight[0]] : undefined);
  if (named) return [named.toLowerCase()];
  return typed.length === 1 ? [singular(last)] : undefined;
}

const fits = (ws: string[]): boolean => ws.length <= MAX_WORDS && ws.join(' ').length <= MAX_CHARS;

/** The prompt's own words, filler dropped, up to the first clause break: the name of a gun with nothing to compose from. */
export function wordsName(toks: readonly string[]): string {
  const clause: string[] = [];
  for (const t of toks) {
    if (t === BREAK) { if (clause.length > 0) break; continue; }
    if (!FILLER.has(t)) clause.push(t);
  }
  while (clause.length > 0 && STOP.has(clause[0]!)) clause.shift();
  const ws = clause.slice(0, MAX_WORDS);
  while (ws.length > 0 && (!fits(ws.map(title)) || STOP.has(ws.at(-1)!))) ws.pop();
  return ws.map(title).join(' ');
}

/**
 * The gun's short name, or '' when there is nothing to name it from. With no
 * weapon noun, nothing shot, no child and no parts, the prompt's own words are used.
 */
export function shortName(p: NameParts): string {
  const nounAt = p.noun ? p.noun.at : p.gunWordAt;
  let noun: string[];
  let maxMods = 2;
  let onlyEffects = false;
  /** A payload ("mines", "c4") names the gun when nothing else does: "Minelayer", "C4 Launcher". */
  const payload = !p.noun && !p.child && !p.thing ? p.hits.find((h) => h.entry.noun) : undefined;
  if (p.noun) noun = [...p.noun.words];
  else if (payload) { noun = payloadNoun(payload.entry.noun!, payload.typed); maxMods = 1; }
  else if (p.thing) { noun = [p.thing.word, (AGENT[p.thing.verb] ?? 'Shooter').toLowerCase()]; maxMods = 1; onlyEffects = true; }
  else if (p.gunWordAt >= 0) noun = [p.toks[p.gunWordAt]!];
  else noun = [KIND_NOUN[p.kind].toLowerCase()];

  if (p.child) {
    // The same noun (or a plain gun) firing it: "Shotgun of Shotguns"; another noun: "Grenade Shotgun".
    const cw = p.child.words;
    if (!p.noun || p.child.entry === p.noun.entry) noun = [...noun, 'of', ...cw.slice(0, -1), plural(cw.at(-1)!)];
    else noun = [...cw, ...noun];
    maxMods = 1;
  }

  const nounWords = new Set(noun.map((w) => singular(w)));
  const seen = new Set<string>();
  let mods: { words: string[]; prio: number; at: number; hit?: NameHit }[] = [];
  // A weapon noun that shoots a thing: the thing leads ("Bee Pistol").
  if (p.noun && p.thing && !nounWords.has(p.thing.word)) { mods.push({ words: [p.thing.word], prio: 4, at: p.thing.at }); seen.add(p.thing.word); }
  for (const h of p.hits) {
    if (p.thing && h.at <= p.thing.at && p.thing.at < h.at + h.len) continue;
    if (h === payload) continue;
    // "throws", "lobs": how it fires is in the noun already.
    if (h.typed.length === 1 && VERB_WORDS.has(h.typed[0]!)) continue;
    const prio = priority(h.entry);
    if (onlyEffects && prio < 3) continue;
    // A part that repeats the noun ("homing rockets" on a rocket launcher) adds nothing.
    if (h.typed.some((w) => nounWords.has(singular(w)))) continue;
    const words = modifier(h, nounAt >= 0 && h.at < nounAt, p.toks);
    if (!words || words.some((w) => nounWords.has(singular(w)))) continue;
    const key = words.join(' ');
    if (seen.has(key)) continue;
    seen.add(key);
    mods.push({ words, prio, at: h.at, hit: h });
  }

  // Nothing to compose from: the prompt's own words.
  if (!p.noun && !payload && !p.thing && !p.child && mods.length === 0) {
    const own = wordsName(p.toks);
    if (own) return own;
  }

  // A firing mode the noun already has ("charged" on a railgun) names the gun only when nothing else does:
  // "charged railgun that pierces walls" is a "Phase Railgun", "charged railgun" a "Charged Railgun".
  const nounKind = p.noun?.entry.apply.emitter?.kind;
  const restates = (m: { hit?: NameHit }): boolean => nounKind !== undefined && m.hit?.entry.mode === true
    && m.hit.entry.apply.emitter?.kind === nounKind;
  if (mods.some((m) => !restates(m))) mods = mods.filter((m) => !restates(m));
  const chosen = [...mods].sort((a, b) => b.prio - a.prio || a.at - b.at).slice(0, maxMods);
  const build = (): string[] => [...[...chosen].sort((a, b) => a.at - b.at).flatMap((m) => m.words), ...noun].map(title);
  let ws = build();
  while (!fits(ws) && chosen.length > 0) {
    chosen.pop();
    ws = build();
  }
  // A noun too long on its own keeps its last words.
  while (!fits(ws) && ws.length > 1) ws = ws.slice(1);
  while (ws.length > 1 && STOP.has(ws.at(-1)!.toLowerCase())) ws.pop();
  return fits(ws) ? ws.join(' ') : '';
}
