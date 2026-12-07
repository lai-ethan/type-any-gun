// Trace: the owner's ruling, the last word on every reading (matchDetailed). Everything the gun does must
// trace to a typed word:
//   - an effect or flight asked for outright by an effect word ("explode", "frozen", "homing", "fires back");
//     each typed word asks for one effect at most ("screams" scares; it does not also shove);
//   - the weapon's own parts (Rule.of 'arch', a class noun's own flight: a railgun pierces, a sword cuts through);
//   - for an edit, what the gun already had (the edit layer took out what it replaced);
//   - a typed thing's ONE intrinsic effect (a bee stings, a tornado pulls), only when nothing was asked outright
//     (the player said what the thing does: "frozen bolts that explode" freeze and explode, they do not also
//     pierce). A thing never brings a flight (homing, bounce, pierce, boomerang, orbit) unless a word asks it.
// Anything else is taken out. Pure.

import { normalize, type Recipe, type Rule } from '../recipe/schema';
import { ARCHETYPES } from './lexicon';
import { HOMING_WORDS } from './creatures';
import { signatureIn } from './signatures';

/** Flights that are effects (an extra the owner named): the rest say how a shot is delivered. */
export const EFFECT_FLIGHTS: ReadonlySet<string> = new Set(['homing', 'bouncing', 'piercing', 'boomerang', 'orbiting']);

const W = (s: string): RegExp => new RegExp(`\\b(?:${s})\\b`, 'gi');

/**
 * The words that ask for each effect (rule kind) or flight ("flight:homing") outright. A thing's name is not an
 * ask (a bee's poison is the bee's), except where the thing IS the effect ("bomb", "magnet", "boomerang").
 */
