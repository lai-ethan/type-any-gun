// What the gun in the hand looks like, read from the words: the weapon class as a silhouette
// (Look.frame), how many barrels it has (Look.barrels), the attachments typed (Look.attach), the
// thing the gun IS when it is a thing ("rubber duck cannon", "vacuum gun": Look.object), and whether
// its colours were typed (Look.paint). The renderer (game/render/gunframes.ts) draws exactly these.
//
// An edit starts from the gun before it: "make it a sniper" swaps the frame, "add 3 more barrels"
// adds three, "remove the scope" takes it off; anything the words do not touch stays. "Add 3 more
// barrels" also fires three more shots a pull (the count typed is the count built).
// Pure and deterministic.

import { AREA_KINDS, normalize, type Attach, type Frame, type Look, type Recipe } from '../recipe/schema';
import { thingOnly } from './oneeffect';

/** Weapon nouns and the frame each is drawn as, most specific first (a match hides its words from later ones). */
const FRAMES: readonly (readonly [RegExp, Frame])[] = [
  [/\b(?:double|twin|two)[\s-]*barrel(?:l?ed|s)?(?:\s+shot\s*guns?)?\b|\bsaw(?:ed|n)[\s-]*off(?:\s+shot\s*guns?)?\b|\bcoach\s+guns?\b|\bboom\s*sticks?\b|\bover[\s-]*(?:and[\s-]*)?under\b|\bbreak[\s-]*action\b/g, 'double'],
  [/\bbolt[\s-]*action(?:\s+rifles?)?\b|\bhunting\s+rifles?\b|\bmuskets?\b|\blever[\s-]*action(?:\s+rifles?)?\b|\bwinchesters?\b|\bbolt\s+rifles?\b/g, 'bolt'],
  [/\bsnipers?(?:\s+rifles?)?\b|\bmarksman(?:\s+rifles?)?\b|\banti[\s-]*materi[ae]l(?:\s+rifles?)?\b|\bdmr\b|\blong\s*rifles?\b|\bscoped\s+rifles?\b/g, 'sniper'],
  [/\bmini[\s-]*guns?\b|\bgatlings?(?:\s+guns?)?\b|\bchain\s*guns?\b|\brotary\s+(?:guns?|cannons?)\b|\bvulcans?\b/g, 'minigun'],
  [/\bsmgs?\b|\buzis?\b|\bsub[\s-]*machine(?:\s*guns?)?\b|\btommy\s*guns?\b|\bmachine\s+pistols?\b|\bmp5s?\b|\bp90s?\b|\bmac[\s-]*10s?\b/g, 'smg'],
  [/\brevolvers?\b|\bsix[\s-]*shooters?\b|\bmagnums?\b|\bpeacemakers?\b|\bhand\s*cannons?\b|\bsix[\s-]*guns?\b/g, 'revolver'],
  [/\bcross[\s-]*bows?\b|\barbalests?\b/g, 'crossbow'],
  [/\bflame[\s-]*throwers?\b|\bflamers?\b|\bnapalm\s+throwers?\b|\bblow\s*torch(?:es)?\b|\bfire\s*hoses?\b|\bflame\s+guns?\b/g, 'flamer'],
  [/\b(?:rocket|grenade|missile|rpg|bomb)\s+launchers?\b|\blaunchers?\b|\bbazookas?\b|\brpgs?\b|\bmortars?\b|\bcannons?\b|\bhowitzers?\b|\bartillery\b/g, 'launcher'],
  [/\bpump(?:[\s-]*action)?(?:\s+shot\s*guns?)?\b|\bscatter\s*guns?\b|\bblunderbuss(?:es)?\b|\bshot\s*guns?\b|\bscatterguns?\b/g, 'pump'],
  [/\bassault\s+rifles?\b|\bbattle\s+rifles?\b|\bak[\s-]*47s?\b|\bm16s?\b|\bm4s?\b|\bar[\s-]*15s?\b|\bcarbines?\b|\bmachine\s*guns?\b|\blmgs?\b|\bburst\s+rifles?\b|\brifles?\b/g, 'rifle'],
  [/\b(?:long|short|compound|recurve|hunting)?\s*bows?\b(?![\s-]*ties?\b)/g, 'bow'],
  [/\bstaffs?\b|\bstaves\b|\bscept(?:er|re)s?\b|\bquarterstaffs?\b/g, 'staff'],
  [/\bwands?\b/g, 'wand'],
  [/\bpistols?\b|\bhand\s*guns?\b|\bderringers?\b|\bglocks?\b|\bsidearms?\b|\bflintlocks?\b|\bberettas?\b/g, 'pistol'],
];
/** Barrels each frame has of its own. */
export const FRAME_BARRELS: Readonly<Record<Frame, number>> = {
  pistol: 1, revolver: 1, smg: 1, rifle: 1, bolt: 1, sniper: 1, shotgun: 1, double: 2, pump: 1, minigun: 6, launcher: 1,
  bow: 1, crossbow: 1, flamer: 1, staff: 1, wand: 1,
};

