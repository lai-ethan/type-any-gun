// The effect allowlist (the owner's ruling, as data): the ONLY words that may put an effect, a flight that is
// not straight, or a special delivery on a gun. trace.ts applies it as the last word on every reading.
//   ASK:   explicit effect words, asking for an effect outright ("burning", "explodes", "homing", "poisons").
//   THING: things whose ONE intrinsic effect any player would expect (fire burns, a bee stings, a bomb
//          explodes, a magnet pulls, an arrow pierces). A thing brings that one effect, nothing else.
// Every other word (adjectives, emotions, places, times, buildings, greetings, sounds, abstract nouns, and
// things with no single obvious effect) is look only: whatever a reader made of it, the effect is taken out.
// A weapon noun's own parts (Rule.of 'arch', a class's own flights) and an owner-curated signature
// (signatures.ts) are outside this list: they are what the weapon is. Pure data.

import { HOMING_WORDS } from './creatures';

const W = (s: string): RegExp => new RegExp(`\\b(?:${s})\\b`, 'gi');

/** "fire" the element, not the verb or the firing words ("rapid fire", "fires fast", "fire rate"). */
const FIRE = String.raw`(?<!\b(?:rapid|quick|full|semi|auto|cease|to|can|will|i|it|you|that|and|then|they|which|who|guns?|cannons?|weapons?)\s)fire(?!\s+(?:rate|fast|faster|quick|quickly|slow|slower|slowly|speed|rapidly|more|less|twice|three|four|again|once|at|off|away|bullets?\s+fast|\d))`;

/**
 * Words that ask each effect (rule kind) outright. A word on the NOT_ASK list never asks anything, whatever these
 * patterns would make of it ("love" is no charm, "party" no confetti, "tower" no turret).
 */
