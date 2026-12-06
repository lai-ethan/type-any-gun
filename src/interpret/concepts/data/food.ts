// Food, drink, sweets, plants and fungi: everyday edible and growing things.
export const NOUNS = `
# ── fruit: sub-categories ──
citrus<fruit @ball s2 m2 +sour ~rough #f0c030 #f09020
berry<fruit s1 m1 @ball ~soft #c02050 #5a2060
tropical_fruit<fruit s2 m2 #f0b030 #50a030
stone_fruit<fruit s2 m2 @ball #f08040 #e05060
melon<fruit s3 m3 @ball ~hard #50a040 #f06060
# ── fruit ──
apple,appel<fruit s2 m2 #d02020 #70b030
orange,tangerine,clementine,mandarin<citrus -sour +sweet #f09020
lemon<citrus @ball +sour #f0e030
lime<citrus s1 +sour #60b030
grapefruit,pomelo<citrus s3 m3 #f08080 #f0c040
banana<fruit @stick s2 m2 ~soft +sweet #f0d030 #6a4a1a
fish_stick,fish_finger<food @stick s1 m1 #d09040 #f0e0c0
banana_peel,peel<trash @slab s2 m1 ~slippery %plant +funny #f0d030
pear<fruit s2 m2 #b0c040
peach<stone_fruit +sweet ~fluffy #f0a070 #f0c080
nectarine<stone_fruit +sweet ~-fluffy #e06030
plum,prune<stone_fruit s1 +sweet #6a2a6a
apricot<stone_fruit s1 #f0a040
cherry,cherries<stone_fruit @ball s1 m1 +sweet #b00020
mango<tropical_fruit s2 +sweet #f0a020 #d04020
papaya<tropical_fruit s3 #f08030
pineapple<tropical_fruit @ball s3 m3 ~spiky +sweet #e0b020 #40a030
coconut<tropical_fruit @ball s3 m3 ~hard ~rough #6a4a2a #f8f8f0
kiwi,kiwifruit<fruit s1 @ball ~fluffy #7a5a30 #70c040
avocado,guac_fruit<fruit s2 m2 ~rough #3a5a2a #c0d060
pomegranate<fruit s2 m2 ~hard #b01030
fig<fruit s1 m1 +sweet #5a2a50 #d08090
date_fruit,dates<fruit s1 m1 +sweet ~sticky #5a3010
durian,stinky_fruit<tropical_fruit s3 m3 ~spiky +smelly +gross !stink #8a9a40
jackfruit<tropical_fruit s4 m4 ~spiky #8a9a40
dragonfruit,dragon_fruit<tropical_fruit ~spiky #e02080 #40b040
lychee<tropical_fruit s1 m1 ~rough #d04050
guava<tropical_fruit s2 #a0c050 #f08090
passionfruit,passion_fruit<tropical_fruit s1 #6a2a70
starfruit,star_fruit<tropical_fruit @shard #e0d040
persimmon<fruit s2 #f07020
watermelon,melon_ball<melon s4 m4 +sweet #3a8a30 #e03040
cantaloupe,honeydew,muskmelon<melon s3 #e0a060 #b0d090
grape,grapes<berry +sweet #7a2a8a #90c040
raisin<berry +sweet ~sticky #4a2a20
strawberry<berry +sweet #e02030 #40a030
blueberry<berry +sweet #3a4aa0
raspberry<berry +sweet #d0204a
blackberry<berry +sweet #2a1a3a
cranberry<berry +sour #b01030
gooseberry<berry +sour #a0d070
olive<berry s1 m1 +gross #4a5a2a #202820
tomato<fruit s2 m2 ~soft #e02a20
# ── vegetables ──
root_veg<vegetable s2 m2 ~hard
leafy<vegetable @blob s2 m1 ~soft #3a9a3a
carrot<root_veg @cone #f08020
potato,spud,tater<root_veg @blob #b08a50 #8a6a3a
sweet_potato,yam<root_veg @blob +sweet #c06030
beet,beetroot<root_veg @ball #801040
radish<root_veg @ball s1 +spicy #d02050
turnip<root_veg @ball #e0d0e0 #a050a0
parsnip<root_veg @cone #e8d8b0
onion<vegetable @ball s2 +smelly !stink #d0a050 #f0e0d0
red_onion<onion #902050
scallion,green_onion,spring_onion<onion @stick s1 #50b040
garlic<vegetable @ball s1 m1 +smelly !stink #f0ece0
ginger<root_veg s1 +spicy #c0a060
leek<vegetable @stick #7ab050 #e8f0d0
cabbage<leafy @ball s3 #8ac070
lettuce,salad_greens<leafy @ball #8ad060
spinach<leafy s1 #2a7a30
kale<leafy ~rough #1a6a3a
celery<vegetable @stick #a0d070
broccoli<vegetable @blob #3a8a30
cauliflower<vegetable @blob #f0ece0
brussels_sprout,sprout<vegetable @ball s1 +gross #5a9a3a
asparagus<vegetable @stick s1 #6aa040
cucumber<vegetable @stick #3a8a30
pickle,gherkin<cucumber +sour +smelly #5a7a2a
zucchini,courgette<vegetable @stick #3a7a30
squash<vegetable @ball s3 m3 ~hard #e0a030
pumpkin<vegetable @ball s4 m4 ~hard #f08020
eggplant,aubergine<vegetable s2 #4a2a6a
bell_pepper,capsicum<vegetable @blob #d03020 #e0c030
chili,chilli,chili_pepper,hot_pepper,jalapeno,habanero,cayenne<vegetable @stick s1 m1 !fire +spicy +hot #d02010 #40a030
ghost_pepper,carolina_reaper<chili +explosive #e04010
corn,maize,corn_cob<vegetable @stick s2 #f0d040 #80b050
peas,pea<vegetable @ball s1 m1 #60b040
green_beans,string_beans<vegetable @stick s1 #50a040
mushroom,shroom,mushrooms<fungus @cone s1 m1 #e0d0b0 #8a6a4a
okra<vegetable @cone s1 ~sticky #5a9a3a
artichoke<vegetable @ball ~spiky #6a8a4a
rhubarb<vegetable @stick +sour #c03040
seaweed,kelp,nori<plant @blade ~slippery %plant #2a5a3a #1a3a2a
tofu<food @slab ~soft #f8f0e0
edamame<vegetable s1 #70b040
bean_sprouts<vegetable @stick s1 #f0f0d0
# ── beans, legumes, seeds, nuts ──
bean,beans<vegetable @ball s1 m1 ~hard +smelly +funny #8a4a2a
baked_beans<bean @blob ~sticky +smelly #b05020
kidney_bean<bean #801020
black_bean<bean #1a1a1a
chickpea,garbanzo<bean #d0b070
lentil<bean #a07040
soybean<bean #d8c890
jelly_bean<candy @ball s1 m1 ~hard #e040a0 #40c0e0 #f0e030
coffee_bean<bean #4a2a14
cocoa_bean<bean #4a2a1a
magic_bean<bean !magic +growing +glowing #40c040
seed,seeds<food @ball s1 m1 ~hard #8a6a3a
sunflower_seed<seed @shard #3a3a3a #e8e8e0
pumpkin_seed<seed @shard #5a8a3a
sesame_seed<seed #f0e8c0
chia_seed<seed #3a3a40
nut_food,nuts<food @ball s1 m1 ~hard #8a5a2a
peanut,goober<nut_food #d0a870
almond<nut_food #c09060
walnut<nut_food ~rough #a07a4a
pecan<nut_food #7a4a2a
cashew<nut_food @drop #e8d8a0
pistachio<nut_food #a0c070
hazelnut,filbert<nut_food #8a5a30
macadamia<nut_food #f0e0c0
chestnut,conker<nut_food ~spiky #6a2a10
acorn<nut_food @drop #8a5a2a #6a4a20
pine_nut<nut_food @drop s1 #f0e8c0
brazil_nut<nut_food @shard #6a4a30
peanut_butter<sauce ~sticky #c09050
# ── meats ──
beef,steak,sirloin,ribeye<meat @slab s2 m3 #8a2a20
ribs,spare_ribs<meat @stick #a04a20
burger_patty<meat @disc #6a3a20
meatball<meat @ball s2 m2 #7a3a20
ground_beef,mince<meat @blob ~soft #a04a3a
roast_beef<beef @slab #8a4a30
pork,pork_chop<meat @slab #e0a090
bacon<pork @blade ~brittle +smelly #c04030 #f0d0c0
ham<pork @slab #e08080
sausage,banger,wiener,frankfurter<meat @stick s2 #c05030
salami,pepperoni<sausage @disc s1 +spicy #b02a20
lamb_chop<meat @slab #a04a40
mutton<lamb
venison<meat #6a2a20
fried_chicken,chicken_leg,drumstick<meat @stick s2 #c08030
chicken_wings,wings,buffalo_wings<meat s1 +spicy #c06020
chicken_nuggets,nuggets<meat @blob s1 ~brittle #d0a040
chicken_breast<meat @slab #e8d0b0
roast_turkey,turkey_dinner<meat @blob s4 m4 #a05a20
roast_duck<meat @blob s3 #9a4a20
jerky<meat @blade ~hard ~rough #5a2a1a
spam,canned_meat<meat @box %metal #e09090
liver<meat @blob +gross #6a2a2a
hot_dog,hotdog,frankfurter_bun,weenie<sausage @stick s2 +funny #c05030 #e0b070
meatloaf<meat @box s3 #7a3a2a
bone_marrow<meat @stick s1 #e8d0b0
# ── seafood dishes ──
sushi<dish @disc s1 #f8f8f0 #e04a3a
sashimi<dish @blade s1 #f08070
nigiri<sushi @box
maki,sushi_roll<sushi @stick
fish_fillet<fish @slab %food s2 m2 -alive -swimming #f0d0b0
fish_sticks,fish_fingers<dish @stick s1 ~brittle #d0a040
fish_and_chips<dish @blob #d0a040 #f0d070
calamari<dish @ring s1 #f0d090
caviar,roe<food @ball s1 m1 ~slippery #1a1a1a #e08020
smoked_salmon,lox<fish_fillet #f08060
tuna_can,canned_fish<fish_fillet @box %metal +smelly !stink #a0a8b0
escargot<dish s1 #8a6a4a
clam_chowder,chowder<soup #e8e0c0
fish_taco<taco
shrimp_cocktail,shrimp_dish<dish s1 #f08060
crab_cake<dish @disc #d0a050
lobster_roll<dish @stick #e07050 #f0e0c0
# ── eggs ──
egg,eggs,chicken_egg<food @ball s1 m1 ~hard ~brittle +hatching #f0e8d8 #f0c040
fried_egg,sunny_side_up<egg @disc ~-hard ~soft -hatching #f8f8f0 #f0b020
scrambled_eggs<egg @blob ~soft #f0d040
boiled_egg,hard_boiled_egg<egg ~hard #f8f8f0
rotten_egg,stink_egg<egg +smelly +gross !stink #a0a050
omelette,omelet<egg @disc #f0d060
deviled_egg<egg @blob ~soft #f0d060
quail_egg<egg s1 #d0c0a0
golden_egg<egg %metal +valuable +glowing +lucky #f0d040
# ── breads & baked goods ──
loaf,bread_loaf,white_bread<bread @box s3 #d0a060
baguette,french_stick<bread @stick s3 ~hard #d0a050
toast,toasted_bread<bread @slab s2 m1 ~brittle #c08030
sandwich,sammich,sarnie<dish @box #e0c080 #50a040
sub,hoagie,hero_sandwich<sandwich @stick s3
bun<bread @ball s2 #e0a860
bagel<bread @ring #d0a060
croissant<bread @cone ~brittle #e0b050
pretzel<bread @ring ~hard #8a4a1a
pita<bread @disc ~soft #f0e0c0
naan,flatbread<bread @disc #e0c090
tortilla<bread @disc s2 m1 ~soft #f0e0b0
roll,dinner_roll<bun s1
muffin<bread @cone s2 #d0a060
english_muffin<bread @disc
biscuit<bread @disc ~hard s2 #d8a860
scone<bread @cone #e0b060
cornbread<bread @slab #f0c050
brioche<bread @ball #e8b060
sourdough<bread @ball ~hard ~rough s3 #c09050
rye_bread<bread @box #8a5a2a
breadstick<bread @stick s2 ~hard
garlic_bread<bread @slab +smelly !stink
crouton<bread @box s1 m1 ~hard
breadcrumbs<bread @cloud s1 m1
pancake,flapjack,hotcake<bread @disc ~soft s2 m1 #e0b060
crepe<pancake m1 s3 ~-soft
waffle<bread @disc ~hard #e0b050
french_toast<bread @slab ~soft #d0a050
cracker,crackers,saltine<snack @slab ~brittle ~hard m1 #e0c080
rice_cake<snack @disc ~brittle #f0e8d8
yeast_dough,dough,bread_dough<bread @blob ~soft ~sticky +growing #f0e8d0
yeast<food @cloud s1 m1 +growing #e0d0b0
flour<food @cloud ~fluffy m1 #fffcf0
cake<dessert @box s3 m3 ~soft #f0d0e0 #8a4a2a
cupcake<cake @cone s2 m2 #f070b0 #fff0f8
cheesecake<cake @slab #f8f0d0
chocolate_cake<cake #4a2a1a
birthday_cake<cake +party #f070b0 #40c0f0
fruitcake<cake ~hard m4 +funny
brownie<dessert @box s1 ~soft #3a2010
cookie,biscuit_sweet,choc_chip_cookie<dessert @disc s1 m1 ~brittle #c08a50 #3a2010
oatmeal_cookie<cookie
fortune_cookie<cookie @cone ~brittle +lucky #e0b050
gingerbread<cookie +spicy #8a4a20
macaron<cookie @disc #f070b0 #70d0c0
shortbread<cookie @slab
donut,doughnut<dessert @ring s2 m1 ~soft #e0b060 #f070b0
churro<dessert @stick #d0a040
eclair<dessert @stick #4a2a1a #f0e0b0
danish,pastry<bread @slab ~brittle #e0b060
strudel<pastry @stick
puff_pastry<pastry ~brittle
pie<dessert @disc s3 m3 #d0a050
apple_pie<pie #c08a40
pumpkin_pie<pie #e08a30
cream_pie,custard_pie,pie_in_face<pie ~soft +funny #fffcf0
pecan_pie<pie ~sticky #8a5020
pizza_slice<pizza @cone s2 #e0a040 #d03020
tart<pie s2
cobbler,crumble<dessert @blob #c08a50
# ── dessert & sweets ──
dessert<sweet s2 m2 #f0d0b0 #8a4a2a
candy,sweets,lolly<sweet s1 m1 @ball ~hard +edible #e040a0 #40c0e0
gummy_bear,gummi,gummy,gummy_bears,gummies<candy @creature ~soft +stretchy +cute #e04040 #40c040 #f0e040
gummy_worm<candy @stick ~soft +stretchy #e04040 #40c040
sour_candy,sour_patch<candy +sour #f0e030 #60c030
jawbreaker,gobstopper<candy @ball s2 m2 ~hard %stone &bonk #e040a0 #40c0e0 #f0e030
lollipop,sucker<candy @stick s2 ~hard ~sticky #e040a0 #40c0e0
candy_cane<candy @stick s2 ~hard #e02020 #fffcf0
hard_candy,boiled_sweet<candy ~hard ~sticky
mint,peppermint<candy @disc ~hard #fffcf0 #e02020
bubblegum,gum,chewing_gum<candy @ball ~sticky +stretchy #f070b0
cotton_candy,candy_floss,fairy_floss<candy @cloud s3 m1 ~fluffy ~sticky #f8a0d0 #a0d0f8
caramel,toffee<candy @box ~sticky #c08030
marshmallow<candy @ball ~soft ~fluffy m1 #fffcf0 #f8d0e0
chocolate,choccy<candy @slab ~brittle #4a2a1a
chocolate_bar<chocolate @slab s2 m2
white_chocolate<chocolate #f8f0d8
chocolate_chip<chocolate @drop s1 m1
truffle<chocolate @ball s1 ~soft
fudge<candy @box ~soft ~sticky #6a3a20
nougat<candy @slab ~sticky #f0e0d0
licorice,liquorice<candy @stick ~soft +stretchy #1a1a1a #e02040
gumdrop<candy @cone ~sticky #e04040 #40c040
rock_candy<candy @shard ~hard %crystal #f0f0f8 #e040a0
sprinkles,hundreds_and_thousands<candy @cloud s1 m1 +party #e040a0 #40c0e0 #f0e030
candy_corn<candy @cone #f0b020 #f08020 #fffcf0
toffee_apple,candy_apple<apple ~sticky ~hard +sweet #d01020
ice_lolly,ice_pop,freezie<dessert @stick !ice +cold ~slippery %ice s2 #e04040 #40a0f0
ice_cream,icecream,gelato,ice_cream_cone<dessert @cone !ice +cold +sweet ~soft ~sticky #f8f0d0 #f070b0
ice_cream_sandwich<ice_cream @slab
sundae,ice_cream_sundae<ice_cream @blob #f070b0 #f8f0d0 #c03030
frozen_yogurt,froyo,sorbet,sherbet<ice_cream
snow_cone,slushie,slush,shaved_ice<dessert @cone !ice +cold ~sticky %ice #e03030 #3070e0
gelatin,gelatine<dessert @blob ~bouncy ~soft +stretchy +funny #e03050 #40c040
jam,preserves,marmalade,jelly_spread<sauce ~sticky #a0102a
pudding,custard<dessert @blob ~soft ~sticky #f0d890
chocolate_pudding<pudding #4a2a1a
rice_pudding<pudding #f8f0d8
mousse<dessert @blob ~soft ~fluffy #4a2a1a
whipped_cream,whip_cream<dairy @cloud ~fluffy ~soft m1 #fffcf8
tiramisu<dessert @box #8a6a4a
flan,creme_brulee<dessert @disc ~soft #e0b040
baklava<dessert @shard ~brittle +sweet #d0a030
brittle_candy,peanut_brittle<candy @slab ~brittle #c08a30
granola_bar,snack_bar,cereal_bar<snack @slab #b08a50
s_more,smore<dessert @box ~sticky #f8f0d8 #4a2a1a
honey<food @drop %goo ~sticky +sweet #e0a020
honeycomb<honey @shard ~brittle #e0a020
maple_syrup,syrup,pancake_syrup<sauce ~sticky +sweet #8a4a14
molasses,treacle<syrup ~sticky +slow #2a1a0a
sugar<food @cloud s1 m1 +sweet #fffffc
sugar_cube<sugar @box ~hard
brown_sugar<sugar #8a5a30
icing,frosting<sweet @blob ~sticky ~soft #f8d0e0
chocolate_sauce,chocolate_syrup<sauce #3a1a0a
hazelnut_spread<sauce #5a3a20
# ── snacks & chips ──
chips,potato_chips,crisps<snack @disc ~brittle ~rough +loud m1 s1 #e0b040
french_fries,fries,chips_fries<snack @stick ~soft s1 #e0b040
tater_tots<snack @box s1 #c09040
tortilla_chips,nachos,corn_chips<snack @cone ~brittle #e0b040
cheese_puffs,cheesies<snack @blob ~brittle #f08a20
popcorn,pop_corn<snack @blob s1 m1 ~fluffy +explosive +funny #fffcf0 #f0d060
microwave_popcorn<popcorn @box s2
pretzel_stick<snack @stick ~brittle
trail_mix<snack @blob #8a5a2a #e04040
beef_jerky_stick<jerky @stick
granola<snack @blob #b08a50
pork_rinds<snack ~brittle +smelly #e0c090
onion_rings<snack @ring +smelly #d0a040
mozzarella_sticks<snack @stick +stretchy #e0a040
spring_roll,egg_roll<dish @stick ~brittle #d0a040
samosa<dish @cone #d0a040
# ── pasta, rice, grains ──
pasta,noodle,noodles<dish @stick s1 ~slippery ~soft #f0d890
spaghetti,spagetti,spaghet<pasta @stick s2 ~slippery #f0d070
macaroni,mac,penne,rigatoni,fusilli<pasta @ring s1
mac_and_cheese,mac_n_cheese<pasta @blob ~sticky #f0a030
ravioli,tortellini,gnocchi,dumpling_pasta<pasta @ball s1 ~soft
lasagna,lasagne<dish @box s3 m3 ~soft #d05030 #f0d890
ramen<noodle @blob +hot #f0d070 #c06030
instant_noodles,cup_noodles<ramen @box
udon,soba,lo_mein,rice_noodles,vermicelli<noodle
rice,steamed_rice<dish @blob ~sticky s1 #fffcf0
fried_rice<rice #d0a050
risotto,paella<rice #e0b040
porridge,oatmeal,oats<dish @blob ~sticky #d8c090
grits,polenta<porridge #f0d870
couscous,quinoa,bulgur<dish @blob s1 #e0c080
grain,wheat,barley,rye<plant @stick s2 #e0c060
oat<grain
rice_plant,paddy<plant @stick #90b040
cereal,breakfast_cereal,cornflakes<snack @blob s1 ~brittle #e0b050
cereal_bowl<cereal @blob s2
muesli<cereal
# ── dishes from around the world ──
pizza<dish @disc s3 m3 ~sticky #e0a040 #d03020
calzone<pizza @cone
hamburger,burger,cheeseburger,hamberger<sandwich @ball s2 m2 #8a4a20 #e0a040
slider<burger s1
taco<dish @cone s2 ~brittle #e0b040 #d03020
burrito<dish @stick s2 ~soft #f0e0b0
quesadilla<dish @disc #e0b040
nachos_plate<nachos @blob
enchilada<dish @stick #c03020
tamale<dish @stick #d0b060
fajita<dish +hot
guacamole,guac<sauce @blob ~soft #90b040
salsa<sauce @blob +spicy #d03020
burrito_bowl<dish @blob
curry<dish @blob +spicy !fire #d08020 #a04010
butter_chicken,tikka_masala<curry #d05020
dal,dahl<curry #e0b030
biryani<rice +spicy #e0b040
dumpling,dumplings,gyoza,potsticker,dim_sum,wonton<dish @blob s1 ~soft #f0e8d0
bao,steamed_bun<dumpling @ball s2
pad_thai,chow_mein<noodle +sweet
stir_fry<dish @blob #a0b040
sweet_and_sour<dish @blob #e04030
kebab,kabob,skewer_meat,shish_kebab,souvlaki<meat @stick s2 #a04a20
shawarma,gyro,doner<sandwich @stick
falafel<snack @ball s1 #8a6a2a
hummus<sauce @blob ~soft #e0c890
tzatziki<sauce #f0f0e0
paella_pan<paella
schnitzel<meat @disc #d0a040
bratwurst<sausage
sauerkraut<vegetable @blob +smelly +sour #e8f0c0
pierogi<dumpling
borscht<soup #a01030
goulash,stew<dish @blob #8a3a20
soup,broth,bisque<dish @blob %liquid ~slippery +hot #d09040
chicken_soup<soup +healing #e0c060
tomato_soup<soup #d03020
chili_con_carne<stew +spicy !fire #8a2a10
casserole<dish @box ~soft
pot_pie<pie +hot
quiche<pie #f0d060
shepherds_pie<casserole
poutine<dish @blob ~sticky #d0a040
salad<dish @blob ~soft #4aa040 #e04030
caesar_salad,coleslaw,fruit_salad<salad
potato_salad<salad #f0e8c0
mashed_potatoes,mash<dish @blob ~soft ~sticky #f0e8c0
baked_potato<potato ~hard
hash_browns<potato @slab ~brittle #d0a040
bangers_and_mash<dish
spam_musubi<sushi
tempura<dish ~brittle #e0b040
teriyaki<sauce #5a2a10
miso_soup<soup #c09040
onigiri<rice @cone #fffcf0 #1a2a1a
bento<dish @box #e0e0e0
mochi<dessert @ball ~soft ~sticky +stretchy #fffcf0
dango<mochi @stick
pho<soup
bibimbap,kimchi_rice<rice +spicy
kimchi<vegetable @blob +spicy +smelly !stink #d02a10
tagine<stew
jerk_chicken<fried_chicken +spicy
fondue<dish @blob ~sticky +stretchy #f0d070
raclette<cheese
toasted_cheese,grilled_cheese,cheese_toast<sandwich ~sticky #e0b050
peanut_butter_sandwich,pb_and_j<sandwich ~sticky
blt<sandwich
club_sandwich<sandwich
corn_dog<hot_dog ~brittle #d0a040
pigs_in_blanket<hot_dog s1
meat_pie<pie
sloppy_joe<sandwich ~sticky #a03020
pot_roast<roast_beef
# ── cheese & dairy ──
cheese<dairy @slab ~soft s2 m2 +smelly #f0b830
cheddar,swiss,gouda,mozzarella,provolone<cheese
swiss_cheese,holey_cheese<cheese #f0d060
parmesan,parmigiano<cheese ~hard
brie,camembert<cheese ~soft #f8f0d0
blue_cheese,gorgonzola,roquefort<cheese +smelly +gross !stink #e0e0d0 #5a8a9a
stinky_cheese<blue_cheese +gross
cheese_wheel<cheese @disc s3 m4
cheese_slice,american_cheese<cheese @blade s2 m1
cottage_cheese<cheese @blob #f8f8f0
cream_cheese<cheese @blob ~sticky
string_cheese<cheese @stick +stretchy
curds<cheese @blob
melted_cheese,cheese_sauce<cheese @blob ~sticky +stretchy
butter<dairy @box ~soft ~slippery #f0e070
margarine<butter
cream<dairy %liquid @drop ~soft #fffcf0
sour_cream<cream @blob +sour
yogurt,yoghurt<dairy @blob ~soft #fff8f0
milk<dairy @drop %liquid ~slippery +edible #fffcf8
warm_milk<milk +sleepy +hot
chocolate_milk<milk #6a3a20
milkshake,shake,smoothie_shake<drink @blob ~sticky +sweet #f8e0e0
buttermilk<milk
custard_tart<tart
ghee<butter %liquid
# ── drinks ──
soda,pop,fizzy_drink,soda_pop,cola,sparkling_drink<drink @drop %liquid +explosive +sweet !water ~sticky #3a1a10
root_beer,ginger_ale<soda #5a2a10
lemonade,limeade<drink +sour +sweet #f0e060
orange_juice,oj<juice #f09020
apple_juice<juice #e0b040
grape_juice<juice #5a2a6a
juice,fruit_juice<drink +sweet #f09020
tomato_juice<juice #c03020
smoothie<drink @blob ~sticky +healing #e0508a
energy_drink,energy_drinks<drink +fast +explosive #40e0a0 #f0f040
sports_drink<drink #40a0f0
coffee,joe,espresso,latte,cappuccino,mocha<drink +hot +fast #3a1a0a
iced_coffee<coffee !ice +cold -hot
decaf<coffee -fast
tea,chai,cuppa<drink +hot +healing #b06a20
green_tea,matcha<tea #70a040
iced_tea<tea !ice +cold -hot
bubble_tea,boba<drink ~sticky +sweet #c09060 #1a1a1a
tapioca_pearls<boba @ball s1 ~sticky
hot_chocolate,cocoa<drink +hot +sweet +sleepy #4a2a1a
eggnog<drink #f0e0b0
kombucha<drink +sour +gross #c0a040
sparkling_water,seltzer,club_soda<drink +explosive #e0f0ff
tonic<drink
cider<drink #d09030
mocktail<drink +party #e040a0
punch_drink,fruit_punch<drink +party #e02050
milk_carton<milk @box
wine,grape_wine<drink +sleepy #701030
champagne,bubbly<wine +explosive +party #f0e0a0
vinegar<sauce +sour +smelly !stink #8a5a2a
broth_cube,bouillon<soup @box
# ── sauces & condiments ──
ketchup,catsup,tomato_sauce<sauce #c01a10
mustard<sauce #e0b020
mayo,mayonnaise<sauce @blob #f8f4e0
relish<sauce #5a8a2a
bbq_sauce,barbecue_sauce<sauce #6a2a10
hot_sauce,chili_sauce<sauce !fire +spicy +hot #d01a0a
ranch,ranch_dressing,salad_dressing<sauce #f8f4e8
soy_sauce<sauce #2a1a0a
fish_sauce<sauce +smelly +gross !stink #8a4a1a
gravy<sauce @blob ~slippery #8a5a2a
tartar_sauce<sauce #e8e8d0
pesto<sauce @blob #4a8a2a
marinara,pasta_sauce,spaghetti_sauce<sauce #c02a10
alfredo<sauce #f0e8c0
cheese_dip,queso<sauce #f0a020
wasabi<sauce @blob +spicy !fire #8ab040
horseradish<sauce +spicy +smelly
curry_sauce<sauce +spicy #d08020
chutney<sauce #a05010
oil,olive_oil,cooking_oil,vegetable_oil<sauce %liquid ~slippery #d0c040
salt,sea_salt,table_salt<food @cloud s1 m1 ~rough #fffffc
pepper,black_pepper<spice +spicy #1a1a1a
spice<food @cloud s1 m1 #c07020 #a03010
cinnamon<spice @stick +sweet #a04a20
nutmeg,clove,cloves<spice @ball
paprika,chili_powder<spice +spicy #d03010
cayenne_powder<spice +spicy !fire
turmeric,saffron<spice #e0a010
cumin,coriander,cardamom,allspice<spice
vanilla<spice +sweet #f0e0b0
mustard_seed<spice
curry_powder<spice #d09020
baking_soda,baking_powder,bicarb<food @cloud ~fluffy #fffffc
cornstarch<flour
yeast_packet<yeast
yeast_spread<sauce ~sticky +gross #2a1a0a
# ── herbs ──
herb<plant @blob s1 m1 ~soft +smelly #4aa040
basil<herb #3a9a3a
parsley,cilantro,dill<herb
mint_leaf<herb #50c070
rosemary,thyme,sage_herb,oregano<herb
lavender<flower @stick +sleepy #8a60c0
chives<herb @stick
# ── mushrooms & fungi ──
toadstool,fly_agaric<fungus @cone s2 +toxic !poison #d02020 #fffcf0
magic_mushroom<fungus +dizzy !magic +funny #e0c080
button_mushroom,champignon<mushroom #f0e8d8
portobello<mushroom s2 #8a6a4a
shiitake<mushroom #7a5a3a
truffle_fungus<fungus @ball s1 +valuable +smelly #3a2a20
puffball<fungus @ball s2 ~soft +explosive #f0ece0
mold,mould<fungus @blob +gross +smelly !poison #5a8a6a #a0c0a0
yeast_fungus<yeast
lichen<fungus @blob ~rough #a0c090
mushroom_cloud<fungus @cloud s5 +explosive +smoky #a0a0a0
shelf_fungus,bracket_fungus<fungus @disc ~hard
# ── flowers ──
rose,roses<flower ~spiky +love #d01a2a #3a8a30
sunflower<flower s3 #f0c020 #5a3a10
daisy<flower #fffcf0 #f0d040
tulip<flower @cone #e04a6a
lily,lilies<flower #fffcf0
orchid<flower #c060c0
daffodil<flower #f0e040
dandelion<flower @ball ~fluffy +floaty #f0e040 #f8f8f8
poppy<flower #d02a20
violet<flower #6a3a9a
lotus<flower +floaty #f0a0c0
marigold,carnation,peony,hibiscus,petunia,pansy<flower
cherry_blossom,sakura<flower @cloud +floaty #f8c0d0
bouquet,flowers<flower @blob s3 +love
petal,petals<flower @blade s1 +floaty ~soft
pollen<flower @cloud s1 m1 +floaty #f0d040
venus_flytrap,flytrap<plant +biting +alive +scary s2 #3a8a30 #c03030
carnivorous_plant,man_eating_plant<venus_flytrap s4 +scary
# ── cacti, succulents ──
cactus,cacti,saguaro<plant @stick s4 m3 ~spiky ~hard #3a8a40
prickly_pear<cactus @disc s2 +edible
barrel_cactus<cactus @ball s2
aloe,aloe_vera<plant @cone +healing ~spiky s2 #6aa050
succulent<plant @blob s1 ~soft #70b080
thorn,thorns,bramble<plant @shard ~spiky ~sharp s1 #5a4a2a
nettle,stinging_nettle<plant +stinging ~spiky #3a8a30
poison_ivy,poison_oak<plant +toxic !poison #4aa040
ivy,vine,vines<plant @stick ~soft +crawling #2a7a3a
# ── plants, grass, crops ──
grass,lawn,turf<plant @blob ~soft s2 #4aa040
hay,straw_bale,haystack<plant @blob ~rough +flammable #d8b050
bush,shrub,hedge<plant @blob s3 m2 #2a7a30
fern<plant #2a8a3a
moss<plant @blob ~soft ~fluffy s1 #4a8a30
bamboo<plant @stick %wood ~hard s4 #8ab040
reed,cattail<plant @stick s3
tumbleweed<plant @ball ~spiky ~rough +spinning s3 m1 #b09a60
cotton_plant,cotton_boll<plant @ball ~fluffy s1 m1 #fffcf8
cotton_wool<cotton_plant @cloud
tobacco_leaf,hemp<plant
tea_leaf<plant @blade s1
leaf,leaves,foliage<plant @blade s1 m1 +floaty ~soft #3a9a3a
autumn_leaf<leaf #d06a20
stick,branch,twig,stick_wood<tree @stick s2 m1 ~hard %wood #6a4a2a
log,tree_trunk<tree @stick s4 m5 %wood
stump<tree @box s3 m5
sapling<tree s3 m2
seedling,sprout_plant,beanstalk<plant +growing
bulb<plant @ball s1 m1
mushroom_plant<mushroom
weed,weeds<plant ~rough
fruit_bowl<fruit @blob s3
# ── trees ──
oak,oak_tree<tree s5 #6a4a2a
pine,pine_tree,fir,spruce,evergreen<tree @cone ~spiky #2a6a3a
christmas_tree,xmas_tree<pine +party +glowing
palm,palm_tree<tree @stick #8a6a3a #3a9a3a
willow<tree
maple<tree #d03a20
birch<tree #f0ece0 #1a1a1a
redwood,sequoia<tree s5 m5 #8a4a2a
cherry_tree,apple_tree<tree
baobab<tree @blob
bonsai<tree s2 m2 +cute
mangrove<tree
pinecone,pine_cone<tree @cone s1 m1 ~spiky ~hard #6a4a2a
treehouse_wood<tree @box
sap,tree_sap,resin<tree @blob %goo ~sticky s1 #e0a020
sawdust<wood_chip @cloud
wood_chip,woodchip,mulch<tree @shard s1 m1 #b08a50
firewood<log s3 +flammable
timber,lumber<log @slab
coconut_milk<milk
coconut_water<drink
# ── misc food items ──
tofu_block<tofu
soy_milk,almond_milk,oat_milk<milk
rice_ball<onigiri
sprinkle_donut<donut
jelly_donut<donut ~soft
bear_claw<danish
cinnamon_roll<bun ~sticky #c08040
sticky_bun<cinnamon_roll
toaster_pastry<pastry @slab
taffy,saltwater_taffy<candy ~sticky +stretchy
popping_candy,crackle_candy<candy @cloud +explosive +loud s1
fizzy_candy<popping_candy
mint_candy<mint +explosive
cough_drop<candy +healing
sherbet_dip<candy
spaghetti_and_meatballs<spaghetti
turkey_leg<roast_turkey @stick
salmon_fillet<fish_fillet
pot_noodle<ramen
banana_bread<bread +sweet
zucchini_bread<bread
oatcake<cracker
graham_cracker<cracker
animal_cracker<cracker @creature +cute
wafer<cracker +sweet
sundae_cherry<cherry
gravy_boat<gravy
syrup_bottle<syrup
`;
