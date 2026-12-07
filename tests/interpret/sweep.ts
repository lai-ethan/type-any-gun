// The mechanics sweep: hundreds of prompts a player would type, and mechanical
// checks that what they name really happens. Shared by tests/interpret/sweep.test.ts
// (which runs it in full) and by one-off probes.
//
// (a) mechanic words: every mechanic word in a prompt must map to a rule, a flight or
//     an emitter somewhere in the recipe (MECHANICS).
// (b) collisions: two prompts that name different mechanics must not build the same
//     recipe apart from its look.
// (c) damage: the gun, fitted to room 1, damages a dummy at 10 m and one at 25 m
//     within 10 simulated seconds (guns whose shots cannot fly 25 m by design are
//     only held to 10 m).
// (d) description: the line the player reads names every mechanic of the gun.

import { fitToBudget, pullRate } from '../../src/balance/budget';
import { matchDetailed } from '../../src/interpret/matcher';
import { LIMITS } from '../../src/recipe/schema';
import type { EffectKind, Flight, Recipe } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, GRAVITY, Sim, THROWN_MIN_GRAVITY, THROW_UP_SPEED, shotLife } from '../../src/sim/sim';
import type { FireInput, SimEvent, Vec3 } from '../../src/sim/types';
import { fireTrigger } from '../../src/sim/effects';
import { spawnEnemy } from '../../src/sim/enemies';

// ---------------------------------------------------------------- prompts

export const WEAPON_NOUNS: readonly string[] = [
  'pistol', 'revolver', 'magnum', 'derringer', 'shotgun', 'double barrel', 'sniper rifle', 'musket', 'railgun', 'gauss rifle',
  'minigun', 'gatling gun', 'machine gun', 'smg', 'uzi', 'tommy gun', 'assault rifle', 'burst rifle', 'carbine', 'grenade launcher',
  'mortar', 'rocket launcher', 'missile launcher', 'bazooka', 'laser', 'blaster', 'ray gun', 'plasma rifle', 'bow', 'crossbow',
  'cannon', 'hand cannon', 'flak cannon', 'flamethrower', 'water gun', 'slingshot', 'wand', 'nail gun', 'harpoon gun', 'blowgun',
];

const ELEMENTS = ['freezing', 'explosive', 'burning', 'electric', 'poison', 'acid', 'vampire', 'holy', 'lava', 'shrinking'];
const BEHAVIOURS = ['homing', 'bouncing', 'piercing', 'splitting', 'boomerang', 'sticky', 'orbiting', 'ricochet', 'magnetic', 'gravity'];
const MODES = ['charged', 'burst fire', 'rapid fire', 'akimbo', 'double', 'hold to charge', 'wind up', 'full auto'];
const SUFFIXES = [
  'that explodes on kill', 'that heals me when I reload', 'that freezes enemies on hit', 'that shoots fire when I jump',
  'that splits when it hits a wall', 'that pulls enemies in', 'that teleports me where it lands', 'that gets stronger the lower my health',
  'whose bullets speed up', 'that shoots through walls', 'that calls in an airstrike', 'that swaps places with the target',
  'that chains lightning between enemies', 'that leaves a poison cloud', 'that knocks enemies back', 'that makes enemies float',
  'that slows time on hit', 'that shields me when I reload', 'that marks enemies', 'that charms enemies',
];

const pick = <T>(xs: readonly T[], i: number): T => xs[((i % xs.length) + xs.length) % xs.length]!;
const plural = (noun: string): string => (/(s|sh|ch|x)$/.test(noun) ? `${noun}es` : `${noun}s`);

/** 12 prompts per weapon noun: elements, behaviours, firing modes, conditions and a nested gun. */
export function combinatorialPrompts(): string[] {
  const out: string[] = [];
  WEAPON_NOUNS.forEach((noun, i) => {
    out.push(
      `${pick(ELEMENTS, i)} ${noun}`,
      `${pick(BEHAVIOURS, i)} ${noun}`,
      `${pick(MODES, i)} ${noun}`,
      `${pick(ELEMENTS, i + 3)} ${pick(BEHAVIOURS, i + 2)} ${noun}`,
      `${noun} ${pick(SUFFIXES, i)}`,
      `${noun} ${pick(SUFFIXES, i + 7)}`,
      `${noun} ${pick(SUFFIXES, i + 13)}`,
      `${pick(ELEMENTS, i + 1)} ${noun} ${pick(SUFFIXES, i + 3)}`,
      `${noun} that fires smaller ${plural(pick(WEAPON_NOUNS, i * 7 + 3))}`,
      `${pick(MODES, i + 3)} ${pick(BEHAVIOURS, i + 5)} ${noun}`,
      `${pick(ELEMENTS, i + 5)} ${pick(MODES, i + 1)} ${noun}`,
      `${pick(BEHAVIOURS, i + 7)} ${noun} ${pick(SUFFIXES, i + 17)}`,
    );
  });
  return out;
}

