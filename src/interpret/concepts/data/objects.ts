// Objects: household, furniture, kitchenware, appliances, tools, office, containers, clothes, instruments, electronics, garden, junk.
export const NOUNS = `
# ── household objects ──
pillow<object @slab ~soft %cloth s3 m2 #f0f0f0 #c0d0e0
cushion,throw_pillow<pillow s3 #c04060 #e0c080
blanket<object @slab ~soft %cloth s4 m2 #c04040 #e0d0b0
quilt,duvet,comforter<blanket s4 #e0a0b0 #f0f0e0
sheet,bedsheet<blanket m1 #f8f8f8
lamp,desk_lamp<object s3 m2 %metal #e0c060 #f0f0e0
lampshade<object @cone %cloth ~soft s3 m1 #f0e0c0
lava_lamp<lamp @cone %glass !fire +glowing +hot +funny #e04080 #f0a020
night_light<lamp s1 m1 +glowing +cute #f0e0a0
chandelier<object s4 m4 %crystal +glowing +valuable ~brittle #f0e0a0 #ffffff
mirror,looking_glass<object @slab %glass ~brittle ~slippery s3 m2 #c0d8e0 #8a6a40
hand_mirror<mirror s2 m1
clock,wall_clock<object @disc s3 m2 +mechanical #f0f0e0 #303030
alarm_clock<clock s2 +loud +mechanical $honk #c04040 #e0e0e0
grandfather_clock<clock @box s5 m5 %wood +loud #6a3a1a #e0c060
cuckoo_clock<clock +funny +loud %wood #8a5a30 #e0c060
hourglass,sand_timer<object s3 m2 %glass ~brittle #e0d0a0 #8a5a30
sundial<object @disc %stone s4 m5 #a0a0a0
vase,flower_vase<object @drop %glass ~brittle s3 m2 #4080c0 #e0e0e0
ming_vase,antique_vase<vase s4 +valuable %crystal #e0e0f0 #2060a0
urn<vase %stone m3 #8a7a6a
candle<object @stick %goo !fire +flammable +glowing s2 m1 #f0e8c0 #f0a020
birthday_candle<candle s1 m1 +party #e04080 #40a0e0
candlestick,candleholder<object @stick %metal s3 m3 #d0b040
torch_light,tiki_torch<candle @stick %wood s4 m3 +hot #8a5a30 #f08020
lantern<object @box %metal !fire +glowing s3 m2 #a0a8b0 #f0c040
oil_lamp,genie_lamp<lantern @drop +valuable #d0b040
toilet,loo,throne,commode,john<object %stone ~hard ~slippery s4 m4 +gross +funny #f0f0f0 #c0d0e0
bidet<toilet s3 m3
urinal<toilet s4 +gross #f0f0f0
toilet_seat<object @ring %plastic s3 m2 +gross #f0f0f0
toilet_paper,tp,loo_roll,bog_roll<object @ring %paper ~soft s2 m1 +funny #fafafa
paper_towel,kitchen_roll<toilet_paper %paper #f0f0f0
plunger,toilet_plunger<object @stick %rubber ~sticky +gross +funny s3 m2 #c04030 #8a5a30
toilet_brush<object @stick ~spiky +gross s3 m1 #f0f0f0 #8a7a4a
sponge,spongy<object @slab ~soft %goo +stretchy s2 m1 #f0d040 #50a050
scrub_brush,scrubber<object @slab ~spiky s2 m1 #c09060 #4060a0
soap_dish<object @disc %plastic s2 m1 #e0e0e0
soap_dispenser<container @drop %plastic s2 m2 #f0f0f0 #80c0e0
broom,sweeping_broom<object @stick %wood ~rough s4 m2 #c09040 #8a5a30 >swing
dustpan<object @slab %plastic s3 m1 #e04040
mop<object @stick ~soft ~sticky s5 m3 %cloth #e0e0e0 #8a5a30 >swing
feather_duster,duster<object @stick ~fluffy ~soft s4 m1 #e04080 #f0f0f0
dustbin,trash_can,garbage_can,bin,wastebasket,rubbish_bin<container @drop %metal ~hard +smelly s4 m3 #8a8a8a #404040
recycling_bin<trash_can %plastic #40a050 #3060c0
laundry_basket,hamper<container @drop ~soft %plant s4 m2 #c09060
clothesline<object @stick %cloth s5 m1 #f0f0f0
clothespin,clothes_peg<object @stick %wood s1 m1 #c09060
coat_hanger,hanger<object @ring %metal ~sharp s3 m1 #a0a8b0
clothes_iron<object @box %metal +hot ~hard s3 m3 #a0a8b0 #4060c0
ironing_board<furniture @slab %metal s4 m2 #4060a0
umbrella,brolly<object @cone %cloth ~soft s4 m1 #e04040 #4060a0 >swing
parasol<umbrella s4 #f0a0c0 #ffffff
doormat,welcome_mat<object @slab ~rough %plant s3 m2 #8a6a40
rug,carpet,area_rug<object @slab %cloth ~soft ~fluffy s4 m3 #a04040 #e0c080
magic_carpet<rug +flying +floaty !magic +funny #6040a0 #e0c040
curtain,drape<object @slab %cloth ~soft s5 m2 #a04060 #e0c0a0
shower_curtain<curtain %plastic ~slippery #80c0e0
blinds,venetian_blind<object @slab %plastic s5 m2 #e0e0d0
wallpaper<object @slab %paper s5 m1 #e0c080 #80a0c0
picture_frame,frame<object @box %wood ~hard s3 m2 #8a5a30 #e0c060
painting,canvas_painting<picture_frame %cloth s4 +valuable #4060a0 #e0a040
portrait<painting
poster<object @slab %paper s4 m1 #e04040 #4060c0
trophy,cup_trophy<object @drop %metal +valuable +glowing s3 m3 #ffd040
medal<trophy @disc s1 m1 #ffd040 #c04040
statue,figurine<object %stone ~hard s4 m5 #a0a0a0
bust<statue s4 m4 #e0e0e0
globe_light<lamp @ball %glass +glowing s3 m2 #80c0e0
snow_globe<object @ball %glass ~brittle +glowing +cute s2 m2 #e0f0ff #c04040
music_box<object @box %wood +musical s2 m2 #8a5a30 #e0c060
jewelry_box<container %wood s2 m2 +valuable #8a3a2a
piggy_bank<container @ball %plastic +cute +funny ~brittle s2 m2 #f0a0b0
treasure_chest<container %wood +valuable +glowing s4 m4 #8a5a30 #e0c040
suitcase,luggage<container %plastic s4 m3 #4060a0 #303030
doorknob,door_handle<object @ball %metal ~hard s1 m2 #d0b040
door<object @slab %wood ~hard s5 m4 #8a5a30
trapdoor<door s4 #6a4a2a
window<object @slab %glass ~brittle ~slippery s5 m3 #c0e0f0
doorbell<object @disc %plastic +loud $chime s1 m1 #f0f0f0
key_hook,keyring<object @ring %metal s1 m1 #a0a8b0
mailbox,letterbox<container %metal s4 m3 #3060c0 #c04040
welcome_sign,sign<object @slab %wood s4 m2 #e0e0e0 #c04040
stop_sign<sign @disc %metal s4 m3 #d02020 #ffffff
traffic_cone<object @cone %plastic s4 m2 #f08020 #ffffff
fire_extinguisher<container @drop %metal ~hard s4 m3 !water #d02020
smoke_detector,smoke_alarm<object @disc %plastic +loud s2 m1 $honk #f0f0f0
bathroom_scale<object @slab %metal s3 m3 #a0a8b0 #303030
doll_house<toy @box %wood s4 m3 #e0a0c0
# ── furniture ──
chair<furniture s4 m3 ~hard
armchair,recliner<chair ~soft %cloth m4 #a06040 #e0c0a0
rocking_chair<chair +funny #8a5a30
office_chair,swivel_chair<chair %plastic +spinning #303030 #a0a8b0
folding_chair<chair %metal m2 #a0a8b0
high_chair<chair %plastic s4 #e0e0e0 #e04040
bean_bag<chair @blob ~soft %cloth +funny m3 #e04040 #4060c0
barstool<furniture s3 m2 #8a5a30
step_stool<stool s3 %plastic #e0e0e0
footstool,ottoman<stool ~soft %cloth #a04060
bench<furniture @slab s4 m4 #8a5a30
park_bench<bench %metal #2a6a3a #8a5a30
pew<bench s5 #6a3a1a
couch,sofa,settee,loveseat<furniture @slab ~soft %cloth s5 m4 #a05040 #e0c0a0
sectional<couch s5 m5
futon<couch m3 #4060a0
table<furniture @slab ~hard s4 m4 #8a5a30
coffee_table<table s3 m3 #6a4a2a
dining_table<table s5 m5
picnic_table<table s5 m5 #a07040
desk,writing_desk<table s4 m4 #6a4a2a
nightstand,bedside_table<table s3 m3 #8a5a30
bed,mattress<furniture @slab ~soft %cloth s5 m4 +sleepy #e0e0f0 #4060a0
bunk_bed<bed s5 m5 %wood
crib,cot<bed @box %wood s4 m3 #e0d0b0
hammock<bed @blob %cloth +stretchy +floaty m2 #e0c080 #4060a0
sleeping_bag<bed @stick %cloth ~soft s4 m2 #4060a0 #e04040
air_mattress<bed %rubber ~bouncy ~soft +floaty m2 #4060c0
waterbed<bed %rubber ~bouncy !water m5 #4060c0
drawer<container %wood s3 m3 #8a5a30
dresser,chest_of_drawers<furniture @box s5 m5 #8a5a30
wardrobe,armoire<furniture @box s5 m5 #6a3a1a
closet<wardrobe
bookshelf,bookcase,shelf<furniture @box s5 m4 #8a5a30
cabinet,cupboard<furniture @box s4 m4 #c09060
filing_cabinet<cabinet %metal m5 #a0a8b0
tv_stand<furniture @slab s4 m3 #303030
vanity,dressing_table<table s4 #e0d0c0
bathtub,tub,bath<furniture @box %stone ~slippery !water s5 m5 #f0f0f0
hot_tub<bathtub +hot s5 !water #80c0e0
sink,washbasin<furniture @box %stone ~slippery !water s4 m4 #f0f0f0
shower<furniture @box !water s5 m3 #c0e0f0
fireplace,hearth<furniture @box %stone !fire +hot s5 m5 #8a4a3a #f08020
chimney<fireplace @stick s5 #8a4a3a
mantel<furniture @slab %wood s4 m3 #8a5a30
throne_chair<chair +valuable s5 m4 #d0b040 #a02020
stairs,staircase<furniture @slab s5 m5 #8a5a30
ladder_shelf<shelf
# ── kitchenware ──
frying_pan,skillet,fry_pan,pan<kitchenware @disc %metal s3 m3 ~hard &clang +hot #303030 #606870 >swing
wok<frying_pan @blob s4
cast_iron_pan<frying_pan m4 #202020
saucepan,pot,cooking_pot,stockpot<kitchenware @drop s3 m3 &clang #a0a8b0 #202020
cauldron_pot<pot s4 m4 #202020
pressure_cooker<pot +loud !wind +explosive #a0a8b0
dutch_oven<pot m4 #d04030
kettle<kitchenware @drop +hot +loud !water s3 m3 $hiss #c0c8d0 #303030
teapot<kitchenware @drop %crystal ~brittle +hot s3 m2 #f0f0f0 #4080c0
spatula<kitchenware @blade %plastic s3 m1 #e04030
ladle<kitchenware @stick s3 m2 #a0a8b0 >swing
whisk<kitchenware @stick ~spiky s3 m1 #c0c8d0
rolling_pin<kitchenware @stick %wood s3 m3 &bonk ~hard #c09060 >swing
meat_tenderizer<kitchenware @stick s3 m3 &bonk #a0a8b0
potato_masher,masher<kitchenware @stick s3 m2 #a0a8b0
tongs<kitchenware @stick s3 m1 #a0a8b0
colander,strainer<kitchenware @blob s3 m2 #c0c8d0
sieve<colander s2 m1
grater,cheese_grater<kitchenware @box ~sharp ~rough s3 m2 #c0c8d0
peeler,vegetable_peeler<kitchenware @blade ~sharp s2 m1 #c0c8d0 #e08030
can_opener,tin_opener<kitchenware s2 m2 ~sharp #a0a8b0
bottle_opener<kitchenware s1 m1 #a0a8b0
corkscrew<kitchenware @stick ~sharp s2 m1 #a0a8b0
cookie_cutter<kitchenware @ring s1 m1 ~sharp #c0c8d0
baking_tray,baking_sheet,cookie_sheet<kitchenware @slab s4 m2 #a0a8b0
muffin_tin<baking_tray s3
cake_pan<kitchenware @disc s3 m2 #a0a8b0
casserole_dish<kitchenware @disc %glass ~brittle s3 m3 #f0f0f0
mixing_bowl<kitchenware @drop %metal s3 m2 #c0c8d0
bowl<kitchenware @drop %crystal ~brittle s2 m2 #f0f0f0 #4080c0
soup_bowl<bowl s2
salad_bowl<bowl %wood s4 #c09060
fish_bowl<bowl @ball %glass s3 !water #c0e0f0
punch_bowl<bowl s4 +party #e04080
dog_bowl<bowl %plastic s3 #4060c0
fork<kitchenware @stick ~sharp s2 m1 #c0c8d0
pitchfork<tool @stick ~sharp s5 m3 %wood #8a5a30 #a0a8b0
trident<pitchfork +scary #a0a8b0
spork<fork +funny
knife,kitchen_knife,chef_knife,butcher_knife<kitchenware @blade ~sharp s3 m2 #c0c8d0 #303030
butter_knife<kitchen_knife ~-sharp s2
cleaver<kitchen_knife m3 +scary
steak_knife<kitchen_knife s2
bread_knife<kitchen_knife s3 ~rough
spoon,tablespoon,teaspoon<kitchenware @disc s2 m1 #c0c8d0
wooden_spoon<spoon @stick %wood s3 #c09060
chopsticks<kitchenware @stick %wood s2 m1 #c09060
straw_drinking,drinking_straw<kitchenware @stick %plastic s2 m1 #e04080
toothpick<kitchenware @stick %wood ~sharp s1 m1 #e0c080
skewer<kitchenware @stick ~sharp s2 m1 #a0a8b0
plate,dish_plate,dinner_plate<kitchenware @disc %crystal ~brittle s3 m2 #f0f0f0 #4080c0
saucer<plate s2
paper_plate<plate %paper ~-brittle ~soft #f0f0f0
platter,serving_tray<plate s4 #c0c8d0
tray,cafeteria_tray<kitchenware @slab %plastic s4 m2 #c09060
coffee_mug<kitchenware @drop %crystal ~brittle s2 m2 #f0f0f0 #c04040
teacup<mug ~brittle +cute s2 #f0e0f0 #e080c0
cup,drinking_cup<kitchenware @drop %plastic s2 m1 #e04040
paper_cup<cup %paper ~soft #f0f0f0
glass_cup,drinking_glass,tumbler<kitchenware @drop %glass ~brittle s2 m1 #e0f0f8
wine_glass<glass_cup +valuable s2 #e0f0f8
shot_glass<glass_cup s1
champagne_flute<wine_glass
goblet,chalice<wine_glass %metal ~-brittle +valuable #ffd040
thermos<kitchenware @stick %metal ~hard s3 m2 #4060a0
lunchbox<container @box %plastic s3 m2 #e04040 #4060c0
food_container<container @box %plastic s3 m2 #e0f0f8
blender,smoothie_maker<appliance @drop +loud +spinning s4 m3 #e0e0e0 #303030
food_processor<blender
mixer,stand_mixer<appliance +spinning s4 m4 #c04040
hand_mixer<mixer s3 m2
cutting_board,chopping_board<kitchenware @slab %wood s4 m2 #c09060
oven_mitt,pot_holder<kitchenware @slab %cloth ~soft s2 m1 #c04040 #e0c060
apron<clothing @slab s3 m1 #f0f0f0 #c04040
chef_hat,toque<hat @drop s3 m1 #fafafa
salt_shaker,pepper_shaker,shaker<container @drop %glass s2 m1 #f0f0f0
pepper_mill,pepper_grinder<container @stick %wood s3 m1 #6a4a2a
spice_rack<furniture @box s3 m2 #8a5a30
cookie_jar<jar +funny s3 #e0a040
ice_cube_tray<kitchenware @slab %plastic s3 m1 #80c0e0
pizza_cutter<kitchenware @disc ~sharp s2 m1 #a0a8b0
measuring_cup<cup %glass s2 #e0f0f8
measuring_spoon<spoon s1
nutcracker<kitchenware s2 m2 #a0a8b0
garlic_press<kitchenware s2 m2 #a0a8b0
egg_timer<object @ball s2 m1 #f0f0e0
oven,stove,cooker,range<appliance @box +hot !fire s5 m5 #303030 #a0a8b0
# ── appliances ──
toaster<appliance @box s3 m3 +hot #c0c8d0 #303030
toaster_oven<toaster s3
microwave,microwave_oven<appliance @box +loud +hot !radiation s4 m4 #303030 #a0a8b0
fridge,refrigerator<appliance @box +cold !ice s5 m5 #f0f0f0 #a0a8b0
freezer<fridge +cold !ice #c0e0f0
dishwasher<appliance @box s5 m5 !water #a0a8b0
washing_machine,washer,clothes_washer<appliance @box +loud +spinning !water s5 m5 #f0f0f0 #4060c0
dryer,clothes_dryer<appliance @box +loud +spinning +hot s5 m5 #f0f0f0
vacuum,vacuum_cleaner<appliance @stick +loud +magnetic s4 m3 #c04040 #303030
robot_vacuum<vacuum @disc s3 m2 +cute #303030 #40c0ff
fan,electric_fan<appliance !wind +spinning +loud s4 m2 #e0e0e0
ceiling_fan<fan s5 m3
desk_fan<fan s3
air_conditioner,ac<appliance @box +cold !wind +loud s4 m4 #f0f0f0
heater,space_heater<appliance @box +hot !fire s4 m3 #e04030
radiator<heater @slab m4 #e0e0e0
humidifier<appliance @drop !water s3 m2 #f0f0f0
hair_dryer,blow_dryer<appliance @stick !wind +hot +loud s3 m2 #e04080 #303030
curling_iron,hair_straightener<appliance @stick +hot s3 m1 #303030 #e04080
electric_razor<appliance @box +loud s2 m1 #4060a0
leaf_blower<appliance @stick !wind +loud s4 m3 #f0a020 #303030
snow_blower<leaf_blower @box s5 m5 !ice
coffee_maker,coffee_machine<appliance @box +hot !water s4 m3 #303030
espresso_machine<coffee_maker +loud
water_cooler<appliance @stick !water +cold s5 m4 #e0f0f8
ice_machine<appliance @box +cold !ice s4 m4
popcorn_machine<appliance @box +loud +party s5 m4 #e04040 #f0e0a0
slot_machine<appliance @box +loud +lucky +valuable s5 m5 #d02020 #ffd040
vending_machine<appliance @box +loud s5 m5 #e04040 #4060c0
arcade_machine,arcade_cabinet<appliance @box +loud +glowing +funny s5 m5 #4060c0 #e040a0
jukebox<appliance @box +loud +musical +glowing s5 m5 #e04060 #f0c040
cash_register<appliance @box +loud s3 m4 #a0a8b0
photocopier,copy_machine<appliance @box s5 m5 #e0e0e0
printer<appliance @box +loud s4 m3 #e0e0e0
generator<appliance @box +loud !shock s4 m5 #e04030 #303030
air_fryer<appliance @drop +hot s3 m3 #303030
sewing_machine<appliance @box +loud ~sharp s3 m3 #e0e0e0 #4060a0
elevator,lift<appliance @box s5 m5 +mechanical #a0a8b0
escalator<appliance @slab s5 m5 %metal #a0a8b0
treadmill<appliance @slab s5 m5 +loud #303030
power_outlet,socket<object @box %plastic !shock s1 m1 #f0f0f0
extension_cord<object @stick !shock %rubber s4 m2 #f0a020
plug<object @box !shock %plastic s1 m1 #303030
# ── tools ──
hammer,claw_hammer<tool @stick ~hard m4 &bonk %wood #a0a8b0 #8a5a30
sledgehammer<hammer s4 m5 #a0a8b0 >swing
mallet_wood<hammer %wood m3 #c09060
gavel<hammer s2 %wood #8a5a30
jackhammer<hammer +loud !wind s5 m5 #f0a020
wrench,spanner<tool @stick s3 m3 &clang #a0a8b0 >swing
monkey_wrench<wrench +funny
allen_key<wrench s1 m1
screwdriver<tool @stick s3 m2 ~sharp #e04030 #a0a8b0
saw,handsaw,hacksaw<tool @blade ~sharp ~rough s4 m2 #a0a8b0 #8a5a30
chainsaw<tool @stick +loud ~sharp +scary +spinning s4 m4 #f0a020 #303030
circular_saw,buzzsaw<chainsaw @disc s3
drill,power_drill<tool @stick +loud +spinning ~sharp s3 m3 #e0a020 #303030
jackdrill<drill s5 +loud
nail<tool @stick ~sharp s1 m1 #a0a8b0
screw<tool @stick ~sharp ~rough s1 m1 +spinning #a0a8b0
bolt<tool @stick s1 m1 ~rough #a0a8b0
hex_nut,nut_hardware<tool @ring s1 m1 #a0a8b0
washer_ring<tool @ring s1 m1
thumbtack,pushpin,drawing_pin<tool @cone ~sharp s1 m1 #e04040
tack<thumbtack
rivet<tool s1 m1
magnet,horseshoe_magnet<tool @ring +magnetic s2 m2 #d02020 #a0a8b0
fridge_magnet<magnet @disc s1 +cute
electromagnet<magnet !shock +glowing
rope,cord<tool @stick %cloth s4 m2 ~rough #c0a070
lasso<rope @ring +returning s4
jump_rope,skipping_rope<rope s4 +funny #e04040
tightrope<rope s5
chain,metal_chain<tool @stick %metal s4 m3 ~hard #a0a8b0
ball_and_chain<chain @ball s4 m5 #303030
anchor<tool %metal s4 m5 ~hard #303030
ladder,stepladder<tool @slab %metal s5 m3 #a0a8b0 #f0a020
shovel,spade<tool @blade %metal s4 m3 ~sharp &clang #a0a8b0 #8a5a30 >swing
snow_shovel<shovel %plastic #4060c0
pickaxe,pick<tool @stick %metal s4 m4 ~sharp #a0a8b0 #8a5a30
axe,hatchet<tool @blade %metal s4 m4 ~sharp +scary #a0a8b0 #8a5a30
rake,garden_rake<tool @stick ~spiky s5 m2 #a0a8b0 #8a5a30 >swing
hoe<rake @blade ~sharp
sickle,scythe<tool @blade ~sharp +scary s5 m3 #a0a8b0 #8a5a30
pliers,plier<tool s3 m2 #a0a8b0 #e04030
wire_cutters<pliers ~sharp
crowbar<tool @stick s4 m4 #a0a8b0 #d02020 >swing
tape,duct_tape,sticky_tape<tool @ring ~sticky %plastic s2 m1 #a0a8b0 #f0f0e0
masking_tape<tape #e0d0a0
staple_gun<tool @box ~sharp +loud s3 m2 #303030 #e0a020
nail_gun<staple_gun +loud
glue_gun<tool @box +hot ~sticky s3 m2 #e0a020
paintbrush<tool @stick ~soft s3 m1 #8a5a30 #e04040
paint_roller<tool @stick s3 m2 #e0e0e0
paint_bucket<bucket %liquid s4 m4 #e04040
paint_can<container @drop %metal s3 m3 #e04040
spray_paint,graffiti_can<paint_can +loud $hiss #e04080
measuring_tape,tape_measure<tool @disc %metal s2 m1 #e0c020
level_tool,spirit_level<tool @slab s3 m2 #e0c020
workbench<furniture @slab s5 m5 #8a5a30
toolbox<container @box %metal s4 m4 #d02020
file_tool<tool @blade ~rough s3 m2
chisel<tool @blade ~sharp s3 m2 #a0a8b0
blowtorch,welding_torch<tool @stick !fire +hot s3 m3 #f0a020
soldering_iron<tool @stick +hot s3 m1
lever<tool @stick s4 m3
pulley<tool @disc s3 m3 #a0a8b0
winch<tool s4 m4 #303030
jack,car_jack<tool s3 m4 #f0a020
wheelbarrow<container @box %metal s5 m4 #4060c0 #303030
wrecking_ball<ball %metal s5 m5 ~hard #303030
shears,garden_shears<tool @blade ~sharp s3 m2 #e04030
hedge_trimmer<shears +loud s4 m3
magnifying_glass<tool @ring %glass s3 m1 #a0a8b0 #c0e0f0
telescope<tool @stick s5 m3 #a0a8b0
microscope<tool s4 m3 #303030
binoculars<tool s3 m2 #303030
compass<tool @disc s2 m1 #a0a8b0 #d02020
funnel<tool @cone %plastic s2 m1 #e0e0e0
bellows<tool @box %cloth !wind s4 m2 #8a5a30
pump,air_pump<tool @stick !wind s3 m2 #e04030
bike_pump<pump
# ── office & school ──
stapler<office_item @box %metal ~hard s2 m2 +loud #303030 #d02020
staple<office_item @stick %metal ~sharp s1 m1 #a0a8b0
paper_clip,paperclip<office_item @ring %metal +stretchy s1 m1 #a0a8b0
binder_clip<paper_clip @box %metal ~hard #303030
rubber_band<office_item @ring %rubber +stretchy s1 m1 +returning #e0c060
pencil<stationery %wood s2 m1 #e0c020 #e08090
mechanical_pencil<pencil %plastic #4060c0
colored_pencil<pencil #e04040
pen,ballpoint,biro<stationery %plastic s2 m1 #4060c0 #303030
fountain_pen<pen +valuable #303030
marker,felt_tip<stationery %plastic s2 m1 #e04040
highlighter<marker #f0f040
eraser,rubber_eraser<office_item @box %rubber ~soft ~bouncy s1 m1 #f0b0c0
pencil_sharpener<office_item @box ~sharp s1 m1 #a0a8b0
ruler<stationery @slab %plastic s3 m1 #f0e080
yardstick,meterstick<ruler @stick %wood s4
protractor<ruler @disc s2 %plastic #c0e0f0
compass_drawing<stationery ~sharp s2 %metal #a0a8b0
scissors,scissor<stationery ~sharp s3 m2 %metal #c0c8d0 #e04030
safety_scissors<scissors ~-sharp +cute #4060c0
paper,sheet_of_paper<office_item @slab %paper ~soft m1 s2 #fafafa
newspaper<paper s3 #e0e0d0 #303030
cardboard<office_item @slab %paper ~hard s3 m1 #c09060
construction_paper<paper #e04040 #4060c0
wrapping_paper,gift_wrap<paper s4 +party #e04040 #40a050
paper_airplane,paper_plane<paper @cone +flying +floaty +funny s2 m1
paper_ball,crumpled_paper<paper @ball
homework,worksheet,assignment,essay,report_card,test_paper,exam,quiz_sheet<paper #f4f4ec #3050c0
origami<paper +cute
envelope<office_item @slab %paper s2 m1 #f8f8f0
letter,mail<envelope #f0f0e0
postcard<office_item @slab %paper s1 m1 #80c0e0
sticky_note<office_item @slab %paper ~sticky s1 m1 #f0e040
folder,file_folder<office_item @slab %paper s3 m1 #e0c060
binder,ring_binder<folder ~hard %plastic s3 m2 #4060a0
notebook,notepad,jotter<office_item @slab %paper s3 m1 #4060a0 #f0f0e0
diary,journal<notebook #a04060
book,hardcover<office_item @slab ~hard s3 m2 #8a3a2a #e0c080
textbook<book s4 m3 #4060a0
dictionary<book s4 m3 #8a5a30
comic_book<book ~soft s3 m1 #e04040
magazine<book ~soft s3 m1 #e04080
encyclopedia<book s4 m4
spellbook<book !magic +glowing #6040a0
calendar<office_item @slab %paper s3 m1 #f0f0f0
calculator<office_item @slab %plastic +mechanical s2 m1 #303030 #a0c0a0
abacus<office_item @box %wood s3 m2 #8a5a30
globe<office_item @ball %plastic s3 m2 #4080c0 #50a050
map,world_map<office_item @slab %paper s4 m1 #e0d0a0 #4080c0
treasure_map<map +valuable #e0c080
backpack,rucksack,knapsack,schoolbag<container @box %cloth ~soft s4 m2 #4060a0 #e04040
briefcase,attache_case<container @box %plastic s3 m3 #303030
chalkboard,blackboard<office_item @slab ~hard s5 m3 #2a3a2a
whiteboard<chalkboard #f0f0f0
crayon<stationery @stick %goo s1 m1 ~soft #e04040
paint_set,watercolors<stationery @box s2 m1 #e04040 #4060c0
glue_stick<stationery @stick ~sticky s2 m1 #f0f0f0 #4060c0
glue_bottle<stationery @drop ~sticky s2 m1 #f0f0f0 #f0a020
confetti<paper @cloud +party s1 m1 #e04040 #40a0e0
laminator<appliance @box s4 m3
desk_organizer<container s3
pencil_case<container @stick %cloth s2 m1 #e04080
lunch_bag<container @box %paper s2 m1 #c09060
ink_bottle<container @drop %glass ~brittle !dark s2 m1 #202040
inkwell<ink
flashcard<paper s1
report_card<paper +scary
diploma<paper @stick s3 +valuable #f0e0c0
clipboard<office_item @slab %wood ~hard s3 m1 #8a5a30
bulletin_board,corkboard<office_item @slab ~rough s4 m2 #c09060
overhead_projector<electronic @box s4 m3 #a0a8b0
rubber_stamp<office_item s2 m1 %rubber #e04040
name_tag<office_item @slab s1
badge_id,id_card<office_item @slab %plastic s1 #f0f0f0
business_card<paper s1
ticket,raffle_ticket<paper s1 +lucky #e04040
lottery_ticket<ticket +lucky +valuable
check_paper,receipt<paper @stick s2
dollar_bill,banknote,cash,money<paper s1 m1 +valuable #50a050
bookmark<paper @slab s1
# ── containers ──
box,cardboard_box,carton<container @box %paper ~soft s4 m2 #c09060
shoebox<box s3 m1
pizza_box<box @slab s4 #c09060 #e04030
gift_box,present,gift<box +party +cute #e04040 #40a050
mystery_box<box +cursed
bucket,pail<container @drop %plastic s3 m2 #4060c0
metal_bucket<bucket %metal ~hard #a0a8b0
sand_bucket<bucket +cute #f0a020
ice_bucket<bucket +cold !ice
barrel,keg,cask<container @drop %wood ~hard s5 m5 #8a5a30
oil_drum<barrel %metal !fire +flammable #4060a0
toxic_barrel<barrel +toxic +gross !poison #60c040
jar,mason_jar,jam_jar<container @drop %glass ~brittle s2 m2 #e0f0f8
bell_jar<jar @cone s3
jar_of_pickles<jar +sour +gross
bag,sack,carrier_bag<container @blob %cloth ~soft s3 m1 #c0a070
paper_bag<bag %paper #c09060
plastic_bag<bag %plastic ~slippery +floaty #f0f0f0
grocery_bag<bag s4
burlap_sack<sack ~rough s4 #c0a070
tote_bag<bag %cloth #f0e0c0
handbag,purse<bag s3 +valuable #a04060
wallet<container @slab %cloth ~soft s2 m1 #6a3a1a
zip_lock_bag<plastic_bag s2
crate,wooden_crate<container @box %wood ~hard s4 m3 #a07040
basket,wicker_basket<container @drop %plant ~rough s4 m2 #c09060
picnic_basket<basket +cute s4 #c09060 #c04040
easter_basket<basket +cute +party
cooler,ice_chest<container @box %plastic +cold !ice s4 m3 #4060c0 #f0f0f0
plastic_bottle,pet_bottle,water_bottle<container @drop %plastic s3 m1 #c0e0f0
glass_bottle<container @drop %glass ~brittle s3 m2 #50a050
wine_bottle<glass_bottle s4 #3a6a3a
beer_bottle<glass_bottle #8a5a20
milk_bottle<glass_bottle #f0f0f0
message_in_a_bottle<glass_bottle +valuable
squeeze_bottle<plastic_bottle ~soft $squeak
perfume_bottle<glass_bottle s2 +smelly +valuable #e0a0c0
canteen<container @drop %metal s3 m2 #6a7a4a
flask,hip_flask<container @slab %metal s2 m2 #a0a8b0
test_tube<container @stick %glass ~brittle s2 m1 #c0e0f0
beaker<container @drop %glass ~brittle s2 m1 #c0e0f0
bottle_cap<object @disc %metal s1 m1 #d0b040
tin_can,can,soup_can<container @drop %metal ~hard &clang s2 m2 #a0a8b0 #d02020
soda_can,pop_can<tin_can #d02020
paint_tin<tin_can
coffin_box,casket<container @box %wood s5 m4 #4a2a1a
pot_lid,lid<object @disc %metal s3 m1 &clang #a0a8b0
sandbag<bag @blob ~soft m5 %dirt #c0a070
duffel_bag<bag s4 m2 #4a5a3a
cookie_tin<tin_can @disc s3 #d02020
tub_plastic<container @drop %plastic s3 m2 #e0e0e0
water_tank<container @drop %metal !water s5 m5 #a0a8b0
gas_can,jerrycan<container @box %plastic +flammable !fire +smelly s3 m3 #d02020
propane_tank<container @drop %metal +explosive !fire s4 m4 #e0e0e0
cardboard_tube<container @stick %paper s3 m1 #c09060
packing_peanuts<paper @cloud ~soft +floaty s1 m1 #f0f0f0
# ── clothes ──
sock,socks<clothing @stick s2 m1 +smelly +funny #f0f0f0 #4060c0
dirty_sock,stinky_sock<sock +gross !stink #8a8a60
shirt,tshirt,t_shirt,top,blouse<clothing @slab s3 m1 #4060c0
polo_shirt<shirt #e04040
tank_top<shirt s2
hoodie,sweatshirt<shirt ~fluffy ~soft s4 m2 #606060
sweater,jumper,pullover,cardigan<shirt ~fluffy ~soft m2 #c04040
ugly_sweater<sweater +funny +party #e04040 #50a050
jersey<shirt #d02020 #ffffff
pants,trousers,slacks<clothing @slab s4 m2 #4060a0
jeans,denim_pants<pants #3050a0
shorts<pants s3
sweatpants<pants ~soft
overalls,dungarees<pants #4060c0
leggings<pants
skirt,miniskirt<clothing @cone s3 #e080a0
tutu<skirt +funny +cute #f0a0c0
kilt<skirt #4060a0 #50a050
underwear,undies,underpants,briefs,boxers,knickers,tighty_whities<clothing s2 m1 +funny +gross #f0f0f0
thong,granny_panties<underwear +funny
scarf<clothing @stick ~soft ~fluffy s4 #c04040
bandana<scarf @slab s2 #d02020
tie,necktie<clothing @stick s3 m1 #c04040
bow_tie<tie @blob s2 +funny #303030
cape,cloak<clothing @slab s4 m1 #c02020
superhero_cape<cape +flying #d02020
dress,gown<clothing @cone s4 m2 #e080a0
wedding_dress<dress +valuable s4 #fafafa
ball_gown<dress +valuable #6040a0
robe,bathrobe<clothing @slab ~soft ~fluffy s4 m2 #f0f0f0
lab_coat<robe #fafafa
coat,overcoat,jacket,parka,anorak<clothing @slab s4 m2 #4a5a6a
raincoat,poncho<coat %plastic ~slippery !water #f0d040
trench_coat<coat #c0a070
fur_coat<coat ~fluffy %flesh +valuable #8a5a3a
leather_jacket<coat %cloth ~hard #202020
life_jacket,life_vest<coat +floaty !water #f08020
bulletproof_vest<coat ~hard +tough %metal #303030
vest,waistcoat<coat s3
suit,tuxedo<clothing @slab s4 m2 +valuable #202040
pajamas,pyjamas,pjs<clothing @slab ~soft +sleepy s4 #80a0e0
nightgown<pajamas @cone
swimsuit,bathing_suit,trunks,bikini<clothing s2 m1 !water #e04080
wetsuit<swimsuit s4 %rubber ~slippery #202020
costume,fancy_dress<clothing s4 +funny +party #e04080
onesie<pajamas +cute
chicken_suit<costume +funny #f0f0f0
mascot_suit<costume s5 +funny
uniform<clothing @slab s4 #4060a0
space_suit,spacesuit<clothing s5 m3 %cloth ~hard #f0f0f0
winter_glove,gloves_cloth<clothing @stick s2 ~soft ~fluffy #c04040
oven_glove<winter_glove +hot
rubber_glove<winter_glove %rubber ~slippery #f0d040
boxing_glove<winter_glove ~soft ~hard s3 m2 &bonk #d02020
baseball_glove<winter_glove %cloth s3 #8a5a30
latex_glove<rubber_glove #f0f0f0
belt<clothing @stick %cloth ~hard s3 m1 #6a3a1a
suspenders<belt +stretchy
utility_belt<belt s3 m2
wrestling_belt<belt +valuable s3 m2 #ffd040
cummerbund<belt
mask<clothing @slab ~hard s2 m1 #e0e0e0
gas_mask<mask s3 +scary #4a5a3a
ski_mask<mask %cloth #303030
masquerade_mask<mask +party #6040a0 #ffd040
halloween_mask<mask +scary +party
goggles,swim_goggles<clothing @ring %plastic s2 m1 #4080c0
sunglasses,shades<clothing @ring %plastic s2 m1 +funny #202020
glasses,eyeglasses,spectacles<clothing @ring %glass ~brittle s2 m1 #202020 #c0e0f0
monocle<glasses s1 +funny +valuable
three_d_glasses<glasses +funny #e04040 #4060c0
fake_mustache,fake_moustache<clothing @blob ~fluffy s1 +funny #4a2a1a
clown_nose<object @ball %rubber s1 +funny #d02020
red_clown_nose<clown_nose
fake_nose,groucho_glasses<clown_nose
bib<clothing @slab s2 +cute #f0f0f0
loincloth<clothing s2 ~rough #a07040
toga<clothing @slab #f0f0f0
sari<clothing @slab #e04080
leg_warmers<clothing @stick s2 ~fluffy #e040a0
tights,stockings,pantyhose<clothing @stick +stretchy s2 #e0c0a0
fishnet_stockings<tights
shoulder_pads<clothing s3 ~soft
# ── footwear ──
boot,boot_shoe,rain_boot,wellington,wellies,gumboot<footwear @box ~hard s3 m3 #6a3a1a
cowboy_boot<boot ~sharp #8a5a30
hiking_boot<boot ~rough #6a4a2a
combat_boot<boot %metal m4 #303030
ski_boot<boot ~hard m4 #4060c0
snow_boot<boot ~fluffy #8a6a4a
rain_boots<boot %rubber !water #f0d040
sneaker,trainer,tennis_shoe,running_shoe,kicks<footwear %cloth ~soft s3 m2 #f0f0f0 #e04040
high_top<sneaker s3
shoe,dress_shoe,loafer,oxford<footwear ~hard %rubber #303030
sandal<footwear @slab ~soft %rubber s2 #8a5a30
flip_flop,flipflop,thong_sandal<sandal +funny $squeak #e04080
clog<footwear %rubber +funny s3 #40a050
wooden_clog<clog %wood ~hard #c09060
high_heel,stiletto,pump_shoe,heels<footwear ~sharp s2 m2 #d02040
ballet_shoe,pointe_shoe<footwear ~soft s2 m1 #f0b0c0
tap_shoe<footwear +loud &clang #303030
roller_skate<footwear +fast %metal s3 m3 #f0a0c0
ice_skate<footwear ~sharp +fast %metal s3 m3 #f0f0f0
slipper,house_slipper<footwear ~soft ~fluffy s3 m1 #c0a0e0
bunny_slipper<slipper +cute #f0b0c0
moccasin<slipper ~soft #c09060
flippers,swim_fins,fins<footwear @slab %rubber s3 m1 !water +swimming #40a0e0
snowshoe<footwear @disc s4 m2 #c09060
horseshoe<object @ring %metal ~hard +lucky s2 m3 #a0a8b0
shoelace,bootlace<object @stick %cloth s2 m1 #f0f0f0
insole<object @slab %cloth ~soft s2 m1 +smelly
spurs<footwear @ring %metal ~sharp s1 m1 #d0b040
stinky_shoe<shoe +smelly +gross !stink #8a7a4a
# ── hats ──
top_hat,topper<hat @drop s3 m1 +funny +valuable #202020
cowboy_hat<hat @disc s3 #8a5a30
crown,tiara,diadem<hat @ring %metal +valuable +glowing s2 m2 #ffd040 #d02040
paper_crown<crown %paper -valuable #e04040
helmet,hardhat,hard_hat<hat @ball %metal ~hard +tough s3 m3 &clang #f0c020
football_helmet,bike_helmet<helmet %plastic #4060c0
viking_helmet<helmet +scary #8a8a8a #f0e0c0
knight_helmet<helmet %metal m4 #a0a8b0
construction_helmet<helmet #f0c020
beanie,bobble_hat,toque_wool,knit_cap<hat @ball ~soft ~fluffy %cloth #c04040
baseball_cap,cap,snapback<hat @disc s2 #4060c0
sombrero<hat @disc s4 +funny #e0c060 #d02040
sun_hat,straw_hat<hat @disc %plant s3 #e0c080
bucket_hat<hat s3 #8a9a5a
beret<hat @disc ~soft s3 #c02020
fedora<hat s3 #4a3a2a
bowler_hat,derby<hat @ball #202020
fez<hat @cone +funny #c02020
witch_hat,wizard_hat<hat @cone !magic s4 +scary #4a2a6a #e0c040
santa_hat<hat @cone +party ~fluffy #d02020 #ffffff
party_hat<hat @cone +party +funny s2 #e04080 #40a0e0
dunce_cap<hat @cone +funny #f0f0e0
propeller_hat<hat +funny +spinning #e04040 #4060c0
pirate_hat<hat +scary #202020
chef_toque<chef_hat
nurse_cap<hat
hood<hat ~soft s4 #303030
turban<hat @ball ~soft s3 #f0f0f0
headband<hat @ring ~soft +stretchy s1 #e04040
sweatband<headband
hairband<headband ~hard s1 #e04080
hair_bow<object @blob s1 +cute #e04080
earmuffs<hat @ring ~fluffy ~soft s2 #c04040
shower_cap<hat ~slippery %plastic #80c0e0
# ── jewelry ──
ring_jewel,wedding_ring,diamond_ring<jewelry @ring s1 m1 #ffd040 #80e0f0
signet_ring<ring_jewel
necklace,pendant,chain_necklace<jewelry @ring s2 m1 #ffd040
pearl_necklace<necklace #f8f0e0
bracelet,bangle,cuff<jewelry @ring s1 m1 #c0c8d0
charm_bracelet<bracelet +cute
anklet<bracelet s1
earring,stud,hoop_earring<jewelry @ring s1 m1 #ffd040
watch,wristwatch<jewelry @disc +mechanical s2 m1 #a0a8b0 #303030
pocket_watch<watch @disc s2 #d0b040
smartwatch<watch %plastic +glowing #303030 #40c0ff
brooch<jewelry @disc s1
medallion<jewelry @disc s2 m2 +valuable
locket<jewelry @ball s1 +cute
dog_tags<jewelry @slab s1
gold_chain<necklace +valuable m2
bling<gold_chain +funny
cufflinks<jewelry s1
nose_ring<jewelry s1
amulet,talisman<jewelry !magic +lucky +glowing #40a080
rabbits_foot<amulet %flesh +lucky ~fluffy
four_leaf_clover_charm<amulet +lucky #3a9a3a
friendship_bracelet<bracelet +cute %cloth #e04080 #4060c0
class_ring<ring_jewel
mood_ring<ring_jewel +funny +glowing
# ── instruments ──
guitar,acoustic_guitar<instrument @slab s4 m3 %wood ~hard #c08040 #303030 >swing
electric_guitar<guitar +loud !shock #d02020
bass_guitar<guitar m4 +loud #202020
ukulele<guitar s3 m2 +cute
banjo<guitar @disc #c09060
mandolin,lute<guitar s3
drum,bass_drum<instrument @drop %wood +loud ~hard &bonk $thud s4 m3 #d02020 #f0f0f0
snare_drum<drum s3 &clang
drum_kit,drum_set<drum s5 m5
bongo<drum s2 m2
conga<drum s4 m3
timpani,kettle_drum<drum %metal s4 m4
bodhran<drum @disc s3
trumpet,cornet<instrument @cone %metal +loud s3 m3 $honk #d0b040
trombone<trumpet @stick s5 m3
tuba,sousaphone<trumpet @drop s5 m5 +funny
french_horn<trumpet @ring m3
bugle<trumpet s3 +loud
saxophone,sax<trumpet @drop #d0b040
clarinet<instrument @stick %wood +musical s4 m2 #202020
oboe,bassoon<clarinet
flute,piccolo,fife<instrument @stick %metal s3 m1 +musical #c0c8d0
recorder<flute %plastic #f0e0c0
panpipes,pan_flute<flute @slab %wood
ocarina<flute @ball %stone +cute s2 #c0a070
violin,fiddle<instrument @slab s3 m2 %wood +musical #a04a20
viola<violin s3 m2
cello<violin s5 m4
double_bass,upright_bass<cello m5
harp<instrument @slab s5 m4 %wood +musical +valuable #d0b040
lyre<harp s3 m2
piano,grand_piano,upright_piano<instrument @box s5 m5 +loud %wood ~hard &clang #202020 #f0f0f0
keyboard,synthesizer,synth<instrument @slab s4 m2 %plastic +loud +mechanical #202020 #f0f0f0
toy_piano<piano s3 m2 +cute
pipe_organ<piano s5 +loud
harpsichord<piano
accordion,squeezebox,concertina<instrument @box s3 m3 +loud +funny %cloth #c02020 #f0f0f0
bagpipes,bagpipe<instrument @blob +loud +funny s4 m3 %cloth $honk #4a6a3a #c02020
kazoo<instrument @stick +funny +loud s2 m1 %plastic $honk #e04080
triangle<instrument @ring %metal ~hard +musical s2 m1 $chime #c0c8d0
cymbal,cymbals,crash_cymbal<instrument @disc %metal +loud ~hard &clang s3 m2 $clang #d0b040
gong<cymbal s5 m4 +loud #d0b040
xylophone,glockenspiel,marimba,vibraphone<instrument @slab s4 m3 %wood +musical $chime #e04040 #4060c0
tambourine<instrument @ring ~hard +loud +party s3 m1 $chime #c09060
harmonica,mouth_organ<instrument @slab s2 m1 %metal +musical #a0a8b0
cowbell<instrument @cone %metal +loud &clang $clang s3 m3 #8a6a30
maracas,maraca,shaker_instrument<instrument @drop +loud +party s3 m1 #e04040 #f0c020
castanets<instrument @disc %wood s1 m1
wood_block<instrument @box %wood s2 m1
steel_drum<drum %metal
didgeridoo<instrument @stick %wood s5 m3 +loud
alphorn<didgeridoo s5
vuvuzela<trumpet @cone +loud +funny %plastic s4 m1 $honk #f0d040
party_horn<vuvuzela s2 +party
whistle_noun,referee_whistle<instrument @cone %metal +loud s1 m1 $honk #c0c8d0
train_whistle<whistle_noun s3 m3 +loud
slide_whistle<whistle_noun +funny
bicycle_bell<instrument @disc %metal s1 m1 $chime #a0a8b0
church_bell<instrument @cone %metal +loud s5 m5 &clang $chime #d0b040
cow_bell<cowbell
sleigh_bells<instrument @ring %metal s2 m1 $chime +party #d0b040
wind_chimes<instrument @stick %metal s3 m1 $chime +floaty #c0c8d0
music_stand<instrument @stick s4 m2
metronome<instrument @cone %wood +mechanical s3 m2 #4a2a1a
tuning_fork<instrument @stick %metal s2 m1 #c0c8d0
conductor_baton<instrument @stick s2 m1 %wood #f0f0f0
theremin<instrument +funny +glowing
air_horn<instrument +loud @cone %plastic $honk s3 m2 #d02020
rubber_chicken<toy @creature %rubber +funny ~soft $squeak #f0d040
squeaky_toy<toy +funny $squeak %rubber #f0d040
whoopee_cushion<toy @disc %rubber +funny +gross $pop #d02020
# ── electronics ──
phone,smartphone,cellphone,mobile_phone<electronic @slab +glowing s2 m1 #202020 #40c0ff
payphone,landline,telephone<phone @box +loud s3 m3 #303030
flip_phone<phone +funny
laptop,notebook_computer<electronic @slab s3 m3 #a0a8b0 #40c0ff
computer,pc,desktop_computer<electronic @box s4 m3 #e0e0d0 #40c0ff
monitor,computer_screen<electronic @slab %glass ~brittle s4 m3 #202020 #40c0ff
mouse_computer,computer_mouse<electronic @blob s1 m1 #303030
keyboard_computer,computer_keyboard<electronic @slab s3 m1 #303030 #f0f0f0
tv,television,telly,tube_tv,flatscreen<electronic @slab %glass ~brittle s5 m4 #202020 #40c0ff
crt_tv<tv @box m5
projector_screen<electronic @slab s5 m2 #f0f0f0
remote,tv_remote,remote_control,clicker<electronic @slab s2 m1 #303030 #e04040
game_controller,gamepad,joystick,controller<electronic @slab s2 m1 +funny #303030 #40a0e0
handheld_console<game_controller s3 +glowing
headphones,earphones,earbuds,headset<electronic @ring s2 m1 +musical #202020
speaker,loudspeaker_box,soundbar<electronic @box +loud +musical s3 m3 #202020
stereo,hi_fi,sound_system<speaker s4 m4
microphone,mic<electronic @stick s2 m1 +loud #303030 #a0a8b0
karaoke_machine<microphone +funny +party s4
radio,transistor_radio<electronic @box +musical s3 m2 #8a5a30 #e0c060
walkie_talkie<radio @stick s2 +loud #202020
cb_radio<radio
cassette_player<electronic @box +musical s2 m1
cassette_tape<electronic @slab s1 m1 #202020
vinyl_record,record,lp<electronic @disc ~hard +musical s3 m1 #202020
record_player,turntable,gramophone<electronic @box +musical s4 m3 #8a5a30
cd,dvd,compact_disc<electronic @disc ~sharp s2 m1 +glowing #c0c8d0
floppy_disk<electronic @slab s1 m1 #303030
usb_stick,flash_drive<electronic @stick s1 m1 #303030
hard_drive<electronic @box s2 m2 #a0a8b0
charger,phone_charger<electronic @stick !shock s1 m1 #f0f0f0
cable,usb_cable,wire<electronic @stick %rubber s4 m1 #202020
power_strip<electronic @slab !shock s3 m1 #f0f0f0
flashlight,torch,pocket_torch<electronic @stick +blinding +glowing s3 m2 #303030 #f0e060
headlamp<flashlight @ring s2
searchlight<flashlight s5 m4 +blinding
disco_ball<electronic @ball +glowing +party +funny %glass s4 m3 #e0e0f0
strobe_light<electronic +blinding +glowing +party s3
laser_pointer<electronic @stick +glowing +blinding s1 m1 #d02020
light_bulb,lightbulb<electronic @drop %glass ~brittle +glowing s2 m1 #fff0b0
led_light<light_bulb ~-brittle
fluorescent_tube<light_bulb @stick s4
neon_sign<electronic @slab +glowing +loud s5 #e040a0 #40e0ff
christmas_lights,fairy_lights,string_lights<electronic @stick +glowing +party s4 m1 #e04040 #40a050
battery,aa_battery,batteries,cell_battery<electronic @stick !shock s1 m1 %metal #f0a020 #303030
car_battery<battery @box s3 m4 !acid #303030
solar_panel<electronic @slab %glass +glowing s5 m3 #203060
camera,digital_camera,snapshot_camera<electronic @box +blinding $pop s3 m2 #303030 #a0a8b0
instant_camera<camera
camcorder,video_camera<camera s3
webcam<camera @ball s1
security_camera,cctv<camera s3 +scary
drone,quadcopter<electronic +flying +spinning +loud s3 m2 #303030 #40c0ff
rc_car<electronic +fast +cute s3 m2 #e04040
smart_speaker<speaker @drop
metal_detector<electronic @stick +loud s5 m2 #a0a8b0 #f0c020
geiger_counter<electronic @box !radiation +loud s3 m2 #f0c020
router,wifi_router<electronic @box +glowing s2 m1 #202020 #40e040
server_rack<electronic @box +loud +glowing s5 m5 #303030
satellite_dish<electronic @disc s5 m3 #e0e0e0
antenna,tv_antenna<electronic @stick s4 m1 #a0a8b0
siren_light,beacon<electronic @drop +loud +glowing s2 m1 #d02020 #4060c0
buzzer<electronic @disc +loud $buzz s1 m1 #303030
alarm<electronic +loud $honk s2
stun_baton<electronic @stick !shock +scary s3 m2 #303030 #40e0ff
defibrillator<electronic @box !shock s3 m3 #d02020
tesla_coil<electronic @drop !shock +glowing s5 m4 #a0a8b0 #c080ff
# ── bathroom ──
toothbrush<object @stick %plastic ~spiky s2 m1 #40a0e0 #f0f0f0
electric_toothbrush<toothbrush +loud
shampoo_bottle<shampoo
towel,bath_towel<object @slab %cloth ~soft ~fluffy s4 m2 #4090e0
beach_towel<towel +funny #e04040
washcloth,flannel<towel s2
hairbrush,comb<object @stick ~spiky s3 m1 %plastic #c04080
hair_clip,barrette<object s1 #e04080
razor,safety_razor<object @blade ~sharp s2 m1 #a0a8b0 #4060c0
straight_razor<razor +scary s3
shaving_cream<container @drop ~soft %goo +smelly s3 #f8f8f8
nail_clippers<object ~sharp s1 m1 #a0a8b0
nail_file<object @blade ~rough s1
nail_polish<container @drop %liquid ~sticky s1 #d02040
lipstick<object @stick ~soft %goo s1 #d02040
makeup_brush<paintbrush s2
powder_puff<object @ball ~fluffy ~soft s2 #f0d0c0
perfume<container @drop %liquid +smelly s2 #e0a0c0
cologne<perfume
deodorant,deodorant_stick<container @stick s2 m1 +smelly #f0f0f0
sunscreen<container @drop %goo ~slippery s2 #f0f0e0
lotion<sunscreen +smelly
shower_head<object @disc %metal !water s2 m2 #c0c8d0
loofah<sponge ~rough %plant #c0a070
bath_toy<toy %rubber !water +floaty +funny s2
rubber_duck,rubber_ducky,duckie<toy @creature %rubber +funny +cute $squeak ~bouncy ~soft s2 m1 #f0d040 #f08020
rubber_duckie_giant<rubber_duck s5
bath_mat<doormat ~soft
tub_stopper,drain_plug<object @disc %rubber s1
bathroom_sink_tap,faucet,spigot<object %metal !water s2 m2 #c0c8d0
drain,sewer_grate<object @disc %metal s3 m3 +smelly #404040
toilet_seat_cover<toilet_seat
potty_chair<toilet s3 +cute
bedpan<container @drop %metal +gross s2
# ── garden ──
flowerpot,plant_pot,flower_pot<container @drop %stone ~brittle s3 m3 #c06040
planter<flowerpot %wood s4 ~-brittle
terracotta_pot<flowerpot
garden_gnome,gnome_statue,lawn_gnome<statue @creature +funny %stone s3 m3 #d02020 #4060c0
flamingo_lawn_ornament,pink_flamingo<statue @creature +funny %plastic s4 m1 #f080a0
birdbath<furniture @drop %stone !water s4 m5 #a0a0a0
birdhouse<container @box %wood +cute s3 m2 #c04040
bird_feeder<container @drop s2
fountain<furniture @drop %stone !water s5 m5 #a0a0a0
lawnmower,lawn_mower,mower<appliance +loud ~sharp +spinning s4 m4 #d02020 #303030
ride_on_mower<lawnmower s5 m5 +fast
weed_whacker,strimmer,weed_eater<appliance @stick +loud ~sharp +spinning s4 m2 #f0a020
watering_can<container @drop %metal !water s3 m2 #4a8a4a
garden_fence,picket_fence,fence<object @slab %wood ~spiky s5 m4 #f0f0f0
fence_post<fence @stick
trellis<fence ~-spiky
gazebo<object @box %wood s5 m5 #f0f0f0
bbq,barbecue,barbecue_grill,grill<appliance @drop !fire +hot +smelly s4 m4 #303030
fire_pit<bbq @disc !fire s4 m4
campfire_ring<fire_pit @ring %stone
tent<object @cone %cloth ~soft s5 m3 #e08030
lawn_chair,deck_chair<chair %plastic #4060c0
patio_umbrella<umbrella s5
garden_hose_reel<object @disc s3
compost_bin<trash_can +smelly +gross %plastic #3a3a2a
mulch_bag<bag %dirt
bag_of_soil<bag %dirt m5 #4a3a2a
seed_packet<office_item @slab s1 #50a050
windmill,wind_turbine<object @cone !wind +spinning s5 m5 %wood #f0f0f0
pinwheel<toy @disc +spinning !wind +cute s2 m1 #e04040 #40a0e0
weather_vane,weathercock<object @blade %metal s3 m2 #303030
sandbox<furniture @box %dirt s5 m5 #e0c080
swing_set<object @slab %metal s5 m5 #4060c0
trampoline_garden<object @disc ~bouncy s5 m4 #303030
slide_playground<object @slab %plastic ~slippery s5 m4 #e0c020
see_saw,seesaw<object @slab %wood s5 m4 +funny #e04040
sprinkler_head<object @disc !water s1
garden_stake<object @stick s4 %wood
compost<trash %dirt +smelly ~soft
# ── trash and junk ──
old_tire,tire,tyre<trash @ring %rubber ~bouncy ~hard m4 s4 #202020
inner_tube<tire +floaty s4 ~soft !water
broken_bottle,bottle_shards<trash @shard %glass ~sharp s2 m1 #50a050
garbage_bag,trash_bag,bin_bag,rubbish_bag<trash @blob %plastic ~soft +smelly +gross s4 m3 #202020
garbage,rubbish,refuse,litter,junk<trash @blob +smelly +gross s3 m2 #6a6a4a
skip_bin<container @box %metal +smelly +gross s5 m5 #3a6a3a
junk_pile,scrap_heap<trash @blob s5 m5
scrap_metal<trash @shard %metal ~sharp ~rough s3 m4 #8a6a50
rusty_nail<nail ~rough +gross #8a4a2a
rusty_can<tin_can +gross ~rough #8a4a2a
rust_bucket<metal_bucket +gross #8a4a2a
used_tissue<tissue +gross +smelly !stink #f0f0e0
chewed_gum_wad<trash @blob ~sticky +gross s1 #f0a0c0
cigarette_butt<trash @stick s1 +smelly +gross #c09060
old_sneaker<sneaker +smelly +gross ~rough #8a7a5a
old_boot<boot +gross ~rough
tin_can_lid<pot_lid s1
broken_toy<toy +gross
broken_plate<plate @shard ~sharp s2
broken_mirror<mirror @shard ~sharp +cursed s3
shopping_cart,trolley<object @box %metal s5 m4 #a0a8b0
wheel<object @disc %rubber s4 m3 #202020
cogwheel,gear,cog<object @disc %metal ~sharp +spinning s2 m3 #a0a8b0
spring<object @ring %metal ~bouncy +stretchy s2 m1 #a0a8b0
coil_spring<spring s3
pogo_stick<toy @stick ~bouncy +funny s4 m3 #e04040
used_battery<battery +toxic +gross
tarp,tarpaulin<object @slab %plastic s5 m2 #4060c0
plank,board_wood,wooden_plank<object @slab %wood ~rough s4 m3 #c09060 >swing
log_pile<object @blob %wood
concrete_block<brick s3 m5 #a0a0a0
barbed_wire<object @stick ~spiky ~sharp %metal s5 m2 #a0a8b0
chain_link_fence<fence ~-spiky %metal
oil_rag<object @slab %cloth +flammable +gross #8a8a6a
rag,old_rag,dishcloth,dishrag<object @slab %cloth ~soft s2 m1 #d0d0c0
dish_sponge<sponge
dish_soap<container @drop %liquid ~slippery s3 #40e060
laundry_pod<container @ball ~soft %goo s1 #4060c0 #f0f0f0
trash_picker<tool @stick s5
# ── extras ──
coat_rack,hat_stand<furniture @stick s5 m3 %wood #6a4a2a
umbrella_stand<container @drop s4
shoe_rack<furniture @slab s4
fire_poker,poker<tool @stick %metal ~sharp s4 m3 #303030
tea_kettle<kettle
percolator<kettle
lazy_susan<kitchenware @disc %wood s4
napkin,serviette<office_item @slab %paper ~soft s2 m1 #fafafa
tablecloth<blanket %cloth @slab s5 #e04040 #f0f0f0
placemat<tablecloth s3
coaster<object @disc %wood s1 m1 #c09060
doily<tablecloth @disc s2 ~soft
bookend<object @slab %metal s3 m3
paperweight<object @ball %glass s2 m3 ~hard #c0e0f0
ant_farm<container @slab %glass s3 +funny
terrarium<container @box %glass ~brittle s4 #c0e0f0
aquarium,fish_tank<container @box %glass ~brittle !water s5 m5 #c0e0f0
hamster_wheel<toy @disc +spinning +funny s3
cat_tree<furniture @stick ~soft %cloth +cute s5 m3
scratching_post<cat_tree ~rough
dog_bed<bed @disc +cute s4
leash<rope s4 #d02020
dog_collar<belt @ring +cute s2 #d02020
cat_toy_mouse<toy @creature ~soft +cute s1
laser_cat_toy<laser_pointer
litter_box<container @box +smelly +gross s4 #c0a070
kitty_litter<litter_box %sand
yarn_ball,ball_of_yarn<toy @ball %cloth ~soft ~fluffy +cute s2 m1 #e04080
knitting_needle<stationery @stick ~sharp s3 m1 #a0a8b0
thread,spool,spool_of_thread<object @drop %cloth s1 m1 #4060c0
needle,sewing_needle<object @stick ~sharp s1 m1 #c0c8d0
safety_pin<needle +returning
pincushion<object @ball ~soft ~spiky s2 #d02040
button<object @disc s1 m1 #4060c0
zipper<object @stick %metal s2 m1 #a0a8b0
buckle<object @disc %metal s1 m1 #a0a8b0
`;
