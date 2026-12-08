// Negation (the owner: nothing typed is silently ignored, and a "not" is never read as the thing it negates).
// "not / no / never / without / doesn't / does not / isn't / non- / instead of / rather than / but not" negate the
// word or phrase after them, up to the next comma, full stop or joining word (and, but, or, with, that ...):
//   - a negated weapon or thing is not built and never the base ("not a pistol, a bazooka" is a bazooka);
//   - a negated effect is not built, not even as the weapon's own ("a bazooka that doesn't explode" does not explode);
//   - a negation with a real opposite the reader already builds ("no recoil", "no reload", "no spread", "no bullet
//     drop", "never misses", "never runs out") is left to the reader.
// The negated words are blanked out of the text before it is read (same length, so every row keeps its place), and
// said on a row of their own: "NO EXPLODE · NOT BUILT", "NOT PISTOL · NOT BUILT". Pure.

import type { Recipe } from '../recipe/schema';
import type { ReadSpan } from './readback';
import { ASK, ASK_FLIGHT, THING } from './allow';
import { ARCHETYPES, GUN_WORDS } from './lexicon';

export interface Negated {
  /** Where the negation and what it negates are, in the text read. */
  start: number; end: number;
  /** The negated words ("a pistol", "explode"). */
  words: string;
  /** The effect units it takes away ("explode", "flight:homing"). */
  units: string[];
  /** How its row says it ("NO EXPLODE · NOT BUILT"). */
  say: string;
}

const NEGATOR = String.raw`(?:not|no|never|without|doesn'?t|does\s+not|don'?t|do\s+not|isn'?t|is\s+not|aren'?t|are\s+not|won'?t|will\s+not|can'?t|cannot|shouldn'?t|minus|except|instead\s+of|rather\s+than|non(?=[\s-]))`;
/** Where a negated phrase ends. */
const STOP = /[,.;!?]|\b(?:and|but|or|plus|with|that|which|who|so|then|nor|also|while|when|instead|it|its|it's|just|only|rather|actually|except|i|i'd|i'll|im|i'm)\b/i;
/** Negations with a real opposite the reader builds itself. */
const OPPOSITE = /^(?:(?:a|any|the|more|much)\s+)?(?:recoil|kick|knockback\s+on\s+me|reload\w*|need\w*\s+to\s+reload|spread|bullet\s+drop|drop|gravity|falloff|miss\w*|cooldown|delay|wind[\s-]?up|run\w*\s+out|ammo\s+limits?|limits?|sound|noise|muzzle\s+flash|flash|smoke|mercy|stop\w*|end|charge\s+time|waiting|jam\w*|overheat\w*|wait\w*)\b/i;
/** Words that say nothing of their own in a negated phrase. */
const ARTICLE = /^(?:a|an|the|any|some|one|ever|even|really|actually|it|to|be|have|has|need|needs|needing|do|does|got|gotta)$/i;

/** A word read as an effect unit's asking word or thing. */
function unitsIn(words: string): string[] {
  const out: string[] = [];
  for (const [u, re] of Object.entries(ASK)) if (new RegExp(re.source, 'i').test(words)) out.push(u);
  for (const [f, re] of Object.entries(ASK_FLIGHT)) if (new RegExp(re.source, 'i').test(words)) out.push(`flight:${f}`);
  for (const [u, re] of Object.entries(THING)) if (!u.startsWith('flight:') && new RegExp(re.source, 'i').test(words) && !out.includes(u)) out.push(u);
  // A spawn or a critter is no ask of its own in a negation ("doesn't fire bullets").
  return out.filter((u) => u !== 'spawn' && u !== 'critter');
}

