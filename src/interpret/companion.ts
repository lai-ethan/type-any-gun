// Companions typed as a new gun (round-5 judges): "pet dog", "drone", "turret", "golden retriever that
// fetches", "pet shark". The gun is then not a gun that shoots the creature: it is the creature fighting
// beside the player (a summon rule kept up all room, or a turret deployed where a beacon lands), and what
// the player holds is its caller (a whistle for a creature, a remote for a machine). The look names the
// creature (Look.companion) so the renderer can draw it. Words around it ("fetches", "fiery") still apply.
// Pure and deterministic; read by tidy.ts on a fresh gun only.

import { lookup } from './concepts/knowledge';
import { fx } from './lexicon';
import { singular } from './name';
import { normalize, type Hold, type Recipe, type Rule } from '../recipe/schema';
import type { MatchDetail } from './matcher';

export interface CompanionRead {
  kind: 'summonPet' | 'summonDrone' | 'summonTurret';
  /** The creature or machine, a plain noun ("dog", "golden retriever", "drone"). */
  creature: string;
  hold: Extract<Hold, 'whistle' | 'remote'>;
  /** The typed words the companion reading owns (taken out before the rest is read). */
  words: string[];
  /** "fetches": the pet brings pickups to the player. */
  fetch: boolean;
}

/** Words that make a creature a companion rather than a thing shot. */
const COMPANION_WORDS = new Set(['pet', 'pets', 'companion', 'companions', 'sidekick', 'sidekicks', 'familiar', 'buddy', 'buddies', 'loyal',
  'faithful', 'trusty', 'tame', 'tamed', 'trained', 'my']);
/** Phrases that say the creature acts for the player. */
const COMPANION_VERB = /\b(?:fetch(?:es|ing)?|follows?\s+me|by\s+my\s+side|guards?\s+me|protects?\s+me|helps?\s+me|fights?\s+for\s+me|good\s+(?:boy|girl)|heels?)\b/;
const FETCH = /\bfetch(?:es|ing)?\b/;
/** Machines that fight for the player by themselves. */
const MACHINES: Readonly<Record<string, { kind: CompanionRead['kind']; creature: string }>> = {
  drone: { kind: 'summonDrone', creature: 'drone' }, drones: { kind: 'summonDrone', creature: 'drone' },
  turret: { kind: 'summonTurret', creature: 'turret' }, turrets: { kind: 'summonTurret', creature: 'turret' },
  sentry: { kind: 'summonTurret', creature: 'turret' }, sentries: { kind: 'summonTurret', creature: 'turret' },
};
/** A verb that shoots or throws: the creature is then the shot ("shoots dogs"), not a companion. */
const SHOOTS = /\b(?:shoots?|fires?|firing|shooting|launch(?:es|ing)?|throws?|throwing|spits?|lobs?|hurls?|made\s+of|full\s+of)\b/;
/** Ends the companion's own words. */
const CLAUSE_END = new Set(['that', 'which', 'who', 'and', 'with', 'to', 'when', 'while', 'whenever', 'but', 'gun', 'weapon']);
const ARTICLES = new Set(['a', 'an', 'the', 'some', 'little', 'cute', 'big', 'good', 'best', 'robot', 'attack', 'combat', 'helper', 'guard',
  'add', 'adds', 'give', 'gives', 'it', 'me', 'now', 'also', 'plus', 'get', 'have', 'own', 'i', 'want', 'need']);

/** A creature the knowledge base knows (an animal), as typed. */
function creatureNoun(w: string): boolean {
  const e = lookup(w.replace(/ /g, '_'), 'n') ?? lookup(w, 'n');
  return !!e && (e.entry.chain.includes('creature') || e.entry.chain.includes('animal'));
}

/** The companion a fresh prompt names, if it names one (see the header). */
export function companionIn(text: string, d: MatchDetail): CompanionRead | undefined {
  const t = text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9\s-]/g, ' ');
  const toks = t.split(/\s+/).filter(Boolean);
  const end = toks.findIndex((w) => CLAUSE_END.has(w));
  const clause = end < 0 ? toks : toks.slice(0, end);
  // "a drone that shoots lasers", "laser drone": the machine fights for you, armed with what follows.
  const machine = clause.filter((w) => !ARTICLES.has(w) && !COMPANION_WORDS.has(w));
  const tail = machine.at(-1);
  // "drone gun", "turret launcher": a gun of those, not the machine itself.
  const gunAfter = end >= 0 && /^(?:gun|weapon)$/.test(toks[end]!);
  if (tail && Object.hasOwn(MACHINES, tail) && machine.length <= 2 && !gunAfter && !SHOOTS.test(clause.join(' '))) {
    const m = MACHINES[tail]!;
    const words = clause.filter((w) => ARTICLES.has(w) || COMPANION_WORDS.has(w) || w === tail);
    return { ...m, hold: 'remote', words, fetch: FETCH.test(t) };
  }
  if (d.archetypeFound) return undefined;
  if (SHOOTS.test(t)) return undefined;
  const head = clause.filter((w) => !ARTICLES.has(w));
  /** The companion's own words: its caller words, fillers and the creature (other words are read as usual). */
  const own = (creature: string) => clause.filter((w) => ARTICLES.has(w) || COMPANION_WORDS.has(w) || creature.split(' ').includes(singular(w)) || creature.split(' ').includes(w));
  const fetch = FETCH.test(t);
  const plain = head.filter((w) => !COMPANION_WORDS.has(w));
  const last = plain.at(-1);
  const said = head.some((w) => COMPANION_WORDS.has(w)) || COMPANION_VERB.test(t);
  if (!said) return undefined;
  // The creature: the last two words if the knowledge base knows them together, else the last word.
  let creature: string | undefined;
  if (plain.length >= 2 && creatureNoun(plain.slice(-2).join(' ')) && !creatureNoun(plain.at(-2)!)) creature = plain.slice(-2).join(' ');
  else if (last && creatureNoun(singular(last))) creature = singular(last);
  // "pet" alone is still a pet.
  if (!creature) {
    if (!head.some((w) => w === 'pet' || w === 'pets' || w === 'companion' || w === 'sidekick' || w === 'familiar')) return undefined;
    if (plain.length > 0) return undefined;
    creature = 'pet';
  }
  return { kind: 'summonPet', creature, hold: 'whistle', words: own(creature), fetch };
}

