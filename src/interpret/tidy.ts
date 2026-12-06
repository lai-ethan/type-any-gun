// Tidy: the last word on a new gun's reading (round-3 typing judge). Runs after the matcher and the
// concept engine on a fresh gun (never an edit), and only removes what the player did not say or fixes
// what they said that the readers dropped:
//   - slang that only means "for real" ("fr fr no cap") is not read at all (stripSlang, before anything);
//   - a thing's own effects: at most THING_MAX, and none of the odd statuses (freeze, charm, blind, mark,
//     glue …) next to an effect the player typed ("banana boomerang that explodes" does not also freeze);
//   - "X made of Y": X's shape with Y's effects only ("a fish made of bees" stings, it does not shove);
//   - look words on the gun itself ("huge glowing silenced pistol") set the look as the edits do;
//   - names: no verbs ("Toaster Shoots"), no look words, a big idea named for itself ("Meteor Shower");
//   - a party gun is a light hitter ("confetti cannon"); mines thrown out fly out.
import { LIMITS, normalize, type Recipe, type Rule } from '../recipe/schema';
import { fx } from './lexicon';
import type { MatchDetail } from './matcher';

/**
 * Kinds of effect a thing brings by itself, at most. Three, not two: the owner's poop launcher glues,
 * leaves a puddle and stinks. Odd statuses only while the thing has at most ODD_MAX kinds in all.
 */
export const THING_MAX = 3;
export const ODD_MAX = 2;
/** Statuses a thing's own reading reaches for that rarely fit the thing; dropped next to a typed effect. */
const ODD: ReadonlySet<string> = new Set(['freeze', 'charm', 'blind', 'mark', 'confuse', 'polymorph', 'shrink', 'grow',
  'swap', 'teleport', 'stunDance']);

const DRONE_RE = /^(?:an?\s+|my\s+)?(?:combat\s+|attack\s+|helper\s+)?drones?$/i;
const BOMB_RE = /\b(?:nukes?|nuclear|atom(?:ic)?\s+bombs?|h[- ]bombs?)\b/i;
const SLANG_RE = /\b(?:fr\s*fr|fr|no\s+cap|on\s+god|ong|deadass|lowkey|highkey|ngl|tbh|bruh|istg|frfr)\b/gi;
/** Text with slang that only says "for real" taken out (kept the same length of words otherwise). */
export function stripSlang(text: string): string {
  return text.replace(SLANG_RE, ' ').replace(/\s{2,}/g, ' ').trim();
}

const GLOW_RE = /\b(?:glowing|glowy|glows|luminous|glow[- ]in[- ]the[- ]dark)\b/i;
const SILENT_RE = /\b(?:silent|silenced|suppressed)\b/i;
const NOT_THE_GUN = String.raw`(?!\s+(?:bullets?|shots?|rounds?|projectiles?|balls?|explosions?|blasts?|magazines?|mags?|clips?|damage|ammo|bees|arrows?|rockets?|missiles?))`;
const BIG_RE = new RegExp(String.raw`^(?:an?\s+)?(?:\w+\s+){0,2}?(?:huge|giant|massive|enormous|gigantic|colossal)\b${NOT_THE_GUN}`, 'i');
const SMALL_RE = new RegExp(String.raw`^(?:an?\s+)?(?:\w+\s+){0,2}?(?:tiny|mini|miniature|itty[- ]bitty)\b${NOT_THE_GUN}`, 'i');
const BIG_SCALE = 1.5;
const SMALL_SCALE = 0.7;
/** Words a look word puts in a name; the look itself says them. */
const LOOK_NAME = /^(?:glowing|glowy|luminous|silenced|silent|suppressed|huge|giant|massive|enormous|gigantic|colossal|tiny|mini)$/i;
/** Verbs and edit words that are never part of a name. */
const VERB_NAME = /^(?:shoots?|fires|firing|shooting|launches|throws|add|adds|make|makes|with)$/i;
/** Big ideas named for themselves. */
const IDEA_NAMES: readonly [RegExp, string][] = [
  [/\bmeteor\s+showers?\b/i, 'Meteor Shower'], [/\bblack\s+holes?\b/i, 'Black Hole'], [/\bconfetti\s+cannons?\b/i, 'Confetti Cannon'],
];
/** A party gun's shot: never harder than this. */
const PARTY_DAMAGE = 6;
const MADE_OF_RE = /^(?:an?\s+|the\s+)?([a-z]+)\s+made\s+(?:out\s+)?(?:of|from)\s+([a-z]+(?:\s+[a-z]+)?)\s*$/i;
const MINES_OUT_RE = /\b(?:mines?|landmines?)\s+(?:at\s+(?:a\s+)?(?:range|distance)|far\s+away|i\s+can\s+throw)\b/i;
/** A mine thrown out flies at least this fast. */
const THROWN_SPEED = 18;

type Read = (text: string) => Promise<MatchDetail>;
/** Nesting depth of the tidy pass's own readings: they never read again (no loop through a typo'd noun). */
let depth = 0;
async function nested<T>(f: () => Promise<T>): Promise<T> {
  depth++;
  try { return await f(); } finally { depth--; }
}