/** Odd prompts a player would actually type. */
export const FREE_FORM: readonly string[] = [
  'a gun that shoots guns', 'bees', 'yeet cannon', 'shoots lightning that chains and freezes', 'the floor is lava gun', 'portal gun',
  'gravity gun', 'time stop pistol', 'shrink ray', 'vampire shotgun', 'gun that shoots faster the lower my health', 'double barrel',
  'akimbo', 'burst fire smg', 'railgun that pierces everything', 'flak cannon', 'boomerang axe', 'chain lightning whip',
  'black hole grenade', 'sticky homing rockets', 'poison dart blowgun', 'bouncing betty', 'airstrike', 'orbital laser',
  'shotgun but every pellet explodes', 'bullets that split when they hit a wall', 'a gun that shoots bees', 'freeze ray',
  'charged railgun', 'plasma cannon charge shot', 'minigun that fires smaller shotguns', 'shotgun that shoots smaller shotguns',
  'a pistol that shoots tiny rocket launchers', 'cluster bomb launcher', 'heat seeking missiles', 'ricochet sniper',
  'a bow that shoots exploding arrows', 'ice shotgun', 'fire minigun', 'a laser that bounces off walls', 'tesla coil gun',
  'lightning rifle', 'acid spitter', 'toxic gas grenade', 'napalm launcher', 'mine layer', 'proximity mines', 'c4 launcher',
  'a gun that heals me', 'shield gun', 'teleport gun', 'swap gun', 'grappling hook', 'harpoon that pulls enemies',
  'knockback cannon', 'leaf blower', 'tornado launcher', 'earthquake hammer', 'a gun that makes enemies float', 'slow motion rifle',
  'bullet time pistol', 'mind control ray', 'love gun', 'confetti cannon', 'party popper', 'a gun that shoots cats',
  'a gun that shoots fish', 'pizza launcher', 'banana gun', 'money gun', 'snowball launcher', 'icicle rifle', 'saw blade launcher',
  'chakram', 'throwing knives', 'shuriken', 'katana', 'sword that shoots beams', 'magic missile wand', 'fireball staff',
  'meteor staff', 'necromancer staff', 'holy water pistol', 'blood magic shotgun', 'cursed revolver', 'golden gun', 'nerf gun',
  'squirt gun', 'super soaker', 'bubble gun', 'soap bubble blaster', 'egg launcher', 'drone launcher', 'turret deployer',
  'a gun that orbits me with blades', 'satellites that circle me', 'homing bees', 'killer bees', 'wasp nest', 'spider gun',
  'web shooter', 'sticky glue gun', 'tranquilizer dart gun', 'sleep dart', 'stun gun', 'taser', 'emp grenade',
  'nuke launcher', 'mini nuke', 'firework launcher', 'roman candle', 'dragon breath shotgun', 'flamethrower that leaves fire on the ground',
  'a gun that explodes when it runs out of ammo', 'last bullet in the mag is huge', 'gets bigger the longer I hold the trigger',
  'heals me every 3 seconds', 'shoots fire when I jump', 'pushes enemies away when I get hit', 'explodes on kill', 'rocket jump launcher',
  'bullets that speed up', 'accelerating bullets', 'ghost bullets that go through walls', 'wallhack rifle', 'phasing sniper',
  'artillery strike', 'call down meteors', 'bombs from the sky', 'orbital strike cannon', 'rain of arrows', 'gun that gets stronger as I get hurt',
  'berserker axe that hits harder the lower my health', 'desperation pistol', 'last stand shotgun', 'chain gun', 'chain reaction grenade',
  'lucky dice gun', 'random chaos gun', 'disco ball launcher', 'boomerang', 'yo yo', 'frisbee gun', 'card thrower', 'ace of spades',
  'sniper that never misses', 'aimbot pistol', 'one shot one kill sniper', 'infinite ammo minigun', 'no reload smg',
  'slow heavy cannon', 'tiny fast pistol', 'huge slow bullets', 'shotgun with 20 pellets', 'fires 5 bullets at once',
  'triple shot laser', 'spread laser', 'a gun that splits into 5 bullets', 'bullets that clone themselves', 'mitosis gun',
  'gravity well launcher', 'singularity cannon', 'wormhole gun', 'vacuum cleaner gun', 'magnet gun',
];

/** Prompts for the vocabulary past the first 25 effects: player and enemy effects, new triggers, passives, melee, things. */
export const NEW_FORM: readonly string[] = [
  'a gun that gives me a speed boost', 'pistol that makes me run faster', 'double jump boots gun', 'jetpack rifle', 'glider gun',
  'parachute pistol', 'invisibility cloak smg', 'armor plating shotgun', 'thorns pistol', 'phoenix revolver that revives me',
  'lucky clover pistol', 'a gun that makes enemies run away', 'disco gun that makes enemies dance', 'a gun that turns enemies into frogs',
  'polymorph wand', 'molasses gun that slows enemies', 'uppercut cannon', 'tornado launcher that throws enemies into the air',
  'a gun with a pet dog', 'companion drone gun', 'turret deployer that drops turrets when I reload', 'decoy pistol',
  'aimbot smg', 'zoom scope rifle', 'akimbo pistols', 'shoots backwards too', 'critical hit revolver', 'headshot sniper',
  'katana', 'a sword', 'lightsaber that deflects shots', 'chainsaw', 'boxing glove that punches enemies away', 'hammer that smashes the ground',
  'nunchucks', 'mace', 'crowbar', 'warhammer', 'machete', 'scythe', 'angry chickens', 'a cat launcher', 'spaghetti gun', 'magic mirror',
  'banana that yells', 'rainbow gun', 'pizza gun', 'email gun', 'fish slapper', 'money printer gun', 'flower gun', 'poop launcher',
  'robot gun', 'alien abductor', 'eyeball gun', 'snowflake gun', 'dinosaur cannon', 'monkey gun', 'penguin launcher',
  'mines behind me when I dash', 'shockwave when I land', 'heals me every time I jump', 'freezes enemies when I slide',
  'burns enemies while I am moving', 'time freezes when I stand still', 'explodes on a headshot', 'shield on a multi kill',
  'a shield at the start of each room', 'heals me when I pick up a powerup', 'heals me when enemies die near me',
  'shoots faster at full health', 'explodes when my shield breaks', 'explodes every 3rd shot', 'every fifth shot is huge',
  'the first shot after a reload is huge', 'the last shot explodes', 'explodes when it misses', 'chain lightning that hits 5 enemies',
  'minigun that spins up', 'add a second barrel', 'shoots 3 at once', 'goes brrr', 'one shots everything', 'mine layer at my feet',
  'gun that shoots smaller bazookas', 'new: exploding leaves', 'ricoshet lazer', 'infinite ammo', 'never reload',
  'stopwatch pistol that freezes time on kill', 'wallhack radar rifle', 'blink dagger', 'grappling hook that pulls me to walls',
  'yank enemies to me', 'bounty hunter revolver', 'money on kill', 'magnet pistol', 'score multiplier gun', 'giant mode gun',
  'shrink myself gun', 'low gravity pistol', 'speed boost on kill', 'reload faster pistol', 'extra life', 'max health up',
  'fairy companions', 'orbiting wisps', 'swarm of decoys when I dash', 'heals me at full health', 'explosive dash',
  'gets stronger each room', 'stronger at the start of every wave', 'explodes when enemies die near me',
];

/** Conditions in the new trigger vocabulary, each as a phrase a prompt ends with, and the trigger it names. */
export const NEW_CONDITIONS: readonly (readonly [string, string])[] = [
  ['when I dash', 'onDash'], ['when I land', 'onLand'], ['every time I jump', 'onJump'], ['when I slide', 'onSlide'],
  ['while I am moving', 'whileMoving'], ['when I stand still', 'whileStill'], ['on a headshot', 'onHeadshot'],
  ['on a multi kill', 'onMultiKill'], ['at the start of each room', 'onRoomStart'], ['when I pick up a powerup', 'onPickup'],
  ['when enemies die near me', 'onEnemyDeathNear'], ['at full health', 'whenFullHealth'], ['when my shield breaks', 'onShieldBreak'],
  ['every 3rd shot', 'everyNthShot'], ['when it misses', 'onMiss'], ['while sliding', 'whileSliding'],
];
/** Effects said with a condition. */
export const NEW_EFFECTS: readonly string[] = [
  'explodes', 'heals me', 'freezes enemies', 'gives me a speed boost', 'shields me', 'pushes enemies away', 'drops mines',
  'shoots lightning', 'makes me invisible', 'scares enemies',
];

