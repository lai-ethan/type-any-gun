// Adjectives and modifiers: they change a payload (size, mass, material, element, traits, colour).
export const ADJS = `
# ── size ──
big,large,bigger,larger s+1
huge<big s+1
giant,gigantic,ginormous,humongous,enormous,gargantuan,jumbo,massive,mammoth,monster_sized<huge
colossal,titanic,immense,planet_sized,mountainous<giant s+1
mega,megaa,mega_sized<giant
mega_big<mega
small,smol,smaller s-1
little,lil,littl<small
tiny,teeny,teensy,wee,itty_bitty,itsy_bitsy,bitsy,petite<small s-1
mini,miniature,pocket,pocket_sized,compact<small
micro,microscopic,minuscule,nano,teeny_tiny<tiny s-1
chonky,chonk,chunky,chubby,fat,plump,thicc,rotund,portly s+1 m+1 +funny
skinny,thin,slim,lean,slender m-1
tall,towering s+1
long s+1 @stick
short,stubby s-1
wide,broad,fat_wide s+1
oversized,outsized,overgrown,king_sized,extra_large,xxl s+2
bulky,hefty,burly s+1 m+1
stocky m+1
# ── weight ──
heavy,weighty,dense,leaden m+2
light,lightweight m-1
feather_light,featherlight,airy,wispy,flimsy m-2 +floaty
weightless,gravity_free,zero_g,floaty_light m-2 +floaty
ponderous<heavy m+1
anvil_heavy,crushing,mega_heavy<heavy
# ── temperature and fire ──
hot,heated,warm +hot !fire
scorching,sizzling,blazing,searing,boiling,steaming,red_hot,white_hot<hot m+0 #e05020
burning,fiery,ablaze,on_fire,afire,blazy !fire +hot +flammable #f06020 #f0c030
flaming,flamey,flaming_hot,flamin,inflamed<burning
smoldering,smouldering,smoking,smoky +smoky !fire #5a5a5a
molten,melted_metal,liquid_hot %liquid !fire +hot #ff5a10 #f0a020
volcanic,magma,magmatic<molten %stone
spicy,peppery,zesty,fiery_hot,piquant,chilli,chili +spicy !fire #d02a10
mild_hot,tangy +sour
cold,cool,chill +cold
frozen,freezing,icy_cold,frosty,frosted,glacial,arctic,polar,iced_over !ice +cold %ice #bfe8ff
icy,icey,ice_cold,iced<frozen ~slippery
chilly,chilled,nippy,brisk<cold
snowy,snow_covered,wintry,winter,blizzard !ice +cold #ffffff #cfe8ff
steamy,steamed,humid +hot !water
sunny,sunlit,sun_baked +hot +blinding #ffd84a
# ── electric and energy ──
electric,electrical,electrified,shocking,zappy,zapping,lightning_fast,lightning !shock +fast #f0e040 #40a0ff
charged,static,live_wire,voltaic,hyper_charged<electric
shocked,sparky,sparking<electric
radioactive,irradiated,nuclear_waste,atomic,glowy_green !radiation +glowing +toxic #70ff40
nuclear,thermonuclear,fission,fusion<radioactive +explosive
plasma,plasmic %energy +glowing +hot #ff60e0 #60e0ff
laser,lasery,photon %light +glowing +blinding #ff2020
energy,energetic,powered %energy +glowing
solar,sun_powered<energy +hot
sonic,supersonic,soundwave !sound +fast +loud
# ── toxic, acid, holy, dark, magic ──
toxic,toxicity,biohazard,hazardous,contaminated !poison +toxic #7ae020
poisonous,poisoned,envenomed,poisony,pizen<toxic
venomous,venom,snake_bitten +venomous !poison #60c030
acidic,acid,corrosive,caustic,sizzly,burny_acid !acid +toxic %liquid ~slippery #b0ff30
holy,sacred,divine,heavenly,angelic,celestial,godly !holy +glowing #fff4b0 #ffffff
blessed,hallowed,consecrated,sanctified<holy +lucky
cursed,hexed,jinxed,damned,doomed,unholy !dark +cursed #5a1a7a
haunted,possessed,poltergeist,haunting<cursed +ghostly +scary
dark,shadowy,shadow,black_magic,umbral !dark %shadow #1a1a2a
demonic,devilish,diabolical,hellish,infernal,satanic,hell,hellfire<dark +scary +angry !fire #c01010 #300000
magic,magical,mystical,arcane,sorcerous,witchy,wizardly,mystic !magic +glowing #a060ff #60c0ff
enchanted,spellbound,bewitched,charmed,fairy,fairytale<magic +lucky
cosmic,galactic,stellar,astral,starry,space,interstellar,universe,celestial_space !magic +glowing #201060 #a080ff #ffffff
alien,extraterrestrial,otherworldly,ufo_like !radiation +glowing #60ff90 #20a060
windy,breezy,gusty,airflow,tornado_like !wind +fast
stormy,thunderous,tempestuous !shock !wind +loud #404a5a
# ── wet, sticky, slimy ──
wet,watery,aquatic,damp,moist,dripping,drippy,dripping_wet,soaked,drenched,sopping,splashy !water ~slippery %liquid #4aa0e0
soggy,soaking,saturated,waterlogged,mushy_wet<wet +gross ~soft
slimy,slime_covered,slimey,slippery_slime,sluggy,snotty,gloopy,goopy ~slippery ~sticky +gross %goo #7ad03a
sticky,tacky,adhesive,clingy,gluey,glue_like,gummed ~sticky
gooey,gloppy,gunky,gooky,gooeyy,viscous,gelatinous,syrupy %goo ~sticky ~soft
muddy,mud_covered,dirty,filthy,grimy,grubby,soiled,dusty %dirt +gross #6a4a2a
crusty,crusted,scabby,flaky,caked,encrusted ~rough ~brittle +gross
rotten,rotting,decaying,putrid,spoiled,spoilt,festering,decomposing,rancid,off,gone_off +gross +smelly !poison #6a7a2a #4a3a1a
moldy,mouldy,mildewed,fuzzy_mold,moldy_green,musty ~fluffy +gross #5aa05a #a0c0a0
stinky,stinking,reeking,pongy,whiffy,rank,funky,foul,yucky_smell,gassy,farty,malodorous,smelly_stinky !stink +smelly #9aa030
smelly,smells_bad,odorous,odoriferous,niffy<stinky
gross,disgusting,icky,yucky,yuck,nasty,revolting,repulsive,vile,grody,gnarly_gross,sickening,nauseating,vomitous +gross
fragrant,perfumed,scented,aromatic,sweet_smelling,flowery,floral,perfumey,aromatic_sweet +smelly +cute #e0a0e0
juicy,succulent,moist_juicy,dripping_juicy,fruity %liquid ~soft +edible
# ── texture and surface ──
crispy,crisp,crunchy,crunchie,crackly,brittle_crisp,toasted,fried ~brittle +edible #d0a040
crunchy_snap<crunchy +loud
soft,gentle_soft,tender,pillowy,cushy,cushiony,velvety,silky ~soft
fluffy,fuzzy,furry,fleecy,woolly,woolen,wooly,fluff,downy,feathery,puffy,cloudy_soft,plushy,plush,cottony ~fluffy ~soft +cute
squishy,squashy,squeezy,squidgy,spongy,sponge_like,mushy,pliable,malleable ~soft +stretchy
bouncy,boingy,bouncing,springy,boing,elastic,resilient,trampoline,trampolines ~bouncy +hopping
rubbery,rubberized,rubber_like,stretchy_rubber %rubber ~bouncy +stretchy
stretchy,stretchable,stretched,flexible,bendy,bendable,elasticky +stretchy
sharp,razor_sharp,keen,razorsharp,knife_like,razor,honed,whetted,edgy_sharp ~sharp
pointy,pointed,pointier,tapered,tapering,needle_like,spearlike,spear_like @cone ~sharp
spiky,spikey,spiked,thorny,prickly,barbed,porcupine_like,spinous,spiny ~spiky
jagged,serrated,zigzag,saw_toothed,sawtooth,toothy_edge,notched,craggy,ragged ~sharp ~rough
smooth,sleek,polished_smooth,glossy_smooth,streamlined,silky_smooth,frictionless ~slippery
slippery,slick,slippy,slidey,slithery,lubricated,slip_n_slide ~slippery
greasy,greazy,buttery,fatty,lardy,fat_covered,lubed ~slippery +gross %liquid #d0b040
oily,oil_slicked,oil_covered,slick_oil,petroleum,crude %liquid ~slippery #1a1a1a #302a10
rough,coarse,scratchy,bumpy,lumpy,gritty,abrasive,sandpapery,craggy_rough ~rough
hard,solid,rigid,stiff,firm,unyielding,tough_hard ~hard
tough,sturdy,durable,hardy,resilient_tough,rugged,robust,strong_built,reinforced,armored,armoured,armor_plated,plated +tough ~hard
brittle,fragile,delicate,breakable,crumbly,fragile_thin,cracky,easily_broken ~brittle
shattering,shatterable,crackable,crackable_glass<brittle +loud
round,rounded,spherical,circular,globe_like,orb_like,globular,ball_shaped,roly_poly @ball
flat,flattened,pancake_flat,squashed_flat,two_dimensional,paper_thin,wafer_thin @disc
square,cubic,cube,cube_shaped,boxy,blocky,rectangular,box_shaped,cuboid,squared,pixelated @box
ring_shaped,ringed,hoop,hoop_shaped,doughnut_shaped,donut_shaped,annular,circle_shaped @ring
blobby,blob_like,amorphous,shapeless,blobular,lumpy_blob,formless @blob ~soft
# ── materials ──
golden,gold,gilded,gold_plated,goldy,solid_gold,aurum %metal +valuable #ffd700 #c9a000 m+1
silver,silvery,silver_plated,argent,platinum,chrome,chromed,mirrored,mirror %metal #c0c0d0 #f0f0f8
iron,irony,wrought_iron,cast_iron,ironclad,ferrous %metal m+1 #5a5a62
steel,steely,stainless,stainless_steel,steel_plated,tungsten,titanium,metallic,metal,metal_plated,metalic %metal ~hard m+1 #a0a8b0
copper,coppery,brass,brassy,bronze,bronzed %metal #b87333 #d09050
wooden,wood,woody,timber,oak,oaken,wood_grain,plank,planked,log_like,bamboo,plywood %wood ~hard #8a5a2a
stone,stony,stoney,rock,rocky,rock_hard,boulder_like,granite,marble,marbled,cobblestone,concrete,cement,brick,bricky %stone ~hard ~rough m+1 #8a8a8a
glass,glassy,glasslike,window_glass,transparent,see_through,clear,translucent,pane %glass ~brittle ~sharp #c0e8f0
crystal,crystalline,crystaline,gem_like,gemmy,jeweled,jewelled,gemstone,sparkly_crystal %crystal ~sharp +glowing #a0e0ff #e0a0ff
diamond,diamonds,diamond_studded,diamond_tipped,brilliant %crystal ~hard ~sharp +valuable #e0f8ff #ffffff
emerald,emerald_green<crystal +valuable #20b060
ruby,ruby_red<crystal +valuable #d01040
sapphire,sapphire_blue<crystal +valuable #2040c0
paper,papery,paper_thin_sheet,papier_mache,origami,folded,newsprint,tissue_paper,parchment,scroll_like,cardboardy %paper ~soft m-1 #f0ead8
cardboard,card_board,corrugated,boxy_cardboard,carton<paper ~rough #b08850
plastic,plasticky,plasticy,synthetic,pvc,acrylic,polymer,vinyl,foam %plastic #e04040
foamy,foam_like,frothy,bubbly,sudsy,lathered,soapy,soap_covered,bubble_filled %goo ~soft +floaty #f0f8ff
rubber,rubbered,tire_like,tyre_like,latex<rubbery
chocolate,chocolatey,choccy,choco,cocoa,fudgy,brownie_like %food +edible +sweet #5a3018
cheesy,cheese,cheddar,cheese_like,fromage,swiss_cheesy,melted_cheese,mozzarella_like,cheesy_gooey %food +edible +smelly ~soft #f0c030
candy,candied,candy_coated,sugary,sweet,sugar,sugar_coated,saccharine,syrup_coated,toffee,lollipop_like,caramel,caramelized %food +edible +sweet #ff60a0 #60d0ff
gummy,gummi,gummy_like,chewy,jellied,gelatin,gelatinous_gummy,taffy,gum_like %food +edible +sweet ~bouncy ~sticky #ff4060 #60e040
jelly,jellylike,jelly_like,jiggly,wobbly,wiggly,wobbling,jiggling %goo ~soft ~bouncy +edible +sweet #e02060
ice,ice_made,iced_solid,ice_block,ice_cube,icicle,made_of_ice %ice ~slippery ~brittle +cold #bfe8ff
lava,lava_made,lavaesque,made_of_lava %liquid !fire +hot #ff4a10 #301000
bony,bone,skeletal,skeleton,skeleton_like,skull_like,boney,bone_white,calcified %bone ~hard #f0ead0
meaty,meat,beefy,bloody,gory,raw_meat,fleshy,flesh,fleshlike %flesh +gross ~soft #c04040
cloth,cloth_made,fabric,cloth_like,woven,knitted,cotton,cottony_cloth,denim,linen,silk,satin,velvet,woolly_cloth %cloth ~soft
sandy,sand,sand_made,gritty_sand,dune_like,beachy %sand ~rough #e0c880
smoky_gas,gaseous,gas,vapour,vapor,airlike,misty,foggy,fog,hazy,cloudlike,mist,steamy_mist %gas +floaty m-2
leafy,leaf,green_leafed,plant_based,vegetal,herbal,mossy,moss,grassy,vine_covered,ivy,overgrown_plant %plant ~soft #3a9a3a
earthy,earth,dirt_made,clay,clayey,adobe,mud_brick %dirt ~rough #7a5a3a
bloody_red,blood_soaked,blood,blood_stained,bloodstained,crimson_wet %liquid +gross +scary #a01010
inky,ink,ink_black,inkwell,ink_covered %liquid ~slippery #101030
milky,milk,creamy,cream,creamed,dairy,lactic %liquid %food +edible #f8f4ec
honeyed,honey,honey_coated,honey_covered,nectar,nectared %goo ~sticky +sweet +edible #e0a020
# ── colours ──
red,reddish,scarlet,reddy #e02020
crimson,ruby_colored,maroon,burgundy,wine_red,cherry_red,blood_red<red #a01030
blue,bluish,azure,cobalt,navy,sky_blue,ocean_blue,royal_blue,cyan,teal,turquoise #2060e0
green,greenish,lime,emerald_colored,olive,forest_green,mint,mint_green,lime_green,verdant #30b040
purple,violet,lavender,lilac,indigo,plum,magenta_ish,purplish,amethyst #8040c0
pink,pinkish,rose,rosy,salmon,blush,bubblegum,hot_pink,fuchsia,magenta #ff80b0
orange,orangey,tangerine,amber,pumpkin_colored,peach,apricot,rust_orange #f08020
yellow,yellowish,lemon,lemony,banana_colored,mustard,sunshine,canary,blonde #f0e030
black,jet_black,pitch_black,coal_black,ebony,onyx,inky_black,midnight,charcoal,sooty,soot_covered #1a1a1a
white,snow_white,pure_white,ivory,cream_colored,bone_colored,pearl,pearly,milky_white,chalk,chalky,pale #f4f4f4
gray,grey,greyish,grayish,ashen,ash_gray,slate,slate_gray,dull,dreary,drab,monochrome #808890
brown,brownish,tan,beige,chestnut,hazel,mahogany,chocolate_brown,coffee_colored,earth_toned,khaki,caramel_colored,sepia #7a4a2a
golden_yellow,gold_colored,goldenrod,sunflower_yellow<yellow #ffd040
rainbow,rainbowy,multicolored,multicoloured,colorful,colourful,technicolor,prismatic,kaleidoscopic,psychedelic,tie_dye,polychrome,vibrant,spectrum #ff2020 #40d040 #2060ff +party
neon,neony,neon_lit,fluorescent,day_glo,glowstick,lit_up,illuminated,blacklight,uv,ultraviolet,electric_colored +glowing #40ff80 #ff40e0 #40e0ff
glittery,glittering,glitter,glittered,sparkly,sparkling,sparkle,sparkled,sequined,sequinned,bedazzled,bejeweled,shimmery,shimmering,twinkly,twinkling,glitzy,glam,glamorous,disco +party +glowing #ffe080 #ff80e0
shiny,shining,shinier,gleaming,glossy,lustrous,bright,brilliant_shiny,polished,burnished,glistening,glinting,radiant,shimmer,buffed,waxed,reflective +glowing
glowing,glowy,glow_in_the_dark,glowworm,luminous,luminescent,bioluminescent,phosphorescent,lit,aglow,beaming,light_up,lightup,glow +glowing #e0ff80
rusty,rusted,rusting,corroded,oxidized,oxidised,tarnished,weathered,decrepit,worn,worn_out,beat_up,battered,old_rusty %metal ~rough ~brittle #8a4a20
pastel,pastelly,soft_colored,muted,faded,washed_out,cutesy_colors,candy_colored #f0c0e0 #c0e0f0 #e0f0c0
camouflage,camo,camouflaged,army_green,military_green,khaki_green,jungle_green #5a6a3a #3a4a2a
striped,stripey,stripy,zebra_striped,tiger_striped,candy_striped,barber_striped #202020 #f0f0f0
spotted,spotty,polka_dot,polka_dotted,dotted,dotty,speckled,freckled,leopard_spotted,dappled,mottled #f0f0f0 #c02020
dark_color,darker,deep,deeper<dark_ish
dark_ish,dim,dusky,gloomy,murky,somber,sombre,shaded,shady,unlit,dimmed,twilit,tenebrous s+0 #2a2a3a
bright_color,lighter_color,brighter,vivid,vibrant_bright,intense_color,bold_color,loud_color #ff5030
# ── mood and character ──
angry,mad,irate,enraged,raging,livid,seething,grouchy,cranky,irritated,annoyed,mean,aggressive,hostile,fierce,ferocious,fuming +angry +fast #e02020
furious,rageful,wrathful,vengeful<angry s+1
grumpy,grouch,moody,sulky,surly,crabby,ornery,testy,scowling +angry +slow
happy,joyful,cheerful,glad,jolly,merry,cheery,delighted,smiley,smiling,upbeat,joyous,elated,gleeful,chipper +cute #ffd040
cute,adorable,precious,lovable,cuddly,huggable,kawaii,darling,endearing,charming,pretty,cutesy,cutie,snuggly +cute ~soft
sad,unhappy,glum,depressed,miserable,sorrowful,crying,weeping,teary,heartbroken,sobbing,melancholy,woeful +slow !water #4a60a0
sleepy,tired,drowsy,snoozy,sleeping,asleep,napping,snoring,yawning,dozy,exhausted,weary,groggy,zonked +sleepy +slow
lazy,idle,sluggish,lethargic,slothful,lazybones,listless +slow
hyper,hyperactive,jittery,wired,caffeinated,zippy,spazzy,twitchy,manic,frantic,frenzied,restless,antsy,peppy +fast +dizzy
crazy,insane,bonkers,nuts,nutty,loony,loopy,cuckoo,wacky,zany,wild,berserk,deranged,unhinged,bananas,cray,kooky,batty,wacko,lunatic +dizzy +funny +fast
dizzy,woozy,giddy,disoriented,lightheaded,confused,befuddled,bewildered,delirious,swirly +dizzy
silly,goofy,funny,hilarious,comical,ridiculous,absurd,clownish,ludicrous,jokey,humorous,amusing,whimsical,clowny,daft,dorky,dopey,goofball +funny +party
derpy,derp,dumb,stupid,clumsy,bumbling,doofy,oafish,boneheaded +funny +slow +dizzy
evil,malevolent,sinister,wicked,villainous,malicious,nefarious,vicious,fiendish,spiteful,dastardly,naughty,maleficent +cursed +scary !dark #5a1a3a
scary,frightening,terrifying,horrifying,fearsome,menacing,intimidating,ghastly,dreadful,petrifying,bloodcurdling,freaky,nightmarish,spine_chilling +scary
creepy,eerie,uncanny,unsettling,weird,strange,odd,peculiar,bizarre,macabre,ghoulish,gruesome,disturbing,sketchy +scary +ghostly
spooky,spoopy,spooktacular,mysterious +scary +ghostly !dark #4a2a6a #f08020
brave,courageous,bold,fearless,heroic,valiant,gallant,daring,intrepid,plucky,gutsy,dauntless +tough
loyal,faithful,devoted,trusty,dutiful,steadfast,obedient,tame,domesticated,trained,doglike,doggy +pet +cute
friendly,kind,nice,amiable,sociable,affable,welcoming,helpful,caring,polite +love
loving,affectionate,adoring,fond,smitten,cuddling,hugging,kissing,kissy,lovestruck,lovesick +love #ff4080
romantic,valentine,heart_shaped,lovey,amorous,hearts,cupid,lovebird +love #ff2060 #ff80a0
shy,timid,bashful,meek,reserved,sheepish,coy,skittish,nervous,anxious,hesitant,mousy s-1
sneaky,stealthy,stealth,ninja_like,sly,furtive,covert,secretive,crafty,cunning,undercover,tricky,prowling +ghostly s-1
royal,regal,kingly,queenly,majestic,noble,imperial,princely,crowned,sovereign +valuable %metal #ffd700 #8020a0
fancy,posh,luxurious,deluxe,elegant,classy,swanky,expensive,pricey,lavish,opulent,rich,premium,ritzy,exquisite,bougie +valuable +cute
cheap,shoddy,junky,trashy,cheapo,knockoff,ramshackle,rickety,janky,scrappy,tattered,tatty,shabby ~brittle +funny
ancient,old,aged,antique,elderly,vintage,prehistoric,archaic,primeval,medieval,fossilized,mummified,crumbling,retro ~rough ~brittle +cursed #8a7a5a
young,new,newborn,baby,babyish,infant,juvenile,youthful,toddler,fresh,brand_new,pristine,rookie s-1 +cute
cyber,robotic,robot,robo,cybernetic,techno,high_tech,digital,futuristic,sci_fi,scifi,cyberpunk,machine,bionic,mecha,electronic,computerized,artificial,steampunk,clockwork,wind_up,windup +mechanical %metal ~hard
mechanical,motorized,engine_powered,hydraulic,diesel,geared<cyber +loud
explosive,boomy,blasting,detonating,booming,dynamite,tnt,exploding,erupting,kaboom,bomb_like,incendiary,pyrotechnic,combustible +explosive +loud !fire
volatile,hair_trigger,temperamental<explosive +angry
unstable,glitchy,glitching,shaky,precarious,wonky,unsteady,flickering,flux +explosive +dizzy +transform
homing,heat_seeking,self_guided,guided,tracking,targeting,locked_on,auto_aim,aimbot,seeker,hunting,stalking,chasing,pursuing,following,hound_like +seeking
smart,clever,intelligent,brainy,genius,witty,wise,shrewd,savvy,astute,nerdy,geeky,big_brain,tactical,strategic +seeking
ricocheting,rebounding,ricochet,boinging,pinging,springing,pogo ~bouncy +hopping
returning,boomerang,comeback,round_trip,yo_yo,yoyo,self_returning,retractable,reusable +returning +spinning
spinning,spin,whirling,twirling,twisting,rotating,revolving,gyrating,swirling,spiraling,spiral,vortex,pinwheel,propeller,spun,spinner,rotor +spinning +dizzy
flying,airborne,winged,wing,soaring,gliding,hovering,aerial,flapping,fluttering,jetpack,levitating,aloft,swooping,rocket_powered,rocket +flying +floaty
floating,floaty,buoyant,afloat,drifting,suspended,balloon_like,balloony,inflated,inflatable,helium,anti_gravity,antigravity,bobbing,adrift +floaty m-1
ghostly,ghost,ghosty,phantom,spectral,wraith_like,ethereal,incorporeal,spirit_like,ectoplasmic,vaporous,ghostlike %energy +ghostly +floaty
invisible,unseen,hidden,cloaked,vanishing,disappearing,fading,imperceptible,undetectable,phased,intangible +ghostly +transform
loud,deafening,blaring,ear_splitting,earsplitting,roaring,screaming,shrieking,shrill,piercing,raucous,rowdy,noisy,boisterous,bellowing,howling,screechy,squealing,amplified +loud !sound
silent,quiet,hushed,mute,soundless,noiseless,whisper,whispering,peaceful,tranquil,still,calm,serene,muffled,silenced,speechless,inaudible -loud
musical,melodic,tuneful,harmonic,symphonic,orchestral,singing,sing_song,chanting,humming,whistling,lyrical,rhythmic,jazzy,groovy,rocking,rapping,dancing,choir,operatic,serenading +musical $chime
swarming,swarm,buzzing,crowd,crowded,flocking,herd,mob,horde,legion,many,multiple,numerous,countless,teeming,infested,plague,cluster,bunch,pack,squad,gang,colony,hive +swarm
multiplying,multiply,duplicating,duplicate,cloning,cloned,clone,replicating,copying,splitting,breeding,spawning,proliferating,doubling,double,twin,fractal,exponential +swarm +growing
growing,grow,growth,swelling,swollen,expanding,enlarging,inflating,bloating,bloated,ballooning,sprouting,burgeoning,ever_growing,supersizing +growing
shrinking,shrink,shrunk,shrunken,diminishing,dwindling,contracting,compressing,compressed,deflating,deflated,wilting,withering,shriveling,reduced,miniaturized,receding +shrinking
mutant,mutated,mutating,mutation,mutagenic,hybrid,deformed,malformed,misshapen,grotesque,freakish,aberrant,transformed,transforming,morphing,shapeshifting,metamorphic,evolving,evolved,warped,twisted,distorted,gnarled +transform +gross +scary #60e040
undead,zombified,zombie_fied,zombie_like,zombie,risen,resurrected,reanimated,lifeless,corpse_like,cadaverous,necrotic,graveyard,mummy,grim,deathly,morbid,corpse !dark +gross +cursed #8a9a7a #3a4a3a
vampiric,vampire,vampirish,bloodsucking,bloodthirsty,fanged,fangy,batlike,nocturnal,moonlit,lunar,leeching,parasitic,draining,gothic,goth,bitey +biting +scary !dark #6a0a1a
hungry,starving,starved,famished,ravenous,hangry,peckish,voracious,greedy,gluttonous,gobbling,devouring,munching,munchy,chomping,chompy,carnivorous,man_eating,flesh_eating,insatiable,toothy,jawed,gnashing,snapping,snappy +biting +angry
feral,beastly,untamed,animalistic,bestial,primal,primitive,uncivilized,rampaging,rampant,marauding,stampeding,predatory,wolfish,wolf_like,catlike,feline,canine,bearish,leonine,tigerish,reptilian,snake_like,serpentine,draconic,dragon_like +angry +biting +scary
rabid,rabies,foaming,frothing,mad_dog,diseased,infected,infectious,contagious,viral,germy,bacterial,sick,ill,sickly,feverish,nauseous,queasy,pukey,barfy +biting +angry +gross +toxic #c0d0a0
lucky,fortunate,four_leaf,clover,shamrock,horseshoe,jackpot,winning,victorious,fortuitous,serendipitous,auspicious,fated,talisman,amulet,wishing +lucky +valuable
healing,healer,heals,heal,healthy,wholesome,restorative,rejuvenating,revitalizing,refreshing,regenerating,regenerative,curative,therapeutic,soothing,relaxing,medic,vital,life_giving,reviving,mending,bandaged,first_aid +healing +glowing #60ff90 #ffffff
medicinal,medicine,medicated,pharmaceutical,pill,tablet,capsule,tonic,elixir,antidote,serum,vaccine,antiseptic,sterile,disinfected,clean,cleansing,spotless,squeaky_clean,hygienic,sanitized +healing %liquid #e0f0ff
magnetic,magnet,magnetized,magnetism,attractive,attracting,polarized,ferromagnetic,electromagnetic,clinging,gravitational,gravity,black_hole,singularity,vacuum,sucking,suction +magnetic %metal #d02020 #2040d0
fast,quick,speedy,rapid,swift,fleet,hasty,hurried,rushing,dashing,sprinting,racing,racer,zooming,whizzing,breakneck,high_speed,express,accelerated,streaking,instant,nimble,agile,spry,hare_like,cheetah_like,bullet,hypersonic,warp_speed,light_speed,lightspeed,mach +fast
turbo,turbocharged,nitro,nitrous,boosted,boost,booster,overdrive,overclocked,supercharged,souped_up,pumped,juiced,amped,revved,full_throttle,hyperdrive,hyperspeed,afterburner,jet,jet_powered,propelled +fast +loud
slow,slowed,slowly,slower,snail,snail_like,crawling_slow,creeping,plodding,trudging,lumbering,ambling,dawdling,leisurely,unhurried,gradual,delayed,laggy,lagging,tardy,dragging,molasses,tortoise,turtle_like,sloth,sloth_like,stagnant +slow
mighty,powerful,strong,mightier,stronger,potent,forceful,muscular,muscly,buff,brawny,hulking,herculean,vigorous,stout,indomitable,invincible,unbeatable,unbreakable,indestructible,unstoppable,almighty,godlike,god_mode,superhuman,warrior,gladiator,viking,barbarian m+1 +tough
ultra,ultimate,maximum,max,maximal,supreme,paramount,peerless,unrivaled,unmatched,best,greatest,top_tier,elite,apex,pinnacle,boss,final_boss,hardcore,expert,master,grandmaster s+1
super,supa,super_duper,superb,superior,stupendous,tremendous,terrific,fantastic,fabulous,amazing,awesome,wonderful,marvelous,magnificent,splendid,spectacular,sensational,phenomenal,incredible,unbelievable,astonishing,stunning,glorious,gorgeous,superhero,caped +fast s+1 m+1
hyperbolic,hyperspace,hypermode<super s+1
extreme,extremely,xtreme,extra,extraordinary,exceptional,intense,intensified,severe,harsh,radical,rad,over_the_top,excessive,drastic,dramatic,hardcore_extreme,heavy_duty,industrial,military_grade,combat_ready,battle_ready,battle_scarred,battle_worn,war_torn s+1 +angry
legendary,legend,mythic,mythical,mythological,fabled,storied,famed,famous,renowned,celebrated,iconic,epic,epic_win,saga,knightly,chivalrous,paladin,crusader,mythril,mithril,adamantine,orichalcum,unobtainium %metal +valuable +glowing +lucky #ffd700 #ff8020 s+1
deadly,lethal,fatal,mortal,murderous,homicidal,killer,killing,slaying,slayer,assassin,sniper,deadeye,sharpshooter,marksman,accurate,precise,precision,pinpoint,unerring,infallible,never_miss +angry +scary +seeking
savage,brutal,brutality,brute,brutish,ruthless,merciless,pitiless,remorseless,relentless,unrelenting,implacable,barbaric,cruel,heartless,cold_blooded,callous,vengeance,revenge,vindictive,retribution,punishing,punisher +angry +scary m+1
overpowered,op,overpowering,overwhelming,overkill,overcharged,overloaded,overflowing,overbuilt,overengineered,overdone,overdriven,roided,cheesed,cheaty,cheating,cheat_code,hacked,hacker,hax,exploit,exploited +explosive s+1 m+1 +glowing
broken,bork,borked,busted,bricked,glitched,buggy,bugged,crashed,faulty,defective,malfunctioning,kaput,wrecked,ruined,destroyed,demolished,smashed,shattered,cracked,fractured,splintered,torn,ripped,shredded,mangled,mauled,beaten_up,bashed,dented,bent,crumpled,crushed,pulverized,disintegrated,vaporized,obliterated,annihilated ~brittle ~sharp +dizzy +funny
party,partying,partyish,celebration,celebrate,celebrating,celebratory,fiesta,carnival,confetti,streamer,streamers,balloons,pinata,gala,bash,shindig,rave,raving,clubbing,nightclub,dance_party,dancefloor,disco_party,hooray,hurray,yay,yippee,woohoo,whoopee,cheering,jubilant,exhilarating,thrilling,fun,funner,funnest,fun_filled,playful,playing,playtime,playground +party +funny +loud #ff40a0 #40d0ff #ffe040
festive,festival,festivity,fete,feast,banquet,holiday,seasonal,yuletide,yule,wreath,garland,tinsel,ornament,ornamental,decorated,decoration,decorative,adorned,embellished +party +glowing #e02020 #20a040 #ffd700
birthday,bday,anniversary,happy_birthday,candled,candlelit,candles,present,gift,gifted,gift_wrapped,wrapped,ribbon,ribboned,surprise,surprising +party +sweet +lucky #ff80c0 #80d0ff
christmas,xmas,christmassy,santa,santa_like,reindeer,sleigh,jingle,jingling,jingle_bell,candy_cane,mistletoe,holly,gingerbread,eggnog,fruitcake,stocking,elf_like,snowman,snowman_like,snowflake,snowflaked +party +cold +sweet #d02020 #20a040 #ffffff
halloween,trick_or_treat,jack_o_lantern,pumpkin,pumpkin_like,witch_like,witchcraft,costume,costumed,masked,masquerade,disguised,haunted_house,cobweb,cobwebbed,spiderweb,spider_web,webbed,webby,spidery,spider_like +scary +party !dark #f08020 #1a1a1a #6a2a8a
# ── more size and weight ──
puny,dinky,teeny_weeny,shrimpy,pint_sized,bite_sized,thumb_sized,fun_sized s-1
fist_sized,palm_sized,hand_sized s3
life_size,human_sized,man_sized s4
building_sized,house_sized,skyscraper_sized,city_sized,world_sized,earth_sized,moon_sized,galaxy_sized s5
elephantine,whale_sized,truck_sized,bus_sized,dinosaur_sized,king_size s5 m+1
spindly,lanky,gangly,wiry m-1 @stick
thick,stout_thick m+1
hollow,empty m-1
lead,leaden_weight m+1 %metal
ultralight,air_light,fluff_light m-2
# ── more elements and states ──
toasty,roasting,baking,sweltering,sultry<hot
lukewarm,tepid<warm
subzero,frigid,bitter_cold<frozen
hailing,hail,hailstone,sleety,sleet !ice !water +cold
drizzly,rainy,rain,raining,showery,pouring,torrential !water ~slippery
tidal,oceanic,marine,nautical,seaside,sea,seawater,salty,briny !water +smelly #2a7aa0
thundering,thunder,thundery,stormcloud,lightning_bolt,zapped,tesla !shock +loud
fire_breathing,pyro,inferno,cinder,cindery,ember,embers,embery,ashy,ash,charred,burnt,burned,scorched,singed !fire ~brittle #302820
wildfire,bonfire,campfire,torch_like,flare,flaring,sparkler<burning +glowing
haloed,halo,seraphic,cherubic,saintly,pious,righteous,pure,purified,virtuous !holy +glowing +healing #ffffe0
accursed,blighted,tainted,corrupted,corrupt,sinful,sin !dark +cursed #301040
voodoo,hex,hexing,jinx,curse,runic,rune,runed,runes,sigil,occult,eldritch !magic +cursed #6020a0
spellbinding,spelled,fey,faerie,pixie_like,pixie,sprite_like,fairy_dust,fairydusted,dusted !magic +glowing +cute #ff80ff #80ffff
alchemical,alchemy,brewed,brewing,bubbling,cauldron,simmering %liquid !magic +toxic #60e060
elemental,primal_element !magic +glowing
# ── more materials and textures ──
leather,leathery,hide,rawhide,suede,pleather %cloth ~rough #6a4020
knit,knitted_cloth,crocheted,yarn,yarny,felt,felted,fleece %cloth ~fluffy ~soft
lacy,lace,frilly,frill,ruffled,ruffly,tutu_like,tulle %cloth ~soft #ffe0f0
cake_like,cakey,cake,sponge_cake,muffin_like,doughy,dough,bready,bread,breaded,floury,flour,noodly,noodle,noodles %food +edible ~soft #e8c890
pizza,pepperoni,saucy,sauce,tomato,tomatoey,ketchupy,ketchup,mustardy,mayo,mayonnaise %food +edible ~sticky #d03020
berry,berried,strawberry,cherry,cherries,grape,grapey,sour,sourpuss,citrusy,citrus,tart,pickled,vinegary %food +sour +edible
salted,chippy,chip_like,popcorny,buttered,peanut,peanutty %food +edible #e0b060
bacon,bacony,sausage,sausagey,hotdog,burger,steak,steaky,meatball,beef,pork,porky,chicken,chickeny,drumstick %food +edible ~sticky #c05040
eggy,egg,egged,egg_like,omelet,yolky,yolk,scrambled %food +edible +smelly #f8e060
pudding,puddingy,custardy,custard,whipped_cream,frosting,frosted_sweet,icing,sprinkled,sprinkles,sprinkly,donut_like,doughnut_like %food +sweet +edible ~soft #ffa0c0
minty,menthol,peppermint,wintergreen +cold +healing #a0ffd0
coffee,java,caffeine,espresso,latte,mocha,cappuccino %liquid +edible +fast #4a2a10
tea,chai,matcha %liquid +edible +healing #6a9a3a
soda,fizzy,fizz,carbonated,seltzer,effervescent %liquid +sweet +edible +loud
beanbag,stuffed,stuffed_toy,plushie,teddy,cuddle_toy %cloth ~soft ~fluffy +cute
# ── more colours and visual ──
aureate<golden
pearlescent,opalescent,iridescent,holographic,hologram,holo %crystal +glowing +party
aqua,aquamarine,seafoam,sea_green<blue #20d0c0
skyblue,baby_blue,powder_blue,cornflower<blue #80c0ff
navy_blue,midnight_blue,deep_blue,dark_blue<blue #102060
dark_green,deep_green,pine_green,jade,hunter_green<green #106030
toxic_green,slime_green,acid_green,neon_green<green #70ff30
bubblegum_pink,flamingo_pink,rose_pink,baby_pink<pink #ff90c0
blood_orange,sunset_orange,fire_orange,burnt_orange<orange #e06010
sunny_yellow,lemon_yellow,butter_yellow,banana_yellow<yellow #ffe860
coal,pitch,sable,raven,obsidian<black %stone #0a0a10
snowy_white,frost_white,cloud_white,cotton_white,bleached,albino<white #ffffff
rose_gold,champagne,peachy,coral #f0a090
royal_purple,grape_purple,eggplant<purple #5a20a0
checkered,checked,plaid,tartan,gingham,chessboard,chess,argyle,houndstooth,harlequin #202020 #f0f0f0
splotchy,splattered,splatter,paint_splattered,painted,paint,graffiti,graffitied,doodled,scribbled,crayon,crayoned,marker #ff4080 #40c0ff #ffe040
pixelated_retro,eight_bit,voxel,voxelated,lowpoly,low_poly,polygonal,wireframe,arcade,arcadey,videogame,video_game,gamer,gaming @box +party
cartoon,cartoony,toon,toony,comic,comic_book,anime,manga,chibi,hand_drawn,drawn,sketched,sketch,scribbly +funny +cute
realistic,photorealistic,lifelike,detailed,intricate,elaborate,ornate,baroque,victorian,minimalist,minimal,plain,simple,basic,generic,ordinary,normal,average,standard,regular,common
# ── more moods, character, behaviour ──
sassy,cheeky,sarcastic,snarky,smug,smirking,haughty,arrogant,cocky,conceited,vain,proud,boastful,snobby,snooty,bossy,pushy,rude +funny +angry
mild,docile,peaceable,harmless,benign,lamb_like,pacifist<friendly +cute
jealous,envious,covetous,possessive,stingy,miserly,selfish,hoarding,scrooge +angry +valuable
bored,boring,dull_boring,tedious,monotonous,uninteresting,tiresome,meh,blah,bland,tasteless +sleepy +slow
excited,eager,enthusiastic,stoked,psyched,hyped,hype,hyped_up,fired_up,energized,spirited,exuberant +fast +party
scared,afraid,frightened,terrified,spooked,panicked,panicky,trembling,quivering,shivering,cowering,cowardly,wimpy +fast +dizzy
embarrassed,blushing,flushed,red_faced,mortified,ashamed,awkward,cringey,cringe,cringy +funny #ff6060
sage,sagely,elder,learned,knowledgeable,all_knowing,omniscient,oracle,prophetic,seer,psychic,clairvoyant,telepathic,psionic,telekinetic !magic +seeking
swag,swaggy,sunglassed,shades,hip,hipster,trendy,stylish,fashionable,chic,dapper,suave,debonair,dope,bling,blingy,blinged +valuable +cute
uwu,owo,big_eyed,wide_eyed,doe_eyed,puppy_eyed,googly,googly_eyed,bug_eyed,cross_eyed +cute +funny
# ── more behaviour / motion ──
rolling,roly,rollable,rolled,tumbling,tumble,somersaulting,flipping,cartwheeling,wheeled,wheely,barreling,bowling,bowled @ball +fast
sliding,skating,skate,skiing,ski,sledding,sled,surfing,surf,skidding,skid ~slippery +fast
jumping,leaping,hop,bounding,vaulting,pouncing,pounce,froggy,frog_like,kangaroo_like,jumpy +hopping
crawling,crawly,creepy_crawly,slithering,slinking,wriggling,wriggly,squirming,squirmy,wormy,worm_like,maggoty,maggot_like,bug_ridden +crawling +gross
swimming,swim,paddling,diving,submerged,underwater,sunken,sinking,fishy,fish_like,finned,scaly,scaled,gilled !water +swimming
stinging,stung,sting,bee_like,beelike,wasp_like,waspy,hornet_like,scorpion_like,jellyfish_like,nettle,nettly,itchy,itch,itching,prickling +stinging +venomous
flea_bitten,flea,fleas,lice,lousy,tick,bedbug,bitten,mosquito_like +biting +gross
hatching,hatch,hatched,egg_laying,egg_shaped,eggs,hatchling,incubating,newly_hatched +hatching
tangled,tangling,entangled,snared,snaring,grippy,grabby,clawing,clawed,claw_like,taloned,talon,hooked,hook_like ~sticky ~sharp
shielded,shield,warded,protected,protective,bulletproof,fireproof,waterproof,impenetrable,impervious,immune,fortified,fortress,bunker,walled,castle,castle_like +tough ~hard m+1
taped,duct_taped,ducttape,glued_on,stuck,stuck_on,attached,fastened,bolted,screwed,nailed,riveted,welded,chained,tied,tied_up,bound,strapped ~sticky
# ── extra ──
sweaty,sweatier,perspiring,clammy %liquid +gross +smelly
hairy,hirsute,shaggy,bushy,bearded,furry_hairy ~fluffy +gross
bald,hairless,smooth_headed,shiny_bald ~slippery
toothless,gummy_toothed,gappy +funny
blind,eyeless,sightless,blindfolded +dizzy
deaf,earless ~soft
stretched_long,elongated,lengthy,extended,drawn_out_long @stick s+1
curly,curled,curvy,wavy_hair,coiled,coily,springy_coil,corkscrew,twirled_curl ~bouncy @ring
bendy_rubber,noodle_arm,wobbly_arm,floppy,flopsy,limp,droopy,saggy,sagging +stretchy +funny ~soft
wrinkly,wrinkled,crinkly,crinkled,creased,crumply,crinkle ~rough ~soft
cracked_open,split_open,open,opened,unzipped,ripped_open ~brittle
sealed_shut,closed,locked,padlocked,bolted_shut,welded_shut,airtight ~hard +tough
transparent_clear,see_thru,crystal_clear,limpid %glass
frosted_glass,stained_glass,frosted_window<glass +party
mirror_like,reflecting,reflective_mirror,glinting_mirror<silver ~slippery
dusty_old,cobwebby_old,attic,attic_dusty,forgotten,abandoned,derelict,ruined_old,ruinous,decrepit_old<ancient
secret,hush_hush,classified,top_secret,confidential,undercover_agent,spy,spylike,agent,agentlike +ghostly s-1
alien_green,martian,extraterrestrial_green,ufo,flying_saucer,saucer,spaceship_like,spacey,sci_fi_space !radiation +flying +glowing #60ff90
prehistoric_big,jurassic,caveman,cave_dwelling,stone_age,neolithic,primitive_tool,flintstone_like,bone_club %bone ~rough
pirate,pirate_like,pirated,piratey,swashbuckling,buccaneer,salty_dog,seafaring,corsair,peg_leg,eye_patched +funny %wood
cowboy,western,wild_west,rodeo,outlaw,bandit,banditry,gunslinger,sheriff,saloon,desert,desert_like,arid,parched,dried,dry,dehydrated,withered_dry,thirsty,drought,cracked_earth %dirt ~rough ~brittle #c8a060
jungle,tropical,rainforest,safari,exotic,island,beach,summery,summer,vacation,holiday_beach,palm,palmy,coconut,coconutty,pineapple,pineappley +sweet +edible
space_age,astronaut_like,astronaut,rocket_ship,orbital,orbiting,lunar_landing,zero_gravity,moonwalking,galaxy_brain,starlit,stardust,stardusty,constellation !magic +floaty +glowing #201060 #ffffff
medieval_knight,knight,knightish,armored_knight,swordsman,swordsmanship,dueling,duel,jousting,joust,squire,castle_guard,dungeon,dungeony,dragon_slayer,dragonslaying,quest,questing,adventurer,adventuring,adventurous,explorer,exploring,treasure_hunting +tough %metal
treasure,treasury,treasured,hoard,hoarded_gold,loot,looted,looty,plunder,plundered,booty,bounty,riches,wealth,fortune,jewelry,jeweled_crown,priceless,precious_metal,precious_stone,gilded_treasure,coin_like,coined +valuable +glowing #ffd700
sparkling_clean,fresh_clean,new_car,showroom,pristine_new,untouched,virgin,flawless,perfect,immaculate_perfect,ideal,faultless,impeccable +valuable
imperfect,flawed,faulty_flaw,blemished,scratched,scuffed,chipped,nicked,notched_edge,pitted,worn_down,eroded,weathered_stone,tarnished_metal,faded_color ~rough
tiny_swarm,microscopic_swarm,nanobot,nanobots,nano_swarm,gnat,gnat_like,midge,midgy,fly_swarm,ant_swarm,antlike,ant_like +swarm s1
wiggly_jelly,quivering_jelly,trembling_jelly,jiggly_wobble<jelly
grimy_green,swampy,swamp,bogg,boggy,marshy,murky_water %goo +gross +smelly #4a5a2a
bubbly_fizz,popping,popped,poppy,pop_like,balloon_pop @ball ~brittle +loud
wispy_cloud,cloudlike_soft,nimbus,cumulus,stratus @cloud +floaty m-2
thorned,rosebush,briar,briary,bramble,brambly ~spiky %plant
glassy_eyed,shard_like,splintery,shardy @shard ~sharp
hexagonal,honeycomb,honeycombed,beehive,hive_like %food +sweet #f0b020
`;