/** Weapon nouns (single words, and the two-word phrases a negation keeps whole: "rocket launcher", "water gun"). */
const WEAPON_ONE: ReadonlySet<string> = new Set([
  ...ARCHETYPES.flatMap((a) => a.phrases).filter((p) => !p.includes(' ')),
  ...GUN_WORDS, 'sword', 'hammer', 'axe', 'dagger', 'knife', 'katana', 'spear', 'mace', 'club', 'bat', 'whip', 'scythe', 'blade',
  'launcher', 'thrower', 'blaster', 'cannon', 'crossbow', 'bow', 'chaingun', 'bazooka', 'pistol', 'rifle', 'shotgun', 'smg', 'uzi',
]);
const WEAPON_TWO: ReadonlySet<string> = new Set(ARCHETYPES.flatMap((a) => a.phrases).filter((p) => p.split(' ').length === 2));
const sing = (w: string): string => w.replace(/(?:(?<=[sxz]|ch|sh)es|(?<!s)s)$/, '');
/** True when `w` is a weapon noun ("pistol", "shotguns", "gun"). */
export function isWeaponNoun(w: string): boolean {
  const x = w.toLowerCase();
  return WEAPON_ONE.has(x) || WEAPON_ONE.has(sing(x));
}
/** True when "a b" is one weapon noun ("rocket launcher", "water gun", "sniper rifles"). */
function weaponPair(a: string, b: string): boolean {
  const x = a.toLowerCase(), y = b.toLowerCase();
  return WEAPON_TWO.has(`${x} ${y}`) || WEAPON_TWO.has(`${x} ${sing(y)}`) || WEAPON_TWO.has(`${sing(x)} ${sing(y)}`);
}
/** Describing words a negated noun phrase may carry before its noun ("not a big pistol"). */
const ADJECTIVE = new RegExp(String.raw`^(?:big|bigger|huge|giant|large|massive|enormous|tiny|small|little|mini|fast|faster|slow|slower|quick|rapid|`
  + String.raw`heavy|light|long|short|old|new|normal|regular|plain|basic|boring|stupid|dumb|lame|weak|cheap|toy|real|cool|pretty|shiny|nice|`
  + String.raw`red|blue|green|yellow|orange|purple|pink|black|white|grey|gray|brown|gold|golden|silver|rusty|ugly|default|standard|starter|silly)$`, 'i');
/** Words that start the next noun phrase: the negated one ends before them ("not a pistol a bazooka"). */
const NEXT_PHRASE = /^(?:a|an|the|my|some|one)$/i;
/** Words a negation reaches past before what it negates ("don't want a pistol", "doesn't shoot fire"). */
const LEAD = /^(?:want|wanna|like|need|use|using|give|make|me|it|to|be|have|has|shoot|shoots|fire|fires|launch|launches|throw|throws|spit|spits|really|even|ever|actually|got|gotta)$/i;
/** After a negated effect: the trigger it was said with ("doesn't explode on impact"). */
const TRIGGER_TAIL = /^(?:on|upon|when|at)\s+(?:impact|hit|contact|death|kill|landing|touch)\b/i;

/**
 * The words one negation negates, from `rest` (the text after the negator, up to the next stop): one noun phrase
 * (determiner, describing words, ONE noun, or a two-word weapon noun) or one effect word, and no further. A weapon
 * noun after a negated noun ("no bees shotgun") is kept. Returns the length of `rest` the negation takes.
 */
