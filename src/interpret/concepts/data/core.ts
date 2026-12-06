// Core taxonomy: the hypernym categories every other data file hangs its words on,
// the weapon/tool heads that say HOW a thing is used, and the base verbs.
// Format: see ../knowledge.ts. Category names are ordinary nouns too ("animal", "fruit").

export const NOUNS = `
thing @ball s3 m3 #a0a0a0 #606060
object<thing @box %plastic ~hard
# ── living things ──
creature<thing @creature %flesh +alive ~soft
animal<creature
mammal<animal ~fluffy #8a6a4a #d9c2a0
pet<mammal +pet +cute
rodent<mammal s1 m1 +fast +biting #8a7a6a #e8d8c8
bird<animal +flying +floaty s2 m1 #8a8a8a #f0c040
fish<animal ~slippery +swimming s2 m2 !water #5a8ab0 #c0d8e8
sea_creature<animal ~slippery +swimming !water #2a7aa0 #f08060
insect<animal s1 m1 +swarm +crawling ~hard #3a3020 #c0a030
reptile<animal ~rough +crawling #4a7a3a #c0b060
amphibian<animal ~slippery +hopping +swimming #4aa040 #e0e060
worm<animal @stick s1 m1 ~slippery ~soft +crawling +gross #d08080 #a05050
dinosaur<reptile s5 m5 +scary +biting +loud #4a8a3a #d0c070
monster<creature s4 m4 +scary +angry +biting #5a8a3a #b02a2a
undead<monster +cursed !dark +gross #8a9a7a #3a4a3a
spirit<creature %energy +ghostly +floaty !magic m1 #d8e8ff #8090c0
fantasy_creature<creature !magic +scary #6040a0 #e0c040
robot<creature %metal ~hard +mechanical -alive +loud m4 #a0a8b0 #40c0ff
person<creature s4 m4 #e0b090 #4060a0
plant<thing %plant ~soft s2 m1 #3a9a3a #7ad06a
tree<plant @stick %wood ~hard ~rough s5 m5 #6a4a2a #3a8a2a
flower<plant @ring s1 m1 +cute +smelly #e05080 #f0e040
fungus<plant @blob ~soft +gross #c0a080 #f0e8d8
# ── food ──
food<thing %food +edible ~soft s2 m2 #d0a060 #8a5a2a
fruit<food @ball +sweet !water #e04030 #50a030
vegetable<food #50a030 #e08030
meat<food %flesh #b04a3a #e8c0a0
bread<food @slab #d0a060 #f0e0c0
sweet<food +sweet +cute ~sticky #f070b0 #fff0f8
snack<food s1 m1 #e0b040 #c06020
dish<food @blob #c08040 #f0e0b0
dairy<food #fff8e8 #f0e0a0
sauce<food @drop %liquid ~sticky #c03020 #e08040
drink<food @drop %liquid !water ~slippery #c06030 #f0e0c0
# ── the body and what comes out of it ──
body_part<thing %flesh ~soft s2 m2 #e0b090 #c08070
bodily_thing<thing %goo +gross +funny ~sticky s1 m1 #8a8a40 #c0c060
bodily_gas<bodily_thing @cloud %gas !stink +smelly ~-sticky m1 #a0b040 #706020
# ── stuff ──
substance<thing @blob s2
liquid<substance @drop %liquid !water ~slippery #4080e0 #a0d0ff
goo<substance %goo ~sticky ~slippery +gross #60c040 #a0f080
gas<substance @cloud %gas +floaty m1 #c0c8d0 #ffffff
web,spiderweb,cobweb,spider_web<goo @ring %cloth ~sticky ~-slippery -gross #f0f0f0 #c8c8c8
mineral<thing @shard %stone ~hard m4 #8a8a8a #c0c0c0
rock<mineral @ball s3 m4 #7a7a7a #a0a0a0
metal<substance %metal ~hard m4 #a0a8b0 #606870
gem<mineral @shard %crystal ~sharp ~brittle +valuable +glowing s1 m2 #40e0d0 #ffffff
element_thing<thing %energy +glowing m1
weather<thing @cloud s5 m1 #a0a8b8 #e0e8f0
celestial<thing @ball %energy +glowing s5 m5 #f0e080 #ffffff
terrain<thing @slab %dirt s5 m5 #7a6040 #5a8a3a
# ── made things ──
tool<object %metal m3 #a0a8b0 #c04030
kitchenware<object %metal #c0c8d0 #404040
furniture<object %wood s4 m4 #8a5a30 #c09060
appliance<object %metal s4 m4 +mechanical +loud #e0e0e0 #404040
container<object @box s3 m2 #c09060 #6a4a2a
clothing<object %cloth ~soft s2 m1 #4060a0 #e0e0e0
footwear<clothing @box s2 m2 #6a3a1a #e0e0e0
hat<clothing @cone s2 m1 #303030 #c03030
jewelry<object %metal +valuable +glowing s1 m1 #ffd040 #ffffff
toy<object %plastic +funny +cute s2 m1 #e04040 #40a0e0
ball<toy @ball ~bouncy %rubber -cute -funny #e04040 #ffffff
sports_gear<object s3 m2 #e0e0e0 #2060c0
instrument<object +musical +loud %wood #a06030 #e0c080
office_item<object s1 m1 %paper #f0f0e8 #4060c0
stationery<office_item @stick ~sharp
electronic<object %plastic +mechanical +glowing #303030 #40c0ff
vehicle<object %metal s5 m5 +loud +fast +mechanical #c03030 #303030
boat<vehicle %wood !water +swimming #a06030 #ffffff
aircraft<vehicle +flying #e0e0e0 #4060c0
building_part<object %stone s4 m5 #a0a0a0 #604030
trash<object +gross +smelly s2 m1 #6a6a5a #8a8a40
# ── weapons and gear as things ──
weapon<object %metal ~hard #808890 #303030
blade_weapon<weapon @blade ~sharp m2
blunt_weapon<weapon @stick m4 &bonk
ammo<weapon @stick s1 m1 ~hard
arrow_like<ammo @stick ~sharp %wood
explosive_thing<weapon @ball +explosive +loud #303030 #e04020
armor_piece<object %metal ~hard +tough #a0a8b0 #604020
magic_item<object !magic +glowing #8040c0 #f0d040
potion<magic_item @drop %liquid ~brittle #c040e0 #40e080
scifi_item<object %energy +glowing +mechanical #40e0ff #303848
game_item<object +glowing +valuable #f0d040 #ffffff
`;