export const ASK: Readonly<Record<string, RegExp>> = {
  explode: W(String.raw`explo\w*|flak|dropped\s+(?:on|from)|from\s+(?:the\s+)?(?:sky|above)|shock\s*waves?|slam\w*|smash\w*|ground\s+pound\w*|earthquakes?|quakes?|seismic|tremors?|blasts?|blasting|boom|booms|booming|boomy|bombs?|bomb\w*|grenades?|rockets?|missiles?|nukes?|nuclear|detonat\w*|kaboom|c4|dynamite|tnt|blows?\s+up|blowing\s+up|kamikaze|mines?|landmines?|firecrackers?|fireworks?|cluster\w*|shrapnel|frag\w*|airstrikes?|air\s+strikes?|artillery|mortars?`),
  burn: W(String.raw`bleed\w*|cuts|cutting|slices|slicing|stabs|stabbing|lacerat\w*|fireballs?|dragons?|burn\w*|flam\w*|fiery|fire\s+(?:bullets?|rounds?|shots?|damage|ammo|arrows?)|(?:shoots?|spits?|breathes?|sprays?|of|on|with)\s+fire|blaz\w*|incendiar\w*|ignit\w*|inferno|napalm|scorch\w*|molten|lava|magma|hot|heated|embers?|sets?\s+(?:them\s+)?(?:on\s+)?fire|torch\w*|lit|ablaze|thermite|dragon\s*breath|fire`),
  freeze: W(String.raw`icey|traps?\s+(?:them|enemies)|sleep\w*|tranq\w*|sedat\w*|stun\w*|freez\w*|frozen|frost\w*|ice|icy|iced|cryo\w*|chill\w*|cold|glacial|blizzard|snow\w*|winter\w*`),
  shock: W(String.raw`lightning\w*|emps?|shock\w*|electr\w*|zap\w*|lightning|thunder\w*|tesla|volt\w*|tasers?|spark\w*|static|storm\w*|plasma|stun\s+gun`),
  poison: W(String.raw`poision\w*|posion\w*|poisen\w*|poison\w*|toxi\w*|venom\w*|acid\w*|corros\w*|plague|diseas\w*|radioactiv\w*|nuclear\s+waste|sting\w*`),
  pull: W(String.raw`gravity\s+(?:guns?|beams?)|tornado\w*|whirlwind\w*|cyclone\w*|twister\w*|whirlpool\w*|pull\w*|suck\w*|vacuum\w*|magnet\w*|black\s+holes?|gravity\s+wells?|attract\w*|vortex\w*|singularit\w*|draws?\s+(?:them|enemies)\s+in`),
  push: W(String.raw`yeet\w*|push\w*|knock\w*|fling\w*|flung|shov\w*|blows?\s+(?:them\s+)?(?:away|back)|kick\w*|punch\w*|force\w*|bash\w*|recoil|wind|gusts?|bonks?|whack\w*|smack\w*|bat\s+them`),
  knockDown: W(String.raw`knock\w*\s+(?:them\s+)?(?:down|over|off)|kick\w*|stomp\w*|trip\w*|topple\w*|sweep\w*|floor\w*`),
  slowEnemies: W(String.raw`slow\w*|sluggish|tar|mud|molasses|syrup|webs?|tangl\w*|snar\w*`),
  slowTime: W(String.raw`slow(?:s|ing)?\s+(?:down\s+)?time|bullet\s+time|slow[\s-]?mo\w*|time\s+slow\w*|matrix`),
  freezeTime: W(String.raw`time\s+freez\w*|stop\w*\s+time|freez\w*\s+time|time\s+stop\w*|za\s+warudo`),
  teleport: W(String.raw`teleport\w*|warp\w*|portal\w*|blink\w*`),
  swap: W(String.raw`swap\w*|switch\w*\s+places|trade\w*\s+places`),
  shrink: W(String.raw`shrink\w*|shrunk|smaller\s+enemies|tiny\s+enemies`),
  grow: W(String.raw`gets?\s+bigger|grows?\s+bigger|bigger\s+the\s+longer|bigger\s+the\s+(?:bullets?|shots?)|(?:bullets?|shots?)\s+(?:gets?|grows?)\s+bigger|grow\w*|enlarg\w*|embiggen\w*|bigger\s+enemies`),
  enlarge: W(String.raw`(?:enemies|them)\s+bigger|makes?\s+(?:them|enemies)\s+(?:grow|bigger|huge|giant)|grow\w*|enlarg\w*|embiggen\w*|inflat\w*|balloon\w*`),
  heal: W(String.raw`heal\w*|health\w*|regen\w*|medic\w*|cure\w*|restor\w*|first\s+aid|potions?`),
  leech: W(String.raw`leech\w*|life\s*steal\w*|vampir\w*|drain\w*|steal\w*\s+(?:life|health)|siphon\w*|blood\w*|suck\w*\s+blood`),
  ricochet: W(String.raw`ricochet\w*|bounc\w*|boing\w*|rebound\w*|chain\w*|mirrors?|pinball\w*`),
  mark: W(String.raw`mark\w*|tag\w*|spot\w*|target\w*|paint\w*|track\w*`),
  charm: W(String.raw`confus\w*|charm\w*|love\w*|lovely|befriend\w*|convert\w*|mind\s+control\w*|hypno\w*|allies|friends?|cupid|seduc\w*`),
  fear: W(String.raw`fear\w*|scar\w*|terrif\w*|frighten\w*|spook\w*|horror|scream\w*|shriek\w*|yell\w*|shout\w*|howl\w*|haunt\w*|panic\w*|flee\w*|run\s+away`),
  confetti: W(String.raw`confetti|party|parties|celebrat\w*|birthday|streamers?|fun`),
  blind: W(String.raw`blind\w*|flash\w*|dazzl\w*|glare|strobe\w*`),
  glue: W(String.raw`glue\w*|stick\w*|sticky|webs?|goo(?:ey|s|ier|iest|y)?|slim\w*|tar|gum|honey|trap\w*|root\w*|snare\w*|net\w*`),
  stunDance: W(String.raw`danc\w*|stun\w*|boogie|disco|groov\w*|music\w*`),
  polymorph: W(String.raw`turns?\s+\w+\s+into|polymorph\w*|turns?\s+(?:them|enemies|people)\s+into|transform\w*|morph\w*|sheep\w*|frogs?\b`),
  critter: W(String.raw`run\w*\s+around|roam\w*|loose|stay\w*|spawn\w*|releas\w*|let\w*\s+loose|unleash\w*|swarm\w*|lands?|chas\w*|attack\w*|set\s+loose|free`),
  spawn: W(String.raw`clon\w*|(?:bullet|shot)\s+(?:\w+\s+)?(?:is|gets|becomes)\s+(?:huge|giant|big|massive|enormous)|(?:last|first|next|final)\s+(?:bullet|shot)\s+(?:\w+\s+){0,3}is\s+(?:huge|giant|big|massive|enormous)|circl\w*|halo|satellites?|solar\s+system|orbit\w*|holy|dropped|drops?|falls?|falling|from\s+(?:the\s+)?(?:sky|above)|rains?\s+(?:down|of)|split\w*|splinter\w*|cluster\w*|fragment\w*|shrapnel|smaller|minis?|spawn\w*|multipl\w*|divid\w*|shoots?|fires?|drops?|throws?|launch\w*|lays?|leaves?|spits?|releas\w*|makes?|creates?|turns?\s+into|becomes?|bursts?\s+into|full\s+of`),
  split: W(String.raw`mitosis|split\w*|splinter\w*|divid\w*|smaller|fork\w*|multipl\w*|copies|clones?|shatter\w*`),
  zone: W(String.raw`on\s+the\s+(?:ground|floor)|zones?|gas\w*|lava|magma|acid\w*|molten|tar\s+pits?|puddles?|pools?|areas?|fields?|clouds?|auras?|lingers?|lingering|patch\w*|carpet\w*|ground|floor|burning\s+ground|fire\s+wall|wall\s+of`),
  puddle: W(String.raw`puddles?|pools?|spill\w*|leak\w*|slick\w*|oil\w*|melt\w*|goo(?:ey|s|ier|iest|y)?|ooze\w*|liquid|water`),
  gasCloud: W(String.raw`gas\w*|clouds?|fart\w*|smoke\w*|stink\w*|smell\w*|fumes?|mist|fog|spore\w*|toxic\s+cloud`),
  shield: W(String.raw`shield\w*|protect\w*|barrier\w*|bubble\w*|block\w*|guard\w*|defen\w*`),
  armor: W(String.raw`armou?r\w*|tank\w*|tough\w*|plated|plating|defen\w*`),
  thorns: W(String.raw`thorn\w*|spik\w*|reflect\w*|retaliat\w*|revenge|damage\s+back|(?:fires?|shoots?|hits?|sends?)\s+(?:\w+\s+)?back`),
  summonPet: W(String.raw`calls?\s+(?:a\s+|in\s+(?:a\s+)?)?(?:pack|team|army|swarm|squad|flock|horde)|pets?|companions?|follow\w*\s+me|helps?\s+me|sidekicks?|buddy|buddies|ally|allies|familiar|summon\w*|minions?|guards?\s+me|fights?\s+for\s+me|tame\w*|loyal`),
  summonDrone: W(String.raw`drones?|summon\w*|minions?|bots?`),
  summonTurret: W(String.raw`turrets?|sentr\w*|summon\w*`),
  summonOrbs: W(String.raw`orbs?|wisps?|satellites?|summon\w*|orbit\w*`),
  summonDecoy: W(String.raw`decoys?|holograms?|clones?|dummy|dummies|summon\w*|copy|copies|illusions?`),
  damageBoost: W(String.raw`damage\s+boost\w*|stronger|rage|enrag\w*|fury|berserk\w*|power\s*up\w*|empower\w*|overcharg\w*|buff\w*|bloodlust`),
  rateBoost: W(String.raw`spins?\s+up|spin[\s-]?up|winds?\s+up|faster|frenzy|rate\s+boost\w*|adrenaline|haste|speed\s+up|overclock\w*|buff\w*`),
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
  dropPickup: W(String.raw`on\s+kills?|per\s+kill|when\s+(?:i\s+|you\s+)?kill\w*|enemies\s+drop|drop\s+on\s+death|drops?|loot|coins?|money|cash|gold|treasure|pi[nñ]atas?|candy|rewards?|dollars?`),
  luck: W(String.raw`power\s*ups?|luck\w*|crit\w*|fortune|jackpot|gambl\w*|dice|casino|random\w*|chance`),
  rocketJump: W(String.raw`rocket\s+jump\w*|blast\s+jump\w*|launch\w*\s+me|propel\w*`),
  recoilJump: W(String.raw`rocket\s+jump\w*|recoil\w*|launch\w*\s+me|knocks?\s+me|propel\w*|push\w*\s+me|kick\w*\s+back`),
  grapple: W(String.raw`grappl\w*|hook\w*|zip\s*line\w*|swing\w*|tether\w*|rope\w*|whip\w*`),
  blink: W(String.raw`portal\w*|blink\w*|teleport\w*|warp\w*|dash\w*`),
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
export const ASK_FLIGHT: Readonly<Record<string, RegExp>> = {
  homing: new RegExp(`${HOMING_WORDS.source}|\\b(?:smart|guid\\w*|guiid\\w*|guided|magic\\s+missiles?|drones?|nanobots?|nanites?|heat\\s+seek\\w*)\\b`, 'gi'),
  bouncing: W(String.raw`bounc\w*|ricochet\w*|boing\w*|rebound\w*|rubber|pinball\w*|super\s*balls?|bouncy\s+balls?|springy`),
  piercing: W(String.raw`pierc\w*|penetrat\w*|through|armou?r[\s-]piercing|drill\w*|holes|lance|skewer\w*|impal\w*|rail\s*guns?|lasers?|beams?`),
  boomerang: W(String.raw`boomerang\w*|returns?|returning|comes?\s+back|come\s+back|yo[\s-]?yos?|yoyos?|frisbees?|chakrams?`),
  orbiting: W(String.raw`orbit\w*|circl\w*|around\s+(?:me|you|myself)|satellites?|spin\w*\s+around|halo`),
};

/** Words that ask a delivery outright (a flight that is not an effect): sticking, speeding up, sliding, through walls, from the sky. */
export const ASK_DELIVERY: Readonly<Record<string, RegExp>> = {
  sticky: W(String.raw`stick(?:s|y|ing)?|stuck|adhesive|glue\w*|mines?|landmines?|traps?|c4|time\s+bombs?|bouncing\s+betty`),
  accelerating: W(String.raw`accelerat\w*|speeds?\s+up|picks?\s+up\s+speed|gets?\s+faster|faster\s+(?:as|the\s+(?:further|longer))`),
  sliding: W(String.raw`slid(?:e|es|ing)|skid\w*|slipp\w*|along\s+the\s+(?:ground|floor)`),
  phasing: W(String.raw`phas\w*|(?:through|thru|pierc\w*|ignor\w*)\s+(?:the\s+)?walls?|walls?|wall\s*hacks?|intangible|nothing\s+stops\s+it|no\s?clip`),
  airdrop: W(String.raw`from\s+(?:the\s+)?(?:sky|above|heaven|space)|airstrikes?|air\s+strikes?|air\s*drops?|rains?\s+(?:down|of)|orbital|falls?\s+from|dropped\s+(?:on|from)|calls?\s+(?:down|in)|strikes?\s+from|artillery|mortars?|overhead`),
};

/**
 * Words that never ask an effect, though an effect pattern above would read them (emotions, celebrations, places,
 * times, buildings, weather, sounds, colours of money, body senses, and things that are on the THING list instead).
 * They are blanked before the asking words are read.
 */
/** Things named after an element that are not it (an ice cream is not ice, a fire truck does not burn): read as neither. */
const NOT_ELEMENT = String.raw`ice\s+creams?|ice\s+lollies|iced\s+(?:tea|coffee)|hot\s+dogs?|fire\s*(?:trucks?|engines?|fighters?|man|men|hydrants?|extinguishers?|alarms?|places?|flies|fly|ants?)|snow\s*(?:globes?|boarders?)|thunder\s*cats?|lightning\s+mcqueen|sun\s*(?:flowers?|glasses|screen|day)|bee\s*hives?|spider\s*man|bat\s*man|rocket\s+league|dragon\s*fl(?:y|ies)|dragon\s*fruits?|magnet\s+school`;

export const NOT_ASK = W(String.raw`${NOT_ELEMENT}|(?<=\bmade\s+(?:out\s+)?(?:of|from)\s+)[a-z]+|love|loves|loving|lovely|loved|lover|cupid|friends?|friendly|party|parties|partying|fun|funny|birthday|celebrat\w*|tower|towers|weather|holy|hot|heated|lit|winter\w*|summer|music\w*|musical|disco|groov\w*|eyes?|vision|gold|golden|coins?|money|cash|treasure|candy|dollars?|rewards?|water|watery|liquid|oil|oily|fog|foggy|mist|misty|smell\w*|storms?|stormy|static|plasma|horror|haunted|spooky|scary|mirrors?|sheep|frogs?|tanks?|tough|defen[cs]e|rage|fury|furious|angry|glass|glassy|crystal\w*|moon|feather\w*|wings?|ghost\w*|heavy|dragons?|snowy|wind|windy|gusts?|force|forceful|hello|today|tomorrow|yesterday|tonight|morning|night|bang|boom|booms|pow|whoosh|thunder|thunderous|swift|speedy|(?<!me\s)fast|(?<!me\s)quick|quickly|bubble\w*|tar|mud|honey|goo|gooey|slime|slimy|webs?|gum|blood|bloody|marker|spots?|spotted|paint\w*|fortune|dice|casino|ropes?|sky|skies|geysers?|hungry|crack\w*|holes|lance|silent|silence|quiet|silver|luckless|unlucky`);

/**
 * Things whose one intrinsic effect a player would expect, by unit (an effect kind, or "flight:<flight>"). A thing
 * listed under two units keeps the first the reader built (trace.ts intrinsicUnit); a delivery (sliding, from the
 * sky, sticking, speeding up) is how such a thing arrives and comes beside it.
 */
export const THING: Readonly<Record<string, RegExp>> = {
  charm: W(String.raw`cupids?|cupid\s+arrows?|love\s+potions?`),
  ricochet: W(String.raw`mirrors?`),
  burn: W(String.raw`toasters?|ovens?|stoves?|grills?|barbecues?|bbq|lava\s+lamps?|hot\s+sauce|chilli\s+peppers?|chili\s+peppers?|jalapenos?|${FIRE}|fires\s+of|fireballs?|flames?|flamethrowers?|lava|magma|dragons?|dragon\s*breath|torch(?:es)?|napalm|inferno|embers?|molten|volcano(?:es)?|volcanic|phoenix|sun|the\s+sun|suns|blowtorch(?:es)?|thermite|matchsticks?|campfires?|bonfires?|hellfire|fire\s*breath|candles?|hot\s+coals?|coals?`),
  zone: W(String.raw`lava|magma|acid|acids|molotovs?|molotov\s+cocktails?|firebombs?|napalm|tar\s+pits?|lava\s+lamps?|quicksand|toxic\s+waste|sludge|radioactive\s+waste`),
  freeze: W(String.raw`ice|ices|icicles?|snow|snowballs?|snowflakes?|snowmen|snowman|frost|glaciers?|icebergs?|ice\s+cubes?|blizzards?|liquid\s+nitrogen|freezers?|yeti|frosty`),
  slowEnemies: W(String.raw`spaghetti|noodles?|mud|molasses|syrup|quicksand|treacle|snails?|sloths?`),
  glue: W(String.raw`spiders?|spit|spits|spittle|loogies?|glue|glue\s+guns?|gum|bubble\s*gum|chewing\s+gum|webs?|spider\s*webs?|cobwebs?|nets?|fishing\s+nets?|honey|slime|taffy`),
  poison: W(String.raw`bees?|wasps?|hornets?|scorpions?|snakes?|vipers?|cobras?|rattlesnakes?|serpents?|tarantulas?|jellyfish|toxic\s+waste|nuclear\s+waste|sludge|poison\s+ivy|stingers?|poison\s+dart\s+frogs?|pufferfish|blowfish|nightshade|hemlock|cyanide|arsenic`),
  shock: W(String.raw`lightning\w*|lightning|lightning\s+bolts?|thunderbolts?|tesla|tesla\s+coils?|eels?|electric\s+eels?|batter(?:y|ies)|sparks?|power\s+lines?|jumper\s+cables?|stun\s+batons?|cattle\s+prods?|storms?|thunderstorms?|thunderclouds?|static`),
  explode: W(String.raw`roman\s+candles?|bouncing\s+betty|time\s+bombs?|meteors?|meteorites?|asteroids?|comets?|soda\s+cans?|bombs?|grenades?|dynamite|tnt|c4|rockets?|missiles?|nukes?|warheads?|mines?|landmines?|fireworks?|firecrackers?|mortars?|torpedo(?:es)?|bazookas?|rpgs?|claymores?|cherry\s+bombs?|powder\s+kegs?|gunpowder|explosives?|petards?|atom\s+bombs?`),
  pull: W(String.raw`hurricanes?|magnets?|black\s+holes?|wormholes?|tornado(?:es)?|twisters?|cyclones?|whirlpools?|whirlwinds?|vortex(?:es)?|vacuums?|vacuum\s+cleaners?|hoovers?|singularit(?:y|ies)`),
  // A cat pounces: it knocks them off their feet.
  knockDown: W(String.raw`anvils?|bowling\s+balls?|banana\s+peels?|marbles\s+on\s+the\s+floor|cats?|kittens?|kitty|kitties|kitty\s+cats?`),
  push: W(String.raw`hammers?|mallets?|sledgehammers?|boulders?|rocks?|wrecking\s+balls?|bowling\s+balls?|cannonballs?|anvils?|wind|winds|gusts?|leaf\s+blowers?|fans?|boxing\s+gloves?|bellows|air\s+cannons?`),
  leech: W(String.raw`vampires?|leech(?:es)?|mosquito(?:es|s)?|ticks|dracula|vampire\s+bats?`),
  heal: W(String.raw`holy\s+water|medkits?|first\s+aid\s+kits?|bandages?|band\s*aids?|healing\s+potions?|health\s+potions?`),
  repelAura: W(String.raw`socks?|stinky\s+socks?|garlic|onions?|skunks?|farts?|poop|poo|dung|manure|stink\s+bombs?|durian|limburger|rotten\s+eggs?`),
  gasCloud: W(String.raw`farts?|socks?|rotten\s+eggs?|smoke|smoke\s+bombs?|stink\s+bombs?|skunks?|tear\s+gas|fog|fog\s+machines?|spores?|mustard\s+gas|garlic`),
  blind: W(String.raw`flashbangs?|flash\s+grenades?|ink|squid\s+ink|strobe\s+lights?|camera\s+flash(?:es)?|glitter|pepper\s+spray`),
  // A rubber chicken's squeak stops them in their tracks.
  stunDance: W(String.raw`music\s+notes?|disco\s+balls?|jukebox(?:es)?|boombox(?:es)?|rubber\s+chickens?|squeaky\s+toys?`),
  confetti: W(String.raw`confetti|party\s+poppers?|streamers?|pi[nñ]atas?`),
  dropPickup: W(String.raw`pi[nñ]atas?|slot\s+machines?|treasure\s+chests?`),
  eat: W(String.raw`sharks?|piranhas?|crocodiles?|alligators?|crocs?|gators?|jaws|chompers?|pac\s*man|venus\s+fly\s*traps?`),
  summonTurret: W(String.raw`turrets?|sentry\s+guns?`),
  summonDrone: W(String.raw`drones?|quadcopters?`),
  'flight:piercing': W(String.raw`arrows?|bolts?|nails?|spears?|javelins?|lances?|darts?|needles?|cards?|spikes?|blades?|saws?|sawblades?|buzz\s*saws?|swords?|knives|knife|scythes?|cleavers?|shurikens?|throwing\s+stars?|harpoons?|stakes?|railguns?|icicles?|quills?|thorns?|tridents?|daggers?|machetes?|katanas?|axes?|hatchets?|drills?|skewers?|pitchforks?|porcupines?|lasers?|beams?`),
  // A frog hops.
  'flight:bouncing': W(String.raw`frogs?|toads?|frisbees?|discs?|disks?|balls?|bouncy\s+balls?|super\s*balls?|rubber\s+balls?|basketballs?|tennis\s+balls?|beach\s+balls?|footballs?|soccer\s+balls?|dodgeballs?|pinballs?|marbles?|springs?|slinkys?|rubber|kangaroos?|pogo\s+sticks?|trampolines?|bouncy\s+castles?|kickballs?|ping\s*pong\s+balls?|golf\s+balls?|volleyballs?|baseballs?`),
  'flight:boomerang': W(String.raw`boomerangs?|frisbees?|chakrams?|yo[\s-]?yos?|discs?|disks?`),
  'flight:homing': W(String.raw`drones?|nanobots?|nanites?|seekers?|heat\s+seekers?|homing\s+pigeons?|bloodhounds?|wisps?|fireflies|firefly|fairies|fairy`),
  'flight:orbiting': W(String.raw`moons?|satellites?|electrons?|planets?`),
  'flight:sticky': W(String.raw`spaghetti|noodles?|sticky\s+bombs?|sticky\s+notes?|post[\s-]?its?|velcro|suction\s+cups?|plungers?|tape|duct\s+tape|snot|boogers?|bubble\s*gum|gum|glue|slime|honey|leech(?:es)?|staples?`),
  'flight:accelerating': W(String.raw`rockets?|missiles?|torpedo(?:es)?|comets?|jets?|race\s*cars?|racecars?|rocket\s+ships?`),
  'flight:sliding': W(String.raw`koopa\s+shells?|turtle\s+shells?|mario\s+(?:bros\s+)?shells?|pucks?|hockey\s+pucks?|curling\s+stones?|skateboards?|sleds?|sledges?|toboggans?|soap|bars?\s+of\s+soap|banana\s+peels?|skates?|surfboards?|snowboards?|bobsleds?|penguins?`),
  'flight:phasing': W(String.raw`ghosts?|ghostly|phantoms?|specters?|spectres?|wraiths?|spirits?|poltergeists?`),
  'flight:airdrop': W(String.raw`meteors?|meteorites?|asteroids?|comets?|anvils?|hail|hailstones?|airstrikes?|artillery|pianos?|acid\s+rain|meteor\s+showers?`),
};

/** The regex of a unit's explicit words, or undefined. */
export function askRe(u: string): RegExp | undefined {
  return u.startsWith('flight:') ? ASK_FLIGHT[u.slice(7)] ?? ASK_DELIVERY[u.slice(7)] : ASK[u];
}

/** The text with the things named after an element blanked (an ice cream is not ice). */
export function withoutNotElement(text: string): string {
  return text.replace(new RegExp(`\\b(?:${NOT_ELEMENT})\\b`, 'gi'), (m) => ' '.repeat(m.length));
}

/** The text with the NOT_ASK words blanked (same length, so places stay). */
export function withoutNotAsk(text: string): string {
  return text.replace(new RegExp(NOT_ASK.source, 'gi'), (m) => ' '.repeat(m.length));
}

/** True when `text` names a thing whose one intrinsic effect is unit `u`. */
export function thingAllows(u: string, text: string): boolean {
  const re = THING[u];
  return re !== undefined && new RegExp(re.source, 'i').test(text);
}
