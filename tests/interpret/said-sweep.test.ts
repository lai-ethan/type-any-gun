// The typing sweep (the judge's round-10 findings, kept as a test): ~150 varied start guns, each read as the run
// reads it (interpret, then the start cap) and laid out as the build panel lays it out. Two invariants:
//   1. nothing typed is silently dropped: every word that is not filler sits in a row the panel shows, a LATER
//      row, a note, or the NOT BUILT line (a word that only joins others is said in its row as such);
//   2. nothing is in the gun that no typed word maps to: every effect and special flight is asked by a word, is
//      the weapon's own (a railgun pierces), or is the one intrinsic effect of a typed thing (a bee stings).

import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { capStartGun } from '../../src/interpret/startcap';
import { budgetPanel } from '../../src/game/hudmodel';
import { askedUnits, archFlightsIn, namedNature, unitSaid, unitsOf } from '../../src/interpret/trace';
import { normalize } from '../../src/recipe/schema';

/** The judge's prompts (round 10), then a spread of plain, odd, long, misspelt and numeric ones. */
export const SWEEP: readonly string[] = [
  'a shotgun', 'a toaster', 'a trombone', 'a fish', 'a sniper rifle', 'a pistol that shoots cats', 'a bow', 'a katana', 'a chicken cannon',
  'a swarm of bees', 'freezing minigun', 'fire', 'lightning bolt rifle',
  'a rocket launcher that fires fish that explode, freezes, teleports, bounces, homes and splits', '7 barrels', '20 barrels',
  'a pink gold shotgun', 'no recoil silent pistol', 'blorptangle zazzlefrazz', 'pitsol', 'my homework', 'a',
  'two shotguns taped together that shoot lasers and fire and ice and acid and also explode and teleport', 'a plush teddy bear',
  'a shotgun that fires bees', 'bouncy freezing minigun', 'sniper that swaps places with what it hits', 'a rubber duck that bounces off walls',
  'a jar of angry wasps', 'a revolver with 6 shots and high damage', 'red glass crossbow that shoots chickens',
  'a gun that shoots tiny black holes that pull enemies in, then explode into cats, while being invisible and on fire and electric and also homing',
  'a flamethrower', 'a banana', 'gold sniper that never misses and is totally silent', 'shotgnu that firs beez',
  'a wooden spoon that launches soup, I want it to feel like a medieval siege weapon used by tired grandmothers on rainy Tuesdays',
  'a wooden spoon that launches soup, like a medieval siege weapon, but only on rainy Tuesdays',
  'infinite ammo no reload laser', '3 shotguns', 'a wooden spoon', 'an AK-47 made of ice', 'a minigun that shoots tacos',
  'a pistol that shoots giant spiders', 'a boomerang saw blade that bounces off walls and comes back', 'a revolver with 6 shots',
  'totally silent pistol', 'giant shotgun', 'a gun that shoots tacos', 'a glass cannon', 'plush gun', 'fish rocket launcher',
  // Plain weapons.
  'pistol', 'revolver', 'smg', 'uzi', 'assault rifle', 'burst rifle', 'minigun', 'railgun', 'crossbow', 'grenade launcher', 'bazooka',
  'water gun', 'slingshot', 'nail gun', 'harpoon gun', 'blowgun', 'magic wand', 'laser', 'plasma rifle', 'double barrel shotgun',
  // Things.
  'a rubber duck', 'a teddy bear', 'a frying pan that shoots eggs', 'a cactus', 'a hair dryer', 'a vacuum cleaner', 'an umbrella',
  'a snowball launcher', 'a bowling ball', 'a fridge that freezes what it hits', 'a goose that honks', 'a tornado in a bottle',
  'a disco ball', 'a stapler', 'a piano', 'a sock', 'a guitar', 'a teapot', 'a toaster that shoots bread', 'a potato cannon',
  // Effects and flights.
  'homing pistol', 'explosive shotgun', 'poison darts', 'freeze ray', 'vampire shotgun', 'bouncing grenades', 'piercing sniper',
  'a crossbow whose bolts split into three', 'shotgun that heals me', 'a pistol that knocks enemies back', 'chain lightning rifle',
  'black hole grenade', 'sticky bombs', 'a gun that slows enemies', 'a boomerang', 'orbiting knives',
  // Numbers.
  'a pistol that fires 3 at once', 'a shotgun with 3 barrels', 'pistol with 7 barrels', 'a pistol with 6 shots', 'two pistols',
  'five shot burst rifle', 'a rifle that fires 5 shots', 'dual shotguns', 'a revolver that holds 8 rounds', 'ten rockets',
  // Stats and handling.
  'sniper with a slow reload and huge damage', 'pistol with faster reload and a bigger magazine', 'rapid fire laser with a tiny magazine',
  'smg with less recoil and tighter spread', 'a heavy slow cannon', 'a very fast pistol', 'a really quiet sniper', 'a huge minigun',
  // Long and rambling.
  'I want a gun that kind of feels like a thunderstorm but also shoots rubber ducks that explode',
  'a really really big shotgun that is honestly kind of silly and shoots fish',
  'the coolest pistol ever made, gold plated, with a scope and a silencer',
  'a crossbow made of bones that shoots ghost arrows through walls',
  'a sword that is on fire', 'a laser sword that cuts through everything',
  'a medieval catapult that lobs cows', 'a pirate cannon that fires cannonballs', 'a cowboy revolver with six shots',
  'a space blaster that shoots stars', 'a candy cannon that fires gummy bears', 'a nerf gun', 'a water balloon launcher',
  // Misspelt.
  'revlover', 'sniper rilfe', 'a rocekt launcher', 'freezign minigun', 'explosve shotgun', 'homign missiles', 'poisen darts',
  'flamethrowr', 'a crosbow', 'lightnign rifle', 'a shotgun taht fires bees',
  // Moods and made-up words.
  'vibes of a sad rainy monday', 'zorp', 'regret', 'the floor is lava gun', 'yeet cannon', 'a gun that shoots guns',
  'bees', 'a fish made of bees', 'a goose', 'a chicken', 'a cat launcher',
  // Round 11: the judge's prompts and more of their kinds.
  'crossbow of doom that never ever reloads', 'sniper ryfle wth lazer', 'xyzzy blorp', 'xyzzy look', 'giant', 'a giant', 'giant gun',
  'kitten gun', 'gatling gun with 10 barrels', 'rocket launcher that makes you fly', 'gold pistol', 'silent pistol', 'spoon', 'cheese',
  'a teddy bear that shoots bees', 'a wasp jar', 'pistol taht shoots fsh', 'shotgun an d fire', 'rifle adn ice', 'teh best sniper',
  'a gun tht shoots cats', 'pistol whit fire', 'a gun that shots fish', 'infinite ammo pistol', 'a revolver with no reload',
  'bottomless shotgun', 'a sniper with a laser', 'two pistols that freeze', 'akimbo uzis', 'a rubber duck that explodes',
  'a toaster that shoots toast', 'a hammer', 'a wrench that bonks', 'a banana that comes back', 'a pizza slice',
  'an umbrella that shields me', 'a guitar that shoots notes', 'a boot', 'a carrot launcher', 'a bone', 'a duck',
  'zorblax cannon', 'flibber shotgun', 'my cat', 'a paper airplane', 'homework launcher', 'a mug of coffee', 'a lightbulb',
  'medieval siege engine', 'rainy day pistol', 'a quiet rifle', 'a really loud shotgun', 'golden revolver of the sun',
  'a pistol that never misses', 'a minigun that never stops', 'freezing fire', 'sniper that never', 'shotgun with 20 barrels',
  'pistol with 12 barrels', 'a crossbow with 3 bolts at once', 'a bow that shoots 5 arrows', 'four shotguns',
];

