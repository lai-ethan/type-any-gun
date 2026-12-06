// Play: toys, sports gear, vehicles, weapons as objects, explosives, magic, sci-fi, game items, buildings, holidays.
export const NOUNS = `
# ── toys ──
yo_yo,yoyo<toy +returning +spinning @disc s2 m1 #e04040 #f0e040
spring_toy,coil_toy,springy_coil<toy @ring +stretchy +funny %metal #c0c8d0 #e060a0
teddy_bear,teddy,plushie,plush_toy,stuffed_animal,stuffed_bear<toy @creature %cloth ~soft ~fluffy +cute s3 m1 #b07a4a #f0d0a0
action_figure,toy_soldier<toy @creature %plastic ~hard s2 m1 #40a040 #303030
doll,rag_doll,baby_doll<toy @creature %cloth ~soft s3 m1 #f0c8a0 #e060a0 #4060c0
balloon,helium_balloon<toy @ball %rubber ~soft +floaty +party &pop s3 m1 #e03030 #3070e0
water_balloon<toy @ball %liquid !water ~soft ~brittle &splash s3 m2 #40a0e0 #e04080
kite<toy @shard %paper +flying +floaty +party s4 m1 #e04040 #f0e040 #4060e0
spinning_top,tops,dreidel<toy @cone +spinning ~hard %wood s2 m1 #e04040 #f0c040
glass_marble,shooter_marble<toy @ball %glass ~hard ~slippery +swarm s1 m1 #40a0e0 #e0e0ff
building_brick,toy_brick,block_toy,plastic_brick<toy @box %plastic ~hard ~spiky s1 m1 #e03030 #3060e0 #f0d040
prank_cushion<toy @blob %rubber ~soft +funny +loud +smelly $squeak s3 m1 #e0a060 #c07040
jack_in_the_box,jack_box<toy @box %metal +funny +scary +hopping s3 m2 #e04040 #f0d040 #4060e0
squeaker,chew_toy<toy @blob %rubber ~soft +funny +cute $squeak s2 m1 #f0d040 #e07030
slime_toy,toy_slime,gak<toy @blob %goo ~sticky ~slippery +funny +gross s2 m2 #60e040 #e060c0
play_dough,playdough<toy @blob %goo ~soft +funny s2 m2 #e04040 #4080e0 #f0d040
bouncy_ball,super_ball,rubber_ball<toy @ball ~bouncy %rubber s2 m1 #e040a0 #40a0e0
pinata,pinyata<toy @creature %paper +party +funny s4 m2 #e05090 #f0d040 #40b0e0
paper_confetti<toy @cloud %paper +party +floaty s1 m1 #e04080 #40b0e0 #f0d040
party_popper,confetti_popper<toy @cone %paper +party +loud +explosive &pop s2 m1 #e04080 #f0d040
fireworks,firework,skyrocket<toy @stick %paper +explosive +party +loud +flying !fire &blast s2 m2 #e04030 #f0d040 #3050d0
sparkler<toy @stick %metal +party +glowing !fire +hot s2 m1 #c0c0c0 #f0d040
baby_rattle<toy @ball %plastic +loud +cute +musical s2 m1 #f080a0 #80c0f0
toy_train,train_set<toy @box %plastic +funny s3 m2 #e04040 #3060e0
toy_car,model_car,tiny_car<toy @box %metal ~hard s2 m1 #e03030 #f0d040
wind_up_robot<toy @creature %metal +mechanical +funny s3 m2 #a0a8b0 #e04040
wind_up_toy,windup<toy @box %metal +mechanical +funny s2 m1 #e0c040 #e04040
rocking_horse<toy @creature %wood s5 m3 #8a5a30 #f0e0c0
hula_hoop,hoop_toy<toy @ring %plastic +spinning +funny s4 m2 #e04080 #40b0e0
puzzle_piece,jigsaw_piece<toy @shard %paper s1 m1 #4080e0 #f0d040
jigsaw,jigsaw_puzzle,puzzle<toy @slab %paper s3 m2 #4080e0 #e04040
puzzle_cube,twist_cube<toy @box %plastic ~hard s2 m2 #e03030 #3060e0 #40b040
kaleidoscope<toy @stick %plastic +glowing +cute s3 m1 #e060c0 #60c0e0
paper_dart<toy @shard %paper +flying +floaty s2 m1 #f8f8f0
paper_boat<toy @cone %paper s2 m1 #f8f8f0 #4080e0
origami_crane,paper_crane<toy @creature %paper +flying +cute s2 m1 #e04080 #f8f8f0
fidget_spinner<toy @disc %metal +spinning +funny s2 m1 #3060e0 #c0c8d0
sandcastle<toy @box %sand ~rough ~brittle s4 m4 #e0c880
swing<toy @box %metal s5 m4 #4060e0 #c0c8d0
teeter_totter<toy @slab %wood s5 m4 #e04040 #f0d040
slide,playground_slide<toy @slab %metal ~slippery s5 m4 #e0d040 #4080e0
jungle_gym,monkey_bars<toy @box %metal s5 m4 #e04040 #4060e0
merry_go_round,carousel,roundabout<toy @disc %metal +spinning +dizzy +musical s5 m5 #e04080 #f0d040
trampoline<toy @disc %cloth ~bouncy ~soft s5 m3 #303030 #4060e0
bouncy_castle,bounce_house<toy @box %plastic ~bouncy ~soft s5 m4 #e04080 #f0d040 #40b0e0
ball_pit<toy @blob %plastic ~bouncy +swarm s5 m4 #e04040 #4080e0 #f0d040
pool_noodle,foam_noodle<toy @stick %rubber ~soft ~bouncy s4 m1 #40b0e0 #e0e040
swim_ring,pool_float,inflatable_ring<toy @ring %rubber ~soft +floaty s4 m1 #f0d040 #e04080
inflatable_flamingo,pool_toy<toy @creature %rubber ~soft +floaty +funny s4 m1 #f080a0
foam_sword,toy_sword,play_sword<toy @blade %rubber ~soft ~-hard ~-sharp +funny s3 m1 #e04040 #f0d040
foam_dart,suction_dart<toy @stick %rubber ~soft ~sticky s1 m1 #e0a030 #4080e0
tin_can_phone,can_phone<toy @stick %metal +funny s2 m1 #c0c8d0 #f0e0c0
party_blower,noisemaker<toy @cone %paper +loud +party +funny s2 m1 #e04080 #f0d040
party_streamer,crepe_streamer<toy @stick %paper +party ~soft s3 m1 #e04080 #40b0e0
balloon_animal<toy @creature %rubber ~soft +party +funny +cute s3 m1 #e04080 #f0d040
glow_stick,light_stick<toy @stick %plastic +glowing +party s2 m1 #60f060 #e060f0
toy_hammer,squeaky_hammer<toy @stick %plastic $squeak +funny s3 m1 #e04040 #f0d040
toy_drum<toy @disc %plastic +loud +musical s3 m2 #e04040 #f0d040
toy_xylophone<toy @slab %wood +musical +cute s3 m2 #e04040 #40b0e0 #f0d040
toy_phone<toy @box %plastic +cute s2 m1 #e060a0 #80d0f0
toy_boat,bath_boat<toy @box %plastic ~hard s2 m1 #f0d040 #e04040
bath_duck<toy @creature %rubber ~soft +cute +floaty $squeak s2 m1 #f8d840 #f08030
snow_sled,toboggan<toy @slab %wood ~slippery s4 m2 #c04030
# ── balls and sports gear ──
disc,disk<toy @disc %plastic ~hard +spinning s2 m1 #3080e0 #f0f0f0
soccer_ball,futbol,association_football<ball @ball s3 m2 #f8f8f8 #202020
basketball,hoop_ball<sports_gear @ball s3 m2 ~rough ~bouncy %rubber #e07030 #202020
football,pigskin,gridiron_ball<ball @ball %rubber ~rough s3 m2 #8a4a20 #f8f8f8
baseball<ball @ball ~hard s2 m2 %rubber ~-bouncy #f8f8f0 #d03030
softball<ball @ball ~hard s2 m2 ~-bouncy #f0e060 #d03030
bowling_ball,bowler<ball @ball %plastic ~hard ~slippery ~-bouncy s3 m5 #3040a0 #202020
tennis_ball<ball @ball %rubber ~fluffy ~bouncy s2 m1 #d0e030
golf_ball<ball @ball %plastic ~hard ~bouncy s1 m1 #f8f8f8
ping_pong_ball,table_tennis_ball,pingpong_ball<ball @ball %plastic ~brittle ~bouncy +floaty s1 m1 #f8f8f0 #f0a030
beach_ball<ball @ball %rubber ~soft +floaty +party s4 m1 #e04040 #4080e0 #f0d040
dodgeball,rubber_dodgeball<ball @ball %rubber ~soft ~bouncy s3 m1 #d04040
volleyball<ball @ball ~soft s3 m1 #f8f8f0 #4080e0 #f0d040
rugby_ball<ball @ball %rubber ~rough s3 m2 #f8f8f0 #4060a0
cricket_ball<ball @ball ~hard ~-bouncy s2 m2 #b02020
medicine_ball,slam_ball,weighted_ball<ball @ball ~-bouncy %rubber s3 m4 #404040 #e04040
exercise_ball,yoga_ball,swiss_ball<ball @ball %rubber ~soft ~bouncy s4 m2 #4080e0
billiard_ball,pool_ball,snooker_ball<ball @ball %plastic ~hard ~slippery ~-bouncy s2 m2 #202020 #f8f8f8
bocce_ball,petanque_ball<ball @ball ~hard ~-bouncy s2 m3 #e0c040
croquet_ball<ball @ball %wood ~hard ~-bouncy s2 m2 #4060e0
hockey_puck,puck<sports_gear @disc ~slippery ~hard ~-bouncy s2 m3 #202020
flying_disc,disc_toy,flying_saucer_toy<sports_gear @disc %plastic +spinning +flying +floaty s3 m1 #e04040 #f8f8f0
boomerang<sports_gear @blade %wood +returning +spinning +flying ~-sharp s3 m2 #c09040 #e04040
baseball_bat,wiffle_bat,slugger<sports_gear @stick %wood ~hard s4 m3 #d0b080 #8a5a30 >swing
cricket_bat<sports_gear @slab %wood ~hard s4 m3 #e0c890 >swing
hockey_stick<sports_gear @stick %wood s5 m2 #c09040 #202020 >swing
golf_club,nine_iron,putter<sports_gear @stick %metal s4 m2 #c0c8d0 #404040 >swing
tennis_racket,tennis_racquet,badminton_racket<sports_gear @ring %metal s4 m1 #d0e030 #202020
ping_pong_paddle,table_tennis_bat<sports_gear @disc %wood s3 m1 #d03030 #202020
pool_cue,billiard_cue,snooker_cue<sports_gear @stick %wood s5 m1 #c09060 #202020
lacrosse_stick<sports_gear @stick %plastic s5 m1 #e0e0e0 #4060e0
skateboard,skate_deck,longboard<sports_gear @slab %wood s4 m3 #202020 #e04040 #f0d040
surfboard<sports_gear @slab %plastic s5 m3 #f0d040 #4080e0
snowboard<sports_gear @slab %plastic ~slippery s5 m3 #e04080 #4080e0
ski,skis<sports_gear @slab %plastic ~slippery s5 m2 #e04040 #202020
figure_skate,hockey_skate<sports_gear @blade %metal ~sharp ~hard s3 m2 #f8f8f8 #c0c8d0
quad_skate<sports_gear @box %plastic ~hard s3 m2 #e04080 #f8f8f8
inline_skate,inline_skates<sports_gear @box %plastic ~hard s3 m2 #202020 #40e0a0
boxing_mitt<sports_gear @ball %cloth ~soft +funny s3 m2 #d02020 #f8f8f8
dumbbell,hand_weight<sports_gear @stick %metal ~hard s3 m5 #404040 #202020
barbell,weight_bar<sports_gear @stick %metal ~hard s5 m5 #404040 #c0c8d0
kettlebell,kettle_bell<sports_gear @ball %metal ~hard s3 m5 #202020
weight_plate,barbell_plate<sports_gear @disc %metal ~hard s3 m5 #303030
javelin<sports_gear @stick %metal ~sharp s5 m2 #c0c8d0 #f0d040
discus<sports_gear @disc %wood ~hard s3 m3 #8a5a30 #c0c8d0
shot_put,shotput_ball<sports_gear @ball %metal ~hard s2 m5 #404040
shuttlecock,birdie,badminton_birdie<sports_gear @cone %plastic +floaty +flying ~fluffy s1 m1 #f8f8f8 #e04040
trophy_cup,champion_cup<sports_gear @box %metal +valuable +glowing s3 m3 #f0d040
gold_medal,medal_award<sports_gear @disc %metal +valuable s2 m1 #f0d040 #e04040
goal_post,goalpost<sports_gear @box %metal s5 m4 #f8f8f8
basketball_hoop,hoop_net<sports_gear @ring %metal s5 m3 #e07030 #f8f8f8
hurdle<sports_gear @box %plastic s4 m2 #f8f8f8 #e04040
punching_bag,heavy_bag,boxing_bag<sports_gear @blob %cloth ~soft s5 m5 #d02020 #202020
dart_board,dartboard,bullseye_board<sports_gear @disc %wood s3 m1 #202020 #d03030 #40a040
archery_target,straw_target<sports_gear @disc %plant s4 m2 #f0d040 #d03030
# ── games and party ──
dice,die,dyce<toy @box %plastic ~hard +lucky s1 m1 #f8f8f0 #202020
playing_card,card,poker_card<toy @slab %paper ~sharp +flying s1 m1 #f8f8f0 #d03030
tarot_card<toy @slab %paper +cursed !magic s1 m1 #302060 #f0d040
chess_piece,chess_pawn,chessman<toy @cone %wood ~hard s2 m2 #202020 #f8f8f0
chess_board,checkerboard<toy @slab %wood s4 m2 #202020 #f8f8f0
checker,draughts_piece,game_token<toy @disc %plastic ~hard s1 m1 #d03030 #202020
domino,domino_tile<toy @slab %plastic ~hard s1 m1 #f8f8f0 #202020
poker_chip,casino_chip<toy @disc %plastic ~hard +valuable s1 m1 #d03030 #4060e0
pinball<toy @ball %metal ~hard ~bouncy s1 m2 #c0c8d0
one_armed_bandit<toy @box %metal +loud +lucky +mechanical s4 m5 #d03030 #f0d040
board_game<toy @slab %paper s4 m2 #e04040 #4080e0
mahjong_tile<toy @slab %plastic ~hard s1 m1 #f8f8f0 #40a060
# ── vehicles ──
car,automobile,auto,sedan<vehicle s5 m5 #c03030 #303030
sports_car,race_car,supercar<car +fast #e03030 #f0d040
taxi,cab<car #f0d040 #202020
limousine,limo<car #202020 +valuable
police_car,cop_car,patrol_car<car +loud #f8f8f8 #202020 #3060e0
hot_rod,dragster<car +fast +loud !fire #d03030 #f0d040
jeep,suv,off_roader<car #4a6a3a #202020
van,minivan,camper_van<car #e0e0e0 #4060a0
pickup_truck,pickup<car #3060a0 #c0c8d0
truck,lorry,big_rig,semi,semi_truck<vehicle m5 #c03030 #202020
dump_truck,tipper_truck<truck +loud #f0b030 #303030
garbage_truck,trash_truck,bin_lorry<truck +smelly #40a060 #303030
cement_mixer,concrete_mixer<truck +spinning #f0b030 #a0a0a0
tow_truck<truck #f8f8f8 #e04040
snowplow<truck #f0b030 #c0c8d0
fire_truck,fire_engine<truck +loud #d02020 #f8f8f8
ice_cream_truck,ice_cream_van<truck +musical +funny +cute #f8f8f8 #f080a0 #40b0e0
bus,coach_bus<vehicle +loud #f0d040 #202020
school_bus<bus #f0b020 #202020
double_decker,double_decker_bus<bus #d02020 #202020
tank,army_tank,battle_tank<vehicle s5 m5 +tough +loud ~hard %metal #5a6a3a #3a4a2a
monster_truck<truck s5 m5 +loud +scary #e04040 #202020 #f0d040
bulldozer,dozer<vehicle +tough +slow #f0b030 #202020
excavator,digger,backhoe<vehicle +slow #f0b030 #202020
tractor<vehicle +slow #3a8a3a #f0d040
steamroller,road_roller<vehicle +slow +tough m5 #f0b030 #606060
forklift<vehicle +slow #f0b030 #202020
train,locomotive,choo_choo<vehicle +loud m5 #303030 #c03030
steam_train,steam_engine<train !fire +smoky #202020 #c04030
subway,metro,underground_train<train #c0c8d0 #4060e0
tram,streetcar<train #d02020 #f0d040
monorail<train +fast #f8f8f8 #4080e0
roller_coaster_cart,coaster_car<vehicle +fast +funny #e04040 #4060e0
motorcycle,motorbike,chopper_bike<vehicle s4 m4 +fast #202020 #c0c8d0
moped<vehicle s4 m3 #e0e0a0 #4a8a8a
bicycle,bike,pushbike<vehicle s4 m3 +fast -loud #d03030 #202020
unicycle<bicycle +funny s3 m2 #4060e0
tricycle,trike<bicycle +cute s3 m2 #e04040 #f0d040
scooter,kick_scooter<vehicle s4 m2 -loud #4060e0 #202020
hover_scooter,balance_board<scooter +mechanical +glowing #202020 #40e0ff
trolley_cart<vehicle s4 m3 %metal -loud -mechanical #c0c8d0 #e04040
go_kart,kart<vehicle s4 m3 +fast #e03030 #202020
bumper_car<vehicle s4 m4 +funny #4060e0 #f0d040
golf_cart<vehicle s4 m4 -loud #f8f8f8 #3a8a3a
atv,quad_bike<vehicle s4 m4 #3a6a3a #202020
snowmobile<vehicle ~slippery #e04040 #202020
sled,sledge<vehicle s4 m2 %wood ~slippery -loud -mechanical #a06030 #c03030
sleigh<sled +musical +party #c03030 #f0d040
wagon,cart,handcart<vehicle s4 m3 %wood -loud -mechanical #a06030 #c03030
stagecoach,horse_carriage,carriage<wagon s5 m4 #6a3a1a #f0d040
rickshaw,tuk_tuk<vehicle s4 m3 #f0b030 #3a8a3a
chariot<wagon s4 m3 %metal #f0d040 #c03030
# ── boats ──
canoe,dugout<boat s5 m3 #c09060
kayak<boat s5 m3 #e04040 #f0d040
rowboat,dinghy<boat s5 m3 #a06030 #f8f8f8
sailboat,sailing_ship,schooner<boat #f8f8f8 #4060a0
yacht<boat +valuable #f8f8f8 #202020
speedboat,motorboat<boat +fast +loud #f8f8f8 #e04040
ferry,ferry_boat<boat m5 #f8f8f8 #3060a0
cruise_ship,ocean_liner<boat %metal m5 #f8f8f8 #3060a0
pirate_ship,galleon,jolly_roger_ship<boat +scary m5 #4a2a1a #202020
viking_ship,longship<boat m5 #8a5a30 #c03030
battleship,warship,destroyer<boat %metal +tough m5 #7a8a9a #404a50
aircraft_carrier<battleship #7a8a9a
submarine,u_boat<boat %metal !water +tough #f0d040 #7a8a9a
tugboat,tug<boat %metal #d03030 #202020
fishing_boat,trawler<boat #3060a0 #f8f8f8
lifeboat<boat #f0a030 #f8f8f8
raft,log_raft<boat s4 m2 #a06030
life_raft,inflatable_raft<raft %rubber ~soft +floaty #f0a030
gondola<boat +musical #202020 #d03030
steamboat,paddle_steamer<boat +loud +smoky #f8f8f8 #d03030
waverunner<boat s4 m3 +fast +loud %plastic #4080e0 #f0d040
hovercraft<boat +floaty +loud #f0d040 #202020
houseboat<boat s5 m5 #f8f8f8 #a06030
swan_boat,pedalo<boat +funny #f8f8f8 #f08030
ark,noahs_ark<boat s5 m5 #8a5a30
# ── aircraft ──
plane,airplane,aeroplane,airliner<aircraft m5 +fast #f8f8f8 #4060a0
biplane,crop_duster<plane +slow #e04040 #f0d040
fighter_jet,warplane,war_plane<plane +fast +loud +tough #7a8a9a #404a50
jet,jet_plane<plane +fast +loud #f8f8f8 #c03030
cargo_plane<plane s5 m5 #5a6a4a
stealth_bomber<plane +fast #202020
glider<aircraft +floaty +slow -loud #f8f8f8
helicopter,chopper,heli<aircraft +loud +spinning #3a4a3a #202020
blimp,zeppelin,airship<aircraft +floaty +slow m3 #c0c8d0 #e04040
hot_air_balloon<aircraft +floaty +slow m3 #e04040 #f0d040 #4080e0
rocket_ship,spaceship,spacecraft,starship<aircraft +fast +loud !fire #f8f8f8 #d03030
space_shuttle,shuttle<aircraft +loud #f8f8f8 #202020
space_capsule,pod_ship<aircraft s4 m4 #c0c8d0
lander,lunar_lander<aircraft m4 #d0b040 #c0c8d0
ufo,flying_saucer,saucer_ship<aircraft @disc +glowing +floaty !magic -loud #a0a8b0 #60ff80
parachute,chute<object %cloth @cloud +floaty +flying s4 m1 ~soft -loud -mechanical #e04040 #f8f8f8
hang_glider,delta_wing<aircraft +floaty -loud #e04040 #f0d040
satellite,sputnik<aircraft @ball +mechanical -loud %metal #c0c8d0 #4060a0
space_station<aircraft s5 m5 -fast #c0c8d0 #f8f8f8
# ── melee weapons ──
sword,blade_sword,steel_sword<blade_weapon @blade s4 m3 >swing *blade #c0c8d0 #8a5a30
longsword,broadsword,greatsword,claymore<sword s5 m4 #c0c8d0
short_sword,gladius,xiphos<sword s3 m2
scimitar,sabre,saber,cutlass<sword #c0c8d0 #d0a040
katana,samurai_sword<sword #d0d8e0 #202020
rapier,fencing_sword,epee,foil<sword ~-hard m1 #d0d8e0 #f0d040
dagger,dirk<blade_weapon s2 m1 >swing *blade #c0c8d0 #4a2a1a
machete,cleaver_blade<blade_weapon s3 m2 >swing #a0a8b0 #202020
bayonet<dagger #a0a8b0
flaming_sword,fire_sword<sword !fire +hot +glowing #e06020 #f0d040
frost_sword,ice_sword<sword !ice +cold %ice #a0e0ff
battle_axe,hand_axe<blade_weapon @blade s4 m4 >swing *hammer %wood #a0a8b0 #8a5a30
tomahawk<axe s3 m3
spear,lance,pike,javelin_spear<weapon @stick ~sharp s5 m2 >throw *held %wood #c0c8d0 #8a5a30
fish_spear<spear ~spiky !water #c0c8d0 #40c0c0
halberd,glaive,poleaxe<spear m4 s5 >swing
mace,spiked_mace<blunt_weapon ~spiky >swing *hammer %metal #606870
morning_star,spiked_flail<blunt_weapon @ball ~spiky m4 >swing *hammer #606870
flail<blunt_weapon +spinning m4 >swing #606870
club,cudgel,truncheon,bludgeon<blunt_weapon %wood s4 m3 >swing #8a5a30
war_hammer,battle_hammer,sledgehammer_weapon<blunt_weapon *hammer m5 #606870 #8a5a30
nightstick,baton,police_baton<blunt_weapon s3 m2 #202020
nunchucks,nunchaku,numchucks<weapon @stick +spinning s3 m2 %wood >swing #8a5a30 #202020
tonfa,sai_fork<weapon @stick s3 m2 >swing #202020 #c0c8d0
quarterstaff,bo_stick<blunt_weapon s5 m2 %wood >swing #8a5a30
shuriken,throwing_star,ninja_star<blade_weapon @disc ~sharp +spinning s1 m1 >throw #a0a8b0 #202020
kunai,throwing_knife<blade_weapon @blade s2 m1 >throw #202020 #a0a8b0
chakram,war_quoit,throwing_ring<blade_weapon @ring ~sharp +spinning +returning s3 m2 >throw #d0b040 #c0c8d0
reaper_scythe<blade_weapon ~sharp +scary s5 m3 >swing %wood !dark #a0a8b0 #4a2a1a
whip,bullwhip,lash<weapon @stick ~-hard ~soft +fast s4 m1 >whip *whip %cloth #4a2a1a
shield,buckler,tower_shield<armor_piece @disc +tough ~hard s4 m3 >swing #a0a8b0 #c03030
wooden_shield<shield %wood ~-hard #a06030
battering_ram,ram_log<blunt_weapon s5 m5 %wood +slow >swing #6a4a2a #606870
# ── ammo and missiles ──
arrow,wooden_arrow,bolt_arrow<arrow_like >shoot s3 +flying #a06030 #f8f8f8
fire_arrow,flaming_arrow<arrow +flammable !fire +hot #e06020
crossbow_bolt,quarrel<ammo @stick ~sharp s2 m1 >shoot #606870 #a06030
dart,throwing_dart<arrow_like s2 >throw #d03030 #c0c8d0
blow_dart,poison_dart<dart s1 !poison +venomous #40a040
cannonball,iron_ball,cannon_shot<ammo @ball s3 m5 ~hard >shoot %metal #303030
musket_ball,lead_shot<ammo @ball s1 m2 %metal #606870
bullet<ammo @cone s1 m1 >shoot %metal #d0a040 #c0c8d0
artillery_shell,howitzer_shell<ammo @cone s3 m4 +explosive >shoot %metal #a09040 #606870
harpoon<spear s5 m3 >throw +returning ~sharp #606870
net,fishing_net,throwing_net<weapon @cloud %cloth ~sticky ~-hard s4 m1 >throw #c0b090
lariat<weapon @ring %cloth s4 m1 >whip #c09060
bola,bolas<weapon @ball %cloth +spinning s3 m2 >throw #8a5a30
sling_stone,pebble_ammo<ammo @ball %stone s1 m1 >shoot #8a8a8a
spiked_ball,caltrop,spike_ball<ammo @ball ~spiky %metal s2 m2 >trap #606870
# ── explosives ──
bomb,time_bomb<explosive_thing >throw s3 m3 &blast #202020 #e04020
dynamite,dynamite_stick,tnt,dynamite_bundle<explosive_thing @stick %paper !fire >throw s3 m2 #d03030 #f0d040
firecracker<explosive_thing @stick %paper s1 m1 >throw +party #d03030 #f0d040
cherry_bomb,m80,ball_cracker<explosive_thing @ball s1 m1 >throw #d03030
hand_grenade,pineapple_grenade,frag_grenade<explosive_thing @ball s2 m2 >throw ~hard #4a5a3a
plastic_explosive,c4,putty_bomb<explosive_thing @slab %goo s2 m2 >trap ~soft #d0d0c0
nuclear_bomb,atom_bomb,a_bomb,nuclear_warhead<explosive_thing s5 m5 !radiation >launch &blast #a09060 #60ff60
missile,guided_missile,rocket_missile<explosive_thing @cone s4 m4 >launch +flying +fast #f8f8f8 #d03030
rocket,rocket_projectile,rpg_round<explosive_thing @cone s3 m3 >launch +flying +fast !fire #d03030 #f8f8f8
torpedo<explosive_thing @cone s4 m4 !water >launch +swimming +fast #5a6a7a #c03030
depth_charge<explosive_thing @box s4 m4 !water >rain #404a50
stink_bomb,smelly_bomb<explosive_thing !stink +smelly +gross >throw s2 m1 &puff #8a9a30 #c0b040
smoke_bomb,smoke_grenade,smoke_pellet<explosive_thing +smoky >throw s2 m1 &puff #909090 #e0e0e0
flashbang,flash_grenade,stun_grenade<explosive_thing +blinding +loud >throw s2 m1 &puff #3a3a3a #f8f8f8
glitter_bomb<explosive_thing +party +funny >throw s2 m1 &sparkle #f0d040 #e060e0
confetti_bomb,party_bomb<explosive_thing +party +funny >throw s2 m1 &puff #e04080 #40b0e0
paint_bomb,paintball_grenade<explosive_thing +funny >throw s2 m2 &splat #e04080 #4080e0 #f0d040
slime_bomb,goo_grenade<explosive_thing %goo ~sticky +gross >throw s2 m2 &splat #60e040
ice_bomb,freeze_bomb<explosive_thing !ice %ice +cold >throw s2 m2 &shatter #a0e0ff
fire_bomb,incendiary,molotov<explosive_thing !fire %glass +flammable >throw s2 m2 &scorch #e06020
cluster_bomb<bomb +swarm s3 m4 >rain
# ── armor ──
breastplate,chest_plate,cuirass<armor_piece @box s4 m4 #a0a8b0
chainmail,chain_mail,mail_shirt<armor_piece @cloud ~-hard m3 s4 #a0a8b0 #606870
plate_armor,suit_of_armor,knight_armor<armor_piece s5 m5 +slow #a0a8b0 #606870
leather_armor,leather_jerkin<armor_piece %cloth ~-hard ~rough m2 s4 #8a5a30
scale_mail,dragon_scale_armor<armor_piece ~rough m4 #40a060 #c0c8d0
flak_jacket,kevlar_vest<armor_piece %cloth m3 s4 #303030
shin_guard,greaves,leg_guard<armor_piece s3 m2 #a0a8b0
shoulder_pad,pauldron<armor_piece s3 m2 #a0a8b0 #d03030
bracer,arm_guard,vambrace<armor_piece s2 m1 #8a5a30 #c0c8d0
gorget,neck_guard<armor_piece @ring s2 m2 #a0a8b0
armor_plate,steel_plate<armor_piece @slab s4 m4 #808890
# ── magic items ──
crystal_ball,fortune_orb,seer_stone<magic_item @ball %crystal s3 m2 ~brittle #a0c0ff #e0d0ff
spell_book,grimoire,magic_book<magic_item @slab %paper +cursed s3 m2 #6a3a8a #f0d040
charm_necklace<magic_item @ring %metal +valuable s1 m1 #f0d040 #40c0e0
rune_stone,rune,runestone<magic_item @disc %stone ~rough s2 m2 #7a7a8a #40c0ff
flying_carpet<magic_item @slab %cloth +floaty +flying ~soft s5 m2 #c03060 #f0d040
cauldron,witch_pot,bubbling_pot<magic_item @ball %metal +smelly s4 m4 #202020 #60c040
broomstick,witch_broom,flying_broom<magic_item @stick %wood +flying s5 m2 #8a5a30 #d0b060
enchanted_mirror,magic_mirror<magic_item @disc %glass ~brittle ~slippery s4 m2 #c0e0f0 #f0d040
magic_lamp<magic_item @blob %metal +valuable s2 m2 #f0d040
magic_ring,ring_of_power,wishing_ring<magic_item @ring %metal +valuable s1 m1 #f0d040 #40c0e0
magic_scroll,spell_scroll,scroll<magic_item @stick %paper +flammable s3 m1 #f0e0b0 #a04030
voodoo_doll,hex_doll<magic_item @creature %cloth +cursed +scary s2 m1 #c0a070 #a03030
dream_catcher<magic_item @ring %cloth +sleepy +cute s3 m1 #e0c080 #40a0c0
holy_grail,golden_chalice<magic_item @box %metal !holy +healing +valuable s3 m2 #f0d040
monkey_paw,cursed_paw<magic_item @creature %flesh +cursed +scary s2 m1 #8a6a4a
cursed_idol,evil_statue<magic_item @creature %stone +cursed !dark s3 m4 #5a5a4a #40a040
ankh,holy_cross<magic_item !holy %metal s2 m1 #f0d040
totem_pole<magic_item @stick %wood s5 m5 #8a5a30 #40a0c0 #d03030
lucky_charm,good_luck_charm<magic_item +lucky s1 m1 #f0d040 #40a060
ouija_board,spirit_board<magic_item @slab %wood +ghostly +scary s4 m2 #8a5a30 #202020
magic_lantern,spirit_lantern<magic_item @box %glass !fire +glowing s3 m2 #f0d040 #60a0ff
wizard_orb,magic_orb,mana_orb<magic_item @ball %energy +glowing s2 m1 #8040e0 #40c0ff
alchemy_stone,philosophers_rock<magic_item @ball %stone +valuable !magic s2 m3 #d03040
wishing_coin<magic_item @disc %metal +lucky +valuable s1 m1 #f0d040
# ── potions ──
health_potion,healing_potion,red_potion<potion +healing #e03040
mana_potion,magic_potion,blue_potion<potion !magic +glowing #3060e0 #80c0ff
love_potion,love_elixir<potion +love #f060a0 #ffa0c0
poison_potion,toxic_potion,death_potion<potion !poison +toxic #40a040 #202020
shrink_potion,shrinking_potion<potion +shrinking #e0a0ff
growth_potion,grow_potion,giant_potion<potion +growing #60c040 #f0d040
invisibility_potion,invisible_potion<potion +ghostly #c0e0f0
speed_potion,haste_potion<potion +fast #f0d040 #e08030
strength_potion,muscle_potion<potion #d03030 #f08030
sleeping_potion,sleep_potion,dream_potion<potion +sleepy #5040a0 #a080e0
fire_potion,flame_potion<potion !fire +hot #e06020 #f0d040
ice_potion,frost_potion<potion !ice +cold #80d0ff
luck_potion,fortune_potion<potion +lucky #f0d040 #40a060
levitation_potion,float_potion<potion +floaty +flying #e0f0ff
polymorph_potion,transform_potion<potion +transform #e060c0 #60c0e0
rage_potion,berserk_potion<potion +angry #c02020
cure_potion<potion +healing #a0f0c0
elixir,wonder_elixir<potion +healing +glowing #f0d040
stink_potion,skunk_potion<potion !stink +smelly +gross #8a9a30
mystery_potion,witch_brew,witchs_brew<potion +gross +cursed #60a040 #8040a0
truth_serum<potion #e0e0f0
# ── sci-fi ──
laser_sword,energy_blade,beam_sword<scifi_item @blade ~sharp %energy >swing s4 m1 #40e0ff #f8f8f8
plasma_orb<scifi_item @ball %energy !fire +hot s2 m1 #a040ff #40e0ff
nano_swarm<scifi_item @cloud +swarm +mechanical s1 m1 #a0a8b0
gravity_bomb,singularity_bomb<scifi_item @ball +magnetic +explosive !dark s3 m4 &blast #202040 #a040ff
force_field,energy_shield,plasma_shield<scifi_item @disc +tough s5 m1 #40e0ff
hoverboard,hover_board<scifi_item @slab +floaty +flying s4 m2 #e040a0 #40e0ff
jetpack,rocket_pack,jet_pack<scifi_item @box +flying +loud !fire s4 m3 #c0c8d0 #e06020
teleporter,teleport_pad,transporter<scifi_item @disc +transform s5 m4 #4060e0 #80f0ff
mechanical_arm<scifi_item @stick +mechanical %metal s4 m3 #a0a8b0 #f0d040
time_machine<scifi_item @box +glowing s5 m5 #c0c8d0 #f0d040
warp_drive,warp_core,power_core<scifi_item @ball +glowing s3 m4 #40a0ff
energy_cell,power_cell<scifi_item @box s2 m2 #40ff80 #303848
hologram<scifi_item @cloud %light +ghostly s4 m1 #60d0ff
cloaking_device<scifi_item @box +ghostly s2 m1 #404060
cryo_pod,stasis_pod<scifi_item @box !ice +cold +sleepy s5 m4 #a0e0ff
antimatter<scifi_item @blob !dark +explosive +glowing s1 m2 #8040ff
plasma_grenade<scifi_item @ball %energy +explosive +hot s2 m2 &blast #a040ff
mech_suit,power_armor,exosuit<scifi_item @creature %metal +tough +slow s5 m5 #a0a8b0 #e04040
portal,stargate<scifi_item @ring %energy !magic +glowing +transform s5 m1 #8040e0 #40c0ff
reactor,nuclear_reactor,fusion_core<scifi_item @box !radiation s5 m5 #60ff60 #606870
gravity_orb,tractor_orb<scifi_item @ball +magnetic s3 m2 #4060e0
emp_device,emp_bomb<scifi_item @ball !shock %metal +loud s2 m2 #40ff80
laser_grid,laser_trap_grid<scifi_item @slab %light +glowing s5 m1 #ff3030
# ── video game items ──
coin,gold_coin<game_item @disc %metal s1 m1 #f0d040 #d0a020
power_up,powerup,pickup_orb<game_item @ball +glowing +lucky s2 m1 #60e0ff #f0d040
extra_life,one_up,bonus_life<power_up +lucky +healing #40d040 #f8f8f8
golden_key,gold_key,boss_key<game_item @stick %metal s2 m1 #f0d040
skeleton_key,old_key<golden_key #a0a8b0
treasure_box,loot_chest<game_item @box %wood s4 m4 ~hard #8a5a30 #f0d040
turtle_shell,shell,green_shell<game_item @disc %bone ~hard ~slippery ~bouncy +spinning s3 m3 -glowing -valuable #3aa040 #f0f0e0
red_shell<turtle_shell +seeking #d03030
spiky_shell,blue_shell<turtle_shell ~spiky +seeking #3050d0
star_power,invincibility_star,bonus_star<game_item @shard +glowing +fast +lucky s2 m1 #f0d040 #ff80ff
fire_orb,fireball_pickup<game_item @ball !fire +hot s2 m1 #e06020 #f0d040
ice_orb,frost_orb<game_item @ball !ice +cold s2 m1 #80d0ff
lightning_orb,shock_orb<game_item @ball !shock s2 m1 #f0e040
poison_orb,toxic_orb<game_item @ball !poison s2 m1 #60c040
shield_orb,barrier_orb<game_item @ball +tough s2 m1 #40a0ff
heal_pack<game_item @box +healing s2 m1 #f8f8f8 #d03030
ammo_box,ammo_crate,supply_crate<game_item @box %wood s3 m3 #5a6a3a
money_bag,coin_bag,loot_bag<game_item @blob %cloth ~soft s3 m3 #8a6a3a #f0d040
jump_pad,spring_pad,bounce_pad<game_item @disc ~bouncy s3 m2 #40d040 #f0d040
speed_boost,boost_pad<game_item @slab +fast s4 m1 #f08030 #f0d040
checkpoint_flag,goal_flag<game_item @stick %cloth s5 m1 #d03030 #f8f8f8
loot_box,question_box<game_item @box +lucky ~hard s3 m2 #f0b030 #f8f8f8
# ── buildings and parts ──
wall,brick_wall,stone_wall<building_part @slab s5 m5
wooden_door<building_part @slab %wood s5 m3 #8a5a30
window_pane<building_part @slab %glass ~brittle ~sharp s4 m2 #c0e0f0
house,home,cottage<building_part @box s5 m5 #d0b090 #a04030
castle,fortress,citadel<building_part @box s5 m5 #8a8a8a
tower,watchtower,turret_tower<building_part @stick s5 m5
pillar,column,stone_column<building_part @stick s5 m5 #e0e0d0
roof_tile,slate_tile<building_part @slab ~brittle s2 m2 #a04030
anvil<building_part @box %metal ~hard s3 m5 &clang #404048
safe,vault_safe,strongbox<building_part @box %metal ~hard +tough s4 m5 &clang #5a6a7a
breeze_block<building_part @box s3 m4 #8a8a8a
concrete_slab,paving_slab,paving_stone<building_part @slab s4 m5 #a0a0a0
steel_beam,iron_girder,i_beam<building_part @stick %metal ~hard s5 m5 #7a8a9a #c04030
demolition_ball<building_part @ball %metal ~hard s5 m5 #404048
bridge,drawbridge,footbridge<building_part @slab %wood s5 m5 #8a5a30
gate,iron_gate,portcullis<building_part @slab %metal s5 m4 #404048
steps<building_part @slab s5 m5 #a0a0a0
skyscraper,high_rise,office_tower<building_part @box s5 m5 #a0b0c0
barn,farmhouse<building_part @box %wood s5 m5 #c03030 #f8f8f8
shed,hut,cabin,tool_shed<building_part @box %wood s5 m4 #8a5a30
igloo,ice_house<building_part @blob %ice !ice +cold s5 m5 #e0f0ff
camping_tent<building_part @cone %cloth ~soft s5 m2 #e08030
circus_tent,big_top<tent +party +funny #d03030 #f8f8f8
lighthouse<building_part @stick s5 m5 +glowing #f8f8f8 #d03030
pyramid<building_part @cone s5 m5 #e0c080
sculpture<building_part @creature s5 m5 #a0a0a0
water_fountain<building_part !water s5 m5 #a0a0a0 #60a0f0
tombstone,gravestone,headstone<building_part @slab +scary s4 m5 #7a7a7a
coffin<building_part @box %wood +scary s5 m3 #3a2a1a
archway<building_part @ring s5 m5 #a0a0a0
dome,cupola<building_part @blob s5 m5 #c0c0c0
greenhouse,glasshouse<building_part @box %glass ~brittle s5 m4 #c0e0f0
jail_cell,prison_cage,dungeon_cage<building_part @box %metal s5 m4 +scary #404048
treehouse<building_part @box %wood s5 m4 #8a5a30
mansion,palace<building_part @box +valuable s5 m5 #f0e0c0
church,chapel,temple<building_part @box !holy s5 m5 #f0e0c0
pagoda<building_part @stick s5 m5 #d03030
stadium,arena,coliseum<building_part @ring s5 m5 +loud #c0c0c0
bunker,pillbox<building_part @blob s5 m5 +tough #6a6a5a
barricade,roadblock,barrier<building_part @slab s4 m4 #f0d040 #202020
scaffold,scaffolding<building_part @box %metal s5 m3 #a0a8b0
safety_cone<building_part @cone %plastic s3 m1 #f08030 #f8f8f8
road_sign,street_sign<building_part @disc %metal s4 m2 #d03030 #f8f8f8
street_lamp,lamp_post<building_part @stick %metal +glowing s5 m4 #303030 #f0e0a0
manhole_cover,sewer_lid<building_part @disc %metal ~hard s3 m5 #404048
hatch<building_part @slab %wood s4 m3 #6a4a2a
billboard<building_part @slab s5 m4 #e04040 #f8f8f8
ferris_wheel,big_wheel<building_part @ring +spinning s5 m5 #e04080 #4080e0
roller_coaster,rollercoaster<building_part @ring +loud +fast s5 m5 #d03030 #f0d040
# ── holiday things ──
christmas_ornament,bauble,tree_ornament<object @ball %glass ~brittle +party s2 m1 #d03030 #f0d040
jack_o_lantern,pumpkin_lantern,carved_pumpkin<object @ball %plant +glowing +scary !fire s3 m2 #f08020 #f0e040
easter_egg,painted_egg,egg_decoration<object @ball ~brittle +party s2 m1 #f080c0 #80d0f0 #f0e040
wrapped_gift<object @box %paper +party +cute s3 m2 #d03030 #40a060 #f0d040
wreath,holiday_wreath<object @ring %plant s3 m1 #3a8a3a #d03030
christmas_stocking,stocking<object @blob %cloth ~soft +party s3 m1 #d03030 #f8f8f8
tinsel<object @stick %plastic ~fluffy +party s2 m1 #f0d040 #c0c8d0
advent_calendar<object @slab %paper +party s3 m1 #d03030 #40a060
love_letter,valentine,valentine_card<object @slab %paper +love +cute s2 m1 #f080a0 #f8f8f8
heart_balloon<balloon +love #e03060
gift_sack,santa_sack,toy_sack<object @blob %cloth ~soft s4 m3 #d03030 #f8f8f8
paper_lantern,chinese_lantern<object @ball %paper +glowing +party s3 m1 #d03030 #f0d040
banner,pennant,bunting<object @slab %cloth +party s4 m1 #e04080 #4080e0 #f0d040
ice_sculpture<object @creature %ice !ice ~slippery ~brittle +cold s4 m4 #c0e8ff
# ── more toys and games ──
toy_dinosaur,rubber_dino<toy @creature %rubber ~soft s3 m1 #40a040
toy_dragon,plush_dragon<toy @creature %cloth ~soft ~fluffy s3 m1 #a040c0 #40c0a0
toy_horse,hobby_horse<toy @creature %wood s4 m2 #c09060
toy_castle,play_castle<toy @box %plastic s4 m2 #e080c0 #f0d040
toy_blocks,alphabet_blocks,abc_blocks<toy @box %wood ~hard s2 m1 #e04040 #4080e0 #f0d040
toy_tank,toy_cannon<toy @box %plastic ~hard s2 m1 #5a8a4a
toy_plane,toy_airplane<toy @cone %plastic +flying s2 m1 #e04040 #f8f8f8
toy_gun_pop,pop_gun,cork_gun<toy @stick %plastic +loud +funny &pop s3 m1 #e04040 #f0d040
cap_pistol,cap_gun<toy @stick %plastic +loud +funny s2 m1 #404040 #e04040
bubble_wand,bubble_blower<toy @stick %plastic !water +floaty +cute s2 m1 #e060c0 #60c0f0
fortune_ball,eight_ball_toy<toy @ball %plastic +lucky s3 m2 #202020 #4060e0
lava_toy,wiggle_ball<toy @ball %goo +funny s2 m1 #a040e0
stress_ball,squeeze_ball<toy @ball %rubber ~soft s2 m1 #f0d040 #e04040
rubber_band_ball<toy @ball %rubber ~bouncy s2 m2 #d0a060
gooey_putty,toy_putty<toy @blob %goo ~sticky ~soft s2 m1 #f080c0
whirligig,windmill_toy<toy @disc +spinning +cute %paper s3 m1 #e04040 #4080e0 #f0d040
toy_sword_shield<toy @disc s4 m1 #c0c8d0 #d03030
hand_puppet<toy @creature %cloth ~soft +funny s3 m1 #e08040
string_puppet<toy @creature %wood +funny s3 m1 #e0b090 #4060a0
ventriloquist_dummy<toy @creature %wood +scary +funny s4 m2 #e0b090 #202020
scooter_toy<toy @box s3 m1 #e04080
virtual_pet,digital_pet<toy @box %plastic +cute +mechanical s2 m1 #e060a0 #f8f8f8
snow_toy,snow_shovel_toy<toy @stick %plastic s3 m1 #4080e0
sand_bucket_toy<toy @box %plastic s3 m1 #f0d040 #e04040
toy_cash_register<toy @box %plastic +loud s3 m2 #4080e0
dollhouse<toy @box %wood s5 m3 #e080c0
toy_kitchen,play_kitchen<toy @box %plastic s5 m3 #f080a0
whistle_toy,kazoo_toy<toy @stick %plastic +loud +musical +funny s2 m1 #f0d040
spinning_wheel_toy,color_wheel<toy @disc +spinning +dizzy s3 m1 #e04040 #4080e0 #f0d040
drawing_toy,sketch_pad_toy<toy @slab %plastic s3 m2 #d03030 #c0c8d0
# ── more sports and games ──
bowling_pin<sports_gear @cone %plastic ~hard s3 m2 #f8f8f8 #d03030
ten_pin<bowling_pin
cornhole_bag,beanbag<sports_gear @box %cloth ~soft s2 m2 #d03030 #4060a0
horseshoe_stake<sports_gear @stick %metal s3 m3 #606870
water_polo_ball<ball ~slippery s3 m1 #f0d040
handball,racquetball<ball s2 m1 #4060e0
squash_ball<ball ~-bouncy s1 m1 #202020 #f0d040
whiffle_ball,wiffle_ball<ball %plastic ~-bouncy s2 m1 #f8f8f8
field_hockey_ball<ball ~hard s2 m1 #f0e060
paintball<ball %goo ~brittle ~soft &splat s1 m1 #e04080 #40b0e0
snowball_toy<ball %ice ~soft &splat !ice s2 m1 #f8f8ff
gym_rope,battle_rope<sports_gear @stick %cloth s5 m3 #404040
resistance_band,exercise_band<sports_gear @ring %rubber +stretchy s3 m1 #e04040
bicycle_helmet_toy<sports_gear @blob s3 m1 #e04040
climbing_rope_gear<sports_gear @stick %cloth s5 m2 #e04080 #4080e0
ice_pick,climbing_axe<sports_gear @blade ~sharp %metal s3 m2 #c0c8d0 #e04040
fishing_rod_gear,angle_rod<sports_gear @stick s5 m1 %wood #8a5a30
bow_target_arrow<arrow_like s3 #f0d040
sumo_belt,sumo_mawashi<sports_gear @ring %cloth s3 m1 #3060a0
karate_belt,black_belt<sports_gear @stick %cloth +tough s3 m1 #202020
ping_pong_table<sports_gear @slab %wood s5 m4 #40a060 #f8f8f8
pool_table,billiard_table<sports_gear @slab %wood s5 m5 #20803a #8a5a30
foosball_table,table_football<sports_gear @box %wood s5 m4 #40a060
air_hockey_table<sports_gear @slab s5 m4 #4060e0
# ── more vehicles and aircraft ──
bulldozer_blade<vehicle @slab s5 m5 #f0b030
armored_truck,armoured_car<truck +tough m5 #606870
hearse<car +scary #202020
limo_stretch<limousine s5
camper,motorhome,rv<van s5 m5 #f8f8f8 #3a8a3a
gokart_racer<go_kart +fast
skid_steer<excavator s4
road_grader<bulldozer
street_sweeper<truck +slow #f0b030
mail_truck,delivery_van<van #f8f8f8 #3060a0
food_truck<truck +cute #f0b030 #d03030
trailer,caravan<vehicle s5 m4 -loud -mechanical #f8f8f8
lawn_tractor<tractor s4 #3a8a3a
rocket_sled<sled +fast +loud !fire
bobsled<sled s5 m4 +fast %metal #d03030
pedal_boat,paddle_boat<boat s4 m3 -loud #f0d040 #e04080
banana_boat<boat s5 %rubber ~soft +floaty +funny #f0d040
rubber_dinghy_raft<raft %rubber ~soft
air_balloon_basket<aircraft @box %plant s3 m3 #c09060
rocket_plane<plane +fast +loud !fire
crop_sprayer<biplane
flying_carpet_ride<aircraft @slab %cloth +floaty #c03060
spy_plane<plane +fast #202020
seaplane,floatplane<plane !water #f8f8f8 #e04040
air_taxi,flying_taxi<aircraft +fast #f0d040
# ── more weapons ──
broadsword_great<longsword
pirate_sword<cutlass +scary
dueling_pistol_ball<musket_ball
wooden_sword,practice_sword<sword %wood ~-sharp ~-hard #c09060
wooden_club,tree_branch_club<club %wood #8a5a30
spiked_club,nail_bat,barbed_bat<club ~spiky #8a5a30 #a0a8b0
battle_fan,war_fan<blade_weapon @disc s3 m1 >swing #c03030 #f0d040
kris,wavy_dagger<dagger @blade #c0c8d0
boomerang_blade,glaive_boomerang<chakram +returning
throwing_axe<axe >throw +spinning s3
tomahawk_throw<throwing_axe
war_pick,pickaxe_weapon<blunt_weapon ~sharp s4 m4 #606870
pitchfork_weapon,trident_fork<spear ~spiky s5 #606870
sword_cane,cane_sword<sword s4 m2 #202020 #c0c8d0
iron_fist,spiked_gauntlet_weapon<blunt_weapon @ball ~spiky s2 m3 #606870
spiked_shield<shield ~spiky #606870
fire_shield<shield !fire +hot #e06020
ice_shield<shield !ice %ice +cold #a0e0ff
pot_lid_shield,lid_shield<shield %metal s3 m1 #c0c8d0
trash_can_lid<shield %metal s3 m1 #909aa0
rubber_bullet<bullet %rubber ~soft ~bouncy #e04040
gold_bullet,silver_bullet<bullet +valuable #f0d040 #c0c8d0
ice_arrow,frost_arrow<arrow !ice +cold %ice #a0e0ff
poison_arrow<arrow !poison +toxic #40a040
exploding_arrow,bomb_arrow<arrow +explosive &blast #d03030
glitter_arrow,party_arrow<arrow +party #e060e0
water_arrow<arrow !water &splash #4080e0
lightning_bolt_arrow<arrow !shock +glowing #f0e040
silver_dart,golden_dart<dart +valuable #f0d040
tranquilizer_dart,sleep_dart<dart +sleepy #4080e0
harpoon_gun_bolt<harpoon
# ── more explosives and gadgets ──
mini_nuke,suitcase_nuke,tactical_nuke<nuke s4 m4
pipe_bomb_toy,pop_rock_bomb<firecracker +party
bottle_rocket,roman_candle<fireworks s2
firework_shell,aerial_shell<fireworks @ball s3 m2
sparkler_bundle<sparkler +swarm
snap_pop,throwdown,bang_snap<firecracker +loud s1 #f8f8f0
whiz_bang,screamer_rocket<rocket +loud $whoosh
bunker_buster,megabomb<bomb s5 m5 &blast
land_torpedo<torpedo
dud_bomb,fake_bomb,cartoon_bomb<bomb +funny +scary ~-hard #202020 #f0d040
sticky_bomb,limpet_charge<bomb ~sticky >trap
frag_mine<bomb >trap
tear_gas_canister,gas_grenade<explosive_thing @cone +smoky +gross >throw s2 m1 #8a9a60
fart_bomb,gas_bomb<stink_bomb +funny !stink
`;