export const ASK: Readonly<Record<string, RegExp>> = {
  explode: W(String.raw`explo\w*|flak|dropped\s+(?:on|from)|from\s+(?:the\s+)?(?:sky|above)|shock\s*waves?|slam\w*|smash\w*|ground\s+pound\w*|earthquakes?|quakes?|seismic|tremors?|blasts?|blasting|boom|booms|booming|boomy|bombs?|bomb\w*|grenades?|rockets?|missiles?|nukes?|nuclear|detonat\w*|kaboom|c4|dynamite|tnt|blows?\s+up|blowing\s+up|kamikaze|mines?|landmines?|firecrackers?|fireworks?|cluster\w*|shrapnel|frag\w*|airstrikes?|air\s+strikes?|artillery|mortars?`),
  burn: W(String.raw`fireballs?|dragons?|burn\w*|flam\w*|fiery|fire\s+(?:bullets?|rounds?|shots?|damage|ammo|arrows?)|(?:shoots?|spits?|breathes?|sprays?|of|on|with)\s+fire|blaz\w*|incendiar\w*|ignit\w*|inferno|napalm|scorch\w*|molten|lava|magma|hot|heated|embers?|sets?\s+(?:them\s+)?(?:on\s+)?fire|torch\w*|lit|ablaze|thermite|dragon\s*breath|fire`),
  freeze: W(String.raw`freez\w*|frozen|frost\w*|ice|icy|iced|cryo\w*|chill\w*|cold|glacial|blizzard|snow\w*|winter\w*`),
  shock: W(String.raw`shock\w*|electr\w*|zap\w*|lightning|thunder\w*|tesla|volt\w*|tasers?|spark\w*|static|storm\w*|plasma|stun\s+gun`),
  poison: W(String.raw`poison\w*|toxi\w*|venom\w*|acid\w*|corros\w*|plague|diseas\w*|radioactiv\w*|nuclear\s+waste|sting\w*`),
  pull: W(String.raw`tornado\w*|whirlwind\w*|cyclone\w*|twister\w*|whirlpool\w*|pull\w*|suck\w*|vacuum\w*|magnet\w*|black\s+holes?|gravity\s+wells?|attract\w*|vortex\w*|singularit\w*|draws?\s+(?:them|enemies)\s+in`),
  push: W(String.raw`push\w*|knock\w*|fling\w*|flung|shov\w*|blows?\s+(?:them\s+)?(?:away|back)|kick\w*|punch\w*|force\w*|bash\w*|recoil|wind|gusts?|bonks?|whack\w*|smack\w*|bat\s+them`),
  knockDown: W(String.raw`knock\w*\s+(?:them\s+)?(?:down|over|off)|kick\w*|stomp\w*|trip\w*|topple\w*|sweep\w*|floor\w*`),
  slowEnemies: W(String.raw`slow\w*|sluggish|tar|mud|molasses|syrup|webs?|tangl\w*|snar\w*`),
  slowTime: W(String.raw`slow(?:s|ing)?\s+(?:down\s+)?time|bullet\s+time|slow[\s-]?mo\w*|time\s+slow\w*|matrix`),
  freezeTime: W(String.raw`stop\w*\s+time|freez\w*\s+time|time\s+stop\w*|za\s+warudo`),
  teleport: W(String.raw`teleport\w*|warp\w*|portal\w*|blink\w*`),
  swap: W(String.raw`swap\w*|switch\w*\s+places|trade\w*\s+places`),
  shrink: W(String.raw`shrink\w*|shrunk|smaller\s+enemies|tiny\s+enemies`),
  grow: W(String.raw`grow\w*|enlarg\w*|embiggen\w*|bigger\s+enemies`),
  enlarge: W(String.raw`grow\w*|enlarg\w*|embiggen\w*|inflat\w*|balloon\w*`),
  heal: W(String.raw`heal\w*|health\w*|regen\w*|medic\w*|cure\w*|restor\w*|first\s+aid|potions?`),
  leech: W(String.raw`leech\w*|life\s*steal\w*|vampir\w*|drain\w*|steal\w*\s+(?:life|health)|siphon\w*|blood\w*|suck\w*\s+blood`),
  ricochet: W(String.raw`ricochet\w*|bounc\w*|boing\w*|rebound\w*|chain\w*|mirrors?|pinball\w*`),
  mark: W(String.raw`mark\w*|tag\w*|spot\w*|target\w*|paint\w*|track\w*`),
  charm: W(String.raw`charm\w*|love\w*|lovely|befriend\w*|convert\w*|mind\s+control\w*|hypno\w*|allies|friends?|cupid|seduc\w*`),
  fear: W(String.raw`fear\w*|scar\w*|terrif\w*|frighten\w*|spook\w*|horror|scream\w*|shriek\w*|yell\w*|shout\w*|howl\w*|haunt\w*|panic\w*|flee\w*|run\s+away`),
  confetti: W(String.raw`confetti|party|parties|celebrat\w*|birthday|streamers?|fun`),
  blind: W(String.raw`blind\w*|flash\w*|dazzl\w*|glare|strobe\w*`),
  glue: W(String.raw`glue\w*|stick\w*|sticky|webs?|goo\w*|slim\w*|tar|gum|honey|trap\w*|root\w*|snare\w*|net\w*`),
  stunDance: W(String.raw`danc\w*|stun\w*|boogie|disco|groov\w*|music\w*`),
  polymorph: W(String.raw`polymorph\w*|turns?\s+(?:them|enemies|people)\s+into|transform\w*|morph\w*|sheep\w*|frogs?\b`),
  critter: W(String.raw`run\w*\s+around|roam\w*|loose|stay\w*|spawn\w*|releas\w*|let\w*\s+loose|unleash\w*|swarm\w*|lands?|chas\w*|attack\w*|set\s+loose|free`),
  spawn: W(String.raw`orbit\w*|holy|dropped|drops?|falls?|falling|from\s+(?:the\s+)?(?:sky|above)|rains?\s+(?:down|of)|split\w*|splinter\w*|cluster\w*|fragment\w*|shrapnel|smaller|minis?|spawn\w*|multipl\w*|divid\w*|shoots?|fires?|drops?|throws?|launch\w*|lays?|leaves?|spits?|releas\w*|makes?|creates?|turns?\s+into|becomes?|bursts?\s+into|full\s+of`),
  split: W(String.raw`split\w*|splinter\w*|divid\w*|smaller|fork\w*|multipl\w*|copies|clones?|shatter\w*`),
  zone: W(String.raw`zones?|gas\w*|lava|magma|acid\w*|molten|tar\s+pits?|puddles?|pools?|areas?|fields?|clouds?|auras?|lingers?|lingering|patch\w*|carpet\w*|ground|floor|burning\s+ground|fire\s+wall|wall\s+of`),
  puddle: W(String.raw`puddles?|pools?|spill\w*|leak\w*|slick\w*|oil\w*|melt\w*|goo\w*|ooze\w*|liquid|water`),
  gasCloud: W(String.raw`gas\w*|clouds?|fart\w*|smoke\w*|stink\w*|smell\w*|fumes?|mist|fog|spore\w*|toxic\s+cloud`),
  shield: W(String.raw`shield\w*|protect\w*|barrier\w*|bubble\w*|block\w*|guard\w*|defen\w*`),
  armor: W(String.raw`armou?r\w*|tank\w*|tough\w*|plated|plating|defen\w*`),
  thorns: W(String.raw`thorn\w*|spik\w*|reflect\w*|retaliat\w*|revenge|damage\s+back|(?:fires?|shoots?|hits?|sends?)\s+(?:\w+\s+)?back`),
  summonPet: W(String.raw`pets?|companions?|follow\w*\s+me|helps?\s+me|sidekicks?|buddy|buddies|ally|allies|familiar|summon\w*|minions?|guards?\s+me|fights?\s+for\s+me|tame\w*|loyal`),
  summonDrone: W(String.raw`drones?|summon\w*|minions?|bots?`),
  summonTurret: W(String.raw`turrets?|sentr\w*|summon\w*`),
  summonOrbs: W(String.raw`orbs?|wisps?|satellites?|summon\w*|orbit\w*`),
  summonDecoy: W(String.raw`decoys?|holograms?|clones?|dummy|dummies|summon\w*|copy|copies|illusions?`),
  damageBoost: W(String.raw`damage\s+boost\w*|stronger|rage|enrag\w*|fury|berserk\w*|power\s*up\w*|empower\w*|overcharg\w*|buff\w*|bloodlust`),
  rateBoost: W(String.raw`faster|frenzy|rate\s+boost\w*|adrenaline|haste|speed\s+up|overclock\w*|buff\w*`),
  rampDamage: W(String.raw`ramp\w*|builds?\s+up|stronger|grows?|more\s+each|stack\w*|momentum|heats?\s+up|winds?\s+up|angrier`),
  speedBoost: W(String.raw`speed\w*|faster|run\w*|haste|zoom\w*|sprint\w*|quick\w*|fast|move\w*|zoomies|swift\w*`),
  jumpBoost: W(String.raw`jump\w*|leap\w*|springs?|spring\w*|hop\w*|bounc\w*`),
  lowGravitySelf: W(String.raw`float\w*|low\s+gravity|moon\w*|gravity|feather\w*|light\s+as`),
  glide: W(String.raw`glid\w*|float\w*|wings?|fly|flying|parachut\w*|hover\w*`),
  jetpack: W(String.raw`jet\s*pack\w*|fly|flying|flight|rocket\s+boots|hover\w*|thrust\w*`),
  dashReset: W(String.raw`dash\w*`),
  dashBoost: W(String.raw`dash\w*|lunge\w*|charge\s+at`),
  ammoRefill: W(String.raw`ammo\w*|refill\w*|reload\w*|bullets?\s+back|infinite|endless|bottomless`),
  reloadBoost: W(String.raw`reload\w*`),
  maxPipUp: W(String.raw`health\w*|hearts?|max\s+hp|life|lives|vitality`),
  extraLife: W(String.raw`extra\s+lives?|extra\s+life|second\s+chance|revive\w*|resurrect\w*|lives|phoenix|immortal\w*|cheat\s+death`),
  invisibility: W(String.raw`invisib\w*|cloak\w*|stealth\w*|vanish\w*|hide\w*|unseen|ghost\w*|camouflag\w*`),
  growSelf: W(String.raw`(?:grow|bigger|giant|huge|enlarge)\s+(?:me|myself)|makes?\s+me\s+(?:big|bigger|giant|huge)`),
  shrinkSelf: W(String.raw`(?:shrink|smaller|tiny)\s+(?:me|myself)|makes?\s+me\s+(?:small|smaller|tiny)`),
  invulnerable: W(String.raw`invulnerab\w*|invincib\w*|immortal\w*|god\s*mode|untouchable|immune`),
  magnet: W(String.raw`fetch\w*|retriev\w*|magnet\w*|pickups?|collect\w*|loot|vacuum\w*|attract\w*`),
  scoreMult: W(String.raw`scores?|points|combo\w*`),
  dropPickup: W(String.raw`drops?|loot|coins?|money|cash|gold|treasure|pi[nñ]atas?|candy|rewards?|dollars?`),
  luck: W(String.raw`luck\w*|crit\w*|fortune|jackpot|gambl\w*|dice|casino|random\w*|chance`),
  rocketJump: W(String.raw`rocket\s+jump\w*|blast\s+jump\w*|launch\w*\s+me|propel\w*`),
  recoilJump: W(String.raw`recoil\w*|launch\w*\s+me|knocks?\s+me|propel\w*|push\w*\s+me|kick\w*\s+back`),
  grapple: W(String.raw`grappl\w*|hook\w*|zip\s*line\w*|swing\w*|tether\w*|rope\w*|whip\w*`),
  blink: W(String.raw`blink\w*|teleport\w*|warp\w*|dash\w*`),
  gravityFlip: W(String.raw`gravity\w*|upside\s+down|anti[\s-]?gravity|levitat\w*|float\w*`),
  gravityWorld: W(String.raw`gravity\w*|heavy|levitat\w*|float\w*|weightless`),
  launchEnemy: W(String.raw`launch\w*|yeet\w*|fling\w*|toss\w*|uppercut\w*|flying|into\s+the\s+air|up\s+in\s+the\s+air|sky\w*|tornado\w*|abduct\w*|geysers?|catapult\w*|throws?\s+them`),
  yank: W(String.raw`yank\w*|hook\w*|drag\w*|reel\w*|pull\w*|lasso\w*|tether\w*|whip\w*`),
  bounty: W(String.raw`bount\w*|rewards?|wanted|prize\w*|loot`),
  reveal: W(String.raw`reveal\w*|x[\s-]?ray\w*|see\s+through|wall\s*hack|radar|scan\w*|sonar|detect\w*|eyes?|vision|spot\w*`),
  corpseExplode: W(String.raw`corpses?|bodies|explod\w*|blow\w*\s+up|pop\w*`),
  chainOnDeath: W(String.raw`chain\w*|spread\w*|jumps?\s+to|domino\w*|contagio\w*|infect\w*`),
  shatter: W(String.raw`shatter\w*|smash\w*|break\w*|crack\w*|glass|crystal\w*`),
  eat: W(String.raw`eat\w*|devour\w*|chomp\w*|swallow\w*|bite\w*|munch\w*|gobbl\w*|consum\w*|hungry`),
  slam: W(String.raw`slam\w*|ground\s+pound\w*|smash\w*|stomp\w*|crush\w*|quake\w*`),
  repelAura: W(String.raw`repel\w*|auras?|force\s+fields?|keeps?\s+(?:them|enemies)\s+away|push\w*\s+away`),
};