/** Weapon and tool heads: words that say HOW, not WHAT ("poop LAUNCHER"). */
export const HEADS = `
launcher,lobber,mortar,grenade_launcher,tube >launch *launcher
zooka,bazooka,rpg,rocket_launcher >launch *launcher
cannon,canon,artillery,howitzer >launch *cannon
gun,blaster,shooter,firearm,gat,pistol,revolver,handgun,rifle,carbine,smg,uzi,minigun,gatling,machine_gun,shotgun,sniper,railgun,repeater >shoot *gun
blower,blowgun,peashooter,pea_shooter,straw >shoot *gun
thrower,chucker,flinger,hurler,tosser,pitcher >throw *held
slingshot,sling,catapult,trebuchet,crossbow >shoot *bow
bow,longbow >shoot *bow =arrow
spray,sprayer,spritzer,mister,atomizer,aerosol,spray_can,spray_bottle >spray *sprayer
hose,squirter,squirt_gun,water_gun,soaker,nozzle,sprinkler,fire_hose >stream *hose
ray,beam,laser,projector,emitter,zapper >beam *gun
staff,rod,scepter,sceptre >beam *staff
wand >beam *wand
glove,gauntlet,gauntlets,mitt,mitten,knuckles,brass_knuckles >punch *glove
boots,boot_attack >kick *boot
trap,snare,mine,landmine,dispenser,dropper >trap *box
turret,sentry >summon *box
whistle,caller,summoner,horn,conch,bell >summon *box
megaphone,bullhorn,loudspeaker,amplifier,boombox >shout *megaphone
breath,breather >spray *none
aura,cloud_maker,diffuser,fogger,fog_machine,smoke_machine >aura *none
cloud,gas,fumes,vapour,vapor,mist >cloud *sprayer
rain,storm,shower,downpour,airstrike,barrage,meteor_shower >rain *staff
fist,punch >punch *hands
sword,blade,saber,sabre,katana,machete >swing *blade
hammer,mallet,club,bat >swing *hammer
whip,lash,flail >whip *whip
bomb,grenade,nade >throw *held
inator,o_matic,matic,tron,9000 >shoot *gun
`;

/** The base verbs: every other verb names one of these as its parent. */
export const VERBS = `
shoot,fire,blast,pew >shoot *gun $pew
launch,lob,mortar >launch *launcher $thud
spray,spritz,mist,squirt_out >spray *sprayer $hiss
gas,fumigate,emit >cloud *sprayer $hiss
stream,hose,squirt,pour >stream *hose $splash
beam,zap,lase,irradiate >beam *gun $zap
throw,toss,chuck,hurl,fling,pitch,yeet,lob_at >throw *held $whoosh
swing,slash,cut,chop,hack >swing *blade $whoosh
whip,lash >whip *whip $crack
bite,chomp,gnaw,munch,nom >bite ^mouth *teeth $crunch
punch,hit,smack,sock,jab,strike >punch ^fist *hands $thud
kick,boot,punt >kick ^foot *boot $thud
slam,stomp,smash,pound,crush >slam *hands $thud
trap,plant,deploy >trap *box $pop
summon,call_upon,conjure,unleash,release,sic >summon *box $roar
radiate,exude,emanate >aura *none $hiss
shout,yell,scream,roar_at >shout ^mouth *none +loud $roar
rain,drop,shower,bombard,airdrop >rain *staff $whoosh
roll,bowl,slide,skid >roll *held $thud
`;