/** Every condition with every effect, on weapon nouns in turn: "shotgun that explodes when I dash". */
export function conditionPrompts(): string[] {
  const out: string[] = [];
  NEW_CONDITIONS.forEach(([cond], i) => NEW_EFFECTS.forEach((fx, j) => out.push(`${pick(WEAPON_NOUNS, i * 3 + j)} that ${fx} ${cond}`)));
  return out;
}

/** Two ideas or more in one prompt. */
export function multiPrompts(): string[] {
  const out: string[] = [];
  WEAPON_NOUNS.forEach((noun, i) => {
    out.push(
      `${pick(ELEMENTS, i + 2)} ${pick(BEHAVIOURS, i + 4)} ${noun} that ${pick(SUFFIXES, i + 5).replace(/^that /, '')} and ${pick(SUFFIXES, i + 11).replace(/^that |^whose /, '')}`,
      `${noun} that ${pick(NEW_EFFECTS, i)} ${pick(NEW_CONDITIONS, i)[0]} and ${pick(NEW_EFFECTS, i + 3)} ${pick(NEW_CONDITIONS, i + 5)[0]}`,
      `${pick(MODES, i + 2)} ${pick(ELEMENTS, i + 7)} ${noun}, ${pick(BEHAVIOURS, i + 1)} bullets, ${pick(SUFFIXES, i + 2).replace(/^that /, '')}`,
      `${pick(BEHAVIOURS, i + 3)} ${pick(ELEMENTS, i + 4)} ${noun} ${pick(SUFFIXES, i + 9)}`,
      `${pick(ELEMENTS, i + 6)} ${noun} that ${pick(NEW_EFFECTS, i + 7)} ${pick(NEW_CONDITIONS, i + 9)[0]}`,
    );
  });
  return out;
}

/** "explosive" → "exlposive": two neighbouring letters of the prompt's longest word (6+ letters) swapped. */
export function typo(prompt: string): string {
  const words = prompt.split(' ');
  let at = -1;
  words.forEach((w, i) => { if (/^[a-z]{6,}$/.test(w) && (at < 0 || w.length > words[at]!.length)) at = i; });
  if (at < 0) return prompt;
  const w = words[at]!;
  const k = Math.floor(w.length / 2);
  words[at] = w.slice(0, k) + w[k + 1] + w[k] + w.slice(k + 2);
  return words.join(' ');
}

/** A typo'd prompt and what it meant. */
export function typoPrompts(): { prompt: string; meant: string }[] {
  const out: { prompt: string; meant: string }[] = [];
  const bases = [...combinatorialPrompts().filter((_, i) => i % 3 === 0), ...NEW_FORM.slice(0, 40)];
  for (const meant of bases) {
    const prompt = typo(meant);
    if (prompt !== meant) out.push({ prompt, meant });
  }
  return out;
}

/** Slang and near-synonyms (the coverage ladder's table) for mechanic words, and the plain prompt each means. */
export const SLANG: readonly (readonly [string, string])[] = [
  ['spicy', 'burning'], ['firey', 'fire'], ['flamey', 'flaming'], ['frigid', 'freezing'], ['frosty', 'freezing'], ['wintry', 'freezing'],
  ['zappy', 'electric'], ['electro', 'electric'], ['noxious', 'poison'], ['toxicity', 'poison'], ['vamp', 'vampire'], ['dracula', 'vampire'],
  ['homes', 'homing'], ['lockon', 'homing'], ['heatseeker', 'homing'], ['bouncey', 'bouncing'], ['boingy', 'bouncing'], ['elastic', 'bouncing'],
  ['armorpiercing', 'piercing'], ['penetrator', 'piercing'], ['explosive', 'explosive'], ['boomy', 'explosive'], ['splody', 'explosive'],
  ['kablooey', 'explosive'], ['asplode', 'explosive'], ['magnetize', 'magnetic'], ['tractor', 'magnetic'], ['comeback', 'boomerang'],
  ['forking', 'splitting'], ['branching', 'splitting'], ['copycat', 'splitting'], ['ricochets', 'ricochet'], ['banking', 'ricochet'],
  ['bonk', 'knockback'], ['punt', 'knockback'], ['boop', 'knockback'], ['zerog', 'gravity'], ['floatier', 'gravity'],
  ['lovestruck', 'charming'], ['cupid', 'charming'], ['highlight', 'marking'], ['branded', 'marking'], ['shrinkray', 'shrinking'],
  ['minimize', 'shrinking'], ['dizzy', 'stunning'], ['stagger', 'stunning'], ['zonked', 'stunning'], ['healy', 'healing'], ['mending', 'healing'],
  ['aegis', 'shield'], ['bulwark', 'shield'], ['fortified', 'shield'], ['rapidfire', 'rapid fire'], ['fullauto', 'full auto'],
  ['spammy', 'rapid fire'], ['ratatat', 'rapid fire'], ['chonky', 'huge'], ['ginormous', 'huge'], ['whopping', 'huge'], ['gargantuan', 'huge'],
  ['itty', 'tiny'], ['smol', 'tiny'], ['microscopic', 'tiny'], ['speedier', 'fast'], ['zooming', 'fast'], ['snappy', 'fast'],
  ['goated', 'strong'], ['swole', 'strong'], ['busted', 'godly'], ['almighty', 'godly'], ['flimsy', 'weak'], ['lame', 'weak'],
  ['lazor', 'laser beam'], ['lasor', 'laser beam'], ['laserbeam', 'laser beam'], ['chuck', 'throwing'], ['hurled', 'throwing'],
  ['scattered', 'spray'], ['shotgunny', 'spray'], ['duo', 'double'], ['trio', 'triple'], ['tripleshot', 'triple'],
  ['run', 'speed boost'], ['speedster', 'speed boost'], ['bunnyhop', 'jump'], ['soaring', 'glide'], ['rocketpack', 'jetpack'],
  ['invis', 'invisible'], ['camouflaged', 'invisible'], ['tankiness', 'armor'], ['prickly', 'thorns'], ['rez', 'revive'],
  ['fortunate', 'lucky'], ['frightening', 'scary'], ['spooked', 'fear'], ['dancer', 'dance'], ['froggify', 'polymorph'],
  ['autoturret', 'turret'], ['sentrygun', 'turret'], ['droid', 'drone'], ['birb', 'bird'], ['megalodon', 'shark'],
  ['syringe', 'needle'], ['bolts', 'arrows'], ['blocky', 'cube'], ['discus', 'disc'], ['swordsman', 'sword'], ['boxer', 'fist'],
  ['whack', 'smash'], ['sawing', 'chainsaw'], ['clucking', 'chicken'], ['feline', 'cat'], ['canine', 'dog'], ['macaroni', 'spaghetti'],
  ['pepperoni', 'pizza'], ['blossom', 'flower'], ['robo', 'robot'], ['jurassic', 'dinosaur'], ['monke', 'monkey'], ['angy', 'angry'],
];