function scopeOf(rest: string, verbs: boolean): number {
  const toks = [...rest.matchAll(/\S+/g)].map((m) => ({ w: m[0].toLowerCase().replace(/[^a-z0-9'-]/g, ''), s: m.index!, e: m.index! + m[0].length }));
  let i = 0;
  // Leading articles and verbs (only while something follows them).
  while (i < toks.length - 1 && (ARTICLE.test(toks[i]!.w) || /^(?:more|much|longer|extra)$/.test(toks[i]!.w) || (verbs && LEAD.test(toks[i]!.w) && !isWeaponNoun(toks[i + 1]!.w)))) i++;
  let end = -1;
  let prep = false;
  for (; i < toks.length; i++) {
    const t = toks[i]!;
    // "instead of at my feet": a place said with its preposition is one phrase.
    if (end < 0 && /^(?:at|on|in|near|under|by|from|into|onto|over|behind|around|inside|towards?)$/.test(t.w) && toks[i + 1]) { end = t.e; prep = true; continue; }
    if (prep && /^(?:my|your|the|a|an|his|her|their|our)$/.test(t.w)) { end = t.e; continue; }
    prep = false;
    if (end >= 0 && (NEXT_PHRASE.test(t.w) || ARTICLE.test(t.w))) break;
    const next = toks[i + 1];
    end = t.e;
    if (next && weaponPair(t.w, next.w)) { end = next.e; break; }
    // An effect word is all that is negated ("not fire just water gun", "no explosive shotgun").
    if (unitsIn(t.w).length > 0) break;
    // A describing word goes on to its noun, if one follows; anything else is the noun.
    if (!ADJECTIVE.test(t.w) || !next || NEXT_PHRASE.test(next.w)) break;
  }
  if (end < 0) return rest.trimEnd().length;
  const tail = TRIGGER_TAIL.exec(rest.slice(end).trimStart());
  if (tail) end = rest.length - rest.slice(end).trimStart().length + tail[0].length;
  return end;
}

/** The negations in `text`, and the text with what they negate blanked out. */
export function readNegations(text: string): { text: string; negs: Negated[] } {
  const negs: Negated[] = [];
  let out = text;
  const re = new RegExp(String.raw`\b${NEGATOR}\b[\s-]*`, 'gi');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const neg = m[0];
    const at = m.index + neg.length;
    if (negs.some((n) => m!.index < n.end)) continue;
    let rest = text.slice(at);
    // "non" negates one word; the rest one noun phrase or one effect word, up to the next stop at most.
    if (/^non/i.test(neg.trim())) rest = /^\S+/.exec(rest)?.[0] ?? '';
    else {
      const stop = STOP.exec(rest);
      rest = stop ? rest.slice(0, stop.index) : rest;
      const opp = OPPOSITE.test(rest.trim()) || OPPOSITE.test(rest.trim().split(/\s+/).filter((w, i, all) => !(ARTICLE.test(w) && all.slice(0, i).every((x) => ARTICLE.test(x)))).join(' '));
      if (opp) continue;
      rest = rest.slice(0, scopeOf(rest, !/^(?:no|without|minus|except|instead\s+of|rather\s+than)$/i.test(neg.trim())));
    }
    const phrase = rest.trimEnd();
    const bare = phrase.split(/\s+/).filter((w, i, all) => !(ARTICLE.test(w) && all.slice(0, i).every((x) => ARTICLE.test(x)))).join(' ');
    if (phrase === '' || OPPOSITE.test(phrase) || OPPOSITE.test(bare)) continue;
    const said = phrase.split(/\s+/).filter((w) => !ARTICLE.test(w) && !LEAD.test(w) || phrase.split(/\s+/).length === 1);
    if (said.length === 0) continue;
    const end = at + phrase.length;
    // A weapon negated takes away no effect of the gun kept ("no rocket launcher, a pistol").
    const last = said.at(-1)!, before = said.at(-2);
    const weapon = isWeaponNoun(last) || (before !== undefined && weaponPair(before, last));
    const units = weapon ? [] : unitsIn(said.join(' '));
    const words = said.join(' ').toUpperCase().replace(/[^A-Z0-9' -]/g, '');
    // A verb negated is an effect said "NO EXPLODE"; a thing or a weapon "NOT PISTOL".
    const say = `${units.length > 0 ? 'NO' : 'NOT'} ${words} · NOT BUILT`;
    negs.push({ start: m.index, end, words: said.join(' '), units, say });
    out = out.slice(0, m.index) + ' '.repeat(end - m.index) + out.slice(end);
    re.lastIndex = end;
  }
  return { text: out, negs };
}

/** `r` without the negated effects, even a weapon's own (a bazooka that doesn't explode). */
export function withoutNegated(r: Recipe, negs: readonly Negated[]): Recipe {
  const units = new Set(negs.flatMap((n) => n.units));
  if (units.size === 0) return r;
  const kindOf = (k: string) => (k === 'explode' ? ['explode', 'corpseExplode'] : [k]);
  const gone = new Set([...units].filter((u) => !u.startsWith('flight:')).flatMap(kindOf));
  const rules = r.rules.filter((x) => !gone.has(x.effect.kind) && !(x.effect.kind === 'spawn' && gone.has('explode') && (x.effect.child?.rules ?? []).every((y) => y.effect.kind === 'explode')));
  const flight = r.projectile.flight.filter((f) => !units.has(`flight:${f}`) && !(f === 'bouncing' && units.has('ricochet')));
  if (rules.length === r.rules.length && flight.length === r.projectile.flight.length) return r;
  return { ...r, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
}

/** The readback with a row for each negation (replacing whatever rows fell inside it). */
export function negatedRows(rows: readonly ReadSpan[], negs: readonly Negated[], typed: string): ReadSpan[] {
  if (negs.length === 0) return [...rows];
  const kept = rows.filter((x) => !negs.some((n) => x.start >= n.start && x.end <= n.end));
  for (const n of negs) kept.push({ text: typed.slice(n.start, n.end), start: n.start, end: n.end, status: 'merged', became: n.say });
  return kept.sort((a, b) => a.start - b.start);
}
