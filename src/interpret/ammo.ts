// Thing vs ammo (the owner): a noun before a weapon noun is its look or theme ("shark gun"); a noun after shoots /
// fires / launches is what it fires; and a weapon-ish ammo noun typed with no weapon at all ("homing missiles",
// "bouncy balls", "rockets", "arrows", "grenades") builds the natural launcher for it: missiles a missile launcher
// (homing its own), arrows a bow, darts a dart gun, balls a ball launcher. canonAmmo() says the noun as that
// launcher's name, so the reader builds it; the row stays on the words as typed. Pure.

import type { CountFix } from './numbers';
import { lookup } from './concepts/knowledge';

/** Ammo nouns (singular and plural) and the launcher each is fired from. */
const LAUNCHERS: readonly [RegExp, string][] = [
  [/^missiles?$/i, 'missile launcher'],
  [/^rockets?$/i, 'rocket launcher'],
  [/^grenades?$/i, 'grenade launcher'],
  [/^bombs?$/i, 'bomb launcher'],
  [/^torpedo(?:e?s)?$/i, 'torpedo launcher'],
  [/^fireworks?$/i, 'firework launcher'],
  [/^arrows?$/i, 'bow'],
  [/^bolts?$/i, 'crossbow'],
  [/^darts?$/i, 'dart gun'],
  [/^nails?$/i, 'nail gun'],
  [/^cannon\s?balls?$/i, 'cannon'],
  [/^balls?$/i, 'ball launcher'],
  [/^paintballs?$/i, 'paintball gun'],
  [/^potato(?:e?s)?$/i, 'potato cannon'],
  [/^bubbles?$/i, 'bubble gun'],
];
/** Words that make an ammo noun something else ("lightning bolts", "nail polish", "bath bombs"). */
const NOT_AMMO_BEFORE = /^(?:lightning|thunder|nut|nuts|bath|stink|smoke|finger|toe|cotton|snow|eye|meat|dodge|bowling|crystal|disco|gutter|hair|spit|rubber\s+duck)$/i;
const NOT_AMMO_AFTER = /^(?:action|polish|clippers?|file|ship|ships|pop|pops|bath|launcher|launchers|gun|guns|cannon|cannons|thrower|throwers|bow|bows|crossbow|board|boards|pit|pits|wrap|machine)$/i;
/** A weapon named anywhere: the noun is then what that weapon fires, the reader's. */
const WEAPON = /\b(?:guns?|pistols?|revolvers?|rifles?|shotguns?|snipers?|smgs?|uzis?|miniguns?|chainguns?|gatlings?|cannons?|launchers?|bazookas?|crossbows?|bows?|blasters?|lasers?|railguns?|flamethrowers?|slingshots?|catapults?|staffs?|wands?|swords?|hammers?|harpoons?|weapons?|shooters?|throwers?|machine\s+guns?|blowguns?|mortars?|rpgs?|tubes?)\b/i;

/**
 * `text` with a lone ammo noun said as the launcher it is fired from ("homing missiles" → "homing missile launcher"),
 * when no weapon is named. Fixes in numbers.canonCounts' shape, so the rows stay on the typed words.
 */
export function canonAmmo(text: string): { text: string; fixes: CountFix[] } {
  if (WEAPON.test(text)) return { text, fixes: [] };
  const words = [...text.matchAll(/[A-Za-z]+/g)];
  for (let k = words.length - 1; k >= 0; k--) {
    const m = words[k]!;
    const hit = LAUNCHERS.find(([re]) => re.test(m[0]));
    if (!hit) continue;
    const prev = words[k - 1]?.[0] ?? '';
    const next = words[k + 1]?.[0] ?? '';
    if (NOT_AMMO_BEFORE.test(prev) || NOT_AMMO_AFTER.test(next)) continue;
    // A count of them ("3 rockets", "12 darts") is that many fired at once: the count's, from the plain gun.
    if (/^\d+$/.test(prev)) continue;
    const to = hit[1];
    const out = text.slice(0, m.index!) + to + text.slice(m.index! + m[0].length);
    return { text: out, fixes: [{ start: m.index!, end: m.index! + m[0].length, from: m[0].toLowerCase(), to, note: to }] };
  }
  return { text, fixes: [] };
}