const KIND_SLANG = new Set(['laser beam', 'throwing', 'sword', 'chainsaw', 'fist', 'smash', 'spray', 'triple', 'double', 'needle', 'arrows', 'cube', 'disc']);

/** Each slang word on two weapon nouns, with the plain prompt it means. */
export function slangPrompts(): { prompt: string; meant: string }[] {
  const out: { prompt: string; meant: string }[] = [];
  SLANG.forEach(([slang, plain], i) => {
    for (const k of [0, 17]) {
      // A word for how a gun fires or swings names the gun itself: on a plain gun, not on another weapon noun.
      const noun = KIND_SLANG.has(plain) ? (k === 0 ? 'gun' : 'weapon') : pick(WEAPON_NOUNS, i + k);
      out.push({ prompt: `${slang} ${noun}`, meant: `${plain} ${noun}` });
    }
  });
  return out;
}

/** Every sweep prompt with what it means (the prompt itself, or the plain words a typo or slang stands for). */
export function allRows(): { prompt: string; meant: string }[] {
  const plain = [...combinatorialPrompts(), ...FREE_FORM, ...NEW_FORM, ...conditionPrompts(), ...multiPrompts()].map((p) => ({ prompt: p, meant: p }));
  return [...plain, ...typoPrompts(), ...slangPrompts()];
}

export function allPrompts(): string[] {
  return allRows().map((r) => r.prompt);
}

// ---------------------------------------------------------------- recipe features

/** Every recipe in the tree: the gun and its spawned children, depth first. */
export function tree(r: Recipe): Recipe[] {
  const out: Recipe[] = [r];
  for (const rule of r.rules) if (rule.effect.child) out.push(...tree(rule.effect.child));
  return out;
}

export interface Features {
  kinds: Set<EffectKind>; flights: Set<Flight>; emitters: Set<string>; triggers: Set<string>;
  maxCount: number; maxRate: number; gravity: boolean; child: boolean; top: Recipe;
}

export function features(r: Recipe): Features {
  const all = tree(r);
  const f: Features = {
    kinds: new Set(), flights: new Set(), emitters: new Set(), triggers: new Set(), maxCount: 1, maxRate: 0, gravity: false,
    child: all.length > 1, top: r,
  };
  for (const x of all) {
    for (const rule of x.rules) { f.kinds.add(rule.effect.kind); f.triggers.add(rule.trigger); }
    for (const fl of x.projectile.flight) f.flights.add(fl);
    f.emitters.add(x.emitter.kind);
    f.maxCount = Math.max(f.maxCount, x.emitter.count, ...x.rules.filter((y) => y.effect.kind === 'split').map((y) => y.effect.count));
    f.maxRate = Math.max(f.maxRate, x.emitter.rate);
    if (x.projectile.gravity > 0 || x.emitter.kind === 'thrown') f.gravity = true;
  }
  return f;
}

const anyKind = (f: Features, ...ks: EffectKind[]) => ks.some((k) => f.kinds.has(k));
const anyFlight = (f: Features, ...fs: string[]) => fs.some((k) => f.flights.has(k as Flight));

// ---------------------------------------------------------------- (a) mechanic words

/**
 * A mechanic a prompt can name: `re` finds it in the lower-case prompt (after
 * `unless` rules it out), `ok` says whether the recipe does it.
 */
export interface Mechanic { name: string; re: RegExp; unless?: RegExp; ok: (f: Features) => boolean }