/** Words that ask a flight outright. */
const ASK_FLIGHT: Readonly<Record<string, RegExp>> = {
  homing: new RegExp(`${HOMING_WORDS.source}|\\b(?:smart|guided|magic\\s+missiles?|drones?|nanobots?|nanites?|heat\\s+seek\\w*)\\b`, 'gi'),
  bouncing: W(String.raw`bounc\w*|ricochet\w*|boing\w*|rebound\w*|rubber|pinball\w*|super\s*balls?|bouncy\s+balls?|springy`),
  piercing: W(String.raw`pierc\w*|penetrat\w*|through|armou?r[\s-]piercing|drill\w*|holes|lance|skewer\w*|impal\w*|rail\s*guns?|lasers?|beams?`),
  boomerang: W(String.raw`boomerang\w*|returns?|returning|comes?\s+back|come\s+back|yo[\s-]?yos?|yoyos?|frisbees?|chakrams?`),
  orbiting: W(String.raw`orbit\w*|circl\w*|around\s+(?:me|you|myself)|satellites?|spin\w*\s+around|halo`),
};

/**
 * Things whose one obvious effect is a flight (an arrow pierces, a drone homes in, a frisbee bounces): the flight
 * may be that thing's intrinsic effect. Any other thing never brings a flight unasked (a banana is no boomerang).
 */
