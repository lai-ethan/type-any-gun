// The property vocabulary the concept engine thinks in. Any weapon idea is read as
// five orthogonal answers:
//   DELIVERY  how it reaches the enemy (launched, sprayed, bitten, rained down ...)
//   PAYLOAD   the thing itself, as properties (shape, size, mass, material, element,
//             surface, colours, traits), never as a name
//   BEHAVIOUR what those properties imply in the sim (compose.ts)
//   HOLD      what the player sees in first person
//   FEEL      sound, impact, tone and a name
// Pure data: no three.js, no DOM, no clock, no randomness.

/** How the payload reaches the enemy. */
export type Delivery =
  | 'launch'  // lobbed from a tube: arcs, lands, goes off
  | 'shoot'   // a straight shot
  | 'spray'   // a short cone of many small bits
  | 'cloud'   // a gas that hangs where it lands
  | 'stream'  // a hose: a fast arcing stream of liquid
  | 'beam'    // a continuous ray
  | 'throw'   // thrown by hand, tumbling
  | 'swing'   // a melee swing with a held thing
  | 'whip'    // a long lash that reaches and drags
  | 'bite'    // a lunge with the mouth
  | 'punch'   // a fist, a head, an elbow: close and knocking back
  | 'kick'    // a foot: close, launches what it hits
  | 'slam'    // a stomp or ground pound: hits everything around
  | 'trap'    // placed on the floor, goes off when something comes near
  | 'summon'  // calls a creature that fights on its own
  | 'aura'    // always around the player
  | 'shout'   // a sound wave: wide, short, pushes
  | 'rain'    // falls from the sky onto the target
  | 'roll';   // bowled along the ground

export const DELIVERIES: readonly Delivery[] = ['launch', 'shoot', 'spray', 'cloud', 'stream', 'beam', 'throw', 'swing', 'whip',
  'bite', 'punch', 'kick', 'slam', 'trap', 'summon', 'aura', 'shout', 'rain', 'roll'];

/** Deliveries that are the player's own body or a held object at arm's length. */
export const MELEE_DELIVERIES: readonly Delivery[] = ['swing', 'whip', 'bite', 'punch', 'kick', 'slam'];

/** A body part the attack is made with. */
export type BodyPart = 'mouth' | 'tongue' | 'fist' | 'hand' | 'finger' | 'foot' | 'knee' | 'elbow' | 'head' | 'butt'
  | 'eyes' | 'nose' | 'belly' | 'tail' | 'hair';
export const BODY_PARTS: readonly BodyPart[] = ['mouth', 'tongue', 'fist', 'hand', 'finger', 'foot', 'knee', 'elbow', 'head',
  'butt', 'eyes', 'nose', 'belly', 'tail', 'hair'];

/** Shape class of the payload (what the 3D model is built from). */
export type Shape = 'ball' | 'disc' | 'blob' | 'cloud' | 'stick' | 'blade' | 'slab' | 'creature' | 'ring' | 'cone' | 'shard'
  | 'drop' | 'box';
export const SHAPES: readonly Shape[] = ['ball', 'disc', 'blob', 'cloud', 'stick', 'blade', 'slab', 'creature', 'ring', 'cone',
  'shard', 'drop', 'box'];

export type Material = 'metal' | 'stone' | 'wood' | 'flesh' | 'goo' | 'gas' | 'liquid' | 'fire' | 'ice' | 'energy' | 'food'
  | 'paper' | 'glass' | 'cloth' | 'bone' | 'plastic' | 'rubber' | 'plant' | 'dirt' | 'crystal' | 'sand' | 'smoke' | 'light'
  | 'sound' | 'shadow';
export const MATERIALS: readonly Material[] = ['metal', 'stone', 'wood', 'flesh', 'goo', 'gas', 'liquid', 'fire', 'ice',
  'energy', 'food', 'paper', 'glass', 'cloth', 'bone', 'plastic', 'rubber', 'plant', 'dirt', 'crystal', 'sand', 'smoke',
  'light', 'sound', 'shadow'];

/** What it does to what it touches beyond its mass. */
export type Element = 'fire' | 'ice' | 'shock' | 'poison' | 'acid' | 'holy' | 'dark' | 'magic' | 'radiation' | 'water'
  | 'wind' | 'sound' | 'stink';
export const ELEMENTS: readonly Element[] = ['fire', 'ice', 'shock', 'poison', 'acid', 'holy', 'dark', 'magic', 'radiation',
  'water', 'wind', 'sound', 'stink'];

export type Surface = 'slippery' | 'sticky' | 'spiky' | 'bouncy' | 'brittle' | 'soft' | 'sharp' | 'hard' | 'fluffy' | 'rough';
export const SURFACES: readonly Surface[] = ['slippery', 'sticky', 'spiky', 'bouncy', 'brittle', 'soft', 'sharp', 'hard',
  'fluffy', 'rough'];