export const MECHANICS: readonly Mechanic[] = [
  { name: 'explode', re: /\b(explo\w*|bombs?|grenades?|rockets?|missiles?|nukes?|dynamite|tnt|kaboom|detonat\w*|c4|mines?|landmines?|airstrike|air strike|flak|cluster|mortar|bazooka|firework\w*|meteors?|fireball\w*|artillery|orbital strike|roman candle|bouncing betty)\b/,
    unless: /\b(rocket jump|magic missile)\b/, ok: (f) => anyKind(f, 'explode') },
  { name: 'freeze', re: /\b(freez\w*|frozen|ice|icy|icicles?|frost\w*|cryo|snowballs?|stun(?!\s+guns?\b)\w*|tranquilizer|sleep)\b/,
    unless: /\b(freezes? time|time freezes)\b/, ok: (f) => anyKind(f, 'freeze') },
  { name: 'burn', re: /\b(fire|fiery|flam\w*|burn\w*|incendiar\w*|napalm|lava|magma|molten|inferno|blaze|blazing|dragon|acid\w*|bleed\w*|fireball)\b/,
    unless: /\b(rapid fire|burst fire|fires? faster)\b(?!.*\b(fire|flam|burn|acid|lava|napalm|dragon)\w*\b.*)/, ok: (f) => anyKind(f, 'burn', 'zone') },
  // Poison is its own damage over time now (not a burn).
  { name: 'poison', re: /\b(poison\w*|toxic\w*|venom\w*|noxious)\b/, ok: (f) => anyKind(f, 'poison', 'gasCloud', 'burn') },
  { name: 'shock', re: /\b(lightning|electric\w*|shocks?|shocking|tesla|zap\w*|thunder\w*|volts?|emp|taser|stun gun)\b/, ok: (f) => anyKind(f, 'shock') },
  { name: 'homing', re: /\b(homing|seek\w*|tracking|guided|heat seeking|drones?|never misses|aimbot|magic missile)\b/,
    ok: (f) => anyFlight(f, 'homing') || (f.top.emitter.aimAssist ?? 0) > 0 },
  { name: 'bounce', re: /\b(bounc\w*|ricochet\w*|rubber|pinball)\b/, unless: /\bbouncing betty\b/, ok: (f) => anyFlight(f, 'bouncing') },
  { name: 'pierce', re: /\b(pierc\w*|penetrat\w*|through enemies|through everything|railgun|drill\w*)\b/, ok: (f) => anyFlight(f, 'piercing', 'phasing') },
  { name: 'through walls', re: /\b(through walls|ghost bullets|wallhack|phasing|phase|noclip)\b/, ok: (f) => anyFlight(f, 'phasing') },
  { name: 'boomerang', re: /\b(boomerang\w*|returns?|comes back|yo yo|chakram)\b/, ok: (f) => anyFlight(f, 'boomerang') },
  { name: 'orbit', re: /\b(orbit|orbits|orbiting|circles? me|satellites?|turrets?)\b/, ok: (f) => anyFlight(f, 'orbiting') || anyKind(f, 'summonTurret', 'summonOrbs') },
  { name: 'sticky', re: /\b(sticky|sticks|mines?|landmines?|c4|mine layer|bouncing betty|glue|web)\b/, ok: (f) => anyFlight(f, 'sticky') || anyKind(f, 'freeze', 'glue') },
  { name: 'split', re: /\b(split\w*|fragment\w*|shatter\w*|cluster|mitosis|clone\w*|multipl\w*)\b/, unless: /\bscore multiplier\b/, ok: (f) => anyKind(f, 'split', 'spawn') },
  { name: 'wall split', re: /\bsplit\w* when (?:it|they) hits? a wall\b/, ok: (f) => f.top.rules.some((r) => r.effect.kind === 'split' && (r.trigger === 'onExpire' || r.trigger === 'onBounce')) },
  { name: 'nested gun', re: /\b(?:fires|shoots) (?:smaller|tiny|mini|baby) \w+|\bshoots guns\b/, ok: (f) => f.child },
  // A named firing mode ("burst fire railgun") wins over the noun's charge.
  { name: 'charge', re: /\b(charg(?:e|ed|ing)|charge up|wind up|railgun|gauss|coilgun)\b/, unless: /\bburst\b(?!.*\bcharg)/,
    ok: (f) => tree(f.top).some((x) => x.emitter.kind === 'charge' && x.emitter.chargeS > 0) },
  { name: 'burst', re: /\bburst (?:fire|rifle)\b/, ok: (f) => f.emitters.has('burst') },
  { name: 'beam', re: /\b(beams?|laser|ray|lazer)\b/, unless: /\b(laser sight|laser guided|orbital laser|charg\w*|burst|boomerang)\b/, ok: (f) => f.emitters.has('beam') },
  { name: 'spread', re: /\b(shotguns?|scatter\w*|buckshot|flak|blunderbuss|double barrel|pellets?|spread)\b/, ok: (f) => f.emitters.has('spread') || f.maxCount > 1 },
  { name: 'rapid', re: /\b(rapid|minigun|gatling|machine gun|full auto|smg|uzi|tommy gun|chain gun)\b/, ok: (f) => f.maxRate >= 8 || f.emitters.has('burst') && f.top.emitter.rate * f.top.emitter.count >= 7 },
  { name: 'lobbed', re: /\b(throw|throws|toss\w*|lob\w*|grenades?|slingshot|mortar)\b/, unless: /\b(speeds? up|accelerat\w*)\b/, ok: (f) => f.gravity },
  { name: 'leech', re: /\b(vampir\w*|lifesteal|life steal|leech\w*|drain\w*|siphon\w*)\b/, ok: (f) => anyKind(f, 'leech') },
  { name: 'heal', re: /\b(heals?|healing|regen\w*|holy water)\b/, ok: (f) => anyKind(f, 'heal', 'leech') },
  { name: 'shield', re: /\b(shield\w*|barrier)\b/, unless: /\bshield breaks\b(?!.*\bshield(?!s? breaks))/, ok: (f) => anyKind(f, 'shield') },
  { name: 'teleport', re: /\b(teleport\w*|portal\w*|blink|wormhole)\b/, ok: (f) => anyKind(f, 'teleport', 'pull', 'blink') },
  { name: 'swap', re: /\b(swap\w*|switch places|trade places)\b/, ok: (f) => anyKind(f, 'swap') },
  { name: 'pull', re: /\b(pulls?|pulling|vacuum|black hole|magnet\w*|gravity well|gravity gun|singularity|vortex|grappl\w*|harpoon|tornado\w*)\b/,
    ok: (f) => anyKind(f, 'pull', 'grapple', 'yank') },
  { name: 'push', re: /\b(push\w*|knockback|knocks? \w+ back|yeet|repel\w*|leaf blower|wind(?! up))\b/, ok: (f) => anyKind(f, 'push') },
  { name: 'float', re: /\b(float\w*|levitat\w*|anti ?gravity)\b|\bgravity\b(?! (?:gun|well))/,
    ok: (f) => anyKind(f, 'gravityFlip', 'lowGravitySelf', 'gravityWorld') },
  { name: 'slow time', re: /\b(time stop|stop time|slows? time|bullet time|slow motion|freezes? time|time freezes)\b/, ok: (f) => anyKind(f, 'slowTime', 'freezeTime') },
  { name: 'shrink', re: /\bshrink\w*\b/, ok: (f) => anyKind(f, 'shrink') },
  { name: 'grow', re: /\b(grow\w*|gets bigger|bigger the longer)\b/, ok: (f) => anyKind(f, 'grow', 'spawn') },
  { name: 'charm', re: /\b(charm\w*|mind control|love gun|hypno\w*)\b/, ok: (f) => anyKind(f, 'charm') },
  { name: 'mark', re: /\b(marks?|marking)\b/, ok: (f) => anyKind(f, 'mark') },
  { name: 'zone', re: /\b(cloud|gas|puddle|floor is lava|on the ground|aura|lingering)\b/, ok: (f) => anyKind(f, 'zone') },
  { name: 'airstrike', re: /\b(airstrike|air strike|orbital (?:strike|laser)|artillery strike|from the sky|call down|rain of)\b/, ok: (f) => anyFlight(f, 'airdrop') },
  { name: 'accelerate', re: /\b(speed up|speeds up|accelerat\w*)\b/, ok: (f) => anyFlight(f, 'accelerating') },
  { name: 'desperation', re: /\b(the lower my health|as i get hurt|desperation|last stand)\b/, ok: (f) => (f.top.emitter.desperation ?? 0) > 0 },
  { name: 'dual', re: /\b(akimbo|dual|double barrel|double)\b/, unless: /\bdouble (?:damage|jump|tap)\b/, ok: (f) => f.maxCount >= 2 || (f.top.emitter.hands ?? 1) >= 2 },
  { name: 'on kill', re: /\bon kill\b/, ok: (f) => f.triggers.has('onKill') },
  { name: 'on reload', re: /\bwhen i reload\b/, ok: (f) => f.triggers.has('onReload') },
  { name: 'airborne', re: /\bwhen i jump\b/, ok: (f) => f.triggers.has('whenAirborne') },
  { name: 'recoil jump', re: /\brocket jump\b/, ok: (f) => anyKind(f, 'recoilJump') },
  { name: 'chain', re: /\bchain(?:s|ing)?\b(?! gun| reaction)/, ok: (f) => anyKind(f, 'shock', 'ricochet') },
  { name: 'confetti', re: /\b(confetti|party)\b/, ok: (f) => anyKind(f, 'confetti') },
  // The player's own effects: they land on the player, not on a target.
  { name: 'speed boost', re: /\b(speed boost|run faster|makes me faster|speedster|sprint)\b/, ok: (f) => anyKind(f, 'speedBoost') },
  { name: 'jump boost', re: /\b(double jump|jump higher|bunnyhop|bhop)\b|^jump\b/, ok: (f) => anyKind(f, 'jumpBoost') },
  { name: 'glide', re: /\b(glid\w*|parachute|soaring)\b/, ok: (f) => anyKind(f, 'glide') },
  { name: 'jetpack', re: /\b(jetpack|rocketpack)\b/, ok: (f) => anyKind(f, 'jetpack') },
  // "an invisible gun" is a gun hard to see (look only, the owner); the player turns invisible when the words say so.
  { name: 'invisible', re: /\b(invisibility|cloak\w*|(?:makes?|turns?|go|goes)\s+(?:me\s+)?invisible|me\s+invisible)\b/, ok: (f) => anyKind(f, 'invisibility') },
  { name: 'armor', re: /\b(armou?r|tankiness)\b/, ok: (f) => anyKind(f, 'armor') },
  { name: 'thorns', re: /\b(thorns|prickly)\b/, ok: (f) => anyKind(f, 'thorns') },
  { name: 'revive', re: /\b(revives?|phoenix|extra life|rez)\b/, ok: (f) => anyKind(f, 'extraLife') },
  { name: 'luck', re: /\b(lucky|luck|fortunate)\b/, unless: /\bdice\b/, ok: (f) => anyKind(f, 'luck') },
  // Done to enemies.
  { name: 'fear', re: /\b(run away|scares?|scary|fear|frightening|spooked)\b/, ok: (f) => anyKind(f, 'fear') },
  { name: 'dance', re: /\b(dance|dancer|disco gun)\b/, ok: (f) => anyKind(f, 'stunDance') },
  { name: 'polymorph', re: /\b(frogs?|polymorph|froggify)\b/, ok: (f) => anyKind(f, 'polymorph') },
  { name: 'slow enemies', re: /\b(slows enemies|molasses|spaghetti|macaroni)\b/, ok: (f) => anyKind(f, 'slowEnemies') },
  { name: 'launch', re: /\b(uppercut|into the air)\b/, ok: (f) => anyKind(f, 'launchEnemy') },
  // Companions.
  { name: 'pet', re: /\b(pet|companion)\b/, ok: (f) => anyKind(f, 'summonPet', 'summonDrone') },
  { name: 'turret', re: /\b(turrets?|autoturret|sentrygun)\b/, ok: (f) => anyKind(f, 'summonTurret') },
  { name: 'decoy', re: /\b(decoys?)\b/, ok: (f) => anyKind(f, 'summonDecoy') },
  // Handling passives.
  { name: 'aim assist', re: /\b(aimbot|aim assist)\b/, ok: (f) => (f.top.emitter.aimAssist ?? 0) > 0 || anyFlight(f, 'homing') },
  { name: 'zoom', re: /\b(zoom|scope)\b/, ok: (f) => (f.top.emitter.zoom ?? 1) > 1 },
  { name: 'akimbo', re: /\bakimbo\b/, ok: (f) => (f.top.emitter.hands ?? 1) >= 2 || f.maxCount >= 2 },
  { name: 'rear', re: /\b(backwards?|behind me too)\b/, unless: /\bwhen i dash\b/, ok: (f) => (f.top.emitter.rear ?? 0) > 0 },
  { name: 'crit', re: /\b(critical|crits?)\b/, ok: (f) => (f.top.emitter.critBonus ?? 0) > 0 || f.triggers.has('onHeadshot') },
  // Up close.
  { name: 'melee', re: /\b(sword|katana|lightsaber|chainsaw|boxing glove|hammer|nunchucks|mace|crowbar|warhammer|machete|scythe|swordsman|boxer)\b/,
    unless: /\b(?:shoots?|fires?|throws?|launcher|that shoots \w+|earthquake)\b/, ok: (f) => f.top.emitter.kind === 'melee' },
  // The new conditions: each names its trigger.
  { name: 'on dash', re: /\bwhen i dash\b/, ok: (f) => f.triggers.has('onDash') },
  { name: 'on land', re: /\bwhen i land\b/, ok: (f) => f.triggers.has('onLand') },
  { name: 'on jump', re: /\bevery time i jump\b/, ok: (f) => f.triggers.has('onJump') },
  { name: 'on slide', re: /\b(when i slide|while sliding)\b/, ok: (f) => f.triggers.has('onSlide') || f.triggers.has('whileSliding') },
  { name: 'while moving', re: /\bwhile i am moving\b/, ok: (f) => f.triggers.has('whileMoving') },
  { name: 'while still', re: /\b(when i stand still)\b/, ok: (f) => f.triggers.has('whileStill') },
  { name: 'on headshot', re: /\bon a headshot\b/, ok: (f) => f.triggers.has('onHeadshot') },
  { name: 'on multi kill', re: /\bmulti kill\b/, ok: (f) => f.triggers.has('onMultiKill') },
  { name: 'on room start', re: /\b(start of (?:each|every) (?:room|wave)|each room)\b/, ok: (f) => f.triggers.has('onRoomStart') },
  { name: 'on pickup', re: /\bpick up a powerup\b/, ok: (f) => f.triggers.has('onPickup') },
  { name: 'near death', re: /\benemies die near me\b/, ok: (f) => f.triggers.has('onEnemyDeathNear') },
  { name: 'full health', re: /\bat full health\b/, ok: (f) => f.triggers.has('whenFullHealth') },
  { name: 'shield break', re: /\bmy shield breaks\b/, ok: (f) => f.triggers.has('onShieldBreak') },
  { name: 'every nth', re: /\bevery (?:\d+(?:st|nd|rd|th)|third|fifth|other) shot\b/, ok: (f) => f.triggers.has('everyNthShot') },
  { name: 'on miss', re: /\bwhen it misses\b/, ok: (f) => f.triggers.has('onMiss') },
  { name: 'first shot', re: /\bfirst shot\b/, ok: (f) => f.triggers.has('onFirstShot') },
];