const THING_FLIGHT: Readonly<Record<string, RegExp>> = {
  piercing: W(String.raw`arrows?|bolts?|nails?|spears?|javelins?|lances?|darts?|needles?|cards?|spikes?|blades?|saws?|sawblades?|buzz\s*saws?|swords?|knives|knife|scythes?|cleavers?|shurikens?|throwing\s+stars?|harpoons?|stakes?|railguns?|icicles?|quills?|thorns?|tridents?|daggers?|machetes?|katanas?|axes?|hatchets?`),
  homing: W(String.raw`drones?|stars?|fireflies|firefly|wisps?|spirits?|souls?|fairies|fairy|ghosts?|bats?|eagles?|hawks?|owls?|pigeons?|crows?|seekers?`),
  bouncing: W(String.raw`balls?|frisbees?|discs?|disks?|coins?|pinballs?|marbles?|basketballs?|tennis|footballs?|soccer|bowling|springs?|jelly|slime\w*|super\s*balls?|rubber`),
  boomerang: W(String.raw`frisbees?|chakrams?|yo\s*yos?|discs?|disks?`),
  orbiting: W(String.raw`moons?|satellites?|planets?|electrons?`),
};

/** Words that ask two effects by name. */
const BOTH: readonly { re: RegExp; units: readonly string[] }[] = [
  { re: /\bfireballs?\b/i, units: ['burn', 'explode'] },
];