/** Verbs after which a weapon noun is what is shot, not the gun ("a shotgun that fires smaller rocket launchers"). */
const SHOT_VERB = /\b(?:fires|firing|shoots|shooting|launches|throws|spits|spawns|lobs|made\s+of|full\s+of)\b|(?<=\b(?:that|which|to|and|can|will|it|i|you)\s+)(?:fire|shoot|launch|throw|spit|spawn|lob)\b/;

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, another: 1, single: 1, two: 2, double: 2, twin: 2, three: 3, triple: 3, four: 4, quad: 4,
  quadruple: 4, five: 5, six: 6, seven: 7, eight: 8 };
const num = (w: string | undefined): number | undefined => (w === undefined ? undefined : /^\d+$/.test(w) ? Number(w) : NUM[w]);
const N = String.raw`(\d+|a|an|one|two|three|four|five|six|seven|eight|another|single|double|twin|triple|quad|quadruple)`;
const MORE_BARRELS = new RegExp(String.raw`\b(?:add(?:s|ed)?\s+|give\s+it\s+|with\s+|plus\s+)?${N}\s+(?:more|extra|additional|new)\s+barrels?\b|\b(?:add(?:s)?|give\s+it|attach)\s+${N}\s+barrels?\b|\banother\s+barrel\b|\b(?:an?\s+)?(?:extra|second|third|additional)\s+barrels?\b|\bmore\s+barrels\b`, 'g');
const SET_BARRELS = new RegExp(String.raw`\b(\d+|one|two|three|four|five|six|seven|eight|single|double|twin|triple|quad|quadruple)[\s-]*barrel(?:l?ed|s)?\b`, 'g');
const LESS_BARRELS = /\b(?:remove|take\s+off|lose|drop)\s+(?:a|one|the\s+extra|an?\s+extra)\s+barrels?\b|\bfewer\s+barrels\b|\bone\s+less\s+barrel\b/;

const ATTACH_RE: readonly (readonly [Attach, RegExp])[] = [
  ['scope', /\b(?:scope[sd]?|sniper\s+scopes?|optics?|red\s+dots?|holo(?:graphic)?\s+sights?|reflex\s+sights?|telescopic\s+sights?|crosshairs?)\b/],
  ['drum', /\bdrum(?:\s*(?:mags?|magazines?|fed))?\b|\bextended\s+mag(?:azine)?s?\b|\b(?:big|bigger|huge|giant)\s+mag(?:azine)?s?\b/],
  ['bayonet', /\bbayonets?\b/],
  ['silencer', /\bsilencers?\b|\bsuppress(?:or|ors|ed)\b|\bsilenced\b|\bsilent\b|\bquiet\b/],
  ['laser', /\blaser[\s-]*(?:sights?|pointers?|dots?|sighted)\b/],
];
const ATTACH_WORD: Record<Attach, string> = {
  scope: String.raw`scopes?|optics?|red\s+dot`, drum: String.raw`drums?(?:\s+mag(?:azine)?)?`, bayonet: 'bayonets?',
  silencer: String.raw`silencers?|suppressors?`, laser: String.raw`laser(?:\s+sight)?`,
};
const NEG = String.raw`(?:remove|removes|no|without|take\s+off|lose|ditch|drop|get\s+rid\s+of|minus)\s+(?:the\s+|a\s+|an\s+|its\s+|it'?s\s+)?`;

/**
 * Things a gun can BE (drawn as that thing with a barrel: game/render/gunframes.ts OBJECT_GUNS and the shot
 * models): the noun right before a gun word, or the whole gun when no weapon is named.
 */
