// The last word on a new gun's name (the owner: a name is the player's own words). Whatever the readers named it,
// the name keeps only:
//   - words the player typed (a typo as its right spelling, a plural as its singular, "freezing" for "freeze"),
//   - the name word of an effect or flight the gun really has ("Homing" for "seeks"), at the place its words were typed,
//   - a role noun when the head is no weapon (Gun, Launcher, Blaster, Thrower ...), never two of them,
//   - a maker's name said as the kind of gun (house convention: "uzi" is an "SMG"; its row says "UZI · SMG"),
//   - a typed count for a gun in each hand ("7 Shotguns"), else "Twin".
// Never a negator, a verb, a quantity word or filler; never a role noun twice; at most two modifiers, in typed order,
// before the head. Pure.

import type { Recipe } from '../recipe/schema';
import { EFFECT_ADJ, FLIGHT_ADJ, singular } from './name';
import { ARCHETYPES, GLYPHS } from './lexicon';
import { SIGNATURES, signatureIn } from './signatures';
import { askRe } from './allow';
import { lookup } from './concepts/knowledge';
import type { ReadSpan } from './readback';

/** Nouns that only say what kind of shooter it is: one at most, always last. */
export const ROLE = /^(?:gun|launcher|blaster|shooter|thrower|cannon|spitter|lobber|toss|tosser|spray|sprayer|hose|caller|spawner|summoner|dropper|layer|ray|scattergun|burster|weapon)$/i;
/** Never in a name. */
const NEVER = /^(?:not|no|never|without|nor|non|does|doesn'?t|do|did|is|isn'?t|are|was|be|been|will|would|can|could|should|that|which|who|what|how|why|when|where|it|its|it's|i|you|me|my|your|a|an|the|and|or|but|with|of|to|in|on|at|for|from|by|one|single|some|many|few|several|lots|lot|bunch|thousand|million|billion|hundred|dozen|very|really|so|just|please|hello|hi|hey|today|tomorrow|yesterday|now|then|also|like|kind|sort|thing|things|stuff|fires|shoots|throws|launches|makes|has|have|gets|got|goes|went|go|rides|climbs|find|finds|enemy|enemies|them|they|people|everyone|everything|yeet|yeets|fr|cap|lol|lmao|bruh|pls|plz|ok|okay|yo)$/i;
/** Words a gun may be named by without being typed. */
const FREE = /^(?:gun|launcher|blaster|shooter|thrower|cannon|spitter|lobber|hose|spray|ray|dropper|layer|spawner|summoner|toss|twin|double|triple|quad|of|the|shaped)$/i;
/** Maker names and the kind they are said as (house convention, matcher.genericName). */
const BRAND_KIND: readonly [RegExp, string][] = [
  [/\b(?:glock|beretta|luger|walther|deagle|desert\s+eagle|sig\s+sauer|sig)s?\b/i, 'pistol'],
  [/\bcolts?\b/i, 'revolver'],
  [/\b(?:uzi|mp5|mp-5|mac-?10|p90|thompson|tommy)s?\b/i, 'smg'],
  [/\b(?:ak-?47|ak|m16|m-16|m4|ar-?15|famas|winchester)s?\b/i, 'rifle'],
  [/\b(?:barrett|dragunov)s?\b/i, 'sniper'],
  [/\b(?:remington|mossberg|spas(?:-?12)?|benelli)s?\b/i, 'shotgun'],
];

/** The typed word of the thing the gun is or fires (its object, its shot's thing, its glyph's noun), titled. */
function thingWord(r: Recipe, typed: readonly string[]): string | undefined {
  const title = (w: string) => w.split(/[\s-]+/).map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(w.includes('-') ? '-' : ' ');
  for (const t of [r.look.object, r.projectile.thing]) {
    if (t && typedAt(t.split(/\s+/).at(-1)!, typed) >= 0) return title(t);
  }
  if (r.projectile.glyph) for (const w of typed) if (GLYPHS[w] === r.projectile.glyph || GLYPHS[singular(w)] === r.projectile.glyph) return title(singular(w));
  return undefined;
}

/** A noun the rows built from, and up to two describing words typed before it. */
function rowsHead(rows: readonly ReadSpan[]): { head: string; mods: string[] } | undefined {
  const built = [...rows].filter((x) => (x.status === 'applied') && !/\(guess\)$|LOOK ONLY|^NOT BUILT|^FLAVOUR|TINT|MADE UP|COLOU?R ONLY|\bLOOK$/i.test(x.became)).sort((a, b) => a.start - b.start);
  const words = built.flatMap((x) => (x.read ?? x.text).toLowerCase().split(/\s+/)).filter((w) => /^[a-z]{3,}$/.test(w) && !NEVER.test(w) && !ROLE.test(w) && !BRAND_KIND.some(([re]) => re.test(w)));
  const title = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i]!;
    if (!lookup(w, 'n')) continue;
    const mods = words.slice(0, i).filter((m) => lookup(m, 'a') !== undefined).slice(-2).map(title);
    return { head: title(singular(w)), mods };
  }
  // A word the knowledge does not list ("frisbee"), but no describing word: the thing typed.
  const last = [...words].reverse().find((w) => lookup(w, 'a') === undefined && lookup(w, 'v') === undefined);
  return last ? { head: title(singular(last)), mods: [] } : undefined;
}

