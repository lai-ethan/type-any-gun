// The things players type as a bare gun (the judge's audit list): creatures and everyday objects. Used by
// nature.test.ts and by `npx tsx scripts/startprobe.ts --audit`.

export const NATURE_CREATURES: readonly string[] = [
  'spider', 'cat', 'dog', 'bird', 'snake', 'bee', 'fish', 'frog', 'shark', 'dragon', 'bat', 'chicken', 'rubber chicken', 'duck',
  'wolf', 'bear', 'octopus', 'scorpion', 'ant', 'ants', 'bees', 'rat', 'mouse', 'crab', 'lobster', 'squid', 'jellyfish', 'turtle',
  'rabbit', 'hamster', 'pig', 'cow', 'horse', 'elephant', 'monkey', 'lion', 'tiger', 'eagle', 'owl', 'penguin', 'parrot', 'worm',
  'slug', 'snail', 'butterfly', 'mosquito', 'wasp', 'hornet', 'fly', 'lizard', 'crocodile', 'porcupine', 'hedgehog', 'skunk', 'goat',
];

export const NATURE_OBJECTS: readonly string[] = [
  'fridge', 'piano', 'guitar', 'toaster', 'umbrella', 'banana', 'pizza', 'anvil', 'brick', 'balloon', 'boomerang', 'yo-yo', 'stapler',
  'hose', 'vacuum', 'magnet', 'mirror', 'clock', 'bomb', 'cactus', 'snowball', 'book', 'football', 'frisbee', 'popcorn', 'arrow',
  'spear', 'rock', 'bowling ball', 'basketball', 'tennis ball', 'shoe', 'pencil', 'needle', 'coin', 'cannonball', 'sofa', 'car',
  'toilet', 'hammer', 'chair', 'donut', 'egg', 'watermelon', 'sock', 'feather', 'marble', 'dice', 'pillow', 'rubber duck', 'teapot',
  'laptop', 'phone', 'cheese', 'taco',
];

export const NATURE_AUDIT: readonly string[] = [...NATURE_CREATURES, ...NATURE_OBJECTS];