const OBJECT_NOUNS: readonly (readonly [RegExp, string])[] = [
  [/\bvacuum(?:\s+cleaner)?s?\b|\bhoovers?\b|\bleaf\s+blowers?\b|\bdust\s*busters?\b/, 'vacuum'],
  [/\bmirrors?\b|\blooking\s+glass\b/, 'mirror'],
  [/\bumbrellas?\b|\bparasols?\b/, 'umbrella'],
  [/\bguitars?\b/, 'guitar'], [/\bbanjos?\b/, 'banjo'], [/\bukuleles?\b|\bukes?\b/, 'ukulele'], [/\bviolins?\b|\bfiddles?\b/, 'violin'],
  [/\bhair\s*dryers?\b|\bhair\s*driers?\b|\bblow\s*dryers?\b/, 'hair dryer'],
  [/\bteapots?\b|\bkettles?\b/, 'teapot'],
  [/\btrumpets?\b|\btubas?\b|\bsaxophones?\b|\bhorns?\b(?=\s+(?:gun|cannon|blaster))/, 'trumpet'],
  [/\btoasters?\b/, 'toaster'],
];

/** Typed colours as the hand shows them (the last one typed wins; secondary is a darker shade). */
const COLOUR_HEX: readonly (readonly [RegExp, string, string])[] = [
  [/\b(?:red|crimson|scarlet)\b/g, '#e0262b', '#7a1012'], [/\b(?:blue|azure|navy|cobalt)\b/g, '#2f6bff', '#16307a'],
  [/\b(?:green|emerald|lime)\b/g, '#2fbf4a', '#145a22'], [/\b(?:purple|violet|lavender|magenta)\b/g, '#8b3dff', '#3e1580'],
  [/\b(?:pink|hot\s+pink)\b/g, '#ff5aa8', '#8a2050'], [/\b(?:orange|amber|tangerine)\b/g, '#ff8a1f', '#8a4200'],
  [/\b(?:yellow)\b/g, '#ffe032', '#8a7400'], [/\b(?:black|jet\s+black|onyx)\b/g, '#1a1a1a', '#3a3a3a'],
  [/\b(?:white|ivory)\b/g, '#f5f5f5', '#b8b8b8'], [/\b(?:silver|chrome)\b/g, '#c0c4cc', '#6b7280'],
  [/\b(?:gold|golden)\b/g, '#ffc83d', '#8a5a00'], [/\b(?:brown|bronze|copper)\b/g, '#8b5a2b', '#c9853f'],
  [/\b(?:brass)\b/g, '#c9a03a', '#5a3d1e'], [/\b(?:grey|gray|gunmetal)\b/g, '#6b7280', '#9ca3af'],
  [/\b(?:cyan|teal|turquoise)\b/g, '#19d3c5', '#0a6a62'], [/\brainbow\b/g, '#ff3b3b', '#3bb0ff'],
];
/** The colour typed last, or undefined. */
export function typedColour(text: string): { primary: string; secondary: string } | undefined {
  let best: { at: number; primary: string; secondary: string } | undefined;
  for (const [re, primary, secondary] of COLOUR_HEX) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      // "not red", "no more black": a colour taken away is not the colour asked for.
      if (/\b(?:not|no|without|remove)\s+(?:more\s+)?$/.test(text.slice(Math.max(0, m.index! - 14), m.index!))) continue;
      // "black hole", "white noise", "red dot sight": a thing's name, not the gun's colour.
      if (/^\s*(?:holes?|noise|dot|dwarfs?|giants?)\b/.test(text.slice(m.index! + m[0].length))) continue;
      if (!best || m.index! > best.at) best = { at: m.index!, primary, secondary };
    }
  }
  return best ? { primary: best.primary, secondary: best.secondary } : undefined;
}
const SAW_RE = /\b(?:saw\s*blades?|sawblades?|buzz\s*saws?|circular\s+saws?|saws?)\b/;
const COUNT_NAMES: Record<number, string> = { 2: 'Twin', 3: 'Triple', 4: 'Quad', 5: 'Penta', 6: 'Hexa', 7: 'Septa', 8: 'Octo' };


const UNDO = /^\s*(?:undo|revert|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|back\s+to\s+|ctrl\s*z)/;