const read = (t: string) => interpret(t, undefined, {});
const ORDINARY = /^(?:a|an|the|of|to|and|or|with|that|which|it|its|is|are|be|me|my|i|you|this|these|so|just|also|but|as|for|in|on|at|by|from|into|very|really|like|only|totally|kind|kinda|honestly|ever|made|make|want|gun|weapon|thing|while|being|then|what|who|whose|when|one|feel|feels|used)$/i;

describe('the typing sweep', () => {
  it(`${SWEEP.length} start guns: every typed word is said; nothing is in the gun no typed word asks`, async () => {
    const dropped: string[] = [];
    const unasked: string[] = [];
    const unnamed: string[] = [];
    for (const t of SWEEP) {
      const { result } = await capStartGun(t, await read(t), read);
      const rows = result.readback ?? [];
      const panel = budgetPanel(result, t, null, result.recipe);
      // 1. Each word: in a row, and that row is shown (a priced row, a note, LATER, NOT BUILT, or quiet flavour).
      for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) {
        const w = m[0];
        if (ORDINARY.test(w)) continue;
        const at = m.index!;
        const row = rows.find((s) => s.start <= at && at < s.end);
        if (!row) { dropped.push(`${t} :: "${w}" has no row`); continue; }
        if (row.status === 'filler') continue;
        if (row.status === 'merged' && /^(?:FLAVOUR ONLY|NOT BUILT)/.test(row.became)) {
          const line = (panel?.unknown ?? []).join(' ').toLowerCase();
          if (!(line.includes(w.toLowerCase()) || /\+\d+ more/.test(line))) dropped.push(`${t} :: "${w}" (${row.became}) is struck through with no NOT BUILT row`);
          continue;
        }
        if (row.status === 'merged') continue; // said in its row: ALREADY SAID, PART OF, LATER, SAYS WHAT IT FIRES
        // A word that built nothing is on the NOT BUILT line (folded: its words, or "+N MORE").
        if (row.status === 'unknown') {
          const line = (panel?.unknown ?? []).join(' ').toLowerCase();
          if (panel && (line.includes(w.toLowerCase()) || /\+\d+ more/.test(line))) continue;
          dropped.push(`${t} :: "${w}" built nothing and is not on the NOT BUILT line`);
          continue;
        }
        if (!panel) { dropped.push(`${t} :: no panel`); break; }
        const priced = panel.sentence.some((p) => p.cost !== undefined && p.text.toLowerCase() === row.text.toLowerCase());
        const noted = panel.notes.some((n) => n.words.toLowerCase().split(/\s+/).some((x) => row.text.toLowerCase().split(/\s+/).includes(x)));
        const base = panel.items.some((i) => i.base && i.words.toLowerCase().includes(row.text.toLowerCase()));
        const later = /^LATER\b/i.test(row.became);
        if (!priced && !noted && !base && !later) dropped.push(`${t} :: "${row.text}" (${row.status}: ${row.became}) is not on the panel`);
      }
      // 2. Each effect unit: asked, the weapon's own, or one thing's one intrinsic effect.
      const r = normalize(result.recipe);
      const units = unitsOf(r);
      // The words as read (a misspelt word as the word it stands for).
      let said = t;
      for (const x of [...rows].sort((a, b) => b.start - a.start)) if (x.read) said = said.slice(0, x.start) + x.read + said.slice(x.end);
      const asked = askedUnits(units, said);
      const own = new Set([...archFlightsIn(said), ...namedNature(r, said)]);
      const rest = units.filter((u) => !asked.has(u) && !own.has(u));
      // A typed thing or a named weapon class may bring its one obvious effect (a bee stings, plasma burns).
      const thing = r.projectile.thing || r.projectile.model || r.projectile.glyph || r.look.object || r.look.companion || r.emitter.kind === 'melee'
        || r.cls !== undefined || r.projectile.shape !== 'sphere'
        // A thing the gun is named for, typed as such ("Bowling Ball Launcher" for "a bowling ball").
        || r.look.name.toLowerCase().split(/\s+/).some((w) => !/^(?:gun|launcher|blaster|cannon|shooter)$/.test(w) && new RegExp(`\\b${w}`).test(said.toLowerCase()));
      if (rest.length > 1 || (rest.length === 1 && !thing)) unasked.push(`${t} :: ${rest.join(', ')}`);
      // 3. Each effect on the gun is named where the player reads: a row, a note or a LATER row tied to a typed
      //    word, unless it is the weapon class's own (a railgun pierces).
      if (panel) {
        const shown = [...panel.items.map((i) => i.said), ...panel.notes.map((n) => n.said), ...panel.later].join(' | ').toUpperCase();
        for (const u of units) {
          if (archFlightsIn(said).has(u)) continue;
          if (!unitSaid(u).re.test(shown)) unnamed.push(`${t} :: ${u} not in [${shown}]`);
        }
      }
    }
    expect(dropped).toEqual([]);
    expect(unasked).toEqual([]);
    expect(unnamed).toEqual([]);
  }, 600_000);
});