/** Sayings of an effect the reader reads as a look ("goes boom"): the effect's own word. */
const SAYINGS: readonly [RegExp, string][] = [
  [/\b(?:goes|go|going|that\s+goes)\s+(?:ka)?boo+m\b/gi, 'explodes'],
  [/\b(?:goes|go|going)\s+(?:splat|squish)\b/gi, 'splats'],
  // "twin pistols", "dual fire and ice revolvers": a gun in each hand (Emitter.hands), drawn and firing in turn, never
  // a look of a second gun that does nothing. A count of barrels or shots ("twin barrel", "dual shot") stays a count.
  [/\b(?:twin|dual|duel)(?=\s+(?:(?!barrel|barrels|barreled|barrelled|shot|shots|round|rounds|burst)[a-z]+\s+){0,3}(?:pistols?|revolvers?|smgs?|uzis?|handguns?|magnums?|blasters?|deagles?|shotguns?|sawn[\s-]offs?|sawed[\s-]offs?|six[\s-]shooters?|machine\s+pistols?)\b)/gi, 'akimbo'],
];
/** `text` with an effect said as a saying ("goes boom") in the reader's word ("explodes"). */
export function canonSayings(text: string): { text: string; fixes: CountFix[] } {
  const found: { start: number; end: number; to: string }[] = [];
  for (const [re, to] of SAYINGS) for (const m of text.matchAll(re)) found.push({ start: m.index!, end: m.index! + m[0].length, to });
  // "popcorn machine gun" (the owner): a machine gun that fires popcorn, never a popcorn machine. Where the word before
  // makes a thing with "machine", "machine gun" is said as the reader's one word for it.
  for (const m of text.matchAll(/\b([a-z]+)\s+(machine[\s-]+gun)(s?)\b/gi)) {
    if (!lookup(`${m[1]!.toLowerCase()} machine`, 'n')) continue;
    const start = m.index! + m[0].length - m[2]!.length - m[3]!.length;
    if (found.some((f) => start < f.end && f.start < start + m[2]!.length)) continue;
    found.push({ start, end: start + m[2]!.length, to: 'minigun' });
  }
  if (found.length === 0) return { text, fixes: [] };
  found.sort((a, b) => a.start - b.start);
  let out = '';
  let at = 0;
  const fixes: CountFix[] = [];
  for (const f of found) {
    out += text.slice(at, f.start) + f.to;
    at = f.end;
    fixes.push({ start: f.start, end: f.end, from: text.slice(f.start, f.end).toLowerCase(), to: f.to, note: f.to });
  }
  return { text: out + text.slice(at), fixes };
}

/** Model names typed with a number ("AK-47", "M16", "AR-15"): the kind of gun they are, one word to the reader. */
const MODELS: readonly [RegExp, string][] = [
  [/\b(?:ak[\s-]?47|ak[\s-]?74|akm|kalashnikov|m[\s-]?16(?:a\d)?|m4a1|ar[\s-]?15|scar[\s-]?[hl]|famas|g36|fn[\s-]?fal)\b/gi, 'assault rifle'],
  [/\b(?:mp[\s-]?5|mp[\s-]?7|p[\s-]?90|mac[\s-]?10|ump[\s-]?45)\b/gi, 'smg'],
  [/\b(?:m[\s-]?1911|glock[\s-]?\d+|beretta[\s-]?m?9|usp)\b/gi, 'pistol'],
  [/\b(?:desert[\s-]+eagle|deagle)\b/gi, 'magnum'],
  [/\b(?:awp|m[\s-]?24|barrett[\s-]?m?82|l96|svd)\b/gi, 'sniper rifle'],
  [/\b(?:m[\s-]?60|m[\s-]?249|pkm|rpk)\b/gi, 'machine gun'],
  [/\b(?:rpg[\s-]?7|at[\s-]?4|m[\s-]?72)\b/gi, 'rocket launcher'],
];

/** `text` with a gun's model name said as the kind of gun it is ("AK-47" → "assault rifle"), one row on the typed words. */
export function canonModels(text: string): { text: string; fixes: CountFix[] } {
  const found: { start: number; end: number; to: string }[] = [];
  for (const [re, to] of MODELS) for (const m of text.matchAll(re)) {
    if (found.some((f) => m.index! < f.end && f.start < m.index! + m[0].length)) continue;
    found.push({ start: m.index!, end: m.index! + m[0].length, to });
  }
  if (found.length === 0) return { text, fixes: [] };
  found.sort((a, b) => a.start - b.start);
  let out = '';
  let at = 0;
  const fixes: CountFix[] = [];
  for (const f of found) {
    out += text.slice(at, f.start) + f.to;
    at = f.end;
    fixes.push({ start: f.start, end: f.end, from: text.slice(f.start, f.end).toLowerCase(), to: f.to, note: f.to });
  }
  return { text: out + text.slice(at), fixes };
}
