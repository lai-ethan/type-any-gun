// body.ts: body parts, bodily/gross things, medical things, nature (weather, elements, materials, minerals, celestial, terrain).
export const NOUNS = `
# ── body: categories ──
limb<body_part @stick s3 m3
organ<body_part @blob s2 m2 ~slippery #b04a5a #7a2a3a
bodily_liquid<bodily_thing @drop %liquid ~-sticky ~slippery #c0c8a0
bodily_waste<bodily_thing #8a6a3a
# ── body: head and face ──
head,noggin,bonce<body_part @ball s3 m3 ^head >punch ~hard #e0b090
cranium<head %bone ~hard +scary m2 #f0ead8 #c8c0a8
forehead<head s2 ^head >punch
face,mug,kisser<body_part @disc s3 ^head
cheek<face s2 ~soft
chin<face s2 ~hard ^head >punch
jaw,jawbone,mandible<body_part s3 m3 ^mouth >bite ~hard
mouth,gob,yap,piehole<body_part @ring s2 ^mouth >bite #c04050 #f0f0f0
lip<mouth s1 ~soft #d06070
tooth,chomper,chompers,pearly_white<body_part @cone s1 m1 %bone ~hard ~sharp ^mouth >bite #f8f4e4
teeth,gnashers,choppers<tooth @ring s2
fang,fangs,canine_tooth<tooth @cone ~sharp +scary s2 #fffff0
tusk<fang s4 m3 #f0e8d0
gums<mouth s1 ~soft #e07080
tongue,licker<body_part @stick s3 ~slippery ~sticky ^tongue >whip #e05a70 #c04050
uvula<organ s1 #d06070
throat,gullet,windpipe<body_part @stick s2 ^mouth
nose,snoot,schnoz,schnozz,beak_nose,conk,snout<body_part @cone s2 ^nose >spray #e0a080
nostril<nose s1 @ring
eyebrow,brow<hair s1 @stick #4a3020
eye,eyeball,peeper,orb,googly_eye<body_part @ball s1 m1 ^eyes >beam %flesh ~slippery #f8f8f8 #3060c0 #101010
eyes<eye s2
eyelid<body_part s1 ~soft
eyelash,lash_hair<hair s1
ear,lug,lughole<body_part @disc s2 ~soft ^head #e0a080
earlobe<ear s1
brain,noodle_brain,grey_matter<organ @blob s3 m3 ~soft #e0a0b0 #c08090
# ── hair ──
hair,locks,mane,tresses,hairdo<body_part @blob s3 m1 ~soft ~fluffy ^hair >whip #4a3020 #d0a050
beard,whiskers,goatee,stubble<hair @blob s3 ~rough #5a3a20
moustache,mustache,stache<hair @stick s2 #3a2a1a
ponytail,pigtail,braid,plait<hair @stick s3 >whip
afro<hair @ball s4 ~fluffy
mohawk<hair @cone ~spiky s3
wig,toupee<hair @blob s3 %cloth #e0c060
bald_spot<head s1 #f0c8a8
# ── hands and arms ──
arm<limb s4 m3 ^hand >punch
forearm<arm s3
bicep,biceps,muscle,flexed_arm<arm @ball s3 m4 +tough >punch
elbow,funny_bone<limb @ball s2 ^elbow >punch ~hard
shoulder<limb @ball s3 ^elbow >slam
hand,paw_hand,mitt_hand<limb @blob s2 ^hand >punch
fist,knuckle,knuckles,knuckle_sandwich<hand @ball s2 m4 ^fist >punch ~hard #e0a888
finger,digit,pinky,thumb,pointer_finger<limb @stick s1 m1 ^finger >punch
fingernail,nail_finger<body_part @disc s1 m1 %bone ~hard ~sharp #f0d8d0
wrist<limb s2
thumbs_up<hand s2 ^hand >punch +lucky
high_five<hand s3 ^hand >slam +party +funny
slap<hand s3 ^hand >punch +funny
# ── legs and feet ──
leg,gam,pin<limb s4 m3 ^foot >kick
thigh<leg s3 m4
shin,shinbone<leg s3 %bone ~hard
knee,kneecap<limb @ball s2 m3 ^knee >kick ~hard
foot,tootsie,trotter,hoof_foot<limb @blob s3 m3 ^foot >kick #e0a888
feet<foot s4
toe,toesy,big_toe<limb @ball s1 m1 ^foot >kick
toenail<fingernail s1
heel<foot s2 ^foot >kick ~hard
arch<foot @disc s2 ^foot >kick
ankle<limb s2
hip<limb @ball s3
# ── trunk ──
butt,booty,rear,behind,tush,tushy,rump,bottom,derriere,backside,buns,keister,heinie,caboose,hiney<body_part @ball s4 m4 ^butt >slam ~soft +funny #e0b090
cheeks<butt s4
belly,tummy,gut,stomach_belly,paunch,tum,beer_belly,potbelly,pot_belly,spare_tire<body_part @ball s4 m4 ^belly >slam ~soft +funny #e0b090
belly_button,bellybutton,navel,innie,outie<body_part @ring s1 ^belly #c08070
chest,torso,thorax,trunk_body<body_part @slab s4 m4 ^belly >slam
pecs,abs,six_pack<chest +tough ~hard
back<body_part @slab s4 m4
spine,backbone<bone @stick s3 +tough
ribcage,rib<bone @ring s3
neck<body_part @stick s2 m2
armpit,pit,underarm<body_part @blob s2 +smelly +gross +funny !stink ~soft
waist<body_part @ring s3
# ── animal parts ──
tail,tailfeather<body_part @stick s3 m2 ^tail >whip ~fluffy
claw,talon,claws,paw_claw<body_part @cone s2 m2 %bone ~sharp ^hand >punch #404040
paw,pawpad<limb @blob s2 ~soft ~fluffy ^hand >punch #6a5040
hoof<limb @blob s2 m3 %bone ~hard ^foot >kick #3a3028
horn,antler,antlers<body_part @cone s3 m3 %bone ~sharp ~hard ^head >punch #e8dcc0
wing,flipper_wing<body_part @blade s4 m2 +flying ~fluffy ^hand >whip #e0e0e0 #8a6a4a
feather<body_part @blade s1 m1 ~fluffy ~soft +floaty +funny #e0e0e0 #4a80c0
fin,flipper<body_part @blade s3 m2 ~slippery ^tail >whip #5a8ab0
scale,fish_scale<body_part @disc s1 m1 ~hard ~slippery #a0c0d0 #d0e0f0
fur,pelt,coat_fur<hair @blob s3 ~fluffy #8a6a4a
quill<body_part @stick s2 ~spiky ~sharp #3a3028 #f0ead8
tentacle<body_part @stick s4 ~slippery ~sticky ^tail >whip #a050c0
stinger<body_part @cone s1 ~sharp +stinging +venomous ^butt >punch #202020
fangs_snake<fang +venomous
shell_body<body_part @ball s4 m4 ~hard %bone +tough #6a8a3a #a0804a
trunk,elephant_trunk<body_part @stick s4 m3 ^nose >stream ~soft #8a8a90
beak,bill<body_part @cone s2 ~hard ^mouth >bite #f0a030
webbed_foot<foot ~slippery #e0a030
# ── skin, bones, blood ──
skin,hide,epidermis<body_part @slab ~soft ~rough s3 m1 #e0b090 #c08868
bone,bones,femur<body_part @stick s3 m3 %bone ~hard #f0ead8 #c8c0a8
bone_pile<bone @blob s4 m4 +scary
muscle_tissue<body_part @blob ~soft #b04a4a
flesh,meat_body<body_part @blob s3 +gross #d08070 #b04a4a
fat,blubber,lard_body<body_part @blob s3 m3 ~soft ~slippery +funny #f0e0b0
wrinkle<skin s1
freckle<skin s1 +cute #b07040
wart<skin @ball s1 ~rough +gross #a07050 #80a050
birthmark<skin s1
tattoo<skin s2 #2a4a7a
blood,gore<bodily_liquid @drop s2 m2 !water +scary +gross #b01020 #801018
bloody_nose<blood ^nose
heart,ticker<organ @ball s2 m2 +love +alive #c01030 #801020
lung,lungs<organ @blob s3 m2 #e090a0
kidney<organ @blob s2 #8a3a3a
stomach<organ @blob s3 m3 +gross #d08090
intestine,intestines,guts_inside,entrails,innards,bowel,bowels<organ @stick s4 m3 +gross #d09090
appendix<organ @stick s1
bladder<organ @ball s2 !water #e0d070
gallbladder<organ s1 #508040
vein,artery<body_part @stick s2 m1 #3050a0 #b01020
muscle_fiber<body_part @stick s1
nerve<body_part @stick s1 m1 !shock #f0e0a0
cell<body_part @ball s1 m1 %goo #a0d0a0
dna<body_part @stick s1 !magic #40c0e0 #e060a0
cyst<body_part @ball s1 +gross
# ── bodily gross things ──
poop,poo,poopoo,doodoo,dookie,turd,dung,crap,number_two,poo_poo,poopy,bm,stool,droppings,feces,faeces,cow_pie,cowpat,doo_doo,dingleberry,deuce<bodily_thing @blob s2 m2 #6b4423 +smelly +gross +funny ~sticky ~slippery !stink
manure,dung_heap,fertilizer_poop<poop @blob s3 m3 +smelly #5a3a1a
guano,bird_poop,bat_poop<poop @drop s1 m1 #f0f0e0 #6a5a4a
diarrhea,runs,squirts,the_runs,loose_stool<poop @drop %liquid s3 ~-sticky #7a5028 +gross
pee,urine,wee,wee_wee,piddle,tinkle,pee_pee,piss,whiz,number_one<bodily_liquid @drop s2 m1 %liquid >stream #e8d840 #f0e890 +gross +funny +smelly !stink
puddle_of_pee<pee @blob s3
sweat,perspiration,b_o,body_odor,bo,stink_sweat<bodily_liquid s1 m1 +smelly +gross !stink #d8e8f0 #c0d8e0
tears,tear,teardrop,crying_tears,cry_tears<bodily_liquid s1 m1 +sour #c0e0f8 #a0c8f0
spit,spittle,saliva,drool,loogie,loogy,hocker,hork,gob_of_spit,slobber,dribble,spat,gleek,slobbers<bodily_liquid @drop s1 m1 ~sticky >spray ^mouth #e8f0e8 #d0e0d0 +gross +funny
loogie_big<spit s2 >shoot ^mouth
snot,booger,boogers,bogey,bogie,nose_goo,mucus,phlegm,snotter,snot_rocket,bat_booger,nose_pickings,sneeze_goo,catarrh,mucous<bodily_thing @blob %goo s1 m1 #80c040 #a0d060 ~sticky +gross +funny ^nose
phlegm_ball,hairball_phlegm,cough_goo,sputum<phlegm s1 #c0c040
vomit,puke,barf,spew,throw_up,chunder,upchuck,hurl_chunks,sick,vom,regurgitation,spewed<bodily_thing @blob %goo s2 m2 #c0b050 #a08030 #60a040 >spray ^mouth +gross +smelly !stink ~sticky ~slippery +funny
fart,toot,poot,flatulence,breaking_wind,gas_pass,passing_gas,silent_but_deadly,cut_the_cheese,parp,wind_break<bodily_gas @cloud s3 m1 +loud +funny !stink +flammable >cloud ^butt #a0b040 #706020 $rasp
fart_gas,butt_gas,stink_cloud,stinky_gas<fart >cloud
burp,belch,burb,burping,eructation,gas_burp<bodily_gas @cloud s2 m1 +loud +funny >shout ^mouth $honk #c0d080
bad_breath,morning_breath,dragon_breath,stinky_breath,halitosis,onion_breath,garlic_breath,fish_breath<bodily_gas @cloud s2 m1 +smelly +gross !stink >spray ^mouth #90a040 #c0d070
sneeze,achoo,atchoo,sneezing<bodily_gas @cloud s2 m1 +funny +gross >spray ^nose =snot #d0e0c0
cough,coughing,hack_cough<bodily_gas @cloud s2 m1 +gross >spray ^mouth #c0d0b0
hiccup,hiccups,hic<bodily_gas @ball s2 m1 +funny >shout ^mouth $honk #c0d0e0
yawn,yawning<bodily_gas @cloud s2 m1 +sleepy >cloud ^mouth #d0e0f0
sigh,breath_out,exhale,huff<bodily_gas @cloud s2 m1 >cloud ^mouth #e0f0ff
snore,snoring,zzz<bodily_gas @cloud s2 m1 +loud +sleepy >shout ^nose #c0d0e8
earwax,ear_wax,cerumen,ear_goo<bodily_thing @blob s1 m1 #d0a030 #b08020 ~sticky +gross +funny
toenail_clippings,nail_clippings,toenail_clipping,fingernail_clippings,nail_clipping,toe_clippings<bodily_waste @shard s1 m1 ~sharp ~hard %bone #f0e0c0 +gross
toe_jam,toejam,foot_cheese,foot_funk,toe_cheese<bodily_waste @blob s1 m1 ~sticky +smelly !stink #8a8a50 #a0a060
dandruff,flakes,head_flakes,dander<bodily_waste @cloud s1 m1 +gross ~-sticky #f8f8f8 +floaty
belly_button_lint,navel_lint,lint_belly,fuzz_lint<bodily_waste @blob s1 m1 ~soft ~fluffy #7a8aa0 #a0a0a0 +gross +funny
scab,scabs,crust_scab<bodily_waste @disc s1 m1 ~hard ~rough #6a2a20 #8a4030 +gross
pimple,zit,blemish,spot,whitehead,blackhead,pus,pustule,acne,pimples<bodily_thing @ball s1 m1 #f0d8c0 #e07080 #f0f0a0 +gross +funny ~soft >spray
boil,abscess,blister<pimple s2 #d08070
bubble_gum_booger<booger s1 +stretchy
gunk,gunge,crud,muck_body,eye_gunk,eye_boogers,sleep_crust,eye_crust,sleepers,eyegoo,rheum<bodily_thing @blob s1 m1 #c8c090 #a0a060 +gross ~sticky
pus_blob<pimple s2 ~sticky
plaque,tartar<bodily_waste @blob s1 m1 #d8d090 +gross ~sticky
cavity<tooth ~brittle +gross #6a5030
dirt_under_nails,fingernail_dirt<bodily_waste s1 m1 #3a2a1a +gross
hairball,furball,fur_ball,cat_hairball<bodily_thing @blob s2 m1 %goo #6a5a4a #8a7a60 ~sticky ~fluffy +gross +funny >spray ^mouth
lint,fluff_ball,dust_bunny,dust_bunnies<thing @blob s1 m1 ~fluffy ~soft #b0b0b0 #8a8a8a +floaty
dirty_diaper,stinky_diaper,poopy_diaper<diaper +smelly +gross !stink s3 #6b4423
diaper,nappy,pamper,pull_up_diaper<clothing @blob s3 m2 %cloth ~soft #f0f0f0 #80c0f0 +funny +cute +smelly +gross
pacifier,binky,dummy_pacifier,soother<object @disc s1 m1 %rubber ~soft +cute #f0a0c0 #80c0f0
bottle_milk,baby_bottle,sippy_cup<container @drop s2 m1 %plastic #f0f0f0 #f0a0c0 +cute
rattle<toy @ball s2 m1 +musical +cute +loud #f0a0c0 #f0e040
stinky_feet,foot_odor,cheesy_feet,smelly_feet,foot_stink<bodily_gas @cloud s2 m1 +smelly +gross !stink >cloud ^foot #a0a050 #709040
fart_cushion<object @disc s2 m1 %rubber +funny +loud >cloud =fart #e04040
slime_trail,snail_trail<goo @stick s2 ~slippery #c0e0c0
# ── medical ──
bandage,plaster,gauze,dressing,sticking_plaster<object @slab s1 m1 %cloth +healing ~soft #f0d0b0 #f0f0f0
bandage_roll,wrap,ace_bandage,mummy_wrap<bandage @ring s2 #f0f0e8
splint<bandage @stick s3 %plastic ~hard
cast,plaster_cast<object @stick s3 m3 ~hard %stone #f0f0f0 +funny
sling_arm,arm_sling<bandage s3 @slab
crutch,crutches<object @stick s4 m2 %metal ~hard #a0a8b0 #606870
wheelchair<vehicle s4 m4 %metal -loud -fast #404040 #a0a8b0
stretcher,gurney<object @slab s5 m3 %cloth #e0e0e0 #4060a0
walking_cane,cane_medical<object @stick s4 m2 %wood #8a5a30
pill,tablet,capsule,pills,painkiller,medicine_pill,aspirin,vitamin,vitamins<object @ball s1 m1 %plastic ~hard +healing +edible #f0f0f0 #e04040 #f0d040
medicine,medication,remedy,cure,antidote,elixir_med,cough_syrup,cough_medicine<potion @drop %liquid +healing #e08040 #a0e060 +edible
pill_bottle<container @ball s1 m1 %plastic #e08030 #f0f0f0
ointment,salve,balm,cream_med,lotion_med<goo @blob s1 m1 +healing ~-slippery #f0f0e0 #a0d0a0
vaccine,shot,jab_med,booster,flu_shot,immunization<potion @stick s1 m1 +healing #80c0f0 #f0f0f0
syringe,needle_medical,hypodermic,injection,hypo<object @stick s2 m1 %plastic ~sharp >shoot +stinging #e0e0e0 #80c0f0 #c0c8d0
stethoscope<object @ring s3 m2 %metal #303030 #a0a8b0
thermometer<object @stick s2 m1 %glass #f0f0f0 #e04040
scalpel,surgical_knife<object @blade s1 m1 %metal ~sharp #c0c8d0 #a0a8b0
forceps,tweezers,tongs_medical<object @stick s2 m1 %metal #c0c8d0
tongue_depressor<object @stick s2 m1 %wood #e0c090
oxygen_mask,gas_mask_med<object @cone s3 m1 %plastic #80c0f0 #f0f0f0
mask_face,surgical_mask,face_mask<object @disc s2 m1 %cloth #80c0e0 #f0f0f0
ice_pack,cold_pack,heat_pack<object @slab s2 m2 %plastic ~soft !ice +cold #80c0f0 #f0f0f0
first_aid_kit,medkit,med_kit,health_pack<container @box s3 m2 +healing #f0f0f0 #d03030
hospital_bed<furniture @slab s5 m4 #e0e0e0 #4060a0
ambulance<vehicle s5 m5 +loud #f0f0f0 #d03030
iv_drip,drip_bag,iv_bag<container @drop s3 m2 %plastic %liquid +healing #d0e8f8
x_ray,xray,xray_picture<object @slab s3 m1 %plastic !radiation #101828 #c0d0e0
eyeglasses_medical,eye_patch,patch_eye<object @disc s1 m1 %cloth #202020
braces,teeth_braces,dental_braces<object @ring s1 m1 %metal ~sharp #c0c8d0
dentures,false_teeth,fake_teeth<object @ring s2 m1 %plastic +funny ~hard ^mouth >bite #f0e8d0 #e08090
toothpaste_med,fluoride<goo s1 +healing #f0f0f0 #60c0e0
# ── weather ──
rain,raindrop,rainstorm,drizzle,precipitation,rain_shower,downpour_water,wet_weather<weather @drop %liquid !water s5 m2 ~slippery >rain #5a7aa0 #a0c0e0
rainstorm_big,cloudburst,deluge,monsoon,flash_flood<rain m3 s5 +loud
snow,snowfall,flurry,flurries,powder,snowflake<weather @drop %ice !ice s3 m1 ~soft >rain +cold #f8fcff #d0e8f8
snowflake_big,flake<snow @shard s1 ~sharp +cute
blizzard,snowstorm,whiteout,ice_storm<snow s5 m3 !wind +dizzy +loud +spinning >aura #e8f4ff
sleet,freezing_rain<rain !ice %ice +cold ~sharp #c0d0e0
hail,hailstone,hailstorm,hail_ball<weather @ball %ice !ice s2 m3 ~hard >rain +cold #e0f0ff #b0c8d8
tornado,twister,cyclone,whirlwind,dust_devil,waterspout<weather @cone s5 m5 !wind +spinning +loud +scary +dizzy >aura #707880 #a0a8b0
hurricane,typhoon,tropical_storm<weather @disc s5 m5 !wind !water +spinning +scary +loud >rain #606870 #90a0b0
wind,breeze,gale,gust,draft,zephyr,windstorm,headwind<weather @cloud s5 m1 !wind +fast ~-sticky >aura #d8e8f0
lightning,lightning_bolt,thunderbolt,bolt_lightning,flash_lightning<weather @shard %energy !shock s4 m1 +glowing +blinding +fast >beam #f8f080 #ffffff #a0c0ff
thunder,thunderclap,thunderstorm_sound,boom_thunder<weather @cloud %sound !sound s5 m1 +loud >shout #4a4a6a #a0a0c0
thunderstorm,storm_cloud,thundercloud,tempest,squall,stormy_weather<weather !shock !water s5 m2 +loud +scary >rain #404858 #707890
fog,mist_fog,haze,smog,fogbank,pea_soup_fog<weather @cloud %smoke s5 m1 +smoky ~-sticky >aura #c8d0d8 #e8eef0
dew,morning_dew,droplet_dew<liquid s1 m1 #c0e0f0
frost,hoarfrost,rime,freeze<weather @slab %ice !ice s3 m1 +cold ~slippery #e0f4ff #b0d8f0
heatwave,heat_wave,scorcher,drought<weather !fire +hot s5 #f0a040 #f0e0a0
rainbow,rainbows,arc_rainbow<weather @ring s5 m1 +glowing +cute +lucky %light #e04040 #f0d040 #4060e0
sunbeam,sunray,sunshine,sunlight,ray_of_sun<weather @stick %light s4 m1 +glowing +blinding +hot #f8e060 #fff8c0
cloud_fluffy,cumulus,nimbus,cirrus,fluffy_cloud<weather @cloud %gas s4 m1 ~soft ~fluffy +floaty #ffffff #d8e4f0
sandstorm,dust_storm,simoom,haboob<weather @cloud %sand s5 m3 !wind +dizzy ~rough #c8a060 #a08040
monsoon_rain<rain
acid_rain<rain !acid +toxic #70a040
meteor_storm<weather
# ── elements and energy ──
fire,blaze,inferno,bonfire,campfire,wildfire,hellfire,flames_big,conflagration<element_thing @blob %fire !fire s3 m1 +hot +flammable +scary >stream #f08020 #f0d040 #d03010
flame,flames,flicker,fireflame,lick_of_flame,pilot_light<fire @drop s2 +cute #f09020 #f8e060
ember,embers,spark,sparks,cinder,cinders,hot_coal,coal_hot<fire @ball s1 m1 +floaty #f06020 #f8a040
torch_fire,flaming_torch<fire @stick s3 %wood
lava,magma,molten_rock,molten_lava,lava_flow<goo %fire !fire s4 m5 ~-slippery ~sticky +hot +scary #e04010 #f09020 #4a1a0a
fireball,flame_ball,ball_of_fire<fire @ball s3 m2 >launch +fast
plasma,plasma_ball,ionized_gas<element_thing @ball %energy s3 !shock +hot +glowing #c040ff #80c0ff
electricity,electric,electric_current,voltage,current,static,static_shock,sparks_electric<element_thing @shard !shock s2 +fast +glowing >beam #f0f060 #60c0ff
electric_arc,arc,tesla_arc,electric_bolt,zap_bolt<electricity @stick s3 +loud >beam
energy_ball,energy,power_orb,power_ball,mana_ball,ki_ball,chi<element_thing @ball %energy s3 m1 !magic >shoot #60c0ff #ffffff
ice,iceblock,ice_cube,ice_chunk,frozen_water,ice_shard<element_thing @shard %ice !ice ~hard ~slippery ~brittle +cold s2 m3 #c0e8ff #e8f8ff
icicle<ice @cone s3 ~sharp ~spiky >shoot #d0f0ff
ice_sheet,black_ice<ice @slab s5 m4 ~-brittle
steam,vapour_steam,boiling_steam,water_vapor,water_vapour<element_thing @cloud %gas !water s3 m1 +hot +floaty >cloud #f0f4f8 #d0d8e0
smoke,smog_smoke,black_smoke,smoke_plume,smoke_cloud,fumes_smoke<element_thing @cloud %smoke s4 m1 +smoky +floaty +gross >cloud #4a4a4a #808080
ash,ashes,soot,cinders_ash,ash_cloud<element_thing @cloud %dirt s2 m1 ~soft +smoky +floaty #6a6a6a #a0a0a0
light,glow,beam_light,spotlight,flash,ray_light,lightbeam,sparkle,twinkle,shine,glimmer,light_ray<element_thing @stick %light s3 m1 +glowing +fast +blinding >beam #fff8c0 #ffffff
laser_light,laser_beam<light @stick !fire >beam #ff2020
darkness,dark,gloom,blackness,void_dark,night,midnight,dusk<element_thing @cloud %shadow !dark s5 m1 +scary #101018 #302848
shadow,silhouette,shadowy,umbra<element_thing @disc %shadow !dark s3 m1 +ghostly #202028 #484868
radiation,radioactivity,nuclear,fallout,gamma,atomic,uranium_glow,radioactive_waste<element_thing @cloud !radiation +toxic +glowing +scary s4 #60e040 #c0f080
nuke<goo !radiation +toxic +glowing #80f040 #c0ff80
toxic_sludge,glowing_sludge,toxic_slime<goo !radiation +toxic +glowing #80f040 #c0ff80
toxic_waste,nuclear_waste<goo !radiation +toxic +glowing #80f040 #c0ff80
sound_wave,soundwave,echo,noise,racket,din,ruckus,commotion<element_thing @ring %sound !sound s4 m1 +loud >shout #c0d0ff #ffffff
magic_dust,fairy_dust,pixie_dust,glitter_magic,stardust<element_thing @cloud !magic s2 m1 +glowing +floaty +cute #f0d0ff #80c0ff
heat,warmth,hot_air<element_thing @cloud !fire +hot s4 m1 #f0a060
cold,chill,coldness,freezing_air,cold_snap<element_thing @cloud !ice +cold s4 m1 #a0d0f0
shockwave,blast_wave,pressure_wave<element_thing @ring !wind s5 m1 +loud >shout #e0e8f0
wave_of_water<liquid
gravity,gravity_well<element_thing @ball s5 m5 +dizzy #302848
# ── liquids and substances ──
water,h2o,agua,aqua,rainwater,tap_water,drinking_water<liquid +edible #4080e0 #a0d0ff
seawater,saltwater,brine,ocean_water,sea_water<liquid +sour #3070c0 #60a0d0
juice_water,lemonade_water<liquid +sweet
puddle,pond_puddle,splash_puddle,pool_puddle<liquid @disc s3 m3 ~slippery #6a8ab0 #8aa0b8
bubbles,bubble,soap_bubbles,bubble_bath_bubbles<substance @ball %gas s2 m1 +floaty +cute +funny ~brittle ~slippery #c0e8ff #f0c0f0 #c0f0c0
foam,suds,lather,froth,bubble_foam,spume,sea_foam,shaving_foam<substance @cloud %gas s3 m1 ~soft ~slippery +floaty #f8f8f8 #d8e8f0
soap,soap_bar,bar_of_soap,soapy<substance @slab s2 m2 ~slippery ~soft +funny #f0d0e0 #a0e0d0
soap_suds_water<foam %liquid
mud,muck,mire,sludge,slop_mud,clay_mud,swamp_mud,bog,dirt_water<goo %dirt s3 m3 +gross ~sticky ~-slippery #5a4028 #7a5a38
slime,ooze,gunk_green,glop,gloop,goop,goo_green,sludge_green,jelly_slime,slimeball<goo @blob s3 m2 ~sticky ~slippery +gross +funny #60c040 #a0f080
glue,paste,adhesive,gum_glue,superglue,epoxy,cement_glue,school_glue<goo @drop %liquid s1 m1 ~sticky -gross #f0f0e8
tape_glue<glue @stick
motor_oil,crude_oil,crude,petroleum,grease,lubricant,slick,engine_oil,cooking_oil_slick<liquid @blob s3 m2 ~slippery +flammable +gross #1a1a1a #3a3020
vegetable_oil_liquid,olive_oil_slick<oil +edible -gross #e0c040
tar,pitch,asphalt_goo,bitumen,tarry<goo @blob %goo s3 m3 ~sticky ~-slippery +flammable #101010 #2a2a2a
amber_goo<goo @drop s1 m1 ~sticky -gross +sweet #e0a030 #c08020
honey_goo<sap +edible +sweet
sticky_goo,sticky_stuff,gooey_stuff,glue_goo<goo @blob ~sticky s3 m2
jiggly<goo @blob +funny ~soft s3
sand,sandy,sandbox_sand,beach_sand,grains<substance @blob %sand s2 m3 ~rough #e0c880 #c0a060 ~-sticky
dune,sand_dune,sand_hill<sand @slab s5 m5 #e0c070
dirt,soil,earth,ground_dirt,topsoil,loam,grime,dust_dirt<substance @blob %dirt s3 m3 ~rough #6a4a2a #4a3018
dust,powder_dust,dusty,dust_cloud,pollen_dust<substance @cloud %dirt s2 m1 ~soft ~-sticky +floaty #b0a090 #d0c8b8
clay,pottery_clay,modeling_clay,play_clay,plasticine,putty<substance @blob %dirt s3 m3 ~soft ~sticky #c07040 #a05830
gravel,pebbles_gravel,crushed_stone,shingle<substance @blob %stone s3 m3 ~rough #8a8a8a #a0a0a0 ~-sticky
concrete,cement,mortar_concrete,cinder_block,slab_concrete<substance @slab %stone s5 m5 ~hard ~rough #a0a0a0 #808080
brick,bricks,red_brick,clay_brick<substance @box %stone s2 m4 ~hard ~rough #b04a30 #8a3a20
glass,glass_pane,windowpane,glass_shard,stained_glass<substance @slab %glass ~brittle ~sharp ~hard s3 m2 #c0e8f0 #e8f8ff
glass_shards,broken_glass,shards<glass @shard s2 m1 ~sharp
steel,iron_steel,stainless_steel,carbon_steel<metal @slab s3 m5 #a8b0b8 #707880
iron,cast_iron,wrought_iron,pig_iron,rust_iron<metal m5 #6a6a70 #4a4a50
rust,rusty<metal @cloud s1 m1 ~rough #b05a2a #8a4020 +gross
gold,golden,gold_bar,gold_nugget,bullion,gold_ingot<metal @slab s2 m5 +valuable +glowing #f0c030 #ffe070
silver,silver_bar,sterling<metal @slab s2 m4 +valuable #d8dce0 #a8b0b8
copper,brass,bronze<metal @slab s2 m4 #c07040 #e0a060
tin,aluminum,aluminium,foil_metal,pewter<metal @slab s2 m2 #c8ccd0
lead,lead_metal<metal @slab s2 m5 +toxic #606870 #8a9098
titanium,adamantium,mithril<metal @slab s3 m4 +tough #c0c8d8 #8090a8
mercury,quicksilver<metal @drop %liquid s1 m4 ~slippery +toxic #c8ccd8
rubber,rubbery,latex,rubber_band_stuff,elastic<substance @blob %rubber s2 m2 ~bouncy ~soft +stretchy +funny #3a3a3a #e04040
plastic_stuff,polymer,vinyl,pvc<substance @slab %plastic ~hard s2 m2 #e04040 #40a0e0
wax,candle_wax,beeswax,paraffin,crayon_wax<substance @blob s2 m2 ~soft ~slippery +flammable #f0e8c0 #f0d070
wool,yarn_wool,fleece<substance @blob %cloth s3 m1 ~soft ~fluffy #f0f0e8
cotton,cotton_ball<wool @ball s2 +cute #ffffff
fabric,cloth_material,textile,linen,silk,satin,velvet,denim_fabric<substance @slab %cloth s3 m1 ~soft #c04060 #e0c0d0
rope_fiber,string_fiber,twine,thread_fiber<substance @stick %cloth s3 m1 #c0a070
paper_stuff,parchment,papyrus,tissue_paper,newsprint<substance @slab %paper s3 m1 ~soft ~brittle #f0ead8
cardboard_stuff,corrugated<substance @slab %paper s3 m1 ~rough #b08a50
leather<substance @slab s3 m2 ~soft ~rough #8a5a30 #5a3a1a
bamboo_stuff<substance @stick %wood s4 m2 #a0b060
wood_stuff,plank_wood,plywood,log_wood,wood_chips<substance @stick %wood s3 m3 ~rough #a0703a #7a5028
sawdust_pile<sawdust @blob
acid,acidic,corrosive,sulfuric_acid,battery_acid,stomach_acid,hydrochloric,lye<liquid @drop %liquid !acid +toxic +scary s2 #a0e040 #70c020
poison,venom,toxin,toxic_goo,cyanide,arsenic,deadly_poison,nightshade_poison,toxic_juice<liquid @drop !poison +toxic +scary s2 #60c040 #a040c0
antivenom<liquid +healing
quicksand,sinking_sand,sink_sand<sand @disc %sand s5 m5 ~sticky ~-rough +scary #c0a060
wobbly_jelly,jiggle_jelly,aspic<goo @blob s3 m2 ~soft ~-sticky ~slippery ~bouncy +funny +cute #e04060 #60c0a0
whipped_air<foam
alcohol_clean,rubbing_alcohol,antiseptic,disinfectant<liquid @drop +gross !stink +flammable #e8f0f8
bleach,detergent,chemical,chemicals,cleaning_fluid,solvent<liquid @drop !acid +toxic +smelly #e0f0ff #80c0e0
gasoline,petrol,diesel,gas_fuel,fuel,kerosene,gas_liquid,lighter_fluid<liquid @drop !fire +flammable +explosive +smelly #e0d060 #c0a040
ink,ink_blot,tattoo_ink,squid_ink<liquid @drop ~sticky #101030 #303060
paint_stuff,paint_goo,dye,tint,pigment,watercolor,paint_splat<liquid @drop ~sticky -gross #e04040 #4060e0 #f0d040
milk_water<liquid
spray_mist,aerosol_mist<gas @cloud
helium,balloon_gas,lighter_than_air<gas @cloud +floaty +funny #f0c0f0
laughing_gas,nitrous,sleeping_gas,knockout_gas<gas @cloud +sleepy +funny #d0e0f0
tear_gas,pepper_gas,riot_gas<gas @cloud +spicy +gross #f0f0c0
poison_gas,toxic_gas,nerve_gas,miasma,toxic_fumes,swamp_gas<gas !poison +toxic +scary #90b040 #608030
stink_bomb_gas,rotten_egg_gas,sulfur_gas,sulphur<gas !stink +smelly +gross #d0c040
methane,natural_gas,propane_gas,flammable_gas<gas +flammable +explosive +smelly
oxygen,fresh_air,air,atmosphere,clean_air,hot_air_gas<gas @cloud ~-sticky #e0f0ff
carbon_dioxide,co2,fizz_gas<gas @cloud #d0d8e0
dry_ice,dryice<ice @slab !ice +smoky +cold %ice #e8f0f8 #c0d0e0
# ── minerals, rocks, gems ──
stone,rockstone,cobblestone,flagstone<rock s3 m4
pebble,pebbles,small_stone,skipping_stone,gravel_stone<rock s1 m2 ~hard #9a9a9a #b8b8b8
boulder,big_rock,megalith,giant_rock,rock_big<rock s5 m5 #7a7a7a #5a5a5a
rock_pile,rubble,rockslide,scree,debris,wreckage_stone<rock @blob s4 m5 #7a7a7a
cobble<rock s2 m3 ~rough
flint,chert,arrowhead_stone<rock @shard s1 m3 ~sharp #4a4a50 #2a2a30
granite<rock s4 m5 ~rough #a09890 #d0c8c0 #404040
marble<rock s1 m2 %glass ~hard ~slippery ~bouncy #f0f0f0 #c0c0c8   # the toy: a little glass ball
limestone,chalk_stone,sandstone,shale,slate<rock s3 m4 #d8d0b0 #b0a080
chalk<mineral @stick s1 m1 ~brittle ~soft #f8f8f8
basalt,pumice,tuff<rock s3 m3 #3a3a3a #5a5a5a
pumice_stone<pumice m1 ~rough ~fluffy +floaty #a09a90
obsidian,volcanic_glass,black_glass<rock @shard %glass ~sharp ~brittle s2 m3 #101018 #303040
quartz,rock_crystal,milky_quartz<crystal @shard #f0f0f8 #e0d0e8
crystal,crystals,cluster,geode,crystal_ball_stone<gem @shard s3 m3 %crystal #a0d0ff #e0f0ff
geode_rock<geode @ball ~rough
diamond,diamonds,brilliant,bling_rock<gem @shard s1 m2 ~hard +valuable +glowing #e8f8ff #b0e0ff
ruby<gem s1 m2 #d01030 #ff6080
emerald<gem s1 m2 #10b050 #60e090
sapphire<gem s1 m2 #1040c0 #60a0ff
amethyst<gem s1 m2 #9040d0 #d0a0f0
topaz,citrine<gem s1 m2 #f0b030 #f8e080
opal<gem @ball s1 m2 #f0f0f0 #80c0f0 #f0a0c0
jade<gem @ball s1 m2 #50b080 #a0e0c0
pearl,pearls<gem @ball s1 m1 ~slippery #f8f8f0 #e0d8e8
garnet<gem s1 m2 #a01020
turquoise<gem @ball s1 m2 #30c0b0
onyx,jet_stone<gem @ball s1 m2 #101010
gemstone<gem
jewel,jewels<gem @ball +cute
nugget_gold<gold @blob s1
ore,iron_ore,raw_ore,mineral_ore<mineral @blob s3 m4 ~rough #6a6a60 #a09070
coal,charcoal,anthracite,lump_of_coal<mineral @blob s2 m3 +flammable ~rough #101010 #2a2a2a
rock_salt<mineral @blob s1 m1 +sour #f8f8f8
sulfur_rock,brimstone<mineral @blob s2 m2 +smelly !stink #e0d030
magnet_rock,lodestone,magnetite<mineral @ball s2 m4 +magnetic #3a3a40
meteorite,space_rock,meteor_rock<rock @ball s3 m5 !fire +hot +fast #4a4040 #e07030
fossil,fossils,ammonite<rock @disc s2 m3 %bone #b0a080
stalactite,stalagmite,stalactites<rock @cone s4 m5 ~spiky ~sharp #c0b8a8
cave_crystal<crystal s4 +glowing
# ── celestial ──
sun,sol,sunball,sunshine_ball,the_sun<celestial @ball !fire %fire +hot +blinding s5 m5 #f8d030 #f09020
moon,luna,full_moon,half_moon,crescent,crescent_moon,moonlight<celestial @ball %stone s5 m5 #e8e8e0 #b0b0a8
star,stars,starlight,twinkle_star,shooting_star_body<celestial @ball +cute s4 m5 #f8f080 #ffffff
shooting_star,falling_star<star @shard s2 m2 +fast +lucky >rain
comet,halley,ice_comet<celestial @ball %ice !ice s4 m4 +fast #a0d8ff #ffffff
meteor,fireball_meteor,space_rock_falling<celestial @ball %stone !fire s3 m5 +fast +hot >rain #4a4040 #f08020
asteroid,space_boulder,asteroids,asteroid_rock<celestial @blob %stone s5 m5 ~rough #6a6258 #8a8070
planet,world,globe_planet,exoplanet,dwarf_planet<celestial @ball s5 m5 #4a80c0 #5aa050
earth_planet,blue_marble,home_planet<planet #3060c0 #40a050 #f0f0f0
mars,red_planet<planet %stone #c05030 #e08060
jupiter,gas_giant<planet %gas #d0a070 #f0d0a0 #a05030
saturn,ringed_planet<planet #e0c080 #c0a060
venus<planet #e0c070
neptune,uranus<planet %ice !ice #4060d0 #60a0f0
pluto,mercury_planet<planet s4 #a09080
black_hole,blackhole,singularity,wormhole,vortex_space<celestial @disc %shadow !dark +magnetic +dizzy +spinning +scary s5 m5 #000000 #302048
neutron_star,pulsar,quasar<celestial %energy !radiation +spinning m5 s3 #a0c0ff
supernova,nova,star_explosion<celestial %energy !fire +explosive +blinding s5 #f0f0ff #f08040
galaxy,milky_way,nebula,universe,cosmos,space_cloud,spiral_galaxy<celestial @disc %gas +glowing +spinning s5 #8040c0 #4060e0 #f0a0f0
constellation,star_sign,zodiac<celestial @ring s5 #8090c0
solar_flare,sunspot,solar_storm,corona<celestial @cloud %fire !fire +hot s5 #f08020 #f8e060
eclipse,solar_eclipse,lunar_eclipse<celestial @ring %shadow !dark s5 #101018 #f0c040
aurora,northern_lights,aurora_borealis,polar_lights<weather @cloud %light +glowing +cute s5 #40f0a0 #a060f0
space_dust<element_thing @cloud s2 m1 +glowing #c0c0f0
sun_ray<sunbeam
moonbeam<light #c0d0f0
# ── terrain and natural phenomena ──
wave,waves,surf,breaker,swell,ocean_wave,big_wave,billow,tide,tidal_wave<terrain @slab %liquid !water s5 m5 ~slippery +fast >rain #3070c0 #a0d0f0
tsunami,tidal_surge,seawave_giant<wave s5 m5 +scary +loud !water
avalanche,snow_slide,snowslide,landslide,mudslide,rockfall,cave_in<terrain @slab s5 m5 +fast +scary +loud >rain %ice !ice #f0f8ff #c0d8e8
earthquake,quake,tremor,seismic,aftershock,fault_line<terrain @disc s5 m5 +loud +scary +dizzy >slam #7a6040 #5a4030
volcano,eruption,volcanic_eruption,crater,caldera,lava_mountain<terrain @cone s5 m5 !fire +hot +scary +loud >rain #5a4a40 #e04010 #3a3030
geyser,hot_spring,fumarole,steam_vent,water_jet<terrain @stick %liquid !water +hot s4 m3 >stream #a0d8f0 #f0f8ff
iceberg,glacier,ice_floe,ice_sheet_big,ice_cap,ice_wall<terrain @blob %ice !ice s5 m5 ~hard +cold #c0e8f8 #e8f8ff
mountain,peak,summit,alp,mount,hill_big,cliff,crag,ridge,butte,mesa,bluff<terrain @cone s5 m5 %stone ~rough #7a7a80 #f0f0f8
hill,hillock,mound,knoll,dirt_hill,molehill_big,haystack_hill<terrain @blob s5 m5 #5a8a3a #7a6040
cave,cavern,grotto,tunnel_cave,hole_cave,burrow_big<terrain @ring s5 m5 %stone +scary #4a4038 #1a1a20
canyon,gorge,ravine,chasm,abyss,pit_big,crevasse,sinkhole,trench<terrain @slab s5 m5 +scary #b06030 #8a4a28
cliffside<cliff
waterfall,cascade,falls,rapids,cataract<terrain @slab %liquid !water s5 m5 +loud ~slippery >stream #4080e0 #e0f4ff
river,stream_water,creek,brook,rivulet,torrent,current_water<terrain @stick %liquid !water s5 m5 +fast ~slippery #3070c0 #80b0e0
lake,pond,pool_natural,lagoon,oasis,reservoir,mere,tarn<terrain @disc %liquid !water s5 m5 ~slippery #3070c0 #60a0d0
ocean,sea,deep_sea,the_sea,seven_seas,high_seas,main_sea<terrain @slab %liquid !water s5 m5 +scary #204080 #3070b0
swamp,marsh,bog_land,wetland,mire_land,fen,bayou<terrain @slab %dirt ~sticky +gross +smelly !stink #4a5a30 #6a7a40
desert,wasteland,dry_land,sahara<terrain @slab %sand s5 m5 +hot #e0c070 #c0a050
island,isle,atoll,sandbar,islet<terrain @blob %sand s5 m5 #e0c880 #40a050
beach,shore,seashore,coast,seaside,shoreline<terrain @slab %sand s5 m5 #e8d090 #70b0d0
forest_floor,jungle_floor,woods_ground<terrain @slab %plant #3a6a2a #5a4028
field,meadow,prairie,pasture,grassland,lawn_field,savannah,steppe,tundra<terrain @slab %plant s5 m5 #5aa040 #8ac060
ground,floor_ground,terra_firma,grass_ground,sod<terrain @slab s5 m5 #5a8a3a #7a6040
road_surface,dirt_road,pavement_nature,trail_nature<terrain @slab %stone s5 #7a7a7a
snowbank,snowdrift,snow_pile,snow_mound,drift<terrain @blob %ice !ice ~soft +cold s4 m4 #f8fcff
snowball,snow_ball,snow_lump<snow @ball s2 m2 >throw &splat ~-soft ~sticky #ffffff
snowman_snow,snow_chunk<snowball s3
sinkhole_pit,quagmire,tar_pit,mud_pit,bog_pit<terrain @disc %dirt ~sticky +scary s5 m5 #4a3a20
whirlpool,maelstrom,eddy,riptide,undertow,vortex,water_spout,drain_swirl<terrain @disc %liquid !water +spinning +dizzy +scary s5 m5 #3070c0 #a0d0f0
flood,floodwater,inundation,high_water<terrain @slab %liquid !water s5 m5 +scary #5a7a90
dam_water<terrain
bonfire_pit<fire @ring s4
forest_fire<fire s5 m3 +scary #f06020 #402010
wildfire_big<forest_fire
# ── more body, gross and medical ──
tummy_rumble,stomach_growl,belly_rumble<bodily_gas @cloud s2 m1 +loud +funny >shout ^belly #c0d0b0
gag,gagging,retch,dry_heave<vomit s1 +funny
bile,stomach_juice,gastric_juice<bodily_liquid @drop s1 +gross +sour !acid #c0c030
wee_puddle,pee_puddle<puddle +gross +smelly #e8d840
pee_stream,pee_arc<pee @stick >stream
potty,toilet_training,chamber_pot<container @ball s3 m2 %plastic #f0f0f0 #80c0f0 +funny
poop_pile,poop_mound,dog_poop,dog_doo,cat_poop,pet_poop,horse_apples,road_apples<poop @blob s3 m3
poop_emoji,swirly_poop,soft_serve_poop<poop @cone +cute +funny
fart_bubbles,bath_fart<fart @ball %liquid ~slippery
bean_gas,cheesy_fart,egg_fart,taco_fart<fart +smelly
cold_sweat<sweat +cold
armpit_hair,pit_hair<hair @blob s1 +smelly
chest_hair,body_hair,leg_hair,back_hair,nose_hair,ear_hair,fuzz_body<hair @blob s1 ~rough
hair_gel,hairspray,pomade<goo @blob s1 ~sticky -gross #80c0e0
shampoo,conditioner,body_wash,bubble_bath<foam @blob %liquid s1 ~slippery #e0a0f0 #80d0e0
toothpaste,tooth_paste<goo @stick s1 m1 ~sticky -gross #f0f0f0 #60c0e0 >spray
mouthwash,mouth_wash<liquid @drop s1 +sour >spray ^mouth #40d0c0
floss,dental_floss<object @stick s2 m1 %cloth #f0f0f0
goosebumps,gooseflesh<skin ~rough +cold s2
sunburn,tan_lines<skin !fire +hot #e04a3a
bruise,black_eye,shiner,bump,lump,goose_egg<skin @ball s1 +gross #6a3a8a #8a5aa0
cut,scratch,scrape,wound,gash,sore,paper_cut<skin s1 ~sharp +gross #b01020
stitches,sutures<object @stick s1 %cloth ~sharp +healing #101010
scar<skin s1 ~rough #e0b0a0
bedsore<skin
marrow<bone @blob s1 +gross #f0a0a0
cartilage,gristle<body_part @slab s1 ~soft ~rough #f0e8d8
tendon,ligament,sinew<body_part @stick s2 +tough ~rough #f0e8e0
earring_hole<skin s1
fingerprint,thumbprint,handprint,footprint<skin @disc s1 #3a3a3a
tonsils,tonsil,adenoids<organ @ball s1 #e05a6a
tongue_stud<tongue
nostril_hair<nose_hair
toenail_fungus,athletes_foot,jock_itch,ringworm,fungal_foot<bodily_thing @blob s1 +gross +smelly #c0b070
head_lice,nits<bodily_thing @ball s1 m1 +crawling +gross +swarm #5a4a30
snot_bubble<snot @ball %gas +floaty +funny
snot_string,snot_strand,nose_drip<snot @stick s2 +stretchy
sleep_drool,dream_drool<drool +sleepy
blood_clot,clot,scab_blood<blood @blob ~sticky #6a1018
bloodshot<eye #c04040
black_hole_eye<eye !dark
laser_eyes,heat_vision,laser_vision,eye_beams<eyes !fire >beam +glowing #ff2020
x_ray_vision<eyes >beam !radiation
third_eye<eye !magic
cyclops_eye<eye s3
funny_face,silly_face,goofy_face,pulling_faces,grimace,scowl,frown,smile,grin,smirk,pout<face +funny
tongue_out,blowing_raspberry,bronx_cheer<tongue +funny >spray $rasp
kiss,smooch,peck,mwah,kisses<mouth @blob +love +cute >punch s1 ^mouth
hug,cuddle,embrace,bear_hug,squeeze_hug<arm @ring s4 +love +cute >slam
handshake<hand +funny
wave_hand,hello_wave<hand +cute
thumb_war<thumb
headbutt,head_butt<head >punch +tough
bellyflop,belly_flop,belly_smack<belly >slam +funny
butt_slam,butt_stomp,bum_drop,booty_drop<butt >slam
butt_crack,plumber_crack,moon_butt,mooning<butt +funny
chin_up<chin
# ── more medical ──
crutch_leg,peg_leg,pegleg,wooden_leg<leg @stick %wood ~hard ^foot >kick +funny
hook_hand,hook<hand @cone %metal ~sharp ~hard
prosthetic,prosthetic_arm,robot_arm,bionic_arm,cyborg_arm<arm %metal +mechanical ~hard
pacemaker<object @disc s1 %metal +mechanical
hearing_aid<object @ball s1 m1 %plastic
zimmer_frame<object @box s4 m2 %metal #a0a8b0
medicine_ball_med<ball
heating_pad,hot_water_bottle<object @slab s3 m2 +hot ~soft +healing #e08080
tissue,tissues,facial_tissue,napkin_snot<object @slab s1 m1 %paper ~soft #f8f8f8
cotton_swab,earbud_swab<object @stick s1 m1 ~soft #f8f8f8
eyedrops,eye_drops<liquid @drop s1 +healing
nose_spray,inhaler<object @stick s1 m1 >spray ^nose +healing #f0f0f0 #80c0f0
throat_lozenge<object @disc s1 +sweet +healing +edible #e08040
hospital_gown<clothing #a0d0e0
dna_strand<dna
virus,germ,germs,bacteria,microbe,cooties,bug_sick,flu,cold_virus,plague,infection,disease,contagion,pathogen<bodily_thing @ball s1 m1 +toxic +gross +swarm +scary #60c040 #a040a0
fever,temperature_sick<bodily_thing @cloud +hot +dizzy #e04a3a
sickness_green<vomit +dizzy
# ── more weather and nature ──
puddle_mud<mud @disc ~slippery s3
raincloud,rain_cloud,dark_cloud,gloomy_cloud<storm_cloud !water >rain
snow_cloud<cloud_fluffy %ice !ice +cold >rain
fog_machine_fog<fog
tornado_small,dust_whirl,mini_twister<tornado s3 m3
sharknado<tornado +funny
fire_tornado,firenado,fire_whirl<tornado !fire %fire +hot
ice_storm_hail<hail s3
freezing_fog,ice_fog<fog !ice +cold
lava_lake,lava_pool,magma_pool<lava @disc s5
lava_rock,volcanic_rock<rock !fire +hot #4a2a1a #e04010
lava_bomb,volcanic_bomb<lava @ball s3 m4 >launch
lightning_ball,ball_lightning<lightning @ball
lightning_storm<thunderstorm
thunderhead<thunderstorm
rain_drop_big<rain
mist,spray_fog,vapour_mist<fog s3
smoke_ring<smoke @ring +funny
smoke_signal<smoke @stick
black_ice_road<ice @slab ~slippery
frozen_lake<lake %ice !ice ~slippery ~hard +cold
ice_wall_big<iceberg @slab
crystal_cave<cave %crystal +glowing
magma_chamber<cave !fire +hot
quicksilver_pool<mercury @disc
tidepool,tide_pool<puddle +cute
whirlwind_sand<sandstorm @cone +spinning
sunflare<solar_flare
moon_rock,moon_cheese_rock<moon @blob s3 #c0c0b8
star_dust<space_dust
star_fragment,star_shard,star_bit<star @shard s1
planet_ring<planet @ring
moon_crater<crater_moon
crater_moon<terrain @disc s5 #8a8a88
space,outer_space,the_void,deep_space,cosmic_void,interstellar<celestial @cloud %shadow !dark s5 m1 +scary #101028 #302060
rock_slide_small<rubble
sand_castle_sand<sand
sand_pile,sandpile<sand @blob s3
mudpie,mud_pie_gross<mud @disc +funny
mud_bath<mud @disc +funny s4
swamp_slime<slime #4a8a30
green_slime<slime
pink_slime<slime #f080c0
rainbow_slime<slime +cute #f080c0 #80c0f0 #f0e040
glow_slime,glowing_ooze,radioactive_ooze<slime !radiation +glowing #80ff40
black_ooze,black_goo,dark_goo,tentacle_goo,shadow_ooze<ooze_dark
ooze_dark<goo !dark +scary #101018 #302848
cheese_slime<slime +edible #f0d040
glitter,glitter_dust,sparkles,confetti_glitter<substance @cloud s1 m1 +glowing +cute +floaty ~rough #f0d0ff #80d0f0 #f0e080
mirror_glass<glass ~-brittle
ice_glass<glass %ice
bubble_wrap_stuff<substance @slab %plastic ~bouncy +funny s3 #e8f0f8
polystyrene,packing_peanut<substance @blob %plastic ~soft ~brittle +floaty s2 m1 #f8f8f8
fiberglass,insulation<substance @slab %cloth ~rough +gross s3 #f0a0b0
asphalt,tarmac,blacktop<substance @slab %stone ~hard ~rough s5 m5 #2a2a2e #4a4a50
sandpaper<substance @slab %paper ~rough s2 m1 #c0a060
gunpowder,black_powder<substance @blob +explosive +flammable s1 m1 #2a2a2a
fireworks_powder,flash_powder<gunpowder +blinding +loud
phosphorus,sparkler_dust<substance +glowing +flammable s1 #f0f0a0
carbon,graphite,soot_black<substance @blob s1 m2 #1a1a1a
sugar_crystal_rock<crystal +sweet +edible
ice_crystals,hoar_crystals<crystal %ice !ice +cold #d0f0ff
salt_crystal<salt @shard
`;
