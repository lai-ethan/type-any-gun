// Thing vs ammo (the owner): a noun before a weapon noun is its look or theme ("shark gun"); a noun after shoots /
// fires / launches is what it fires; and a weapon-ish ammo noun typed with no weapon at all ("homing missiles",
// "bouncy balls", "rockets", "arrows", "grenades") builds the natural launcher for it: missiles a missile launcher
// (homing its own), arrows a bow, darts a dart gun, balls a ball launcher. canonAmmo() says the noun as that
// launcher's name, so the reader builds it; the row stays on the words as typed. Pure.

import type { CountFix } from './numbers';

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
    const to = hit[1];
    const out = text.slice(0, m.index!) + to + text.slice(m.index! + m[0].length);
    return { text: out, fixes: [{ start: m.index!, end: m.index! + m[0].length, from: m[0].toLowerCase(), to, note: to }] };
  }
  return { text, fixes: [] };
}
