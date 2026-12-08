// Animals, insects, sea life, dinosaurs, monsters, fantasy and sci-fi creatures, spirits, people and roles.
export const NOUNS = `
# ── pets: dogs ──
dog,doggo,doggy,pupper,puppy,pooch,hound,mutt,canine<pet s3 m3 +biting +fast #c08a4a
poodle<dog #ffffff ~fluffy +cute
bulldog<dog m4 +tough +angry #c0a080
chihuahua,chiwawa<dog s2 m1 +angry +cute #d0a060
husky<dog s4 +fast #909aa0 #ffffff
dachshund,wiener_dog,sausage_dog<dog @stick s3 #7a4a2a
corgi<dog s3 +cute #d09040 #ffffff
pug<dog +cute +funny #d0b080 #302820
labrador,lab,retriever,golden_retriever<dog s4 +cute #e0b060
german_shepherd,sheepdog<dog s4 +scary #8a6030 #302010
great_dane<dog s5 m4 #6a6a6a
dalmatian<dog #ffffff #202020
beagle<dog #a06a30 #ffffff
wolfhound<dog s4 #9a9a9a
# ── pets: cats ──
cat,kitty,kitten,kitty_cat,kitteh,feline,meow<pet s3 m2 +biting +fast +sleepy #e0a060 ~soft
tabby<cat #b08040 #604020
siamese<cat #f0e0c0 #403020
black_cat<cat +cursed +lucky #101010
persian<cat ~fluffy +sleepy #f0f0f0
sphynx,hairless_cat<cat ~-fluffy #e0b0a0
tomcat,alley_cat<cat +angry #808080
# ── pets: others ──
hamster<pet s2 m1 +cute +biting ~fluffy #d0a060 #ffffff
guinea_pig,cavy<pet s2 m1 +cute ~fluffy #c09050 #ffffff
gerbil<pet s2 m1 +fast #b08040
pet_mouse<pet s1 m1 +cute #d0d0d0
pet_rat<pet s2 m1 +biting #606060
ferret<pet @stick s3 m2 +fast +smelly #c0a070
rabbit,pet_rabbit,bunny,bunny_rabbit,easter_bunny<pet s3 m2 +hopping +cute ~fluffy #f0f0f0 #d0b090
hedgehog<pet s2 m1 ~spiky +cute #8a6a4a
chinchilla<pet s2 m1 ~fluffy +cute #a0a0a8
goldfish<fish s1 m1 +cute #f08030
betta,fighting_fish<fish s1 m1 #c02040 +angry
parakeet,budgie<bird s1 m1 +loud #40c060 #f0e040
parrot,macaw<bird s2 m2 +loud +funny #e03030 #3060e0 #f0d030
canary<bird s1 m1 +musical #f0d030
cockatoo<bird s2 m2 +loud #ffffff #f0d060
# ── farm animals ──
farm_animal<mammal s4 m4 #e0d0b0
cow,cattle,moo_cow,heifer<farm_animal s4 m4 +loud #ffffff #202020
bull,ox,bison,buffalo<cow m5 +angry +scary ~hard #4a3020
horse,pony,stallion,mare,steed,stead<farm_animal s5 m4 +fast #8a5a30
donkey,ass,mule,burro<farm_animal s4 +loud +funny #8a8a8a
pig,piggy,hog,swine,oinker,boar<farm_animal s3 m4 +smelly +gross #f0b0b0
piglet<pig s2 m2 +cute
sheep,lamb,ram,ewe<farm_animal s4 m3 ~fluffy +sleepy #f8f8f8
goat,billy_goat,kid_goat<farm_animal s3 m3 +angry #d0c0a0 #504030
llama,alpaca<farm_animal s4 m3 ~fluffy +funny #e0d0b0
camel,dromedary<farm_animal s5 m4 +slow +funny #c0a060
chicken,hen,rooster,cockerel,chook,cluck<bird s3 m2 +funny #f0f0f0 #c03020
chick,baby_chicken<chicken s1 m1 +cute #f0d040
duck,ducky,mallard,quack<bird s3 m2 +swimming +funny #40802a #f0d040
duckling<duck s1 m1 +cute #f0e050
goose,geese_bird<bird s3 m3 +angry +loud +biting #f0f0f0
turkey,gobbler<bird s3 m3 +funny +loud #6a4a2a #c03020
swan<bird s3 m3 +angry +swimming #ffffff
peacock,peahen<bird s3 m2 +loud +valuable #2060c0 #20a080
ostrich<bird s5 m4 +fast #303030 #f0f0f0
emu,cassowary<bird s5 m4 +fast +angry #6a5a4a
# ── wild mammals ──
wolf,werewolf_beast<mammal s4 m3 +scary +biting +fast #707880
fox,vixen<mammal s3 m2 +fast +cute #d06020 #ffffff
coyote<mammal s3 m2 +fast #a08060
hyena<mammal s4 m3 +loud +funny +biting #a08040 #302010
lion,lioness<mammal s5 m4 +scary +biting +loud #d0a050 #8a5a20
tiger<mammal s5 m4 +scary +biting #e08020 #101010
leopard,cheetah,jaguar,panther,cougar,puma,lynx,bobcat<mammal s4 m3 +fast +biting #d0a040 #302010
bear,grizzly,brown_bear<mammal s5 m5 +scary +biting +angry #6a4a2a
polar_bear<bear +cold #ffffff
panda,panda_bear<bear +cute #ffffff #101010
koala<mammal s3 m2 +cute +sleepy ~fluffy #9a9aa0
teddy_bear_animal,cub<bear s3 m3 +cute
elephant<mammal s5 m5 +loud +tough ~rough #8a8a90
rhino,rhinoceros<mammal s5 m5 +angry +tough ~hard #8a8a8a
hippo,hippopotamus<mammal s5 m5 +angry +swimming +biting #8a7a8a
giraffe<mammal s5 m5 +funny #e0b040 #704020
zebra<mammal s5 m4 +fast #ffffff #101010
kangaroo,roo,wallaby<mammal s5 m4 +hopping +fast #c08a50
gorilla<mammal s5 m5 +angry +scary +tough #303030
monkey,chimp,chimpanzee,ape,orangutan,baboon<mammal s4 m3 +funny +fast #8a5a30
lemur<monkey s3 #909090 #ffffff
sloth<mammal s3 m2 +slow +sleepy +cute #a08a60
deer,stag,buck,doe,reindeer,moose,elk<mammal s5 m4 +fast #a07040
fawn<deer s3 +cute ~soft
squirrel<rodent s2 +cute #a0602a
chipmunk<rodent s1 +cute #a07040
beaver<rodent s3 m3 +swimming #6a4a2a
mouse,mice_one<rodent s1 +cute #a0a0a0
rat<rodent s2 +gross +smelly #606060
capybara<rodent s4 m3 +sleepy +cute #8a6a40
porcupine<rodent s3 ~spiky +stinging #504030 #e8e0c0
groundhog,woodchuck,marmot<rodent s3 +funny #8a6a40
mole<mammal s2 m1 +crawling #303030
hare<mammal s3 m2 +hopping +fast #b09060
wild_rabbit<hare s3 +cute
raccoon,racoon,trash_panda<mammal s3 m3 +funny #808080 #202020
skunk<mammal s3 m2 +smelly !stink #101010 #ffffff
badger<mammal s3 m3 +angry +biting #606060 #f0f0f0
otter,sea_otter<mammal s3 m2 +swimming +cute !water #6a4a2a
weasel,stoat,mink<mammal @stick s2 m1 +fast #8a5a30
armadillo<mammal s3 m3 %bone ~hard +tough #a09080
opossum,possum<mammal s3 m2 +gross #909090
anteater<mammal s4 m3 #7a7a7a
meerkat<mammal s2 m1 +cute #c0a070
bat,bat_animal,fruit_bat<mammal s2 m1 +flying +biting +scary #302830
platypus<mammal s3 m2 +swimming +venomous #7a5a3a
warthog<pig s4 +angry +scary #7a6a5a
tapir,aardvark<mammal s4 m4 #606060
mammoth,woolly_mammoth<elephant s5 ~fluffy +cold #6a4a30
sabertooth,saber_tooth_tiger<tiger s5 +scary +biting #c09040
yak,musk_ox<farm_animal s5 m5 ~fluffy #3a2a20
# ── sea and water creatures ──
shark,great_white,hammerhead<fish s5 m5 +scary +biting +fast #7a8a9a #f0f0f0
whale,blue_whale,humpback<sea_creature s5 m5 +loud #4a6a8a
orca,killer_whale<whale +biting +scary #101010 #ffffff
dolphin,porpoise<sea_creature s4 m4 +cute +fast +funny #8aa0b0
seal,sea_lion,walrus<sea_creature s4 m4 +funny +loud #707060
penguin<bird s3 m3 +cute +funny +cold +swimming -flying #101010 #ffffff
turtle,sea_turtle,terrapin<reptile s3 m3 %bone ~hard +slow +tough +swimming #4a7a3a #8a6a30
tortoise<turtle s3 m4 -swimming #7a6a3a
snapping_turtle<turtle +biting +angry #4a5a3a
crab,hermit_crab,fiddler_crab<sea_creature s2 m2 ~hard ~sharp +crawling +biting #e04a2a
lobster,crayfish,crawdad,crawfish<crab s3 #c03020
shrimp,prawn<sea_creature s1 m1 +cute #f0a080
octopus,octopi<sea_creature s4 m3 ~soft +stretchy +swimming #c04a6a
squid,calamari_beast,kraken<octopus s3 #d06080
giant_squid<squid s5 m5 +scary
cuttlefish<squid s2 #a08a70
jellyfish,medusa<sea_creature @blob s2 m1 ~soft +stinging +floaty +glowing #c0a0f0
portuguese_man_o_war<jellyfish +venomous #6080f0
starfish,sea_star<sea_creature @disc s2 m1 ~rough #f08040
sea_urchin,urchin<sea_creature @ball s1 ~spiky +stinging #302040
seahorse<sea_creature s1 m1 +cute #f0c040
clam,oyster,mussel,scallop<sea_creature @ball s1 m2 %stone ~hard #d0c8b8 +slow
snail_shell_sea,conch_shell<clam @cone ~spiky #f0c0a0
sea_cucumber<sea_creature @stick s2 ~soft +gross #7a6a4a
coral<sea_creature @blob %stone ~hard ~rough +slow #f06080
sponge_animal<sea_creature @blob ~soft #d0b040
eel,moray<fish @stick s4 m3 ~slippery +biting #40604a
electric_eel<eel !shock #5a7a5a
stingray,manta,manta_ray<fish @disc s4 m3 +stinging +venomous #6a7a8a
sawfish<fish s4 ~sharp #8a9aa0
swordfish,marlin<fish @blade s4 m3 ~sharp +fast #3a5a8a
tuna<fish s3 m3 +fast #3a5a8a
salmon<fish s3 m2 #e08a70
trout,bass,carp,cod,perch,minnow<fish s2 #8aa070
piranha<fish s1 m1 +biting +swarm +scary #7a8a60 #c04020
pufferfish,blowfish,fugu<fish @ball s2 m1 ~spiky +venomous +toxic #d0c070
clownfish<fish s1 m1 +cute #f07020 #ffffff
anglerfish<fish s3 m2 +scary +biting +glowing #302030
catfish<fish s3 m3 #6a5a4a
flying_fish<fish s2 +flying
manatee,sea_cow<sea_creature s5 m5 +slow +sleepy #7a7a80
crocodile,croc,crocs_beast<reptile s5 m5 +scary +biting +swimming #4a6a30
alligator,gator<crocodile #3a5a2a
nautilus<sea_creature @ball s2 ~hard #f0d0b0
barnacle<sea_creature @cone s1 ~hard ~rough #c0c0b0
leech<worm s1 +biting +gross #403020
# ── birds ──
eagle,hawk,falcon,bald_eagle,vulture,condor,osprey<bird s4 m2 +fast +scary +biting ~sharp #6a4a2a #f0f0f0
owl<bird s3 m2 +sleepy #8a6a4a #f0e0c0
crow,raven,blackbird,magpie,jackdaw<bird s2 m1 +loud #101018
seagull,gull<bird s3 m2 +loud +gross #f0f0f0 #8a9aa0
pigeon,dove,city_pigeon<bird s2 m1 +gross #8a8a9a
hummingbird<bird s1 m1 +fast +cute #20c080
robin,sparrow,finch,bluebird,songbird,cardinal<bird s1 m1 +musical +cute #c04a2a
woodpecker<bird s2 m1 +loud ~sharp #c03030 #101010
flamingo<bird s4 m2 +funny #f06aa0
pelican<bird s4 m2 +funny #f0f0e0 #f0b040
toucan<bird s3 m2 +funny #101010 #f08020
stork,heron,crane_bird,egret<bird s4 m2 #f0f0f0
kiwi_bird<bird s2 m2 -flying #6a4a2a
dodo<bird s4 m3 -flying +funny #8a8a7a
vulture_bird,buzzard<bird s4 +gross #3a2a20
albatross<bird s5 m2 #f0f0f0
bird_of_paradise<bird s2 +valuable #e04080 #f0d040
# ── insects, bugs, spiders ──
bug,critter,creepy_crawly<insect
ant,soldier_ant<insect s1 m1 +biting +stinging #3a2010
fire_ant<ant !fire #c03010
bee,honeybee,bumblebee,bumble_bee<insect s1 m1 +flying +stinging +fast +swarm #f0c020 #101010
wasp,hornet,yellowjacket<bee +angry +scary
butterfly,monarch<insect s1 m1 +flying +cute +floaty #f08020 #2060e0
moth<insect s1 m1 +flying +floaty #a09080
ladybug,ladybird,lady_beetle<insect s1 m1 +cute +lucky %bone ~hard #e02020 #101010
beetle,scarab,dung_beetle<insect s1 m1 ~hard +tough #2a3a2a
stag_beetle,rhino_beetle,hercules_beetle<beetle s2 +biting
fly,housefly,bluebottle<insect s1 m1 +flying +gross +fast #202020
mosquito,skeeter,gnat<insect s1 m1 +flying +biting +fast #6a6a6a
dragonfly<insect s2 m1 +flying +fast #20a0c0
grasshopper,cricket,locust,katydid<insect s1 m1 +hopping +swarm #6aa030
cicada<insect s1 m1 +flying +loud #4a5a30
cockroach,roach,palmetto_bug<insect s1 m1 +gross +fast +crawling #4a2a10
termite<insect s1 m1 +swarm +biting #d0b080
firefly,lightning_bug<insect s1 m1 +flying +glowing #202010 #c0f040
praying_mantis,mantis<insect s2 m1 ~sharp +biting #5aa030
stick_bug,walking_stick<insect @stick s2 #6a5a30
flea<insect s1 m1 +hopping +biting +gross #3a2010
tick,mite<insect s1 m1 +biting +gross #5a3a20
louse,lice,head_louse<insect s1 m1 +gross +biting #b0a090
earwig<insect s1 +gross #4a2a10
silverfish<insect s1 +gross +fast #b0b0c0
caterpillar,larva,maggot,grub<worm s2 +cute #70c040
centipede,millipede<insect @stick s2 +venomous +crawling #7a3a1a
scorpion<insect s2 m1 +venomous +stinging +scary ~sharp #8a6a30
spider,tarantula_small,arachnid<insect s2 m1 +venomous +biting +scary +crawling #202020
tarantula<spider s3 ~fluffy +scary #5a3a20
black_widow,widow_spider<spider +toxic #101010 #c01010
cobweb_spider,orb_weaver<spider ~sticky #7a6a4a
daddy_longlegs<spider s2 #7a6a4a
# ── reptiles ──
snake,serpent,viper<reptile @stick s4 m2 +venomous +biting ~slippery #4a8a3a
cobra<snake +scary #8a7a40
rattlesnake<snake +loud #a08a50
python,boa,boa_constrictor,anaconda<snake s5 m4 +scary -venomous #7a6a30
garter_snake<snake s3 -venomous +cute
lizard,gecko,iguana,chameleon,skink<reptile s2 m1 +crawling +fast #4a9a4a
komodo_dragon,monitor_lizard<lizard s4 m4 +scary +biting +venomous #6a5a4a
gila_monster<lizard s2 +venomous #e08030 #101010
frill_lizard<lizard +scary
# ── amphibians ──
frog,froggy,tadpole_frog,toad,bullfrog<amphibian s2 m1 +funny +loud #4aa040
tree_frog,poison_dart_frog,dart_frog<frog s1 +venomous +toxic +cute #20c040 #e02020
tadpole,polliwog<amphibian s1 m1 +cute #3a4a30
salamander,newt,axolotl<amphibian @stick s2 m1 +cute #e0a0b0
# ── worms, snails, slugs ──
earthworm,nightcrawler,inchworm<worm
snail,garden_snail<worm @creature s1 m1 +slow +gross %bone ~hard #8a6a30 #c0b090
slug<worm s2 m1 +slow +gross ~sticky #8a7a3a
sea_slug,nudibranch<slug +cute !water #f060c0
tapeworm,roundworm<worm s3 +gross +toxic #f0e0c0
# ── dinosaurs ──
t_rex,trex,tyrannosaurus,tyrannosaurus_rex,rex<dinosaur s5 m5 +scary +biting +loud #5a7a30
velociraptor,raptor,utahraptor<dinosaur s4 m3 +fast +scary #6a8a3a #a05020
triceratops<dinosaur ~spiky m5 +angry #8a8a50
stegosaurus<dinosaur ~spiky +slow #5a8a4a #e0a030
brontosaurus,brachiosaurus,diplodocus,sauropod,long_neck_dino<dinosaur s5 m5 +slow +tough -biting #7a8a50
ankylosaurus,ankylosaur<dinosaur ~spiky ~hard +tough +slow #7a6a4a
pterodactyl,pteranodon,pterosaur<dinosaur +flying -slow s4 m2 #a05a3a
spinosaurus<dinosaur +swimming #3a6a6a
baby_dino,baby_dinosaur<dinosaur s3 m2 +cute -scary #90c070
dino_egg<dinosaur @ball s3 m3 +hatching %bone ~hard #e0d8b0
# ── generic monsters ──
zombie,walker,shambler<undead s4 m3 +slow +biting #6a8a5a
vampire<undead s4 m3 +biting +fast #f0f0f0 #801020
werewolf,wolfman<monster s5 m4 +fast +biting +angry #5a4a3a
goblin,gremlin,imp<monster s3 m2 +funny +fast #5a9a3a
troll<monster s5 m5 +angry +tough ~rough #6a8a5a
ogre<troll +smelly #8a9a4a
orc<monster s4 m4 +angry #4a7a3a
giant,titan<monster s5 m5 +loud +slow #d0a080
cyclops<giant #c0a080
slime_monster<monster @blob ~slippery ~sticky %goo +gross #60e040
blob,blobby,amoeba<monster @blob s3 %goo ~soft +gross +slow #70d060
kaiju,giant_monster<monster s5 m5 +scary +loud +angry #4a6a4a
sea_monster,leviathan,nessie<monster s5 +swimming !water #3a6a5a
bigfoot,sasquatch,yeti,abominable_snowman<monster s5 m4 ~fluffy +cold +scary #e8f0f8
mummy_monster<undead %cloth ~soft #d8d0b0
alien_monster<monster +venomous +toxic #202830 #40e080
gargoyle<monster %stone ~hard +flying +scary #7a7a80
minotaur<monster s5 +angry #6a4a30
hydra<monster +venomous s5 #3a7a4a
basilisk<monster +venomous +scary #6a8a3a
chimera<monster +scary #c08040
harpy<monster +flying +loud #8a6a8a
banshee<spirit +loud +scary #c0d0f0
mimic<monster @box %wood +biting #8a5a30 #e04040
bogeyman,boogeyman,boogie_man<monster !dark +scary #101018
swamp_monster<monster +gross +smelly #4a6a3a
mutant<monster +toxic !radiation #50d040
# ── undead ──
skeleton,skellington,bonehead<undead %bone ~hard ~brittle +scary #f0ecd8
ghoul<undead +gross +biting #8a9a7a
mummy<undead %cloth ~soft +slow #d8d0b0
lich<undead !magic +scary #6a8a9a #8040c0
wraith,specter,spectre<spirit +scary +ghostly !dark #6a6a90
revenant,draugr<undead +angry
zombie_dog<zombie s3 +fast
skull,skull_head<undead @ball s2 m2 %bone ~hard +scary #f0ecd8
# ── fantasy creatures ──
dragon,wyvern,drake,fire_dragon<fantasy_creature s5 m5 +flying +scary +biting !fire #c03020 #f0a020
ice_dragon,frost_dragon<dragon !ice +cold #a0d0f0
baby_dragon,dragonling,hatchling<dragon s3 m2 +cute #e06040
unicorn<fantasy_creature s5 m4 +cute +lucky !holy #ffffff #f080d0
pegasus<fantasy_creature s5 m4 +flying #ffffff
phoenix,firebird<bird s4 m2 !fire +glowing +flying +healing #f06020 #f0d020
griffin,gryphon,griffon<fantasy_creature s5 m4 +flying +biting #c09040 #f0f0f0
fairy,pixie,sprite<fantasy_creature s1 m1 +flying +cute +glowing #f0e0ff #a0f0c0
elf,high_elf<fantasy_creature s4 m3 +fast #d0e0b0
dwarf<fantasy_creature s3 m4 +tough #a06a3a
gnome,garden_gnome_creature<fantasy_creature s2 m2 +funny #c03030 #3060c0
leprechaun<fantasy_creature s3 m2 +lucky +funny #20a040
mermaid,merman,siren<fantasy_creature s4 m3 +swimming !water #20c0b0 #e060a0
centaur<fantasy_creature s5 m4 +fast #8a5a30
satyr,faun<fantasy_creature s4 +musical #8a5a30
sphinx<fantasy_creature s5 m5 %stone #d0b070
kraken_monster<octopus s5 m5 +scary #3a5a7a
genie,djinn,jinn<spirit s4 +floaty #40a0f0
thunderbird<bird s5 +flying !shock
fire_elemental<fantasy_creature @blob !fire %fire +hot +angry #f06020
ice_elemental<fantasy_creature @blob !ice %ice +cold #a0e0ff
earth_elemental,golem<fantasy_creature %stone s5 m5 ~hard +slow +tough #7a7a6a
mud_golem<golem %dirt #6a4a2a
wind_elemental<fantasy_creature @cloud !wind %gas +floaty #d0e8f0
water_elemental<fantasy_creature @blob !water %liquid #4080e0
dryad,treant,ent<fantasy_creature %wood s5 +slow +tough #6a4a2a #3a8a2a
fire_imp<imp !fire #e04020
jackalope<hare +cursed #c09060
cerberus,hellhound<dog s5 +scary !fire +biting #301010 #f04020
dragon_egg<dragon @ball s3 %stone ~hard +hatching #3a6a3a
nymph,naiad<fantasy_creature s4 +cute #a0e0c0
pegacorn,alicorn<unicorn +flying
# ── sci-fi: aliens and robots ──
alien,martian,extraterrestrial<creature s4 m3 #60e060 +scary
little_green_man,green_alien<alien s3 +funny
grey_alien,gray_alien<alien #b0b8b0
cyborg<robot +alive %flesh m4
android,humanoid_robot,bot_person<robot s4 #d0d8e0
robot_dog,robodog<robot @creature s3 +biting
drone_robot,quadcopter_bot<robot s2 m1 +flying #303030
killer_robot,war_machine<robot s5 m5 +scary +angry
mech,mecha,battle_mech<robot s5 m5 +tough
roomba_bot,vacuum_robot<robot @disc s2 m2 #303030
robo_butler,servant_bot<robot s4
tin_man,tin_robot<robot s4 #c0c8d0
evil_robot<robot +scary #806040
nanobot,nanobots<robot s1 m1 +swarm
chrome_robot<robot +scary #d0d0e0
ai_core,sentient_computer<robot @box +glowing #f03020
clone,clones<person s4 +scary
holo_man,hologram_person<person +ghostly +glowing %light #40c0ff
predator_alien,hunter_alien<alien s5 +scary +angry #4a6a2a
tentacle_monster,eldritch_horror<monster +scary +stretchy ~slippery #3a5a4a
alien_blob<alien @blob %goo #80f0a0
space_slug<slug +glowing s3 #a060f0
space_crab<alien s2 +crawling +biting #c0c090
# ── ghosts and spirits ──
ghost,phantom,spook,boo,poltergeist<spirit s4 +scary +floaty !dark #f0f8ff
friendly_ghost<ghost +cute -scary
haunted_spirit,lost_soul,soul<spirit s2 +floaty #a0c0ff
will_o_wisp,wisp,orb_spirit<spirit @ball s1 +glowing #80e0ff
shadow_creature,shade,shadow_person<spirit %shadow !dark +scary #101018
angel,cherub,seraph<spirit +flying !holy +healing #fff8d0 #f0d060
demon,devil,fiend<monster !fire +flying +scary +cursed #b02020 #301010
poltergeist_kid,ghost_child<ghost s3
spirit_animal,totem<spirit +cute #80c0a0
grim_reaper,reaper,death_figure<spirit s5 +scary +cursed !dark #101010 #c0c0c0
# ── people: roles and jobs ──
baby,infant,newborn,toddler,tot,bambino<person s3 m2 +cute +loud +sleepy #f0c8a8
kid,child,boy,girl,youngster,brat<person s3 m3 +funny
teenager,teen<person +angry
man,guy,dude,bro,gentleman<person
woman,lady,gal<person
grandma,grandmother,granny,nana,grammy,gran<person ~soft +cute #c0c0c0
grandpa,grandfather,gramps,grandad,granddad<person +sleepy #d0d0d0
mom,mother,mommy,mum,mama<person +healing
dad,father,daddy,papa<person +funny
sister,brother,sibling<kid
old_man,elder,geezer,codger<grandpa
plumber,pipe_fitter<person #3060c0 #c03030
electrician,lineman<person !shock
mechanic<person #3050a0 #303030
construction_worker,builder,hard_hat_guy<person #f0b020
farmer<person #a06a30 #3060a0
fisherman,angler,fisher<person #c0a040
miner,gold_miner<person #6a5a40
lumberjack,woodcutter,logger<person m5 #c03030 #202020
chef,cook,baker,pastry_chef,sushi_chef<person #ffffff
waiter,waitress,barista,bartender,server_person<person #202020 #ffffff
butcher<person #ffffff #c03030
janitor,custodian,cleaner<person #5080a0
garbage_man,trash_collector,binman<person +smelly #40a040
mailman,postman,courier,delivery_guy<person #3050a0
doctor,physician,surgeon,medic<person +healing #ffffff #40c0c0
nurse<person +healing #ffffff #40c0c0
dentist<person #ffffff #60c0e0
vet,veterinarian<person +healing #ffffff
scientist,professor,nerd,geek,boffin<person +funny #ffffff
mad_scientist<scientist +angry #ffffff #60e060
teacher,tutor,principal,headmaster<person +angry #8a6a4a
student,pupil,schoolkid,schoolboy,schoolgirl<kid #3050a0
artist,painter,sculptor<person #e04080
musician,singer,rockstar,drummer,guitarist,dj<person +musical +loud #202020 #e03060
dancer,ballerina,ballet_dancer<person +fast #f0a0c0
actor,actress,movie_star<person +valuable
athlete,runner,sprinter,jock<person +fast #e04040
boxer,wrestler,fighter,brawler<person +tough +angry #c03030
footballer,soccer_player,quarterback,linebacker<person +tough
cheerleader<person +loud +cute +hopping #e03060 #f0f0f0
referee,umpire<person +loud #101010 #ffffff
coach<person +loud
mime<person +funny #ffffff #101010
clown,jester,joker_figure,harlequin<person +funny +scary #f03060 #3060f0 #ffffff
circus_performer,acrobat,juggler,magician_stage<person +funny
strongman,bodybuilder,muscleman,muscle_man<person m5 +tough
sumo,sumo_wrestler<person m5 s5 +slow +tough #e0b090
# ── people: heroes, villains, fantasy roles ──
ninja,shinobi,assassin<person +fast !dark #101018
samurai,ronin<person ~sharp +tough #8a2020
pirate,buccaneer,corsair,swashbuckler,sea_dog<person +loud #101010 #c03030
captain_pirate,sea_captain<pirate
cowboy,cowgirl,cowpoke,gunslinger,sheriff,outlaw,bandit<person #8a5a30
wizard,mage,sorcerer,warlock,magician,sorcerer_apprentice<person !magic #4030a0 #f0d040
witch,sorceress,hag<person !magic +cursed +flying #302040 #60a040
knight,paladin,crusader,templar<person %metal ~hard +tough m5 #a0a8b0
king,queen,prince,princess,emperor,royalty<person +valuable #f0d040 #8030a0
viking,barbarian,warrior,gladiator,spartan<person +tough +angry #8a5a30
archer,ranger,bowman,hunter<person #3a6a3a
thief,burglar,robber,crook,pickpocket<person #202020
caveman,neanderthal,cavewoman<person +angry #8a6a40
mermaid_sailor,sailor,mariner<person #ffffff #2040a0
soldier,commando,marine,trooper,army_guy<person +tough #5a6a3a
general,commander<soldier
spy,secret_agent,detective<person #202020
police,cop,policeman,policewoman,officer,pig_cop<person #2040a0
firefighter,fireman,firewoman<person +tough #c03020 #f0d020
astronaut,cosmonaut,spaceman,space_cadet<person #ffffff #f08020
pilot,aviator,captain,flight_attendant<person #ffffff #203060
driver,trucker,taxi_driver,bus_driver<person
superhero,hero,caped_crusader<person +fast +flying #e03030 #2040e0
supervillain,villain,bad_guy,evil_genius<person +scary +angry #301040
scarecrow<person @stick %plant ~soft +scary #c0a040 #6a4a2a
snowman,snow_man,frosty<person %ice +cold +cute #ffffff #f08020
gingerbread_man<person %food +edible +sweet +cute s2 #b06a30
boss,manager,executive,businessman,suit_guy<person #303030
lawyer,judge,politician<person +angry #202020
monk,priest,nun,preacher<person +healing #8a5a30
hobo,bum,beggar,homeless<person +smelly #6a5a4a
caveman_kid,baby_boomer<person
hippie,surfer_dude,skater,gamer,streamer<person +funny
cyber_ninja,robo_ninja<ninja +mechanical %metal
lifeguard<person #e03030
tourist<person +funny #f0e060
mummy_mom<mom
bride,groom,newlywed<person #ffffff
crowd,mob,horde<person +swarm s5 m5 +angry
# ── more wild and exotic animals ──
jackal,dingo<mammal s3 m2 +fast +biting #b09060
red_panda,raccoon_dog<mammal s3 m2 +cute #c05020
lynx_cat,serval,ocelot,caracal<mammal s3 +fast #d0a050
wild_boar,peccary<pig s4 +angry +biting #4a3a2a
antelope,gazelle,impala,wildebeest,gnu<mammal s5 m4 +fast #b08a50
bighorn,mountain_goat,ibex<goat s4 +tough #d0c0a0
tasmanian_devil,devil_marsupial<mammal s3 m2 +angry +loud +biting #202020
wombat,quokka,numbat<mammal s3 m3 +cute #7a6a5a
possum_baby,joey<kangaroo s2 +cute
chipmunk_baby,pup<mammal s2 +cute
narwhal<whale s5 ~sharp #a0b0c0
beluga<whale +cute #f8f8f8
sperm_whale,white_whale<whale +angry #5a6a7a
baby_whale,calf<whale s4 +cute
sea_snake<snake +swimming !water #3a5a6a
coral_snake<snake s2 #e02020 #f0e020 #101010
king_cobra,spitting_cobra<cobra +toxic
copperhead,cottonmouth,water_moccasin<snake +angry #8a5a30
sidewinder,adder<snake s3 #c0a060
mamba,black_mamba<snake +fast #4a4a40
horned_lizard,bearded_dragon<lizard ~spiky #c0a060
crocodile_baby,hatchling_croc<crocodile s3 +cute
snapper<snapping_turtle
box_turtle<turtle s2 #6a5a30
giant_tortoise,galapagos_tortoise<tortoise s4 m5 #6a6a4a
leatherback<turtle s4 ~soft #303030
teenage_turtle<turtle s4 +fast
hermit_crab_shell<crab ~hard s1
king_crab,spider_crab<crab s4 m3 #c05030
horseshoe_crab<crab @disc s3 ~sharp #6a5a40
crawdad_baby,yabby<crayfish
krill,plankton,copepod<sea_creature s1 m1 +swarm #f0a0a0
sea_lion_pup,seal_pup<seal s3 +cute
sea_dragon,leafy_sea_dragon<seahorse +funny
lanternfish,viperfish,gulper_eel<anglerfish s2 +glowing
whale_shark<shark +cute -scary s5 #5a7a9a
bull_shark,tiger_shark,mako<shark +angry #6a7a8a
baby_shark,shark_pup<shark s3 +cute
great_barracuda,barracuda<fish s4 +biting +scary #8a9aa0
mackerel,herring,sardine,anchovy<fish s1 +swarm #6a8aa0
flounder,halibut,sole<fish @disc s3 #8a7a5a
koi,carp_koi<fish s2 +valuable +lucky #f06020 #ffffff
sunfish,mola<fish @disc s4 +funny #9a9aa0
lionfish,scorpionfish,stonefish<fish s2 ~spiky +venomous #c04020 #f0e0d0
hagfish,lamprey<fish @stick s2 +gross ~sticky #8a7a7a
tadpole_fish,guppy,tetra,neon_tetra<fish s1 +cute #20c0e0
# ── more insects and bugs ──
bee_queen,queen_bee<bee s2 +valuable
bee_swarm,killer_bees<bee +swarm +angry +scary
ant_queen,army_ant,bullet_ant<ant +venomous
carpenter_ant<ant s1 #2a1a10
bed_bug,bedbug<insect +biting +gross #8a3a20
horsefly,botfly,deerfly<fly +biting
fruit_fly<fly s1 +swarm
tsetse<fly +venomous
lacewing,mayfly<insect +flying +floaty #a0e0a0
water_strider,pond_skater<insect +swimming #3a3a30
pill_bug,roly_poly,woodlouse<insect @ball ~hard +cute #7a7a80
giant_beetle,goliath_beetle<beetle s3
june_bug,cockchafer<beetle +flying
weevil,boll_weevil<beetle +cute
cricket_chirper<cricket +loud +musical
locust_swarm<locust +swarm s2
giant_spider,huge_spider<spider s5 m4 +scary
jumping_spider<spider s1 +hopping +cute
wolf_spider<spider +fast s2
trapdoor_spider<spider +slow
spider_baby,spiderling<spider s1 +cute
scorpion_giant<scorpion s4 m3 +scary
sea_scorpion,eurypterid<scorpion +swimming
hornet_giant,murder_hornet<hornet s2 +scary +venomous
luna_moth,death_head_moth<moth s2 #a0f0a0
cocoon,chrysalis<insect @ball s2 +hatching +sleepy #c0b090
hornets_nest,wasp_nest<insect @ball s3 +swarm +stinging +angry #c0b090
beehive_swarm<bee +swarm
# ── more birds ──
rooster_crow<rooster +loud
penguin_baby,penguin_chick<penguin s2 +cute
puffin<bird s2 +cute +funny #101010 #f08020
parrot_pirate<parrot +funny
cuckoo,cuckoo_bird<bird s2 +loud
nightingale,lark,thrush,wren,warbler<bird s1 +musical
blue_jay,jay<bird s2 +loud #3060d0
kingfisher<bird s2 #20a0d0 #f08030
roadrunner<bird s3 +fast +funny #6a5a4a
vulture_king<vulture_bird
baby_bird,fledgling,nestling<bird s1 +cute
goose_golden,golden_goose<goose +valuable #f0d040
swan_black<swan #101010
cormorant,loon,grebe<bird +swimming
quail,pheasant,partridge,grouse<bird s2 #8a6a40
phoenix_baby<phoenix s2 +cute
harpy_eagle,bearded_vulture<eagle s4 +scary
# ── more fantasy and mythical ──
dragon_baby_ice<ice_dragon s3
hydra_baby<hydra s3
fairy_dust_sprite<fairy +healing
tooth_fairy,fairy_godmother<fairy s2 +healing +lucky
santa_elf,christmas_elf,helper_elf<elf s3 +cute #20a040 #c03030
dark_elf,drow<elf !dark #403060
goblin_king,hobgoblin<goblin s4 +angry
goblin_archer,goblin_scout<goblin
kobold<goblin s2 #8a4a30
orc_warrior,uruk<orc +tough
bugbear,gnoll<monster s5 +biting
giant_spider_monster,arachne<spider s5 +venomous
sea_serpent<snake s5 +swimming !water
water_dragon,sea_dragon_big<dragon !water +swimming #2060c0
earth_dragon,rock_dragon<dragon %stone #6a5a40
lightning_dragon,storm_dragon<dragon !shock #6080f0
shadow_dragon,dark_dragon<dragon !dark #202030
gold_dragon<dragon +valuable #f0c030
komodo_baby<komodo_dragon s3
thunder_beast,behemoth<monster s5 m5 +loud !shock
cave_troll,mountain_troll<troll
bridge_troll,forest_troll<troll
rock_monster,stone_giant<giant %stone ~hard
ice_giant,frost_giant<giant !ice +cold #c0e0f8
fire_giant<giant !fire +hot #e05020
cloud_giant,sky_giant<giant @cloud +floaty
ghost_pirate<ghost #a0d0c0
skeleton_pirate<skeleton
skeleton_archer,skeleton_warrior<skeleton +tough
zombie_baby<zombie s3 +cute
zombie_horde,zombie_swarm<zombie +swarm
zombie_dinosaur<zombie s5 m5
vampire_bat<vampire +flying s2
vampire_count<vampire +valuable
zombie_chicken<zombie s2
bone_dragon<skeleton s5 +flying
kraken_baby<octopus s3 +cute
spirit_dragon<dragon %energy +ghostly
imp_baby<imp s2 +cute
# ── more sci-fi ──
space_alien,galactic_invader<alien s4
alien_baby,alien_larva<alien s2 +cute
alien_queen<alien s5 m5 +scary
alien_robot_overlord<robot s5 +scary
robot_baby,toy_robot<robot s2 m2 +cute #e04040
robot_chef,robot_cook<robot s4
robot_cat,mecha_cat<robot @creature s3 +cute
robot_bird,drone_bird<robot +flying s2
robot_spider,spider_bot<robot s2 +crawling
robot_shark,mecha_shark<robot s5 +biting +swimming
robot_dinosaur,mecha_dino,robo_rex<robot s5 +scary
sentry_bot,guard_bot<robot s4 +angry
repair_bot,fix_it_bot<robot s3 +healing
medic_bot,doctor_bot<robot +healing
sniper_bot<robot +fast
tank_bot,heavy_bot<robot s5 m5
mini_bot,tiny_robot<robot s1 m1
giant_robot,mega_robot<robot s5 m5 +scary
rusty_robot,old_robot<robot +slow ~rough #8a5a30
space_pilot_robot<robot +flying
# ── more people ──
caveboy,cave_kid<kid
newspaper_boy,paperboy<kid #6a8aa0
babysitter,nanny<person +cute
cashier,clerk,shopkeeper,salesman<person #3060a0
cowboy_kid,sheriff_kid<kid #8a5a30
queen_bee_person,diva,pop_star<person +loud +valuable #f060c0
rapper,hip_hopper,mc<person +loud
violinist,pianist,cellist,flautist<person +musical
conductor,maestro<person +musical
bagpiper<person +loud +musical #3a6a4a
street_performer,busker<person +musical
snake_charmer<person +musical #c08040
fortune_teller,psychic,oracle,seer<person !magic #8040a0
shaman,druid,medicine_man<person !magic #6a4a2a
alchemist<person !magic #a06030
necromancer,dark_wizard,dark_mage<wizard !dark +scary #301040
white_wizard,good_wizard<wizard !holy +healing #f0f0f0
battle_mage,war_wizard<wizard +angry
apprentice,squire,page<kid #8a6a4a
bard,minstrel,troubadour<person +musical #a04060
court_jester<jester
executioner,headsman<person +scary #101010
town_guard,castle_guard,beefeater<soldier +loud #c03030
tax_collector<person +angry
space_marine,star_trooper<soldier #a0b0c0 #303040
space_pirate<pirate +flying
cyber_cop,robot_cop<cop
bounty_hunter<person +scary #6a4a2a
mad_hatter,tea_party_guest<person +funny #6a40a0
chief,tribal_chief,warlord<person +angry #a04030
gladiator_champion<gladiator +tough
lumberjack_giant,giant_lumberjack<lumberjack s5
shepherd,herder,cowherd<person #8a6a40
beekeeper<person #ffffff
zookeeper,ranger_guide<person #6a8a3a
gardener<person #3a8a3a
tailor,seamstress<person #c0a0a0
blacksmith,smith,forger<person %metal #4a3a30
carpenter,woodworker<person #a07040
painter_house,decorator<person #f0f0f0
babysitter_teen<teenager
punk,goth,emo,rocker<person +loud #101010
hipster,influencer<person +funny
cheerleader_captain<cheerleader
quarterback_jock<footballer
lunch_lady,dinner_lady<person #ffffff
mailman_dog_hater<mailman +angry
nerd_boy<nerd
bully,school_bully<kid +angry +scary
twin_babies,triplets<baby +swarm
pregnant_woman<woman
zombie_nurse<zombie +healing
ice_cream_man<person +sweet +funny
mascot,costumed_mascot<person +funny +cute s4
puppet,marionette,sock_puppet<person %cloth ~soft +funny s3 m2
doll_person<puppet
voodoo_doll_person<puppet +cursed
`;