/** The weapon frame the words name (the first weapon noun that is not a shot), or undefined. */
export function frameOf(text: string): Frame | undefined {
  let t = ` ${text.toLowerCase()} `;
  const verb = SHOT_VERB.exec(t);
  const cut = verb ? verb.index : t.length;
  const all: { at: number; end: number; frame: Frame }[] = [];
  const orig = t;
  for (const [re, frame] of FRAMES) {
    re.lastIndex = 0;
    for (const m of t.matchAll(re)) {
      if (m[0].trim() === '') continue;
      const at = m.index! + (m[0].length - m[0].trimStart().length);
      if (at < cut) all.push({ at, end: m.index! + m[0].trimEnd().length, frame });
      t = t.slice(0, m.index!) + ' '.repeat(m[0].length) + t.slice(m.index! + m[0].length);
    }
  }
  all.sort((a, b) => a.at - b.at);
  // The head noun of a run of weapon nouns is the gun ("pistol shotgun" is a shotgun).
  let best = all[0];
  for (const n of all.slice(1)) if (best && n.at >= best.end && /^\s*$/.test(orig.slice(best.end, n.at)) && !/^\s*(?:launchers?|guns?|cannons?|blasters?)\b/.test(orig.slice(n.at))) best = n;
  return best?.frame;
}

/** Words that make a thing what a gun fires, not what it is ("banana launcher", "fish gun"). */
const THING_HEAD = /\b(?:guns?|launchers?|cannons?|blasters?|shooters?|throwers?|bazookas?|rifles?|pistols?|shotguns?|snipers?|smgs?|miniguns?|crossbows?|bows?|slingshots?|catapults?|mortars?|turrets?|staffs?|wands?|weapons?|shoots?|fires?|throws?|launch(?:es)?|lobs?|spits?|sprays?)\b/i;