/** Elemental natures a thing keeps beside a typed effect ("explosive snake gun" still bites with venom). */
const ELEMENTAL: ReadonlySet<string> = new Set(['poison', 'freeze', 'shock']);
/** Things whose whole nature the owner asked for by name. */
const OWNER_NATURE = /\b(?:poop|poo|dung|manure)\b/i;

/** A class noun's own flights ("railgun" pierces): read from the archetypes. */
const ARCH_FLIGHTS: readonly { re: RegExp; flights: readonly string[] }[] = ARCHETYPES
  .filter((a) => (a.apply.projectile?.flight ?? []).some((f) => EFFECT_FLIGHTS.has(f)))
  .map((a) => ({ re: new RegExp(`\\b(?:${a.phrases.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '[\\s-]+')).join('|')})s?\\b`, 'i'),
    flights: (a.apply.projectile!.flight ?? []).filter((f) => EFFECT_FLIGHTS.has(f)) }));

/** A spawn whose children only blow up (a cluster's bomblets) is part of the blast. */
function blastChild(r: Rule): boolean {
  const c = r.effect.child;
  return r.effect.kind === 'spawn' && c !== undefined && c.rules.length > 0 && c.rules.every((x) => x.effect.kind === 'explode');
}

/** The unit a rule counts as: its kind (a cluster's bomblets are its blast). */
export const unitOf = (x: Rule): string => (blastChild(x) ? 'explode' : x.effect.kind);

/**
 * The effect units of `r` beyond its weapon's own parts: each rule kind once, and each effect flight
 * ("flight:homing"; a melee swing's cut-through and a ricochet's bounce are part of those).
 */
export function unitsOf(r: Recipe): string[] {
  const out: string[] = [];
  for (const x of r.rules) {
    if (x.of === 'arch') continue;
    const k = unitOf(x);
    if (!out.includes(k)) out.push(k);
  }
  for (const f of r.projectile.flight) {
    if (!EFFECT_FLIGHTS.has(f)) continue;
    if (f === 'bouncing' && out.includes('ricochet')) continue;
    if (f === 'piercing' && r.emitter.kind === 'melee') continue;
    out.push(`flight:${f}`);
  }
  return out;
}

const UNDO = /^\s*(?:undo|revert|go\s+back|change\s+it\s+back|put\s+it\s+back|take\s+(?:that|it)\s+back|back\s+to\s+|ctrl\s*z)/i;
/** Phrases that say what the gun does to the player's own shield (a held guard), counted as an ask for nothing else. */
const REFLECT_ASK = /\b(?:reflect\w*|deflect\w*|(?:sends?|bounces?|fires?|shoots?|hits?)\s+(?:\w+\s+)?back)\b/i;

/** The regex that asks for unit `u`, or undefined. */
function askOf(u: string): RegExp | undefined {
  return u.startsWith('flight:') ? ASK_FLIGHT[u.slice(7)] : ASK[u];
}

/**
 * Which of `units` the text asks for outright: each typed word (match) asks one unit at most, the units
 * taken in order (the readers put a word's own effect first).
 */