/**
 * "assault rifle with a pet cat": the creature a pet named beside a weapon is (the gun stays the weapon's).
 * Undefined when no "pet"/"companion" word comes right before a creature the knowledge base knows.
 */
export function petBeside(text: string): string | undefined {
  const m = /\b(?:pet|companion|sidekick|familiar)\s+([a-z]+)(?:\s+([a-z]+))?/.exec(text.toLowerCase());
  if (!m) return undefined;
  const two = m[2] ? `${m[1]} ${singular(m[2])}` : undefined;
  if (two && creatureNoun(two)) return two;
  return creatureNoun(singular(m[1]!)) ? singular(m[1]!) : undefined;
}

/**
 * "pistol with a drone", "shotgun with a turret": the machine named beside a weapon fights for the player
 * (a summon rule); the gun stays the weapon's. Undefined when no machine follows "with" or the machine is shot.
 */
export function machineBeside(text: string): { kind: CompanionRead['kind']; creature: string } | undefined {
  const t = text.toLowerCase();
  const m = /\b(?:with|plus|and)\s+(?:an?\s+|my\s+|some\s+|its\s+own\s+|a\s+little\s+)?(?:[a-z]+\s+)?(drones?|turrets?|sentry|sentries)\b/.exec(t);
  if (!m || SHOOTS.test(t.slice(0, m.index))) return undefined;
  // "with drone ammo", "with a turret mode": the word describes the gun, not a machine beside it.
  if (/^\s*(?:ammo|rounds?|bullets?|shots?|mode|gun|launcher)\b/.test(t.slice(m.index + m[0].length))) return undefined;
  return MACHINES[m[1]!];
}

const title = (s: string) => s.split(/[ -]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/**
 * The companion gun: `rest` is the reading of the other words (typed effects, colours), or null. Its rules
 * stay (a "fiery pet dog" still burns on hit); the thing it would have shot does not.
 */
export function companionGun(c: CompanionRead, rest: Recipe | null, whole?: Recipe): Recipe {
  const base = rest ?? normalize({});
  const SUMMONS = ['summonPet', 'summonDrone', 'summonTurret'];
  // "a turret that deploys when I reload": a typed moment to call it (read with the whole text) keeps that moment.
  const when = [...new Set([...(rest?.rules ?? []), ...(whole?.rules ?? [])]
    .filter((x) => x.effect.kind === c.kind && !['onRoomStart', 'onFire', 'onHit', 'onExpire', 'always'].includes(x.trigger)).map((x) => x.trigger))];
  // What the rest read for "deploys" at that moment is the companion's arrival, not a spawn of its own.
  const typed: Rule[] = (rest?.rules ?? []).filter((x) => x.of === undefined && !SUMMONS.includes(x.effect.kind)
    && !(x.effect.kind === 'spawn' && when.includes(x.trigger)));
  // It joins the player at the start of each room (the sim keeps it up), or when the typed moment comes.
  const summon: Rule[] = (when.length > 0 ? when : ['onRoomStart' as const]).map((t) => fx(c.kind, t, { power: 0.6, durationS: 10 }));
  const fetch: Rule[] = c.fetch ? [fx('magnet', 'always', { durationS: 3, radius: 8 })] : [];
  const rules = [...summon, ...fetch, ...typed].slice(0, 8);
  const flight = base.projectile.flight.filter((f) => f !== 'sticky');
  // "a drone that shoots lasers": a weapon named with it is what the caller itself fires.
  const armed = rest?.cls !== undefined;
  const r = normalize({
    ...base,
    emitter: armed ? base.emitter : { ...base.emitter, kind: 'single', rate: 2, count: 1, spreadDeg: 0, magazine: 8, reloadS: 1.4, kick: 0.05 },
    projectile: armed ? { ...base.projectile, glyph: '', model: undefined, thing: undefined, ...(base.projectile.shape === 'glyph' ? { shape: 'sphere' } : {}) }
      : { ...base.projectile, shape: 'sphere', glyph: '', model: undefined, thing: undefined, size: 0.08,
        speed: 60, gravity: 0, lifeS: 1.5, damage: 6, flight: flight.length > 0 ? flight : ['straight'] },
    rules,
    look: { ...base.look, name: `${title(c.creature)} ${c.hold === 'whistle' ? 'Whistle' : 'Remote'}`, hold: c.hold, companion: c.creature,
      body: 'pistol', sound: c.hold === 'whistle' ? 'chime' : 'zap', recoil: 'none', ...(c.hold === 'whistle' ? { trail: 'notes' } : {}) },
  });
  delete r.cls;
  return r;
}
