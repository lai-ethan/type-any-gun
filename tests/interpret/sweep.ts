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
import type { EffectKind, Flight, Recipe } from '../../src/recipe/schema';
import { DT, EYE_HEIGHT, GRAVITY, Sim, THROWN_MIN_GRAVITY, THROW_UP_SPEED, shotLife } from '../../src/sim/sim';
import type { FireInput, Vec3 } from '../../src/sim/types';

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

export function allPrompts(): string[] {
  return [...combinatorialPrompts(), ...FREE_FORM];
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
  { name: 'freeze', re: /\b(freez\w*|frozen|ice|icy|icicles?|frost\w*|cryo|snowballs?|stun\w*|taser|tranquilizer|sleep|web)\b/,
    unless: /\bfreeze time\b/, ok: (f) => anyKind(f, 'freeze') },
  { name: 'burn', re: /\b(fire|fiery|flam\w*|burn\w*|incendiar\w*|napalm|lava|magma|molten|inferno|blaze|blazing|dragon|poison\w*|toxic|venom\w*|acid\w*|bleed\w*|fireball)\b/,
    unless: /\b(rapid fire|burst fire|fires? faster)\b(?!.*\b(fire|flam|burn|poison|toxic|acid|lava|napalm|dragon)\w*\b.*)/, ok: (f) => anyKind(f, 'burn', 'zone') },
  { name: 'shock', re: /\b(lightning|electric\w*|shocks?|shocking|tesla|zap\w*|thunder\w*|volts?|emp|taser|stun gun)\b/, ok: (f) => anyKind(f, 'shock') },
  { name: 'homing', re: /\b(homing|seek\w*|tracking|guided|heat seeking|bees|hornets?|wasps?|drones?|never misses|aimbot|magic missile)\b/,
    ok: (f) => anyFlight(f, 'homing') || (f.top.emitter.aimAssist ?? 0) > 0 },
  { name: 'bounce', re: /\b(bounc\w*|ricochet\w*|rubber|pinball)\b/, unless: /\bbouncing betty\b/, ok: (f) => anyFlight(f, 'bouncing') },
  { name: 'pierce', re: /\b(pierc\w*|penetrat\w*|through enemies|through everything|railgun|drill\w*)\b/, ok: (f) => anyFlight(f, 'piercing', 'phasing') },
  { name: 'through walls', re: /\b(through walls|ghost bullets|wallhack|phasing|phase|noclip)\b/, ok: (f) => anyFlight(f, 'phasing') },
  { name: 'boomerang', re: /\b(boomerang\w*|returns?|comes back|yo yo|chakram)\b/, ok: (f) => anyFlight(f, 'boomerang') },
  { name: 'orbit', re: /\b(orbit|orbits|orbiting|circles? me|satellites?|turrets?)\b/, ok: (f) => anyFlight(f, 'orbiting') || anyKind(f, 'summonTurret', 'summonOrbs') },
  { name: 'sticky', re: /\b(sticky|sticks|mines?|landmines?|c4|mine layer|bouncing betty|glue|web)\b/, ok: (f) => anyFlight(f, 'sticky') || anyKind(f, 'freeze') },
  { name: 'split', re: /\b(split\w*|fragment\w*|shatter\w*|cluster|mitosis|clone\w*|multipl\w*)\b/, ok: (f) => anyKind(f, 'split', 'spawn') },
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
  { name: 'shield', re: /\b(shield\w*|barrier)\b/, ok: (f) => anyKind(f, 'shield') },
  { name: 'teleport', re: /\b(teleport\w*|portal\w*|blink|wormhole)\b/, ok: (f) => anyKind(f, 'teleport', 'pull') },
  { name: 'swap', re: /\b(swap\w*|switch places|trade places)\b/, ok: (f) => anyKind(f, 'swap') },
  { name: 'pull', re: /\b(pulls?|pulling|vacuum|black hole|magnet\w*|gravity well|gravity gun|singularity|vortex|grappl\w*|harpoon|tornado\w*)\b/,
    ok: (f) => anyKind(f, 'pull', 'grapple', 'yank') },
  { name: 'push', re: /\b(push\w*|knockback|knocks? \w+ back|yeet|repel\w*|leaf blower|wind(?! up))\b/, ok: (f) => anyKind(f, 'push') },
  { name: 'float', re: /\b(float\w*|levitat\w*|anti ?gravity)\b|\bgravity\b(?! (?:gun|well))/,
    ok: (f) => anyKind(f, 'gravityFlip') },
  { name: 'slow time', re: /\b(time stop|stop time|slows? time|bullet time|slow motion|freeze time)\b/, ok: (f) => anyKind(f, 'slowTime', 'freezeTime') },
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
    const sets = group.map((p) => new Set(named(p).map((m) => m.name))).filter((x) => x.size > 0);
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

export function damageCheck(r: Recipe, budget = 100): DamageCheck {
  const fitted = fitToBudget(r, budget);
  if (fitted.emitter.kind === 'melee') return { at10: damageAt(fitted, MELEE_TEST_M), at25: 0, shortRange: true };
  return { at10: damageAt(fitted, 10), at25: damageAt(fitted, 25), shortRange: reach(fitted) < 25 || hitsAt25(fitted) < 2 };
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