export function askedUnits(units: readonly string[], text: string): Set<string> {
  const t = text.toLowerCase().replace(/['’]/g, '').replace(/-/g, ' ');
  // Each unit's candidate words (as spans); a word stands for one unit at most: a matching of units to words
  // (augmenting paths), so "boomerang" goes to the boomerang flight even though "boom" could be a blast.
  const spans: string[] = [];
  const cands = units.map((u) => {
    const re = askOf(u);
    if (!re) return [] as number[];
    return [...t.matchAll(new RegExp(re.source, 'gi'))].map((m) => {
      const key = `${m.index!}:${m.index! + m[0].length}`;
      let i = spans.indexOf(key);
      if (i < 0) { spans.push(key); i = spans.length - 1; }
      return i;
    });
  });
  const range = (k: string) => k.split(':').map(Number) as [number, number];
  const overlap = (a: number, b: number) => { const [x0, x1] = range(spans[a]!); const [y0, y1] = range(spans[b]!); return x0 < y1 && y0 < x1; };
  const owner: (number | undefined)[] = [];
  const takenBy = (w: number): number | undefined => {
    for (let i = 0; i < owner.length; i++) if (owner[i] !== undefined && owner[i] !== w && overlap(owner[i]!, w)) return i;
    return owner.indexOf(w) >= 0 ? owner.indexOf(w) : undefined;
  };
  const tryUnit = (u: number, seen: Set<number>): boolean => {
    for (const w of cands[u]!) {
      if (seen.has(w)) continue;
      seen.add(w);
      const other = takenBy(w);
      if (other === undefined || (other !== u && tryUnit(other, seen))) {
        // The other unit moved off: take the word.
        if (other !== undefined && owner[other] !== undefined && overlap(owner[other]!, w)) continue;
        owner[u] = w;
        return true;
      }
    }
    return false;
  };
  for (let u = 0; u < units.length; u++) { owner[u] = undefined; tryUnit(u, new Set()); }
  const out = new Set<string>();
  units.forEach((u, i) => { if (owner[i] !== undefined) out.add(u); });
  return out;
}

/**
 * `r` keeping only what traces to a typed word (see the header). `previous` is the gun an edit is read onto.
 * `r` itself when everything traces.
 */
/** The units a weapon class brings by its name ("railgun" pierces), read from the text. */
export function archFlightsIn(text: string): Set<string> {
  return new Set(ARCH_FLIGHTS.filter((a) => a.re.test(text)).flatMap((a) => a.flights.map((f) => `flight:${f}`)));
}

/**
 * The units `r` may carry from what the text named rather than asked: a class's own flights, a signature's
 * whole nature (a landmine, a poop launcher), and a companion the gun calls.
 */
export function namedNature(r: Recipe, text: string): Set<string> {
  const units = unitsOf(r);
  const out = new Set([...archFlightsIn(text)].filter((u) => units.includes(u)));
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  if ((sig && !REFLECT_ASK.test(text)) || OWNER_NATURE.test(text)) for (const u of units) if (!u.startsWith('flight:')) out.add(u);
  if (r.look.hold === 'whistle' || r.look.companion) for (const u of units) if (/^summon/.test(u)) out.add(u);
  return out;
}

/** How a readback row says each unit (any of these words names it). */
const UNIT_SAID: Readonly<Record<string, { re: string; say: string }>> = {
  'flight:homing': { re: 'HOMING', say: 'HOMING' },
  'flight:bouncing': { re: 'BOUNC|RICOCHET', say: 'BOUNCES' },
  'flight:piercing': { re: 'PIERC|CUTS THROUGH', say: 'PIERCING' },
  'flight:boomerang': { re: 'BOOMERANG|COMES BACK', say: 'COMES BACK' },
  'flight:orbiting': { re: 'ORBIT|RING OF', say: 'ORBITS YOU' },
  'flight:sticky': { re: 'STICK', say: 'STICKS' },
  'flight:phasing': { re: 'THROUGH WALLS|PHAS', say: 'THROUGH WALLS' },
  'flight:accelerating': { re: 'SPEEDS UP|ACCELERAT', say: 'SPEEDS UP' },
  'flight:airdrop': { re: 'FROM THE SKY|AIRDROP|AIRSTRIKE', say: 'FROM THE SKY' },
  'flight:sliding': { re: 'SLID', say: 'SLIDES' },
  critter: { re: 'CHASES', say: 'LANDS · CHASES' },
  summonPet: { re: 'PET|ALLY', say: 'PET' },
  summonDrone: { re: 'DRONE', say: 'DRONE' },
  explode: { re: 'EXPLO|BLAST', say: 'EXPLODES' },
  ammoRefill: { re: 'AMMO REFILL|NEVER RELOADS|REFILLS', say: 'AMMO REFILL' },
  spawn: { re: 'SPAWN|SPLIT|SHOTS|CHILD|SMALLER', say: 'SPAWNS SHOTS' },
  ricochet: { re: 'RICOCHET|BOUNC|HOPS', say: 'RICOCHET' },
};

/** The regex a readback row names unit `u` by, and the words to say it with. */
export function unitSaid(u: string): { re: RegExp; say: string } {
  const d = UNIT_SAID[u];
  if (d) return { re: new RegExp(d.re), say: d.say };
  const k = u.replace(/^flight:/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();
  return { re: new RegExp(k), say: k };
}

/** The regex of the words that ask (or name) unit `u`, if any. */
export function wordsOf(u: string): RegExp | undefined {
  const a = askOf(u);
  return a ? new RegExp(a.source, 'i') : undefined;
}

export function traceToWords(r: Recipe, text: string, previous?: Recipe): Recipe {
  if (typeof text !== 'string' || text.trim() === '' || UNDO.test(text)) return r;
  const units = unitsOf(r);
  if (units.length === 0) return r;
  const had = new Set(previous ? unitsOf(normalize(previous)) : []);
  const fresh = units.filter((u) => !had.has(u));
  if (fresh.length === 0) return r;
  const ws = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const sig = signatureIn(ws) ?? signatureIn(ws.map((w) => w.replace(/s$/, '')));
  const archFlights = new Set(ARCH_FLIGHTS.filter((a) => a.re.test(text)).flatMap((a) => a.flights.map((f) => `flight:${f}`)));
  const asked = askedUnits(fresh, text);
  // Words that are two effects at once by name ("fireball": a ball of fire that bursts).
  for (const d of BOTH) if (d.re.test(text)) for (const u of d.units) if (fresh.includes(u)) asked.add(u);
  // A spawn of bomblets is asked by the words that ask for the spawn ("fires smaller bazookas").
  if (fresh.includes('explode') && !asked.has('explode') && r.rules.some((x) => x.effect.kind === 'spawn' && unitOf(x) === 'explode')
    && new RegExp(ASK.spawn!.source, 'i').test(text.toLowerCase())) asked.add('explode');
  const reflect = REFLECT_ASK.test(text);
  const anyAsked = asked.size > 0 || reflect;
  const keep = new Set<string>([...had, ...asked, ...[...archFlights].filter((f) => fresh.includes(f))]);
  // A signature (a poop launcher, a landmine) keeps its whole nature beside what was asked, unless the player
  // said what it does instead ("a shield that fires back" reflects; it does not also shove).
  if (sig && !reflect) for (const u of fresh) if (!u.startsWith('flight:')) keep.add(u);
  // Beside what was asked, a thing keeps its one elemental nature (a snake's venom, a dragon's fire), nothing else.
  if (anyAsked) {
    const el = r.rules.find((x) => x.of !== 'arch' && ELEMENTAL.has(x.effect.kind) && fresh.includes(unitOf(x)) && !keep.has(unitOf(x)));
    if (el && ![...asked].some((u) => ELEMENTAL.has(u))) keep.add(unitOf(el));
  }
  // A companion the gun calls (a pet dog, a drone) is the gun itself.
  if (r.look.hold === 'whistle' || r.look.companion) for (const u of fresh) if (/^summon/.test(u)) keep.add(u);
  // The owner's poop launcher glues, leaves a puddle and stinks: its whole nature, always.
  if (OWNER_NATURE.test(text)) for (const u of fresh) if (!u.startsWith('flight:')) keep.add(u);
  if (!anyAsked) {
    // A signature (a poop launcher, a landmine) keeps its own nature; a thing keeps its one intrinsic effect.
    const t = text.toLowerCase().replace(/-/g, ' ');
    const intrinsic = fresh.filter((u) => !keep.has(u) && (!u.startsWith('flight:') || new RegExp(THING_FLIGHT[u.slice(7)]?.source ?? '$^', 'i').test(t)));
    if (sig) for (const u of intrinsic) keep.add(u);
    else if (intrinsic.length > 0) keep.add(intrinsic[0]!);
  }
  if (units.every((u) => keep.has(u))) return r;
  const rules = r.rules.filter((x) => x.of === 'arch' || keep.has(unitOf(x)));
  const flight = r.projectile.flight.filter((f) => !EFFECT_FLIGHTS.has(f) || keep.has(`flight:${f}`)
    || (f === 'bouncing' && keep.has('ricochet')) || (f === 'piercing' && r.emitter.kind === 'melee'));
  return { ...r, rules, projectile: { ...r.projectile, flight: flight.length > 0 ? flight : ['straight'] } };
}