const titleWord = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const norm = (w: string) => w.toLowerCase().replace(/['’]/g, '');
const stem = (w: string) => singular(norm(w)).replace(/(?:ing|ed|er|ous|ive|y)$/, '');
const prefix = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

/** Where in the typed words `w` was typed, or -1. */
function typedAt(w: string, typed: readonly string[]): number {
  const n = norm(w);
  const s = singular(n);
  for (let i = 0; i < typed.length; i++) {
    const t = typed[i]!;
    if (t === n || singular(t) === s) return i;
    if (n.length >= 4 && t.length >= 4 && (prefix(t, n) >= 5 || (prefix(t, n) >= 4 && (stem(t) === stem(n) || (stem(t).length >= 4 && n.startsWith(stem(t))))))) return i;
  }
  return -1;
}

/** The typed words (as the reader read them: spelt right) that name `r`'s built effects, by unit name word. */
function effectWordAt(r: Recipe, text: string, typed: readonly string[]): Map<string, number> {
  const out = new Map<string, number>();
  const at = (u: string): number => {
    const re = askRe(u);
    const m = re ? new RegExp(re.source, 'i').exec(text) : null;
    return m ? text.slice(0, m.index).split(/\s+/).filter(Boolean).length : -1;
  };
  for (const x of r.rules) { const w = EFFECT_ADJ[x.effect.kind]; const p = at(x.effect.kind); if (w && p >= 0 && !out.has(w.toLowerCase())) out.set(w.toLowerCase(), p); }
  for (const f of r.projectile.flight) { const w = FLIGHT_ADJ[f]; const p = at(`flight:${f}`); if (w && p >= 0 && f !== 'straight' && !out.has(w.toLowerCase())) out.set(w.toLowerCase(), p); }
  void typed;
  return out;
}

/** `name` said in the player's own words (see the header). `text` is the text as read (spelt right). */
export function typedName(name: string, text: string, r: Recipe, rows: readonly ReadSpan[] = []): string {
  const typed = text.toLowerCase().replace(/['’]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (typed.length === 0) return name;
  const effects = effectWordAt(r, text.toLowerCase(), typed);
  const brandKinds = BRAND_KIND.filter(([re]) => re.test(text)).map(([, k]) => k);
  const ws = typed.map((t) => t.replace(/[^a-z]/g, ''));
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  const sigWords = new Set(sig ? sig.sig.name.toLowerCase().split(/\s+/) : []);
  const archNames = new Set(ARCHETYPES.filter((a) => a.phrases.some((p) => new RegExp(`\\b${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s-]+')}s?\\b`, 'i').test(text)))
    .flatMap((a) => (a.name ?? '').toLowerCase().split(/\s+/)).filter(Boolean));
  void SIGNATURES;
  const words = name.split(/\s+/).filter(Boolean);
  const kept: { w: string; at: number; role: boolean }[] = [];
  const units0 = [...r.rules.filter((x) => x.of !== 'arch').map((x) => x.effect.kind as string), ...r.projectile.flight.filter((f) => f !== 'straight').map((f) => `flight:${f}`)];
  const adjOf = (u: string) => (u.startsWith('flight:') ? FLIGHT_ADJ[u.slice(7) as keyof typeof FLIGHT_ADJ] : EFFECT_ADJ[u as keyof typeof EFFECT_ADJ]);
  for (const w of words) {
    const l = norm(w);
    const role = ROLE.test(l);
    if (NEVER.test(l)) continue;
    // "Duck-Shaped": every part typed (or "shaped").
    if (l.includes('-') && typedAt(l.replace(/-/g, ''), typed) >= 0) { kept.push({ w, at: typedAt(l.replace(/-/g, ''), typed), role }); continue; }
    if (l.includes('-') && l.split('-').every((p) => typedAt(p, typed) >= 0 || FREE.test(p) || /^\d+$/.test(p))) {
      kept.push({ w, at: Math.max(0, ...l.split('-').map((p) => typedAt(p, typed))), role }); continue;
    }
    const at = typedAt(w, typed);
    // A verb typed ("pierces", "explodes") names the gun by its effect's word ("Piercing", "Exploding").
    if (at >= 0 && /(?:es|s|ed)$/.test(l) && !role) {
      const u = units0.find((x) => { const re = askRe(x); return re ? new RegExp(`^(?:${re.source})$`, 'i').test(l) : false; });
      if (u && adjOf(u)) { kept.push({ w: adjOf(u)!, at, role: false }); continue; }
    }
    // A name word cut short of the word typed ("Cactu" for "cactus") is the word typed.
    if (at >= 0 && typed[at]!.length > l.length && typed[at]!.startsWith(l) && !/s$/.test(typed[at]!.slice(l.length)) ) { kept.push({ w: titleWord(typed[at]!), at, role }); continue; }
    if (at >= 0 && /^cactu$/i.test(l)) { kept.push({ w: titleWord(typed[at]!), at, role }); continue; }
    if (at >= 0) { kept.push({ w, at, role }); continue; }
    // A name word of a built effect ("Phase" for phasing): kept where its words were typed.
    const u = units0.find((x) => { const a = adjOf(x); return a !== undefined && prefix(norm(a), l) >= 4; });
    if (u) { const re = askRe(u); const m = re ? new RegExp(re.source, 'i').exec(text) : null; if (m) { kept.push({ w, at: text.slice(0, m.index).split(/\s+/).filter(Boolean).length, role: false }); continue; } }
    if (effects.has(l)) { kept.push({ w, at: effects.get(l)!, role: false }); continue; }
    if (brandKinds.includes(l) || sigWords.has(l) || archNames.has(l) || /^\d+(?:-barrel)?$/i.test(l) || /^\d+-Barrel$/i.test(w)) { kept.push({ w, at: 1e3, role }); continue; }
    if (FREE.test(l)) { kept.push({ w, at: 1e3 + kept.length, role }); continue; }
  }
  // A built effect or flight asked by a typed word the name does not show ("boomerang axe launcher"): its word.
  const typedPos = (re: RegExp): { w: string; at: number } | undefined => {
    const m = new RegExp(re.source, 'i').exec(text);
    return m ? { w: m[0].split(/\s+/)[0]!, at: text.slice(0, m.index).split(/\s+/).filter(Boolean).length } : undefined;
  };
  const units = [...r.rules.filter((x) => x.of !== 'arch').map((x) => x.effect.kind as string), ...r.projectile.flight.filter((f) => f !== 'straight').map((f) => `flight:${f}`)];
  for (const u of units) {
    const re = askRe(u);
    const hit = re ? typedPos(re) : undefined;
    if (!hit || NEVER.test(hit.w) || kept.some((k) => k.at === hit.at || stem(k.w) === stem(hit.w))) continue;
    if (!/^[a-z]{3,}$/i.test(hit.w) || /^(?:shoots?|fires?|throws?|that|makes?)$/i.test(hit.w)) continue;
    // A verb typed ("freezes") names the gun by its effect's word ("Freezing").
    const verb = /(?:es|s|ed)$/i.test(hit.w) && !/(?:ous|ss)$/i.test(hit.w) ? adjOf(u) : undefined;
    if (verb && kept.some((k) => k.w.toLowerCase() === verb.toLowerCase())) continue;
    kept.push({ w: verb ?? hit.w.charAt(0).toUpperCase() + hit.w.slice(1).toLowerCase(), at: hit.at, role: false });
  }
  // The head: the last word that is no role noun (the weapon or thing), with at most one role noun after it.
  const roles = kept.filter((k) => k.role);
  const nouns0 = kept.filter((k) => !k.role);
  // A weapon or thing named (not an effect word) is the head, wherever it sits in the name.
  const isEffectWord = (k: { w: string }) => effects.has(norm(k.w)) || units.some((u) => { const re = askRe(u); return re ? new RegExp(`^(?:${re.source})$`, 'i').test(k.w) : false; });
  const headAt = [...nouns0.keys()].reverse().find((i) => !isEffectWord(nouns0[i]!))
    ?? [...nouns0.keys()].reverse().find((i) => typed.includes(norm(nouns0[i]!.w))) ?? nouns0.length - 1;
  const nouns = headAt < 0 ? nouns0 : [...nouns0.slice(0, headAt), ...nouns0.slice(headAt + 1), nouns0[headAt]!];
  let head = nouns.at(-1);
  // Two role nouns are one: the one typed last ("dagger thrower launcher" → "Dagger Thrower"), a typed one before any other.
  const typedRoles = roles.filter((k) => k.at < 1e3);
  const role = (typedRoles.length > 0 ? typedRoles : roles).slice().sort((a, b) => a.at - b.at).at(-1);
  // Only a role noun left ("Gun"): the gun is named for the thing its words built ("a thousand tiny needles" → "Tiny Needle Gun").
  if (!head) {
    const thing = thingWord(r, typed);
    if (thing) return [thing, role?.w ?? 'Gun'].join(' ');
    // Read with no rows (a swap's fresh gun): the typed words stand for them.
    const fromRows = rowsHead(rows.length > 0 ? rows : typed.map((w, i) => ({ text: w, start: i, end: i + 1, status: 'applied' as const, became: '' })));
    if (!fromRows) return role ? role.w : name;
    head = { w: fromRows.head, at: 0, role: false };
    return [...fromRows.mods, fromRows.head, role?.w ?? 'Gun'].join(' ');
  }
  // One word a root: "Magnet Magnetic", "Cooky Cookie" are one word (the head's, else the first).
  const root = (w: string) => norm(w).slice(0, 4);
  const mods = nouns.slice(0, -1).filter((k, i, all) => all.findIndex((o) => root(o.w) === root(k.w)) === i && root(k.w) !== root(head.w));
  // At most two modifiers, in typed order (the ones nearest the head when there are more).
  const ordered = [...mods].sort((a, b) => a.at - b.at).slice(-2);
  const out = [...ordered.map((k) => k.w), head.w];
  // A role noun only when the head is no weapon of its own ("Bee Launcher", never "Shotgun Launcher" from two words).
  if (role && (archNames.size === 0 || !archNames.has(norm(head.w)))) out.push(role.w);
  // A gun in each hand: the count typed ("7 Shotguns"), else "Twin", unless a typed word already says so.
  if ((r.emitter.hands ?? 1) >= 2 && !out.some((w) => /^(?:twin|dual|double|akimbo|two|2|pair)$/i.test(w))) {
    const m = new RegExp(`\\b(\\d+|two|three|four|five|six|seven|eight|nine|ten)\\s+(?:\\w+\\s+)?${singular(norm(head.w))}s?\\b`, 'i').exec(text);
    if (m) { const n = /^\d+$/.test(m[1]!) ? m[1]! : m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1); return [n, ...ordered.map((k) => k.w), head.w.replace(/s?$/, 's')].join(' '); }
    return ['Twin', ...out].join(' ');
  }
  return wholeObject(out, r, typed).join(' ');
}

/**
 * A thing of several typed words ("rubber chicken", "tennis ball": the gun it is, or a thing the knowledge knows whole)
 * names the gun whole, not by its last word ("Rubber Chicken", never "Chicken": a chicken is another thing).
 */
function wholeObject(out: string[], r: Recipe, typed: readonly string[]): string[] {
  const things: string[][] = [];
  if (r.look.object) things.push(r.look.object.split(/\s+/));
  for (let i = 0; i + 1 < typed.length; i++) {
    const ph = `${typed[i]} ${typed[i + 1]}`;
    if (lookup(ph, 'n')?.stem === ph) things.push([typed[i]!, typed[i + 1]!]);
  }
  for (const obj of things) {
    if (obj.length < 2 || obj.some((w) => typedAt(w, typed) < 0)) continue;
    const at = out.findIndex((w) => norm(w) === obj.at(-1) || singular(norm(w)) === obj.at(-1));
    if (at < 0 || obj.slice(0, -1).some((w) => out.some((o) => norm(o) === w))) continue;
    return [...out.slice(0, at), ...obj.map(titleWord), ...out.slice(at + 1)];
  }
  return out;
}
