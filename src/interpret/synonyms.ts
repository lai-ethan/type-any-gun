// Synonyms the coverage ladder reads (see ladder.ts): each line is a lexicon phrase, a colon,
// then words that mean it. Slang, near-synonyms and common misspellings that edit distance
// alone would not reach. A word appears once; tests check every target is a lexicon phrase.

export const SYNONYM_TABLE = `
fire: flamey flamin firey fyre fiery pyromaniac arson arsonist kindle kindling torch torches smolder bonfire campfire wildfirey spicy hot sauce chili jalapeno habanero pepper peppers sriracha
inferno: hellish infernal hellscape
lava: lavafall
ice: frigid freezy frosty frostbitten wintry wintery icey iceball hail freezer fridge popsicle sleet glaze glazed
freeze: froze freezed freezen stopped halt halts halted
lightning: thundery stormcaller zeus thor lightening lighting electro electrical electrifying electrocuting shocker zapper zappy sparks
poison: poisonus venomous noxious toxicity tox poisened nightshade hemlock arsenic cyanide
acid: acidy corroding sulfuric
gas: gassy vapor vapour mist misty fog foggy haze hazy steam steamy
water: watery wetness drench drenching drown drowning flood flooding rainwater squirt squirts squirtgun waterpistol
wind: windy breeze breezy airblast gale gales
rock: rocks stones boulders pebbles gravel concrete cement
vampire: vamp vampy dracula drinker bloodthirsty lifedrain lifesteals
dark: grim gloom gloomy shady ominous dread dreadful nightmare nightmarish
heal: healy healthy wholesome mending mend mends patch patches firstaid
shield: shielded bubbleshield deflector bulwark aegis buckler fortify fortified safe safety
invincible: godmode immunity immune indestructible unbreakable
teleport: teleporty blinkstrike displacement displace
pull: magnetize magnetized tractor reel reels draws gravitate
push: pushy blowback knockbacks bump bumps bonk bonks boop boops punt punts
gravity: zerog antigrav floatier
slowmo: slowtime bullettime timewarp
shrink: shrinkray tinify minimize minimise
grow: growth enlarging supersize supersized
stun: stunner zonked bonked dizzy dizzying stagger staggers staggering
charm: charmer cupid crush lovestruck valentine smitten
mark: branded brand spotlighted highlight highlights highlighted
explod*: explosive explosives exploding explosion explosions boomy bombastic blowup blowy kablooey kaboomy grenadey splode splody asplode
nuclear: thermonuclear fission fusion
bomb: bombs bomber bombing
rocket: rockets rocketry
missile: missiles
mines: mine landmines
cluster: clustered
firework: fireworks pyrotechnics
split: fork forks forking branch branches branching
chain: chained
ricochet*: ricochets bank banks banking caroms carom
clone: copy copies copying copycat replicate replicates replication
echo: echoing reverb repeating
random: randomized randomised wildcard surprising
music: musician melody melodic tune tunes rhythm beat beats edm
zone: puddles pools
rage: angery raging wrath wrathful vengeance vengeful revenge
frenzy: frenzied hyperactive sugar energized energised energizer redbull
party: partying fiesta carnival festival
homing: homes heatseeker seekers lockon locks targeted autoaimed followy smartbullet smartbullets
bounc*: bouncing bouncey bouncies bounces boingy elastic
orbit: orbiter orbiters
boomerang: boomerangs comeback
pierc*: pierce piercer penetrator penetration armorpiercing ap
phasing: ghosting ghosted clipping noclipping
accelerate: accelerator speeding speedup speeds
saw: saws sawblades circular
knife: throwingknife cutlery
bleed: bloodletting hemorrhaging
bubble: soap soapy suds
drone: droid droids
bird: birdie birdies birb birbs avian sparrow sparrows robin robins
shark: sharky megalodon
skull: skeletal undead lich
star: twinkly
egg: eggy yolk
card: poker
needle: syringe syringes injection injector acupuncture
arrow: bolt bolts arrowhead fletched
spear: spearhead
shard: crystalized crystallized glassy
cube: blocky blocks
disc: frisbees discus
ball: balls bally roundshot
huge: hugest gargantuan mega megasized giga gigantor hulking vast tremendous whopping ginormous behemoth chonky chonk chungus
big: biggest bigboi bigly sizable sizeable larg
tiny: tinier tiniest teensie itty bitty wee minuscule microscopic smol lil shrunken
fast: fastest quickest speedier speediest zooming hasty brisk snappy
slow: slowest slowpoke plodding
heavy: heavier heaviest thudding
light: lighter lightest featherlight
strong: stronk strongk swole buff jacked ripped tough tougher toughest hard harder hardest gnarly hardcore insane cracked goated
godly: godlike omnipotence almighty unbeatable busted
weak: weakest wimpier flimsy frail pitiful lame crappy trash garbage worse worst
harmless: nonviolent friendly
rapid: rapidfire fullauto spammy spam spamming bullethose ratatat ratatatat pewpewpew
burst: bursty
double: doubled duo doubleshot
triple: tripled tri trio tripleshot
multishot: manyshot multi buckets
spray: spraying sprayed scattered scattering shotgunny
wide: widest widen widened
accurate: accuracy aimed pinpointy
charge: chargeup windups
throw: throwable chuck chucks chucking hurled flung
beam: lazor lazers lasor laserbeam deathray beamy
far: farther furthest longrange distance
zoom: zoomed
steady: steadier smoother
recoil: recoily kicky
cursed: hazardous selfharm
sprint: run running runner runs sprinter zoomer speedster gofast
jump: jumper jumpy hopping hops leaping bunnyhop bunny
floaty: moonjump moongravity
glide: soar soars soaring
jetpack: rocketpack jetboots hoverboots
vitality: maxhealth healthier
revive: rez rezz secondlife extralife
invisible: invis stealthed camouflaged hidden hide hides hiding
thorns: prickly spiny
armor: tank tankiness hardened
lucky: luckier luckiest fortunate
blink: blinking flicker flickers
slows: slowed slowness slowdown sluggishify
dance: dancer dancey
polymorph: froggify froggy sheepify transmogrify
fear: fearful fearsome frightening frighten frightens spooked terrifying
reveal: revealing wallhacking xrays seethrough
uppercut: juggling airjuggle
bounty: paycheck
pet: doggy
turret: turreted autoturret sentrygun
decoy: decoying
chicken: chick chicks cluck clucks clucking
cat: catty feline felines purr purrs
dog: canine canines
spaghetti: macaroni noodly lasagna
mirror: mirrorball
yell: yelled shouted loudmouth
rainbow: rainbowy
banana: plantain
pizza: pepperoni
fish: fishy
money: moneybags payout cashout
flower: floral blossom blossoms bloom blooms
poop: poopy crap stinker
book: bookworm library
shoe: footwear
robot: robo bot bots
alien: ufoalien greys
tooth: toothy
eye: eyed seeing
dinosaur: dinosaurus jurassic
cow: cattle
pig: piggy oink
bear: teddy
monkey: monke primate
penguin: pingu
angry: angy annoyed irritated livid fuming seething
sword: swordy swordsman
hammer: hammering bonker
fist: fisty boxer boxing punchy
smash: smashy smasher bash bashes bashing whack whacks whacking
chainsaw: sawing
magic: magicky enchanting witchcraft wizardry
nature: leafy organic
cosmic: cosmos stellar interstellar
gold: goldy
scary: creepier creepiest haunted
cute: cutie cuddly
quiet: hush hushed muffled
loud: louder loudest blaring
`;