/** The thing's own effects, trimmed (see the header). Typed effects and the weapon's own are kept. */
export function trimThingRules(rules: readonly Rule[], text = ''): Rule[] {
  const typed = rules.some((r) => r.of === undefined);
  let things = rules.filter((r) => r.of === 'thing' && !(typed && ODD.has(r.effect.kind)));
  // A bomb's blast is not glue, whatever its goo looks like.
  if (BOMB_RE.test(text)) things = things.filter((r) => r.effect.kind !== 'glue');
  // Counted by kind (a blast on hit and on landing is one effect): odd statuses go first past ODD_MAX
  // kinds, and nothing past THING_MAX.
  const kinds = [...new Set(things.map((r) => r.effect.kind))];
  const plain = kinds.filter((k) => !ODD.has(k));
  const odd = kinds.filter((k) => ODD.has(k));
  const keep = new Set([...plain, ...odd.slice(0, Math.max(0, ODD_MAX - plain.length))].slice(0, THING_MAX));
  return rules.filter((r) => r.of !== 'thing' || (things.includes(r) && keep.has(r.effect.kind)));
}

/** The tidy pass on a fresh gun's reading (see the header). Never throws past its caller's try. */
export async function tidyNew(text: string, d: MatchDetail, read: Read): Promise<MatchDetail> {
  const t = text.trim();
  let r: Recipe = { ...d.recipe, rules: trimThingRules(d.recipe.rules, t) };

  // "anvil cannon": a thing before a weapon noun that the readers dropped is the weapon's shot.
  const nouns = d.heard?.archetype ?? [];
  if (d.archetypeFound && r.rules.length === 0 && r.projectile.model === undefined && nouns.length > 0 && depth === 0) {
    const all = t.toLowerCase().split(/\s+/);
    const rest = all.filter((w) => !nouns.includes(w) && !/^(?:an?|the)$/.test(w)).join(' ');
    // Only a reading of fewer words, once (a typo'd noun, "pistl", is not in `nouns` as typed).
    if (/^[a-z]+(?: [a-z]+)?$/.test(rest) && rest.split(' ').length < all.length) {
      const thing = (await nested(() => read(rest))).recipe;
      if (thing.projectile.model !== undefined && thing.rules.length > 0) {
        r = { ...r, rules: thing.rules.map((x) => ({ ...x, of: 'thing' as const })),
          projectile: { ...r.projectile, model: thing.projectile.model, shape: thing.projectile.shape, glyph: thing.projectile.glyph } };
      }
    }
  }

  // X made of Y: X's shape, Y's effects (and what the player typed).
  const m = MADE_OF_RE.exec(t);
  if (m && r.emitter.kind !== 'melee' && depth === 0) {
    const y = (await nested(() => read(m[2]!))).recipe;
    const ys = new Set(y.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
    const rules = r.rules.filter((x) => x.of !== 'thing' || ys.has(`${x.trigger}:${x.effect.kind}`));
    for (const x of y.rules) {
      if (rules.length >= LIMITS.maxRules) break;
      if (!rules.some((z) => z.trigger === x.trigger && z.effect.kind === x.effect.kind)) rules.push({ ...x, of: 'thing' });
    }
    r = { ...r, rules };
  }

  // A drone on its own is a drone that fights for you ("shoots drones" stays a drone shot).
  if (DRONE_RE.test(t) && !r.rules.some((x) => x.effect.kind === 'summonDrone') && r.rules.length < LIMITS.maxRules) {
    r = { ...r, rules: [...r.rules, fx('summonDrone', 'onRoomStart', { durationS: 20 })] };
  }

  // Look words on the gun itself, as the edits set them.
  const look = { ...r.look };
  if (GLOW_RE.test(t)) { look.glow = 1; look.trail = look.trail ?? 'sparkle'; }
  if (SILENT_RE.test(t)) { look.silent = 1; look.sound = 'pew'; if (look.recoil === 'heavy') look.recoil = 'snap'; }
  if (BIG_RE.test(t)) look.scale = Math.min(LIMITS.scale[1], BIG_SCALE);
  else if (SMALL_RE.test(t)) look.scale = Math.max(LIMITS.scale[0], SMALL_SCALE);

  // The name: no verbs, no look words, a big idea by its own name.
  const ws = look.name.split(' ').filter((w) => w !== '');
  const kept = ws.filter((w) => !VERB_NAME.test(w) && !LOOK_NAME.test(w));
  if (kept.length > 0) look.name = kept.join(' ');
  const idea = IDEA_NAMES.find(([re]) => re.test(t));
  if (idea && !look.name.includes(idea[1])) look.name = idea[1];
  r = { ...r, look };

  // A party gun hits softly; a mine thrown out flies out.
  if (r.rules.some((x) => x.effect.kind === 'confetti') && !/\b(?:damage|deadly|lethal|powerful|strong)\b/i.test(t)) {
    r = { ...r, projectile: { ...r.projectile, damage: Math.min(r.projectile.damage, PARTY_DAMAGE) } };
  }
  if (MINES_OUT_RE.test(t)) {
    const { trap: _trap, ...emitter } = r.emitter;
    r = { ...r, emitter, projectile: { ...r.projectile, speed: Math.max(r.projectile.speed, THROWN_SPEED) } };
  }
  return { ...d, recipe: normalize(r) };
}