/** The mechanics a prompt names. */
export function named(prompt: string): Mechanic[] {
  const t = prompt.toLowerCase();
  return MECHANICS.filter((m) => m.re.test(t) && !(m.unless?.test(t) ?? false));
}

/** The mechanics a prompt names that its recipe does not do. */
export function missing(prompt: string, r: Recipe): string[] {
  const f = features(r);
  return named(prompt).filter((m) => !m.ok(f)).map((m) => m.name);
}

// ---------------------------------------------------------------- (b) collisions

/** The recipe without its look and description, as a string. */
export function signature(r: Recipe): string {
  const strip = (x: Recipe): unknown => ({
    e: x.emitter, p: { ...x.projectile, glyph: undefined, shape: undefined },
    r: x.rules.map((y) => ({ ...y, effect: { ...y.effect, child: y.effect.child ? strip(y.effect.child) : undefined } })),
  });
  return JSON.stringify(strip(r));
}

/** Groups of prompts that name different mechanics but build the same recipe apart from look. */
export function collisions(rows: { prompt: string; recipe: Recipe }[]): string[][] {
  const by = new Map<string, string[]>();
  for (const row of rows) {
    const s = signature(row.recipe);
    by.set(s, [...(by.get(s) ?? []), row.prompt]);
  }
  const out: string[][] = [];
  for (const group of by.values()) {
    if (group.length < 2) continue;
    // Different prompts: two that name mechanics, neither naming all the other's (a prompt that names a
    // subset of another's mechanics may well build the same gun: "web shooter" and "sticky glue gun").
    // A sticky shot glues or freezes in this game (glue and webs hold enemies): the same mechanic.
    const alias = (m: string): string => (m === 'sticky' ? 'freeze' : m);
    const sets = group.map((p) => new Set(named(p).map((m) => alias(m.name)))).filter((x) => x.size > 0);
    const within = (a: Set<string>, b: Set<string>) => [...a].every((x) => b.has(x));
    if (sets.some((a) => sets.some((b) => !within(a, b) && !within(b, a)))) out.push(group);
  }
  return out;
}