/** Yes/no facts about a thing. */
export type Trait = 'alive' | 'pet' | 'mechanical' | 'edible' | 'sweet' | 'spicy' | 'sour' | 'gross' | 'smelly' | 'funny'
  | 'cute' | 'scary' | 'loud' | 'musical' | 'explosive' | 'flammable' | 'magnetic' | 'floaty' | 'flying' | 'hopping'
  | 'crawling' | 'swimming' | 'fast' | 'slow' | 'glowing' | 'blinding' | 'smoky' | 'cursed' | 'healing' | 'sleepy'
  | 'angry' | 'dizzy' | 'love' | 'swarm' | 'spinning' | 'returning' | 'seeking' | 'ghostly' | 'valuable' | 'lucky'
  | 'party' | 'growing' | 'shrinking' | 'hatching' | 'biting' | 'stinging' | 'venomous' | 'toxic' | 'transform' | 'tough'
  | 'stretchy' | 'cold' | 'hot';
export const TRAITS: readonly Trait[] = ['alive', 'pet', 'mechanical', 'edible', 'sweet', 'spicy', 'sour', 'gross', 'smelly',
  'funny', 'cute', 'scary', 'loud', 'musical', 'explosive', 'flammable', 'magnetic', 'floaty', 'flying', 'hopping',
  'crawling', 'swimming', 'fast', 'slow', 'glowing', 'blinding', 'smoky', 'cursed', 'healing', 'sleepy', 'angry', 'dizzy',
  'love', 'swarm', 'spinning', 'returning', 'seeking', 'ghostly', 'valuable', 'lucky', 'party', 'growing', 'shrinking',
  'hatching', 'biting', 'stinging', 'venomous', 'toxic', 'transform', 'tough', 'stretchy', 'cold', 'hot'];

/** What the player holds (or does not) in first person. */
export type Hold = 'launcher' | 'gun' | 'cannon' | 'sprayer' | 'hose' | 'hands' | 'teeth' | 'glove' | 'boot' | 'held'
  | 'staff' | 'wand' | 'bow' | 'blade' | 'hammer' | 'whip' | 'megaphone' | 'box' | 'none';
export const HOLDS: readonly Hold[] = ['launcher', 'gun', 'cannon', 'sprayer', 'hose', 'hands', 'teeth', 'glove', 'boot',
  'held', 'staff', 'wand', 'bow', 'blade', 'hammer', 'whip', 'megaphone', 'box', 'none'];

/** Sound flavour of firing and flight. */
export type SoundFlavour = 'wet' | 'squeak' | 'thud' | 'clang' | 'hiss' | 'pop' | 'roar' | 'crunch' | 'whoosh' | 'zap'
  | 'boom' | 'chime' | 'twang' | 'rasp' | 'splash' | 'crack' | 'buzz' | 'honk' | 'growl' | 'pew';
export const SOUND_FLAVOURS: readonly SoundFlavour[] = ['wet', 'squeak', 'thud', 'clang', 'hiss', 'pop', 'roar', 'crunch',
  'whoosh', 'zap', 'boom', 'chime', 'twang', 'rasp', 'splash', 'crack', 'buzz', 'honk', 'growl', 'pew'];

/** What a hit looks and sounds like. */
export type Impact = 'splat' | 'shatter' | 'puff' | 'bonk' | 'slice' | 'scorch' | 'zap' | 'blast' | 'crunch' | 'splash'
  | 'thud' | 'sparkle' | 'chomp' | 'clang' | 'pop';
export const IMPACTS: readonly Impact[] = ['splat', 'shatter', 'puff', 'bonk', 'slice', 'scorch', 'zap', 'blast', 'crunch',
  'splash', 'thud', 'sparkle', 'chomp', 'clang', 'pop'];

export type Tone = 'silly' | 'serious' | 'spooky' | 'cute' | 'epic';
export const TONES: readonly Tone[] = ['silly', 'serious', 'spooky', 'cute', 'epic'];

/** Surface finish for the 3D model's material. */
export type Finish = 'matte' | 'shiny' | 'metal' | 'wet' | 'glow' | 'translucent' | 'fuzzy' | 'rough';

/** Size and mass: 1 tiny/feather, 3 hand-sized/normal, 5 huge/very heavy. */
export type Level = 1 | 2 | 3 | 4 | 5;

/** Everything known about a payload. */
export interface Props {
  shape?: Shape; size?: Level; mass?: Level; material?: Material; element?: Element;
  surface: Surface[]; colors: string[]; traits: Trait[];
}

export const emptyProps = (): Props => ({ surface: [], colors: [], traits: [] });

export const clampLevel = (n: number): Level => Math.max(1, Math.min(5, Math.round(n))) as Level;