/** The last word of the first clause ("2-barrel frozen trombone" → trombone), or undefined. */
function headNoun(text: string): string | undefined {
  const clause = text.toLowerCase().replace(/['’`]/g, '').split(/[,.;!?]|\b(?:that|which|who|and|with|but|plus|when|while|if)\b/)[0] ?? '';
  return clause.replace(/[^a-z\s-]/g, ' ').trim().split(/[\s-]+/).at(-1) || undefined;
}

/** The thing the gun IS, or undefined ("rubber duck cannon" → duck; "a shotgun that fires ducks" → undefined). */
export function objectOf(text: string, thing: string | undefined): string | undefined {
  const t = text.toLowerCase();
  const verb = SHOT_VERB.exec(t);
  const cut = verb ? verb.index : t.length;
  for (const [re, id] of OBJECT_NOUNS) {
    const m = re.exec(t);
    if (m && m.index < cut) return id;
  }
  // "chicken gun", "duck cannon": the gun SHOOTS the thing (a thing riding on it nods to it); only a gun said to
  // be shaped like one is the thing (shapedAs).
  void thing;
  return undefined;
}

/** Things that hold what the gun fires: "a jar of wasps" is a jar that lets wasps out. */
const CONTAINERS = 'bottles?|jars?|cans?|buckets?|boxe?s?|bags?|sacks?|cups?|teacups?|mugs?|flasks?|vials?|bowls?|pots?|baskets?|crates?';
const CONTAINER_WORD = new RegExp(`^(?:${CONTAINERS})$`);
const CONTAINER_OF = new RegExp(`^(.*?)\\b(?:an?\\s+|the\\s+|some\\s+)?(${CONTAINERS})\\s+(?:full\\s+of|of)\\s+(.+)$`);
const IN_CONTAINER = new RegExp(`^(.+?)\\s+in\\s+(?:an?|the|some)\\s+(${CONTAINERS})\\b(.*)$`);

/**
 * "a jar of angry wasps", "tornado in a bottle": the gun is the container (drawn as it) and fires what is in it,
 * said as a shaped gun ("jar-shaped angry wasps gun"). Undefined when no container holds anything.
 */
export function containerAs(text: string): string | undefined {
  const t = text.toLowerCase().trim();
  const of = CONTAINER_OF.exec(t);
  if (of && of[3]!.trim() !== '') return `${of[1]!.trim()} ${of[2]!.replace(/xes$/, 'x').replace(/s$/, '')}-shaped ${of[3]!.trim()} gun`.trim();
  const inn = IN_CONTAINER.exec(t);
  if (inn) return `${inn[2]!.replace(/xes$/, 'x').replace(/s$/, '')}-shaped ${inn[1]!.trim()} gun${inn[3]}`.trim();
  return undefined;
}

const SHAPED_AFTER = /\b(?:shaped|built|made|carved)\s+like\s+(?:an?\s+|the\s+|some\s+)?([a-z]+(?:\s+[a-z]+){0,2})|\bin\s+the\s+shape\s+of\s+(?:an?\s+|the\s+)?([a-z]+(?:\s+[a-z]+){0,2})/;
const SHAPED_BEFORE = /\b((?:[a-z]+\s+){0,2}[a-z]+)[\s-]+shaped\b/;

/**
 * A gun said to BE a thing ("gun shaped like a duck", "a duck-shaped shotgun"): the thing (the gun is drawn as
 * it, Look.object) and the rest of the words, which say how it fires. Undefined when no shape is said.
 */
export function shapedAs(text: string): { thing: string; object: string; rest: string; span: [number, number] } | undefined {
  const t = text.toLowerCase();
  const known = (p: string) => thingOnly(`${p} gun`) === p || CONTAINER_WORD.test(p);
  let thing: string | undefined;
  let span: [number, number] | undefined;
  const after = SHAPED_AFTER.exec(t);
  if (after) {
    const ws = (after[1] ?? after[2])!.split(' ');
    for (let n = ws.length; n >= 1 && !thing; n--) {
      const p = ws.slice(0, n).join(' ');
      if (known(p) || known(p.replace(/s$/, ''))) {
        thing = p;
        const at = after.index + after[0].indexOf(p, after[0].length - (after[1] ?? after[2])!.length);
        span = [after.index, at + p.length];
      }
    }
  } else {
    const before = SHAPED_BEFORE.exec(t);
    if (before) {
      const ws = before[1]!.split(' ');
      for (let n = ws.length; n >= 1 && !thing; n--) {
        const p = ws.slice(-n).join(' ');
        if (known(p) || known(p.replace(/s$/, ''))) {
          thing = p;
          span = [before.index + before[0].indexOf(p), before.index + before[0].length];
        }
      }
    }
  }
  if (!thing || !span) return undefined;
  const one = thing.replace(/s$/, '');
  const object = OBJECT_NOUNS.find(([re]) => re.test(thing!))?.[1] ?? (/\bduck/.test(thing) ? 'duck' : one.split(' ').at(-1)!);
  const rest = `${t.slice(0, span[0])} ${t.slice(span[1])}`.replace(/\s+/g, ' ').trim();
  return { thing: one, object, rest, span };
}

/** How many barrels the words ask for, from `have` (the gun's barrels before): undefined when they do not say. */
export function barrelsOf(text: string, have: number): { barrels: number; added: number; asked?: number } | undefined {
  const t = text.toLowerCase();
  if (LESS_BARRELS.test(t)) return { barrels: Math.max(1, have - 1), added: 0 };
  let added = 0, said = false;
  let rest = t;
  for (const m of t.matchAll(MORE_BARRELS)) {
    said = true;
    const n = num(m[1]) ?? num(m[2]) ?? 1;
    added += Math.max(1, n);
    rest = rest.replace(m[0], ' ');
  }
  if (said) return { barrels: Math.min(8, have + added), added };
  for (const m of rest.matchAll(SET_BARRELS)) {
    const n = num(m[1]);
    if (n !== undefined) return { barrels: Math.max(1, Math.min(8, n)), added: Math.max(0, n - have), asked: n };
  }
  return undefined;
}

/**
 * The recipe with its look's frame, barrels, attachments, object and paint read from `typed` (as typed) and
 * `read` (the intent pass's text), onto `previous` for an edit. Shots per pull follow barrels typed.
 */
export function withFrame(typed: string, read: string, previous: Recipe | undefined, recipe: Recipe): Recipe {
  if (typeof typed !== 'string' || UNDO.test(typed.toLowerCase())) return recipe;
  const prev = previous ? normalize(previous) : undefined;
  const pl: Partial<Look> = prev?.look ?? {};
  const t = ` ${read.toLowerCase()} `;
  let frame: Frame | undefined = prev ? pl.frame : undefined;
  let object: string | undefined = prev ? pl.object : undefined;
  let barrels: number | undefined = prev ? pl.barrels : undefined;
  const attach = new Set<Attach>(prev ? pl.attach ?? [] : []);
  let paint: Look['paint'] = prev ? pl.paint : undefined;

  const named = frameOf(t);
  const thingChanged = !!prev && (recipe.projectile.thing !== prev.projectile.thing || recipe.projectile.model !== prev.projectile.model
    || recipe.projectile.glyph !== prev.projectile.glyph);
  const obj = objectOf(t, recipe.projectile.thing);
  if (named) {
    if (named !== frame) { frame = named; barrels = undefined; }
    // "make it a sniper": a weapon named replaces the thing the gun was.
    if (prev && !obj) object = undefined;
  } else if (prev && thingChanged && /\b(?:make|turn|now|instead|into|replace|swap|change)\b/.test(t) && obj === undefined) {
    // "make it a banana": the gun now shoots bananas; the thing the old gun was goes with the old thing.
    object = undefined;
  }
  if (obj) object = obj;

  // "double barrel shotgun" is a double; "double barrel pistol" is a pistol with two barrels.
  const have = barrels ?? (frame ? FRAME_BARRELS[frame] : prev ? Math.max(1, Math.min(8, prev.emitter.count)) : 1);
  const b = barrelsOf(t, frame === 'double' && named === 'double' && !prev ? 1 : have);
  let shots: number | undefined;
  const asked = b?.asked;
  if (b) {
    barrels = b.barrels;
    if (prev && b.added > 0) shots = Math.max(1, prev.emitter.count) + b.added;
    else shots = b.barrels;
  }
  if (barrels !== undefined && frame && barrels === FRAME_BARRELS[frame]) barrels = undefined;

  const both = `${t} ${typed.toLowerCase()}`;
  for (const [a, re] of ATTACH_RE) {
    const off = new RegExp(`${NEG}(?:${ATTACH_WORD[a]})\\b`).test(both);
    if (off) attach.delete(a);
    else if (re.test(both)) attach.add(a);
  }
  const colour = typedColour(t);
  if (colour) paint = /\brainbow\b/.test(t) ? 2 : 1;

  // A colour typed earlier stays as typed: an edit that adds fire does not repaint a red gun orange.
  const kept: Partial<Look> = !colour && prev && pl.paint ? { primary: pl.primary, secondary: pl.secondary } : {};
  const look: Look = { ...recipe.look, ...kept, ...(colour ?? {}) };
  for (const k of ['frame', 'barrels', 'attach', 'object', 'paint'] as const) delete look[k];
  if (frame) look.frame = frame;
  if (barrels !== undefined) look.barrels = barrels;
  if (attach.size > 0) look.attach = [...attach];
  if (object) look.object = object;
  // A silencer on it is a silenced gun (sim: enemies hear it only close by).
  if (attach.has('silencer')) look.silent = 1;
  if (paint) look.paint = paint;
  // A new weapon named in an edit starts with its own barrels: the old count leaves the name ("Quad Revolver" → "Double Barrel Shotgun").
  if (prev && named && named !== pl.frame) {
    look.name = look.name.replace(/\b(?:Twin|Triple|Quad|Penta|Hexa|Septa|Octo|\d+-Barrel)\s+/g, '').trim() || look.name;
    // "make it a crossbow" on the "Burning Arrows Bow": the gun is named for what was typed, not the old words.
    const what = typed.toLowerCase().replace(/^\s*(?:please\s+)?(?:now\s+)?(?:make|turn|change)\s+(?:it|the\s+gun)\s+(?:into\s+)?(?:an?\s+)?/, '').trim();
    const head = what.split(/\s+/).pop() ?? '';
    if (what !== typed.toLowerCase().trim() && /^[a-z]+(?:[\s-][a-z]+){0,3}$/.test(what) && !look.name.toLowerCase().includes(head)) {
      look.name = what.replace(/(^|[\s-])([a-z])/g, (_m, s: string, c: string) => s + c.toUpperCase());
    }
  }
  const out: Recipe = { ...recipe, look };
  // A saw blade is drawn as one (a toothed steel disc), whatever else the words make of it.
  if (SAW_RE.test(t) && out.projectile.shape === 'disc' && !out.projectile.thing && out.emitter.kind !== 'melee') {
    out.projectile = { ...out.projectile, thing: 'saw blade' };
  }
  // A teddy bear is drawn as one (not as a bear).
  if (/\bteddy(?:\s+bears?)?\b|\bteddies\b|\bplushies?\b/.test(both) && out.projectile.glyph && !out.projectile.thing && !out.projectile.model) {
    out.projectile = { ...out.projectile, thing: 'teddy bear' };
  }
  // A black hole is drawn as one (a black ball in a glowing ring) when it is what the gun shoots.
  if (/\bblack\s*holes?\b|\bsingularit(?:y|ies)\b/.test(t) && !out.projectile.thing && !out.projectile.model && !out.projectile.glyph
    && out.rules.some((x) => x.effect.kind === 'pull')) {
    out.projectile = { ...out.projectile, thing: 'black hole' };
  }
  // "a banana", "spoon", "a teddy bear", "my homework": a text that names only a thing, with no weapon or launcher
  // word, is a gun that IS the thing (drawn as it) and fires it.
  const only = !prev && !named && !look.object && recipe.emitter.kind !== 'melee' && !THING_HEAD.test(typed)
    ? thingOnly(typed.replace(/^\s*(?:my|your|our)\s+/i, '')) : undefined;
  // Many of a thing ("bees", "cats") are what it fires, not what it is.
  // A live thing (a cat, a dog) is fired, never held as the gun.
  const alive = /^[a-z]+\.[a-z]+\.[a-z-]*\.a\./.test(out.projectile.model ?? '');
  if (only && !alive && (out.projectile.thing || out.projectile.glyph) && !(/s$/.test(only) && only !== out.projectile.thing)) look.object = out.projectile.thing ?? only;
  // "frozen trombone", "2-barrel banjo": a thing that is the head noun of the words, with no weapon or firing word,
  // is the gun too (the words before it say how it looks or works).
  if (!only && !prev && !named && !look.object && recipe.emitter.kind !== 'melee' && !THING_HEAD.test(typed) && !alive && out.projectile.thing) {
    const head = headNoun(typed);
    if (head && (head === out.projectile.thing || head.replace(/s$/, '') === out.projectile.thing) && !/s$/.test(head.replace(/ss$/, ''))) look.object = out.projectile.thing;
  }
  // A weapon or a thing named in an edit replaces what the gun was guessed from.
  if (prev && (named || obj) && out.guess) delete out.guess;
  // Barrels typed are shots per pull (not a spread's pellets, a beam or a swing).
  if (shots !== undefined && (recipe.emitter.kind === 'single' || recipe.emitter.kind === 'burst' || recipe.emitter.kind === 'charge')
    && shots > recipe.emitter.count) {
    const n = Math.min(8, shots);
    out.emitter = { ...recipe.emitter, count: n, spreadDeg: Math.max(recipe.emitter.spreadDeg, 3 + 2 * n) };
    // The name says the count built ("Quad Sniper", not a stale "Twin Sniper").
    // More barrels than are drawn ("10 barrels") keep the typed number in the name, not the drawn count's word.
    const word = asked !== undefined && asked > 8 ? `${asked}-Barrel` : COUNT_NAMES[n];
    if (word) {
      const name = look.name.replace(/\b(?:Twin|Triple|Quad|Penta|Hexa|Septa|Octo|Multi|Double|\d+-Barrel)\s+/g, '');
      look.name = `${word} ${name}`.slice(0, 40).trim();
    }
  }
  // An area typed by what it is ("a black hole", "lava") says so on its effect, for the renderer (Effect.thing).
  const area = AREA_THINGS.find(([re]) => re.test(t));
  if (area) {
    out.rules = out.rules.map((x) => (AREA_KINDS.includes(x.effect.kind) && !x.effect.thing ? { ...x, effect: { ...x.effect, thing: area[1] } } : x));
  }
  return normalize(out);
}

const AREA_THINGS: readonly (readonly [RegExp, string])[] = [
  [/\bblack\s*holes?\b|\bsingularit(?:y|ies)\b|\bevent\s+horizons?\b|\bgravity\s+wells?\b/, 'black hole'],
  [/\bwormholes?\b/, 'wormhole'], [/\bvortex(?:es)?\b|\bwhirlpools?\b|\bmaelstrom\b/, 'vortex'],
  [/\blava\b|\bmagma\b/, 'lava'], [/\bquicksand\b/, 'quicksand'], [/\btar\b/, 'tar'], [/\bacid\b/, 'acid'],
];
/** Every area thing the reader can name (Effect.thing), for the renderer's tests. */
export const AREA_THING_WORDS: readonly string[] = AREA_THINGS.map(([, w]) => w);