// ---------------------------------------------------------------- (c) damage

/** Unit aim from `eye` to `to` for recipe `r`: straight, or the low arc that lands on it. */
function aimAt(r: Recipe, eye: Vec3, to: Vec3, out: Vec3): void {
  const dx = to[0] - eye[0]; const dy = to[1] - eye[1]; const dz = to[2] - eye[2];
  const flat = Math.hypot(dx, dz);
  const thrown = r.emitter.kind === 'thrown';
  const g = GRAVITY * (thrown ? Math.max(THROWN_MIN_GRAVITY, r.projectile.gravity) : r.projectile.gravity);
  let elev = Math.atan2(dy, flat);
  if (g > 0 || thrown) {
    const v = r.projectile.speed; const up = thrown ? THROW_UP_SPEED : 0;
    const heightAt = (a: number): number => { const t = flat / (v * Math.cos(a)); return (v * Math.sin(a) + up) * t - 0.5 * g * t * t; };
    let lo = -Math.PI / 3; let hi = Math.PI / 4;
    if (heightAt(lo) <= dy && heightAt(hi) >= dy) {
      for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (heightAt(mid) < dy) lo = mid; else hi = mid; }
      elev = (lo + hi) / 2;
    } else if (heightAt(hi) < dy) elev = hi;
  }
  const c = Math.cos(elev);
  out[0] = (dx / flat) * c; out[1] = Math.sin(elev); out[2] = (dz / flat) * c;
}

/**
 * Damage one dummy `distance` m straight ahead takes in 10 s from gun `r` (fitted to
 * room 1): the bot holds fire, aims at it, releases charge guns when charged. The
 * arena has a floor and far walls, so bombs and wall effects go off.
 */
export function damageAt(r: Recipe, distance: number): number {
  const sim = new Sim({ seed: 7, bounds: { min: [-30, 0, -40], max: [30, 20, 10] }, solids: [] });
  sim.setRecipe(r);
  const pos: Vec3 = [0, 1.3, -distance];
  sim.addTarget({ kind: 'dummy', pos, hp: 2 ** 24, radius: 0.5 });
  const input: FireInput = { held: true, pressed: true, reload: false };
  const eye: Vec3 = [0, 0, 0];
  const charge = sim.recipe.emitter.kind === 'charge';
  let damage = 0;
  for (let i = 0; i < Math.round(10 / DT); i++) {
    const p = sim.player;
    eye[0] = p.pos[0]; eye[1] = p.pos[1] + EYE_HEIGHT; eye[2] = p.pos[2];
    const tg = sim.targets[0]!;
    aimAt(sim.recipe, eye, tg.pos, p.aim);
    const release = charge && sim.chargeLeft <= 1e-9 && input.held;
    input.held = !release; input.pressed = !release;
    sim.step(input);
    // Swap and teleport move the player or the dummy: put them back so the distance holds.
    p.pos[0] = 0; p.pos[1] = 0; p.pos[2] = 0; p.vel[0] = 0; p.vel[1] = 0; p.vel[2] = 0;
    damage += tg.maxHp - tg.hp; tg.hp = tg.maxHp; tg.alive = true;
    tg.pos[0] = pos[0]; tg.pos[1] = pos[1]; tg.pos[2] = pos[2];
  }
  return damage;
}

/** How far the gun's own shots can fly: speed × life, half that for a boomerang (it turns at half life). */
export function reach(r: Recipe): number {
  const out = r.projectile.speed * shotLife(r);
  return r.projectile.flight.includes('boomerang') ? out / 2 : out;
}

/**
 * Pellets expected to land on a 0.5 m dummy 25 m away in 10 s: shots fired × the share
 * of the cone the dummy covers. Under 2, a wide spread missing at that range is luck, not a bug.
 */
function hitsAt25(r: Recipe): number {
  const half = r.emitter.spreadDeg / 2;
  const dummy = (Math.atan(0.5 / 25) * 180) / Math.PI;
  const share = half <= dummy ? 1 : (dummy / half) ** 2;
  return pullRate(r.emitter) * 10 * r.emitter.count * share;
}

/** `shortRange`: the gun cannot be expected to hit at 25 m (its shots stop short, or its cone is too wide). */
export interface DamageCheck { at10: number; at25: number; shortRange: boolean }

/** Where a melee gun is held to land its swing (it reaches MELEE_REACH_M, by design). */
export const MELEE_TEST_M = 2;
/** Shots slower than this are dropped where the player stands, not fired at anything. */
const DROPPED_SPEED = 8;

export function damageCheck(r: Recipe, budget = 100): DamageCheck {
  const fitted = fitToBudget(r, budget);
  if (fitted.emitter.kind === 'melee') return { at10: damageAt(fitted, MELEE_TEST_M), at25: 0, shortRange: true };
  // A shot dropped at the feet ("mine layer at my feet") or one that stops short ("boomerang flamethrower") is
  // held to land within its own reach.
  const near = fitted.projectile.speed < DROPPED_SPEED ? MELEE_TEST_M + 1 : Math.min(10, Math.max(MELEE_TEST_M, reach(fitted) * 0.8));
  return { at10: damageAt(fitted, near), at25: damageAt(fitted, 25), shortRange: reach(fitted) < 25 || hitsAt25(fitted) < 2 || fitted.emitter.trap === 1 };
}

/** A damage failure: nothing at 10 m, or nothing at 25 m for a gun that reaches that far. */
export function damageFails(d: DamageCheck): boolean {
  return d.at10 <= 0 || (!d.shortRange && d.at25 <= 0);
}

