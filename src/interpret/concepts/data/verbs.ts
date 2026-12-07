// VERBS: actions, each hung on a base verb in core.ts (or on another verb here).
export const VERBS = `
# ── bodily: sprays and streams ──
sneeze,achoo,atchoo<spray ^nose =snot +gross +funny $pop
cough,hack_up<spray ^mouth +gross
vomit,puke,barf,hurl_chunks,throw_up,upchuck,spew_chunks,ralph<spray ^mouth =vomit +gross
spit,hock,hawk,gob,expectorate<shoot ^mouth =spit +gross
drool,slobber,dribble,salivate<stream ^mouth =spit +gross
slime_spit<spit =slime
pee,tinkle,wee,whiz,piddle,urinate,widdle<stream =pee +gross
poop,poo,dump,defecate,crap,deuce<launch =poop +gross +smelly
plop<poop +funny
squat_and_drop<poop
sweat,perspire<spray =sweat +gross
cry,weep,sob,bawl,blubber,wail<stream ^eyes =tears +cute
tear_up<cry
squirt_tears<cry +funny
snot_rocket,blow_nose,boogie<shoot ^nose =snot +gross
sniffle<spray ^nose =snot +gross
exhale,huff,puff,blow<spray ^mouth
breathe,breath<spray ^mouth
breathe_fire,fire_breathe<breathe =fire !fire
breathe_ice,frost_breathe<breathe =ice !ice
breathe_poison<breathe =poison !poison
breathe_smoke<breathe =smoke +smoky
halitosis,stink_breath<breathe =bad_breath +gross +smelly
burp,belch,burb,eructate<shout ^mouth =burp +loud +gross
hiccup,hic<burp +funny
gag,retch<vomit
fart,toot,parp,poot,blow_off,pass_gas<gas ^butt =fart +funny +smelly +loud
silent_fart<fart -loud
rip_one,cut_the_cheese<fart $rasp
raspberry,bronx_cheer,spit_bubbles<spray ^mouth +funny +gross $rasp
slobber_on<drool
gargle<spray ^mouth +funny =water $splash
gush_out<stream
# ── hands and fists ──
slap,backhand<punch ^hand $crack
high_five,hi5<slap +funny
karate_chop,judo_chop,chop_chop<punch ^hand +fast
headbutt,head_butt,noggin,noodle_bonk<punch ^head
elbow,elbow_drop<punch ^elbow
knee,knee_strike,knee_in<kick ^knee
haymaker,roundhouse_punch,wallop<punch +fast
uppercut<punch ^fist
jab_at,poke,prod,nudge<punch ^finger
stab,pierce,impale,skewer,spear<swing ~sharp
lunge,thrust,run_through<stab
boop,bop_nose<punch ^nose +cute
flick,fillip,snap_at<whip ^finger
pinch,nip,tweak,squeeze_hard<punch ^finger
tickle,tickle_tickle<punch ^finger +funny +dizzy
scratch,claw,rake,maul<swing ^hand ~sharp
shank,knife_stab<stab
noogie,knuckle_rub<punch ^fist +funny
wedgie,atomic_wedgie<punch ^hand +funny
wet_willy,wetwilly<punch ^finger +gross +funny
pie_face,pie_in_face<throw +funny
purple_nurple<pinch +funny
dead_arm,charley_horse<punch ^fist
pummel,batter,thrash,beat_up,thump,clobber<punch +fast
flurry,jabs,barrage_punch<pummel
cuff,clip,box_ears<slap
pat,pet,stroke,rub<punch ^hand +cute
pet_head<pat
hug,embrace,cuddle,snuggle,squeeze,bear_hug<punch ^hand +love +cute
kiss,smooch,peck,mwah,muah<punch ^mouth +love
french_kiss<kiss +gross
blow_kiss<kiss >throw
lick,slobber_lick,tongue<bite ^tongue +gross
lap,lap_up<lick
suck,slurp,vacuum,inhale,sip,sniff<beam +magnetic ^mouth
suck_up,vacuum_up<suck
gulp,guzzle,chug,swig<suck ^mouth
sniff_up<inhale ^nose
# ── mouth and teeth ──
nibble,nip_at,peck_at,gnash<bite +cute
devour,scarf,wolf,gorge,feast,gobble,munch_down<bite +gross
eat,consume,ingest,snack,dine<bite +healing
swallow,gulp_down,engulf<bite
chew,masticate,chaw<bite
crunch_bite,crunch,crack_teeth<bite $crunch
sink_teeth<bite
snap,snap_jaws,clamp,chomp_down,clench<bite +fast
bark,woof,yap,arf<shout ^mouth +loud
growl,snarl,grr<shout ^mouth +scary $growl
hiss<shout ^mouth +scary $hiss
roar,bellow,boom_voice<shout ^mouth +loud +scary
howl,ululate,yowl<shout ^mouth +loud +scary
shriek,screech,squeal,holler,yelp,cry_out,whoop<shout +loud
sing,serenade,croon,chant,hum,carol,warble<shout +musical
whistle,toot_whistle<shout ^mouth +musical
yodel<sing +funny
rap,beatbox,freestyle<sing +funny
opera,belt_out,hit_high_note<sing +loud
trumpet_call,honk,blare,toot_horn<shout +loud $honk
moo,oink,quack,meow,baa,neigh,cluck,squawk,ribbit,hoot<shout ^mouth +funny
meow_at<meow
bellow_out,thunder,boom_out<roar
shush,hush,shh<shout ^mouth -loud
tweet,chirp,cheep,trill<shout ^mouth +cute
cackle,laugh,giggle,chuckle,guffaw,snicker,lol,cackle_at<shout ^mouth +funny
mock,taunt,jeer,heckle,tease,razz<shout +funny
scare,boo,spook,startle,frighten,terrify<shout ^mouth +scary
sonic_scream,sonic_boom<shout +loud $boom
clap,applaud,thunderclap<shout ^hand +loud $crack
stomp_clap<clap
snap_fingers,finger_snap<clap ^finger
# ── feet and kicks ──
dropkick,drop_kick,flying_kick,boot_up<kick +fast
karate_kick,roundhouse,spin_kick,roundhouse_kick<kick +spinning
bicycle_kick,scissor_kick,overhead_kick<kick
donkey_kick,mule_kick<kick ^foot
stub,toe_poke,toe_kick<kick ^foot
trip,tackle,sweep_leg,leg_sweep<kick ^foot
shin_kick<kick
bump,knock,shove,push,nudge_hard,ram,barge<kick +fast
dribble_ball<kick
tap,toe_tap<kick
# ── slams ──
ground_pound,groundpound,earthquake_stomp<slam ^foot
body_slam,bodyslam,flop_on<slam ^belly
belly_flop,bellyflop,belly_smash<slam ^belly +funny
butt_stomp,butt_slam,butt_drop,butt_bomb,bum_drop<slam ^butt +funny
sit_on,squash,flatten,sit,crush_down<slam ^butt
stamp,tromp,trample,clomp<slam ^foot
pile_drive,piledriver,suplex<slam
hammer_down,hammer,nail,pummel_down<slam *hammer
bang,thud,thump_down,clunk<shoot +loud $thud
splat,splatter_on,squish,splodge<slam +gross
sploosh,splosh,splash_down<slam =water $splash
cannonball_dive,cannonball_splash<sploosh +funny
faceplant,face_plant,belly_whack<slam ^head +funny
tumble,topple,fall_on,collapse_on<slam
crash_land,crash,smack_down<slam $thud
dunk,slam_dunk<slam +funny
bounce_on,boing,boing_on<slam ~bouncy
bonk_down,thwomp<slam
shatter,break,burst,pop_it<slam $pop
explode_on,detonate_on<slam +explosive
# ── swings ──
slice,carve,dice,julienne,fillet<swing ~sharp
cleave,hew,halve,bisect,sever,decapitate<swing +scary
bonk,bash,whack,wham,thwack,bludgeon<swing *hammer $thud
smack_with,clout,swipe_at<bonk
swat,flyswat,fly_swat<swing +fast
spank,paddle,tan<swing +funny
bat,baseball_swing,homer,home_run<swing *held
golf_swing,drive,tee_off<swing *held
tennis_swing,volley,serve<swing *held
hockey_check,slapshot,slap_shot<swing *held
whack_a_mole<whack
sweep,broom,mop,sweep_away<swing *held
wipe,swab,dust,scrub<swing *held +gross
scythe,reap,mow,sickle<swing ~sharp
axe_chop,fell,lumberjack<swing ~sharp *blade
saw,sawing<swing ~sharp +loud $rasp
hack_and_slash,hackslash<swing +fast
fence,duel,parry,riposte<swing +fast
swordfight,sword_fight<fence
whirl,windmill,twirl<swing +spinning
spin_attack,whirlwind,tornado_spin<whirl
helicopter,propeller<whirl
buzzsaw,rotary<saw +spinning
bonk_head<bonk ^head
clunk_on,clang<swing $clang
tenderize,pound_meat<bonk
rake_over<swing *held
shovel,scoop,dig,spade<swing *held
pickaxe,quarry<swing *held
chisel,carve_out,whittle<swing ~sharp
# ── whip ──
lasso,rope,tether,lariat,noose<whip +stretchy
yoink,snatch,grab,swipe,grapple,steal,nab,pluck<whip +magnetic
pull,tug,reel,drag,yank,haul<whip +magnetic
grapple_hook,hookshot<grapple
tongue_flick,tongue_whip,frog_tongue<whip ^tongue
tail_whip,tail_slap,tailswipe<whip ^tail
hair_whip,hair_flip,ponytail<whip ^hair +funny
snap_towel,towel_snap<whip +funny
crack_whip,whipcrack<whip $crack
lash_out,flog,scourge<lash
tentacle,wrap,coil,constrict,entangle<whip +stretchy
tangle,knot,tie,tie_up,bind,truss<entangle
# ── throws ──
bowl_over,ten_pin<bowl
juggle,toss_up<throw +funny
skip_stone,skim,skip<throw +fast
catapult_throw,sling,trebuchet<throw *launcher
slingshot,sling_shot,ping<sling
shot_put,putt<throw
discus,boomerang,disc_throw<throw +returning
fastball,heave,bullet_pitch<pitch +fast
curveball,screwball,knuckleball<pitch +spinning
underhand,roll_toss<throw
spit_throw<throw
shotput<shot_put
pelt,pepper,shower_with,volley_at<shoot +fast
snipe,headshot,pick_off,long_shot<shoot +seeking
machine_gun,rapid_fire,autofire,burst_fire<shoot +fast
spray_and_pray,suppress,suppressing_fire<machine_gun
shotgun,scattershot,scatter<shoot
pop,pop_off,plink,pot_shot,potshot<shoot $pop
bang_bang,pow,kapow,blam,bam<shoot +loud
dart,tranq,tranquilize,sedate<shoot +sleepy
fire_away,open_fire,let_rip,discharge<shoot
shell,flak,ack_ack<shoot +explosive
blunderbuss<shotgun
ricochet,bank_shot,carom<shoot ~bouncy
cannon_shot,cannonade<shoot *cannon +loud
nuke,atomize,vaporize,disintegrate,obliterate<launch +explosive !radiation
bomb,bombing_run,carpet_bomb<launch +explosive
torpedo,torp<launch +swimming
rocket,missile,rocketeer<launch +fast +seeking
firework,fireworks,sparkler<launch +explosive +party
shoot_up,loft,fly_ball,pop_up<launch
cannonball,cannon_launch,human_cannonball<launch +funny
flick_up,spring,catapult,trampoline,springboard<launch ~bouncy
eject,hurl_out,spit_out,expel<launch
fling_up,heave_up<launch
mortar_fire,lob_shell<mortar
grenade,frag,lob_grenade<launch +explosive
chuck_up<launch
# ── beams ──
glare,glower,scowl,stare,gaze,eyeball,peer,ogle,look,watch<beam ^eyes
stare_down,death_stare,evil_eye<stare +scary
glance,peek<gaze
laser,laser_beam,lazer<beam +glowing !radiation
laser_eyes,eye_beam,optic_blast<laser ^eyes
heat_vision,sear_eyes<laser ^eyes !fire
electrocute,shock,jolt,zap_shock,static_shock<beam !shock
thunderbolt,smite,lightning_bolt,call_lightning,bolt<beam !shock +loud
freeze,chill,ice_over,frost,frostbite,glaciate<beam !ice +cold
deep_freeze,flash_freeze<freeze
burn,scorch,sear,char,singe,ignite,incinerate,roast,torch<beam !fire +hot
melt,liquefy,dissolve,thaw<beam !fire
cook,bake,fry,grill,toast,broil,microwave,heat<burn +edible
boil,scald,simmer,steam<beam !water +hot
petrify,stone,turn_to_stone,fossilize<beam %stone
gild,turn_to_gold,midas<beam %metal +valuable
hypnotize,mesmerize,entrance,daze,bewitch_stare,hypnosis,trance<beam +dizzy
dizzify,spin_dizzy,disorient<hypnotize
charm,enchant,woo,seduce_cute,beguile,win_over<beam +love
befriend,tame,adopt<charm +cute
curse,hex,jinx,damn,doom<beam !dark +cursed
bless,sanctify,consecrate,heal,cure,smile_upon,mend,restore,revive<beam !holy +healing
exorcise,banish,purify,smite_evil<bless +scary
poison,envenom,toxify,intoxicate,contaminate<beam !poison +toxic
acid_bath,corrode,etch,eat_away<beam !acid
irradiate_with,nuke_beam,gamma,radiation_blast<beam !radiation
sleep,put_to_sleep,lull,doze<beam +sleepy
snooze<sleep
stun,paralyze,freeze_in_place,immobilize,numb<beam +slow
slow_down,sloth,slow_mo,bog<beam +slow
speed_up,haste,rush<beam +fast
shrink,miniaturize,diminish,reduce,wither<beam +shrinking
grow,enlarge,inflate,expand,supersize,balloon<beam +growing
make_giant,gigantify<grow
inflate_with_air,pump_up<inflate
deflate,pop_balloon,let_down<shrink
magnetize,attract,repel_magnet<beam +magnetic
draw_in,gravitate,lure,tractor<magnetize
levitate,float,hover,lift,telekinesis<beam +floaty
telekinesis_throw,force_throw<levitate +fast
transform,morph,mutate,metamorphose,evolve,polymorph<beam +transform
turn_into,change_into,become<transform
bewitch,spellbind<hypnotize
cast,cast_spell,spell,incantation,abracadabra,hocus_pocus<beam !magic
wish,genie,grant_wish<cast
spark,flash,flare,glint<beam +blinding
blind,dazzle,flashbang<spark
flashlight,spotlight,illuminate<beam +glowing
x_ray,xray,scan,scope,x_ray_vision<beam ^eyes
tickle_beam<beam +funny +dizzy
tan_beam,sunburn<beam !fire +hot
dry,blow_dry,dehydrate,parch<beam +hot
wet,moisten,dampen,water,moisturize<beam !water
soak_beam<wet
slowdown_ray<slow_down
rust,oxidize,tarnish<beam
sing_beam<beam +musical
tune,vibrate,resonate,hum_beam<beam !sound
deafen,ear_blast<beam !sound +loud
stink_beam,make_stink<beam !stink +smelly
# ── gas / clouds ──
smoke_out,smoke,fume,smoulder,smolder<gas +smoky
fog,fog_up,cloud_up,mist_up,obscure,haze<gas +smoky
stink_up,stink,pong,reek_at,funk_up<gas !stink +smelly
gas_attack,tear_gas,teargas,pepper_spray_cloud<gas !poison +toxic
stinkbomb,stink_bomb,stinkbomb_out<stink_up +explosive
steam_out,vent,hiss_out,whoosh_out<gas +hot
puff_out,cloud_out,billow,waft<gas
dust_up,kick_up_dust,dust_cloud<gas +smoky
confetti,confetti_burst,streamers<gas +party
glitter,glitter_bomb,sparkle_out<gas +party +glowing
sneeze_cloud,sneezing<gas ^nose
sleeping_gas,knockout_gas,laughing_gas<gas +sleepy
spore,spores,spore_out<gas +toxic
pollen,pollinate<gas
perfume,cologne,scent,deodorize<gas +cute
# ── sprays and streams ──
spew,spurt,spout,eject_liquid,regurgitate<spray +gross
splatter,splash,slosh,fling_liquid<spray $splash
sprinkle,drizzle,dust_with,scatter_on,salt,pepper_on<spray +fast
squirt_gun,water_gun,soaker<spray =water !water
hose_down,wash_down,rinse,flush<stream =water !water
pour_out,decant,tip,tip_out<pour
gush,flow,cascade,flood,torrent,surge<stream
drench,soak,saturate,douse,sluice,inundate<stream =water
dunk_in,immerse,submerge,dip,plunge<drench
drown,waterlog<drench
baptize,sprinkle_holy<drench !holy
dribble_out,trickle,leak,ooze,seep,drip<stream -fast
leak_out<leak
slime,slime_on,slimify,goo,gunk,glop,glob<spray =slime +gross
gloop,glug,gurgle<slime
paint,splat_paint,spray_paint,graffiti,tag,colorize<spray +funny
ink,squirt_ink,ink_cloud<spray
glue,gum_up,stick_to,paste,tape,adhere<spray ~sticky
web_shoot,spin_web,cobweb<spray =web
bubble,blow_bubbles,bubblegum_pop<spray =bubble +floaty
soap,suds,lather,foam_up,wash,shampoo<spray =bubble
foam,froth,fizz,effervesce<spray =bubble
frost_spray,snow,snowball_spray,blizzard<spray =ice !ice
flame,flamethrow,flame_throw,torch_spray,napalm,inferno<spray =fire !fire +hot
lava_spew,erupt,volcano<spray !fire +hot
acid_spit,acid_spray,corrosive_spray<spray =acid !acid
venom_spit,venom,sting_spray<spray =poison !poison
oil,grease,lube,slick,butter_up<spray ~slippery
butter,margarine<oil
juice,squeeze_juice<squirt
ketchup,mustard,mayo,sauce_on<spray +funny
syrup,sticky_pour,honey_drip<pour ~sticky
milk,milk_squirt,moo_juice<squirt +cute
lemonade,drink_pour<pour
sand_pour,sandblast,sandstorm<spray +fast
shower_spray,sprinkler_spray<spray
# ── traps and hiding ──
bury,entomb,inter,cover_in_dirt,underground<trap
hide,stash,conceal,camouflage,sneak<trap
lurk,ambush,lie_in_wait,stakeout,booby_trap<trap
mine_trap,landmine,land_mine,tripmine<trap +explosive
snare,net,ensnare,catch,capture,cage,pen,lock_up<trap
spring_trap,spikes,pitfall,pit<trap ~spiky
banana_peel,slip_trap,slip_on<trap ~slippery +funny
whoopee_trap,prank,gag_trap,trick<trap +funny
set_trap,lay_trap<trap
leave_behind,litter,abandon,discard<trap
place,put,set_down,lay,position,set,stick_down<trap
mount,turret,emplace,fortify<trap *none
tuck,wall_in,seal,brick_up,entrap,imprison,jail<trap
trip_wire,tripwire,wire_trap<trap
# ── summons ──
call,beckon,whistle_for,fetch,hail<summon
spawn,generate,produce,manifest,materialize,appear<summon
hatch,incubate,spawn_egg,lay_egg<summon +hatching
breed,multiply,swarm_out,replicate,clone,duplicate<summon +swarm
sic_on,siccem,attack_dog<sic
send,dispatch,send_out,commission,deliver,post<summon
raise,resurrect,reanimate,necromance,undead_raise<summon !dark +scary
call_down,invoke,evoke,channel,pray_for<summon !magic
teleport,warp,blink,beam_in,portal<summon !magic
unsheathe,draw_out,pull_out,produce_item,reveal<summon
unveil,present,ta_da,announce<reveal
drop_in,show_up,pop_in,drop_by<summon +funny
pop_out,jump_out,leap_out,boo_out<summon +funny
bring,carry,bear,take_along<summon
gift,give,present_gift,donate,hand_over<summon +love
party_horn,party,celebrate,bring_party<summon +party
stampede,herd,charge_in,swarm_in<summon +swarm +scary
infest,plague,pest,overrun<summon +swarm +gross
spawn_swarm,swarm_out_now<spawn +swarm
tame_beast,lead_pet<summon +pet
possess,haunt,ghost_in<summon !dark +ghostly
steal_soul,drain_soul<possess
# ── radiate ──
glow,shimmer,gleam,shine_dim,twinkle,luminesce<radiate +glowing
shine,beam_bright,blaze_light,dazzle_out<radiate +blinding
reek,fester,rot,rot_smell,smell,stink_out,whiff<radiate !stink +smelly
vibrate_aura,tremble,shake,quiver,shiver,rattle<radiate +dizzy
tingle,buzz_aura,thrum,pulse<radiate
aura,nimbus,halo,glory<radiate +glowing
sparkle_aura<radiate +glowing +cute
chill_aura,freeze_aura,cold_aura<radiate !ice +cold
heat_aura,hot_aura,warm,warm_up,blaze_aura<radiate !fire +hot
poison_aura,toxic_aura,miasma,fumes<radiate !poison +toxic
dark_aura,gloom,shadow_aura,darken,dim<radiate !dark +scary
holy_aura,radiant,divine,angelic<radiate !holy +healing
magic_aura,enchant_aura,sparkle_dust<radiate !magic
love_aura,charm_aura,hearts_aura<radiate +love +cute
fear_aura,dread,terror_aura<radiate +scary
rainbow,prism,rainbow_aura<radiate +glowing +party
stink_aura<reek
giggle_aura,laugh_aura<radiate +funny
sleep_aura,drowsy_aura,yawn<radiate +sleepy
yawn_out<yawn
hum_aura,drone<radiate +musical +loud
electric_aura,crackle,static,zzt,spark_aura<radiate !shock
# ── rain / falling ──
rain_down,fall_down,pour_down,descend<rain
meteor,meteor_shower,asteroid,comet,falling_star<rain +explosive !fire
hail_storm,hailstorm,sleet<rain !ice
thunderstorm,storm,tempest<rain !shock +loud
fire_rain,fireball_rain,rain_of_fire<rain !fire
acid_rain,poison_rain<rain !acid
blood_rain<rain +scary
cats_and_dogs,raining_cats<rain +funny +cute
piano_drop,anvil_drop,anvil,safe_drop,weight_drop<rain +funny
drop_from_above,pelt_from_above,airstrike,air_strike,strafe<rain +explosive
dive_bomb,dive,swoop,stoop,plummet,nosedive<rain +flying
parachute,paradrop,skydive<rain
shower_down,sprinkle_down<rain
confetti_rain,candy_rain,pinata<rain +party
snowfall,flurry_down,blizzard_down<rain !ice +cold
leaf_fall,petals<rain +cute
fall,tumble_down,drop_dead,topple_down<rain
# ── rolls ──
roll_over,tumble_roll,somersault,cartwheel,flip,spin_roll<roll +spinning
barrel_roll,log_roll,roll_barrel<roll +fast
rollerskate,skate,skateboard,scoot,scooter<roll +fast
sled,toboggan,luge,sleigh<roll ~slippery
surf,wave_ride,bodysurf<roll !water
slither,glide,slink,creep,crawl,wriggle,slip_along<roll ~slippery
ski,snowboard,schuss<roll +cold
steamroll,steamroller,flatten_roll,bulldoze,plow,dozer<roll +slow
rampage,stampede_roll,run_over,trample_over,barrel<roll +fast +scary
lurch,wobble,waddle,totter<roll +funny
spin,spin_around,twirl_around,gyrate,rotate,revolve,swirl,pirouette<roll +spinning
spin_top,top,whirligig<spin
dizzy_spin<spin +dizzy
loop,loop_the_loop,boomerang_back<roll +returning
return,come_back,fetch_back,rebound<roll +returning
bounce,boing_bounce,hop,spring_along,ricochet_roll<roll ~bouncy
hopscotch<hop
roller_coaster,coaster,bobsled<roll +fast
run,sprint,dash,race,zoom,speed,rush_in,charge,bolt_run<roll +fast
walk,stroll,march,trot,stride,amble,saunter<roll +slow
fly,soar,glide_air,flutter,flap,fly_away,take_off,flit<roll +flying
swim,paddle_swim,dive_in,splash_swim,doggy_paddle,backstroke<roll +swimming
float_away,drift,bob,ride_wave<roll +floaty
rev,vroom,zoom_by,drag_race,peel_out,burnout<roll +fast +loud
crash_into,collide,ram_into,smash_into,plow_into<roll +loud
# ── misc silly kid verbs ──
dance,boogie_down,groove,shimmy,twerk,disco,moonwalk,breakdance<shout +funny +musical
sneak_up,tiptoe,creep_up<trap
fake_out,feint,dodge,juke<whip +fast
wink,blink_at,flutter_eyes<beam ^eyes +cute
cross_eyes,goggle<beam ^eyes +funny
bat_eyelashes,eyelash_flutter<wink
stick_tongue,tongue_out,bleh,blah<spray ^tongue +funny
make_face,funny_face,pull_face,grimace<beam ^eyes +funny
moon,mooning,flash_butt,show_butt<beam ^butt +funny
wiggle_butt,butt_wiggle,booty_shake<whip ^butt +funny
butt_blast,butt_cannon<launch ^butt
bum_rush<roll ^butt
toot_horn_butt<fart
poot_out<fart
burp_out<burp
squeak,squeaks,squeal_toy,squish_toy<shout +cute $squeak
honk_horn<honk
bonk_bell,ding,ring_bell,chime,jingle,tinkle_bell,gong<shout +musical $chime
drum,bang_drum,pound_drums,beat_drum<slam +musical +loud
strum,pluck_strings,play_guitar,shred<swing +musical
play,play_music,jam,perform,rock_out<shout +musical
blow_horn,play_trumpet,play_tuba<shout +musical +loud $honk
blow_whistle<whistle
juggle_balls<juggle
magic_trick,conjure_trick,abra<summon +funny
prank_call,crank<prank
knock_knock,knock_on,rap_on,tap_on<knock
wave,wave_at,greet,salute,hello,hi,say_hi<whip ^hand +cute
point,gesture,aim_finger,indicate<beam ^finger
flip_bird<point
pie,pie_throw,cream_pie,custard<throw +funny
food_fight,foodfight<pie
snowball,snowball_throw,build_snowman<throw !ice +cold
mud_pie,mudball,mud_fight<throw +gross
water_balloon,balloon_toss,splash_balloon<throw !water
paper_plane,paper_airplane,origami<throw +flying
spitball,spit_ball,booger_flick<flick +gross
pea_shoot,peashooter,blowgun,blow_dart<shoot ^mouth
foam_dart,suction_dart<shoot +cute
rubber_band,rubberband,elastic_snap<shoot ~bouncy +funny
rocket_boots,jetpack,jet<launch +flying
blast_off,lift_off,liftoff,countdown<launch +fast
catch_fire,go_up_in_flames<burn
explode,blow_up,kaboom,detonate,erupt_boom,go_boom,pop_bang<launch +explosive +loud
implode,collapse_in,crumple,cave_in,go_flat<slam
sizzle,crackle_fry,spatter<cook
brew,ferment,cook_up,stew,concoct,mix,blend,stir,whisk,whip_up<spray +gross
curdle,sour,spoil,go_bad,rot_away,decompose,mold,mildew<spray +gross +smelly
infect,sicken,plague_on,contaminate_sick,spread_germs,germs,cooties,cough_on<spray +gross +toxic
tag_you,tag_it<whip +funny
`;
