// 300+ hand-written weapon ideas with property-level expectations (not exact recipes).
// Each line: idea | checks. Checks (all must hold; '/' separates accepted alternatives):
//   d=delivery  b=body  h=hold  e=emitter kind  p=payload headword  np (no payload)
//   @shape %material !element ~surface +trait (on the main payload's properties)
//   r=effect (some rule has this effect kind)  f=flight  w=wish  left (has leftovers)
//   n~word (name contains word, case-insensitive)  c=N (emitter count ≥ N)  grav (gravity > 0)
//   melee (an arm's-length attack: no flying model)  model (a flying model exists)
//   s=shape (projectile shape)  lunge (a melee lunge)

export const IDEAS = `
# ── animals ──
throw cats | d=throw +alive
a cat | d=summon r=summonPet +pet
a dog | d=summon r=summonPet
a puppy | d=summon +cute
a dragon | d=summon r=summonPet +scary
a t rex | d=summon +biting
bee gun | d=shoot +swarm c=3 +alive
gun that shoots bees | d=shoot r=poison +stinging
wasp launcher | d=launch +stinging r=poison
hornet spray | d=spray +alive
throw frogs | d=throw f=bouncing/homing +hopping
frog rain | d=rain f=airdrop +alive
shark launcher | d=launch +biting +scary
piranha gun | d=shoot +biting
snake whip | d=whip/swing r=yank/pull
throw snakes at them | d=throw +alive
spider cannon | d=launch +alive
octopus launcher | +alive ~slippery
jellyfish gun | +stinging
porcupine launcher | ~spiky r=mark
hedgehog cannon | ~spiky
skunk spray | d=spray +smelly r=repelAura
pigeon launcher | +flying
chicken cannon | +alive model
throw a goose | +loud
cow launcher | +alive grav
whale cannon | +swimming
penguin slingshot | d=shoot +alive
rat swarm | +alive
fire ants | +swarm !fire r=burn
sloth gun | +slow
cheetah blaster | +fast
turtle launcher | ~hard
snail gun | +slow
lobster cannon | ~hard
crab launcher | +alive
mosquito spray | +alive
bat launcher | +flying
owl gun | +flying
goldfish blaster | ~slippery
eel whip | +biting/swimming
hamster ball | +alive/cute
butterfly net | p=butterfly/net
# ── food ──
banana launcher | d=launch +edible
throw bananas | d=throw +sweet
watermelon cannon | d=launch +edible
spicy meatball cannon | d=launch +spicy r=burn
hot sauce spray | d=spray +spicy r=burn
chili pepper gun | r=burn
ice cream bazooka | d=launch r=freeze
ice pop gun | r=freeze/slowEnemies
honey spray | d=spray ~sticky r=glue
syrup hose | d=stream ~sticky
ketchup squirter | d=stream
mustard gun | +edible
pizza launcher | d=launch +edible
pizza disc | %food @disc
taco cannon | +edible
burrito bomb | d=throw
pie launcher | +edible
cream pie | +edible
custard pie toss | +edible
cake cannon | +sweet
donut gun | @ring
cupcake launcher | +sweet
candy cannon | +sweet r=glue/charm
gummy bear gun | +sweet
jawbreaker slingshot | ~hard
lollipop | +sweet
cotton candy cloud | ~fluffy/soft
jelly launcher | +sweet
gelatin cannon | p=gelatin
spaghetti whip | d=whip
noodle whip | d=whip
cheese wheel | +edible
stinky cheese launcher | +smelly r=repelAura
moldy bread launcher | +gross
rotten eggs | +gross
egg cannon | ~brittle r=shatter
throw eggs | d=throw ~brittle
coconut launcher | ~hard
pineapple grenade | d=throw/launch
garlic aura | d=aura r=repelAura
onion gun | +smelly
durian launcher | +smelly
lemon spray | +sour
popcorn cannon | +explosive r=explode
soda spray | d=spray
coffee hose | d=stream
banana peel trap | d=trap ~slippery
cactus launcher | ~spiky r=mark
corn cob | +edible
baguette sword | d=swing
salami bat | d=swing
fish stick gun | +edible
# ── gross and bodily ──
poop launcher | d=launch @blob +gross r=glue/puddle/repelAura
poo cannon | +gross
dookie blaster | +gross
poopoo gun | +gross
fart spray | d=spray %gas !stink r=gasCloud
fart cloud | d=cloud %gas
my farts are deadly | d=cloud b=butt h=none
fart | d=cloud b=butt
toot gun | !stink
fartzooka | d=launch !stink n~fartzooka
pee hose | d=stream %liquid
pee | d=stream
snot rocket | +gross ~sticky
flick boogers | d=whip +gross ~sticky
booger launcher | +gross r=slowEnemies/glue
sneeze | d=spray b=nose
sneeze on them | d=spray b=nose +gross
vomit spray | d=spray +gross
puke | d=spray b=mouth
barf cannon | +gross
spit | b=mouth
spit at them | b=mouth
loogie launcher | +gross
burp | d=shout b=mouth s=wave
belch blast | +loud
sweat spray | %liquid
earwax cannon | +gross
toenail clippings | +gross
dandruff spray | +gross
hairball launcher | +gross
diaper bomb | +smelly
dirty diaper | +smelly
stinky socks | +smelly
bad breath | !stink
drool hose | d=stream
tears | %liquid
pimple popper | +gross
# ── body attacks ──
bite with my mouth | d=bite b=mouth h=teeth r=eat lunge melee
bite | d=bite b=mouth r=eat lunge
chomp | d=bite
nibble | d=bite
bite them | d=bite
vampire bite | d=bite r=leech/eat
punch | d=punch r=push melee
punch with my fist | d=punch b=fist h=hands
slap them | d=punch b=hand
karate chop | d=punch b=hand
headbutt | d=punch b=head
elbow drop | b=elbow
kick | d=kick r=launchEnemy/push melee
kick them | d=kick b=foot h=boot
roundhouse kick | d=kick
knee them | d=kick b=knee
stomp | d=slam r=slam
ground pound | d=slam
belly flop | d=slam b=belly
butt slam | d=slam b=butt
body slam | d=slam
tickle | d=punch r=stunDance
hug | r=charm
kiss | r=charm
lick them | b=tongue +gross
laser eyes | d=beam b=eyes h=none
stare at them | d=beam b=eyes
yell | d=shout s=wave
scream | d=shout s=wave
roar | d=shout +loud
sing | d=shout r=stunDance
whistle | d=shout/summon
tongue whip | d=whip
tail whip | d=whip
hair whip | d=whip
noogie | d=punch
wedgie | +funny
# ── household and objects ──
toaster launcher | +mechanical
throw a toaster | d=throw
frying pan | d=swing r=push
pan smack | d=swing/punch
rolling pin | d=swing
toilet launcher | +gross
toilet paper cannon | %paper
plunger gun | p=plunger
throw a chair | d=throw
couch cannon | grav
lamp launcher | p=lamp
pillow fight | ~soft
pillow cannon | ~soft
throw pillows | ~soft
blanket launcher | %cloth
sock launcher | +smelly
shoe throw | p=shoe
throw shoes | d=throw
boot launcher | model
stapler gun | p=stapler
paper airplane | %paper
paper cannon | %paper r=mark/push
book launcher | %paper
pencil gun | ~sharp f=piercing
scissors | ~sharp
fork launcher | ~sharp f=piercing
knife throw | f=piercing
plate launcher | ~brittle r=shatter
glass bottle | ~brittle
throw glass | ~brittle f=piercing
mirror shards | ~brittle/sharp
vase launcher | ~brittle
light bulb grenade | ~brittle
magnet gun | +magnetic r=pull
magnet launcher | +magnetic
rubber duck launcher | %rubber
anvil dropper | d=trap m=5
drop a piano | d=rain m=5
piano launcher | grav r=push
bowling ball launcher | ~hard f=sliding
hammer | d=swing
sledgehammer | d=swing h=hammer
chainsaw | ~sharp +loud
umbrella | p=umbrella
trash can launcher | +smelly/gross
garbage cannon | +gross
broom | d=swing
mop | d=swing
vacuum | r=pull
hair dryer | !wind/fire
fan | !wind
drum gun | +musical/loud
trumpet blast | +loud
tuba cannon | +loud
kazoo | +funny
bagpipes | +loud
guitar smash | d=swing/slam
cowbell | +musical/loud
# ── toys and sports ──
yo yo | +returning f=boomerang
boomerang | +returning f=boomerang
flying disc launcher | @disc
balloon gun | +floaty
water balloon | %liquid/rubber
bouncy ball gun | ~bouncy f=bouncing
tennis ball cannon | ~bouncy
baseball launcher | ~hard
basketball cannon | f=bouncing
soccer ball | f=bouncing
dodgeball | f=bouncing
beach ball | m=1
hockey puck | @disc ~slippery f=sliding
golf ball gun | ~hard
teddy bear launcher | ~soft
whoopee cushion | +funny
rubber chicken | +funny
confetti cannon | +party r=confetti
party popper | +party
fireworks launcher | +explosive r=explode/confetti
marbles | ~hard
building bricks | ~hard
dice | @box
playing cards | %paper
kite | +flying/floaty
skateboard | p=skateboard
bicycle | +mechanical
shopping cart | %metal
tank cannon | +tough
car launcher | m=5
monster truck | m=5
# ── nature and elements ──
rock launcher | %stone ~hard
throw rocks | d=throw %stone
boulder | m=5
pebble slingshot | d=shoot
snowball | !ice r=freeze
snowball fight | !ice
icicle | ~sharp/brittle
hail storm | d=rain
lightning | !shock r=shock
thunder | +loud
fireball | !fire r=burn
flamethrower | r=burn
lava cannon | !fire r=burn
tornado | !wind
wind blast | !wind r=push
mud launcher | ~sticky/slippery
slime gun | ~sticky
sand blaster | %sand
glue gun | ~sticky r=glue
oil spray | ~slippery
acid spray | !acid r=zone
poison dart | !poison
toxic sludge | +toxic
radioactive goo | !radiation
bubble gun | +floaty
smoke bomb | r=blind/explode
steam cannon | %gas
sun ray | +glowing
moon launcher | m=5
meteor shower | d=rain
black hole | p=black_hole/black
rainbow | +party/glowing
crystal shards | ~brittle/sharp
diamond launcher | ~sharp/brittle
gold coins | +valuable
# ── fantasy and sci fi ──
ghost gun | +ghostly f=phasing
ghosts | +ghostly
zombie launcher | +gross
skeleton | p=skeleton
vampire | +biting
werewolf | +scary
goblin | +alive
troll | +alive
unicorn | +cute/magic
fairy dust | +glowing/magic
magic wand | d=beam
wizard staff | d=beam
potion launcher | ~brittle
love potion | +love r=charm
health potion | +healing r=leech
robot launcher | +mechanical
a robot | d=summon r=summonTurret/summonDrone/summonPet
drone | +mechanical
alien blaster | +alive
ufo | +glowing
laser sword | d=swing
plasma gun | p=plasma
nanobots | +swarm
cursed skull | +cursed r=mark/leech
holy water | !holy
# ── modifiers and compositions ──
giant poop launcher | +gross
tiny cat cannon | +alive
golden poop | %metal
frozen fart | !ice
flaming poop | !fire r=burn
radioactive banana | !radiation
angry bees | +angry
sleepy sloth | r=slowEnemies
haunted toaster | +ghostly
explosive chickens | +explosive r=explode
bouncy poop | ~bouncy f=bouncing
sticky bananas | ~sticky
spiky balloon | ~spiky r=mark
rotten tomato launcher | +gross
electric eel | !shock r=shock
cursed bananas | +cursed
sword made of cheese | d=swing %food n~cheese
hammer made of ice | %ice
gun made of jelly | ~soft/bouncy
shark sword | d=swing +scary
# ── forms: but, lists, counts, typos, slang, leftovers ──
fart spray but on fire | !fire r=explode/burn
poop launcher but frozen | !ice r=freeze
banana gun but spicy | +spicy r=burn
throw rocks, eggs and bananas | d=throw p=rock
shoots 5 cats | c=5
three frogs launcher | c=3
a dozen eggs | c=12
chiken launcher | p=chicken
bannana cannon | p=banana
poooop launcher | p=poop
fartttt spray | p=fart
yeet bananas | d=throw
chuck rocks | d=throw
gun that shoots poop | d=shoot p=poop
cannon that fires watermelons | d=launch p=watermelon
chickens that explode when i dash | left
bee gun, every third shot freezes | left
cats that bounce | left
# ── made-up and compound ──
fartzooka | d=launch
poopinator | p=poop
snotcannon | p=snot
boogerblaster | p=snot
cheeseinator | p=cheese
megafart | !stink
blorp launcher | d=launch model
zingwhack | model
throw quaffles | d=throw model
grimbix cannon | d=launch
`;

export interface Idea { text: string; checks: string[] }

export function ideas(): Idea[] {
  return IDEAS.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => { const [t, c] = l.split('|'); return { text: t!.trim(), checks: (c ?? '').trim().split(/\s+/).filter(Boolean) }; });
}