// ---------------------------------------------------------------- (d) description

/** Words the description must contain for each part of the top-level recipe. */
const SAYS: Partial<Record<string, RegExp>> = {
  explode: /explo/, freeze: /freez/, burn: /burn/, shock: /shock|lightning/, pull: /pull/, push: /push|knock/, swap: /swap/,
  shrink: /shrink/, grow: /grow|big/, slowTime: /slow/, split: /split/, teleport: /teleport/, heal: /heal/, shield: /shield/,
  zone: /zone|area/, charm: /turns the target|charm/, damageBoost: /damage/, rateBoost: /fire rate|faster/, recoilJump: /launch/,
  ricochet: /ricochet/, leech: /heal|steal/, mark: /mark/, gravityFlip: /float/, confetti: /confetti/, spawn: /spawn|release|fires|big shot|calls down|adds|drops/,
  homing: /homing/, bouncing: /bounc/, orbiting: /orbit|circle/, boomerang: /boomerang|come back|return/, piercing: /pierc/,
  sticky: /stick|sit|mine/, phasing: /wall/, accelerating: /speed|accelerat/, airdrop: /sky|above|airstrike|strike/,
  burst: /burst/, spread: /spread/, melee: /swing/, beam: /beam/, charge: /charg/, thrown: /throw|lob/, desperation: /health/,
};

/** The gun's mechanics the description does not name. */
export function unsaid(r: Recipe): string[] {
  const d = r.description.toLowerCase();
  const parts = new Set<string>([
    ...r.rules.map((x) => x.effect.kind),
    // A melee swing always cuts through: its piercing goes unsaid.
    ...r.projectile.flight.filter((f) => f !== 'straight' && !(f === 'piercing' && r.emitter.kind === 'melee')),
    ...(r.emitter.kind === 'single' ? [] : [r.emitter.kind]),
    ...((r.emitter.desperation ?? 0) > 0 ? ['desperation'] : []),
  ]);
  return [...parts].filter((p) => SAYS[p] && !SAYS[p]!.test(d));
}

// ---------------------------------------------------------------- (e) observable

/**
 * The effects of a gun's own rules that show nothing when their trigger fires: each rule's
 * trigger is fired (up to its `n` times, for "every 3rd shot") with an enemy beside the
 * shot, and the rule must leave an event the renderer, HUD or audio can show.
 */
export function unseen(r: Recipe): string[] {
  const out: string[] = [];
  r.rules.forEach((rule) => {
    const sim = new Sim({ seed: 3, bounds: { min: [-30, 0, -30], max: [30, 20, 30] }, solids: [] });
    const one = { ...r, rules: [rule] };
    sim.setRecipe(one);
    sim.player.pips = 3;
    const id = spawnEnemy(sim, 'chaser', [0, 0, -4], 1);
    const target = sim.targets.find((t) => t.id === id)!;
    const events: SimEvent[] = [];
    for (let k = 0; k < (rule.n ?? 1) && events.length === 0; k++) {
      fireTrigger(sim, sim.recipe, rule.trigger, { pos: [0, 1, -4], dir: [0, 0, -1], target, depth: 1, damage: 5 }, events);
    }
    if (events.length === 0) out.push(`${rule.trigger}:${rule.effect.kind}`);
  });
  return out;
}

// ---------------------------------------------------------------- edits

/** Guns the edit sweep changes. */
export const EDIT_BASES: readonly string[] = [
  'pistol', 'shotgun', 'sniper rifle', 'minigun', 'grenade launcher', 'rocket launcher', 'laser', 'bow', 'railgun', 'flamethrower',
  'freezing bouncy minigun', 'vampire smg', 'homing rocket launcher', 'katana', 'explosive shotgun that heals me when I reload',
  'chain lightning whip', 'boomerang axe', 'akimbo pistols', 'turret deployer', 'shotgun that fires smaller shotguns',
];

/** Changes typed between rooms: new vocabulary, slang, typos, odd words and negations. */
export const EDIT_TEXTS: readonly string[] = [
  'add fire', 'make it freeze enemies', 'more damage', 'faster', 'bigger bullets', 'homing', 'make it bounce', 'explodes on kill',
  'heals me when I dash', 'shield at the start of each room', 'explodes every 3rd shot', 'gives me a speed boost when I land',
  'makes enemies dance', 'turns enemies into frogs', 'akimbo', 'add a scope', 'shoots backwards too', 'aimbot',
  'spicy', 'frigid', 'chonky bullets', 'goes brrr', 'homign', 'explosve', 'ricoshet', 'make it zesty', 'more blorpy',
  'no more fire', 'remove the homing', 'call it the Doom Stick', 'make it purple', 'summon a pet',
];

export function editPairs(): { base: string; edit: string }[] {
  return EDIT_BASES.flatMap((base) => EDIT_TEXTS.map((edit) => ({ base, edit })));
}

const NEGATED = /\b(?:no|remove|without|stop|not)\b/;
const sameGun = (a: Recipe, b: Recipe): boolean => JSON.stringify({ ...a, description: '' }) === JSON.stringify({ ...b, description: '' });

/**
 * Why an edit that changed nothing breaks the invariant, or null when it holds: every edit changes
 * the gun (its recipe or look), unless each part it names is already there at its most (or, for
 * "no more X", already gone).
 */
export async function editFault(previous: Recipe, edit: string, after: Recipe): Promise<string | null> {
  if (!sameGun(previous, after)) return null;
  const alone = (await matchDetailed(edit.replace(NEGATED, ' '), { guess: false })).recipe;
  const kinds = new Set(previous.rules.map((x) => x.effect.kind));
  const has = alone.rules.every((x) => kinds.has(x.effect.kind)) && alone.projectile.flight.every((f) => f === 'straight' || previous.projectile.flight.includes(f));
  if (NEGATED.test(edit)) return alone.rules.some((x) => kinds.has(x.effect.kind)) ? 'negated part still there' : null;
  if (!has) return 'named part missing';
  // Numbers the edit raises: already at least that much, or at the limit.
  const raised = (k: 'damage' | 'speed' | 'size'): boolean => alone.projectile[k] > STARTER_SHOT[k] && previous.projectile[k] < Math.min(alone.projectile[k], LIMITS[k][1]);
  if ((['damage', 'speed', 'size'] as const).some(raised)) return 'stat not raised';
  if (alone.emitter.rate > STARTER_RATE && previous.emitter.rate < Math.min(alone.emitter.rate, LIMITS.rate[1])) return 'rate not raised';
  return null;
}
const STARTER_SHOT = { damage: 12, speed: 60, size: 0.15 } as const;
const STARTER_RATE = 4;
