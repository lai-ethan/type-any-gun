// Hold families beyond guns: what the player holds (or does not) for weapons that
// are not guns at all. Registered by string with gunparts.registerGunFamily and
// picked by name words (gunfamily.registerFamilyWords) or by the concept engine's
// hold (familyForHold):
//
//   spray   a spray can, nozzle cap forward ("fart spray", "bug spray")
//   hose    a garden-hose nozzle on a pistol grip, the hose running off the bottom edge
//   hands   bare hands holding the payload itself, ready to throw
//   fist    (gunparts.ts, a melee body) a big padded glove: picked here by its words too
//   mouth   no gun at all: a lower jaw with teeth along the bottom edge that snaps on a bite
//   foot    a boot rising from the bottom edge, for kicks
//   head    a helmet rim and brow along the top edge, for headbutts
//   trap    a hand from below holding the trap out, ready to set it down
//
// Same gun-space conventions as gunparts.ts (metres, grip near the origin, -z forward).
// Pure data: importing this file registers them.

import { EMITTER_KINDS, type Emitter } from '../../recipe/schema';
import { registerFamilyWords, registerHoldFamily } from './gunfamily';
import { familyDef, registerGunFamily, type FamilyDef, type GunLayout, type PartPaint, type PartSpec } from './gunparts';

const HALF_PI = Math.PI / 2;

function part(shape: PartSpec['shape'], size: [number, number, number], pos: [number, number, number], paint: PartPaint,
  rot: [number, number, number] = [0, 0, 0], role?: PartSpec['role']): PartSpec {
  return role ? { shape, size, pos, rot, paint, spin: 0, role } : { shape, size, pos, rot, paint, spin: 0 };
}

/** Spray can: a can held upright, a domed shoulder, an actuator cap with its nozzle pointing forward. */
function spray(_e: Emitter): GunLayout {
  return {
    parts: [
      part('cyl', [0.036, 0.17, 0.036], [0, -0.05, 0], 'primary'), // can
      part('cyl', [0.037, 0.05, 0.037], [0, -0.06, 0], 'secondary'), // label band
      part('ring', [0.033, 0.033, 0.033], [0, -0.06, 0], 'glow', [HALF_PI, 0, 0]), // label stripe
      part('ball', [0.034, 0.02, 0.034], [0, 0.036, 0], 'metal'), // shoulder
      part('cyl', [0.016, 0.03, 0.016], [0, 0.06, 0], 'metal'), // valve
      part('box', [0.03, 0.022, 0.034], [0, 0.082, -0.004], 'secondary', [0, 0, 0], 'slide'), // actuator cap
      part('box', [0.008, 0.008, 0.012], [0, 0.084, -0.026], 'dark'), // nozzle
      part('cyl', [0.037, 0.008, 0.037], [0, -0.135, 0], 'metal'), // base rim
    ],
    muzzle: [0, 0.084, -0.034],
    scale: 1,
  };
}

/** Hose: a pistol-grip nozzle, a ribbed barrel with an adjustable tip, the hose curling away off the bottom. */
function hose(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.044, 0.11, 0.05], [0, -0.07, 0.03], 'secondary', [-0.3, 0, 0]), // grip
      part('box', [0.012, 0.09, 0.03], [0, -0.06, -0.01], 'metal', [-0.4, 0, 0], 'slide'), // squeeze lever
      part('box', [0.05, 0.05, 0.12], [0, 0.0, -0.03], 'primary'), // body
      part('cyl', [0.018, 0.16, 0.018], [0, 0.005, -0.16], 'metal', [HALF_PI, 0, 0]), // barrel
      ...[0, 1, 2].map((i) => part('ring', [0.02, 0.02, 0.02], [0, 0.005, -0.11 - i * 0.04], 'dark')),
      part('cyl', [0.026, 0.04, 0.026], [0, 0.005, -0.25], 'secondary', [HALF_PI, 0, 0]), // tip
      part('ring', [0.022, 0.022, 0.022], [0, 0.005, -0.27], 'glow'),
      part('cyl', [0.02, 0.1, 0.02], [0, -0.15, 0.04], 'primary', [-0.2, 0, 0]), // hose leaving the grip
      part('cyl', [0.02, 0.12, 0.02], [0.02, -0.25, 0.05], 'primary', [-0.1, 0, 0.3]),
    ],
    muzzle: [0, 0.005, -0.28],
    scale: 1,
  };
}

/**
 * Bare hands: the payload itself in the grip hand (stand-in `payload` parts here; GunView swaps in the
 * payload's own model at HELD_PAYLOAD when the recipe has one), ready to throw.
 */
function hands(_e: Emitter): GunLayout {
  return {
    parts: [
      part('ball', [0.05, 0.05, 0.05], [0, 0.03, -0.04], 'primary', [0, 0, 0], 'payload'), // the held thing
      part('ball', [0.03, 0.03, 0.03], [0.02, 0.06, -0.06], 'secondary', [0, 0, 0], 'payload'),
      part('box', [0.012, 0.012, 0.012], [-0.02, 0.07, -0.06], 'glow', [0, 0, 0], 'payload'),
    ],
    muzzle: [0, 0.03, -0.04],
    scale: 1,
  };
}

/** Where a 'hands' family holds its payload (gun space): draw the payload model here, ~0.06 m radius. */
export const HELD_PAYLOAD: readonly [number, number, number] = [0, 0.03, -0.04];

/**
 * Mouth: no weapon, a lower jaw along the bottom edge of the view, centred on the crosshair (the
 * gun frame hangs right of centre, so the jaw is shifted left), with a row of teeth and two fangs.
 * The teeth are bone white; the whole jaw is `snap` parts: it jumps up and forward on every bite.
 */
function mouth(_e: Emitter): GunLayout {
  const cx = -0.23; // gun frame → screen centre
  const dy = -0.025; // down onto the bottom edge
  // The gun frame is turned (viewbounds VIEW_TURN): turn the jaw back so it sits level and square on.
  const level: [number, number, number] = [-0.04, -0.15, -0.06];
  const at = (dx: number, y: number, z: number): [number, number, number] => [cx + dx, dy + y - 0.06 * dx, z + 0.15 * dx];
  const teeth: PartSpec[] = [];
  for (let i = 0; i < 6; i++) {
    const dx = (i - 2.5) * 0.045;
    const fang = i === 1 || i === 4;
    teeth.push(part('box', [0.03, fang ? 0.05 : 0.032, 0.026], at(dx, -0.045 + (fang ? 0.01 : 0), -0.115 + Math.abs(i - 2.5) * 0.012), 'white', level, 'snap'));
  }
  return {
    parts: [
      part('box', [0.32, 0.05, 0.1], at(0, -0.1, -0.085), 'secondary', level, 'snap'), // gum line
      part('box', [0.34, 0.06, 0.12], at(0, -0.15, -0.075), 'dark', level, 'snap'), // jaw bone
      part('box', [0.3, 0.012, 0.09], at(0, -0.073, -0.085), 'primary', level, 'snap'), // tongue
      ...teeth,
    ],
    muzzle: at(0, -0.04, -0.14),
    scale: 1,
  };
}

/** Foot: a chunky boot rising into view from the bottom edge, toe forward; it kicks out on every shot. */
function foot(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.1, 0.06, 0.18], [0, -0.06, -0.06], 'primary', [0, 0, 0], 'thrust'), // toe and vamp
      part('box', [0.11, 0.025, 0.2], [0, -0.1, -0.06], 'dark', [0, 0, 0], 'thrust'), // sole
      part('box', [0.1, 0.12, 0.08], [0, -0.03, 0.05], 'primary', [0, 0, 0], 'thrust'), // ankle
      part('box', [0.104, 0.02, 0.1], [0, -0.03, -0.02], 'white', [0, 0, 0], 'thrust'), // laces strip
      part('box', [0.09, 0.2, 0.08], [0, -0.17, 0.07], 'secondary', [-0.3, 0, 0], 'thrust'), // shin off the bottom
    ],
    muzzle: [0, -0.06, -0.16],
    scale: 1,
  };
}

/**
 * Head: a headbutt has no weapon either: the rim of a helmet (or a brow) across the top edge of
 * the view, centred on the crosshair, that rears up and slams forward on every butt.
 */
function head(_e: Emitter): GunLayout {
  const cx = -0.2; // gun frame → screen centre
  const level: [number, number, number] = [-0.04, -0.15, -0.06];
  const at = (dx: number, y: number, z: number): [number, number, number] => [cx + dx, y - 0.06 * dx, z + 0.15 * dx];
  return {
    parts: [
      part('box', [0.22, 0.06, 0.14], at(0, 0.77, -0.2), 'primary', level, 'butt'), // brow of the helmet
      part('box', [0.23, 0.022, 0.15], at(0, 0.73, -0.205), 'dark', level, 'butt'), // rim
      part('box', [0.08, 0.012, 0.152], at(0, 0.722, -0.205), 'glow', level, 'butt'), // rim stripe
      part('box', [0.04, 0.05, 0.06], at(-0.1, 0.75, -0.18), 'secondary', level, 'butt'), // ear guards
      part('box', [0.04, 0.05, 0.06], at(0.1, 0.75, -0.18), 'secondary', level, 'butt'),
    ],
    muzzle: at(0, 0.3, -0.22),
    scale: 1,
  };
}

/**
 * Trap: held out in the grip hand, palm up, about to be set down: a round base plate, two
 * toothed jaws standing open and a trigger plate in the middle (a mine is the same plate with a
 * dome; the payload's own model, when it has one, takes the base's place in GunView).
 */
function trap(_e: Emitter): GunLayout {
  const parts: PartSpec[] = [
    part('cyl', [0.07, 0.014, 0.07], [0, 0.012, -0.05], 'dark'), // base plate
    part('cyl', [0.03, 0.01, 0.03], [0, 0.024, -0.05], 'glow'), // trigger plate
    part('box', [0.012, 0.008, 0.15], [0, 0.016, -0.05], 'metal'), // spring bar
  ];
  for (const side of [-1, 1]) {
    // Each jaw: a steel plate leaning out of the base in a V, a row of teeth along its top edge leaning in.
    parts.push(part('box', [0.01, 0.05, 0.13], [side * 0.035, 0.045, -0.05], 'primary', [0, 0, -side * 0.5]));
    for (let i = 0; i < 4; i++) {
      parts.push(part('cone', [0.009, 0.022, 0.009], [side * 0.045, 0.074, -0.1 + i * 0.033], 'white', [0, 0, side * 0.5]));
    }
  }
  return { parts, muzzle: [0, 0.03, -0.08], scale: 1 };
}

/**
 * Whistle: when the gun is a companion (a pet dog, a shark), the hand holds a dog whistle up to
 * blow, not a gun: a steel barrel with a round chamber, a mouth plate and a lanyard ring and cord.
 */
function whistle(_e: Emitter): GunLayout {
  return {
    parts: [
      part('cyl', [0.016, 0.08, 0.016], [0, 0.065, -0.03], 'metal', [HALF_PI, 0, 0]), // barrel
      part('ball', [0.026, 0.024, 0.026], [0, 0.057, -0.065], 'metal'), // chamber
      part('box', [0.026, 0.012, 0.024], [0, 0.079, -0.045], 'dark'), // the sound hole's lip
      part('box', [0.028, 0.026, 0.008], [0, 0.065, 0.012], 'secondary'), // mouth plate
      part('ring', [0.012, 0.012, 0.012], [0, 0.085, 0.0], 'glow', [0, HALF_PI, 0]), // lanyard ring
      part('cyl', [0.004, 0.12, 0.004], [0.01, 0.015, 0.02], 'primary', [0.2, 0, 0.3]), // cord
      part('cyl', [0.004, 0.1, 0.004], [-0.012, -0.005, 0.03], 'primary', [-0.3, 0, -0.2]),
    ],
    muzzle: [0, 0.065, -0.09],
    scale: 1.3,
  };
}

/** Remote: a drone's or turret's controller held out, two sticks, a lit screen and an antenna. */
function remote(_e: Emitter): GunLayout {
  return {
    parts: [
      part('box', [0.12, 0.024, 0.07], [0, 0.0, -0.03], 'primary'), // body, lying flat
      part('box', [0.03, 0.03, 0.05], [-0.055, -0.006, -0.0], 'secondary'), // grips
      part('box', [0.03, 0.03, 0.05], [0.055, -0.006, -0.0], 'secondary'),
      part('box', [0.05, 0.004, 0.032], [0, 0.014, -0.04], 'glow'), // screen
      part('cyl', [0.006, 0.018, 0.006], [-0.035, 0.02, -0.012], 'dark'), // sticks
      part('ball', [0.009, 0.006, 0.009], [-0.035, 0.03, -0.012], 'dark'),
      part('cyl', [0.006, 0.018, 0.006], [0.035, 0.02, -0.012], 'dark'),
      part('ball', [0.009, 0.006, 0.009], [0.035, 0.03, -0.012], 'dark'),
      part('cyl', [0.003, 0.1, 0.003], [0.045, 0.05, -0.06], 'metal', [-0.5, 0, 0]), // antenna
      part('ball', [0.007, 0.007, 0.007], [0.045, 0.094, -0.085], 'glow'),
    ],
    muzzle: [0.045, 0.09, -0.09],
    scale: 1,
  };
}

/**
 * Shield: a riot shield held up in front by the grip hand, square to the view: a thick slab with a rim,
 * a view slit and the gun's accent stripe, its top edge low enough that the crosshair stays clear.
 */
function shield(_e: Emitter): GunLayout {
  const tilt: [number, number, number] = [-0.12, 0.25, 0];
  return {
    parts: [
      part('box', [0.17, 0.2, 0.03], [0, 0.02, -0.1], 'primary', tilt), // the slab
      part('box', [0.18, 0.016, 0.036], [0, 0.12, -0.1], 'metal', tilt), // rim, top and bottom
      part('box', [0.18, 0.016, 0.036], [0, -0.08, -0.1], 'metal', tilt),
      part('box', [0.016, 0.2, 0.036], [-0.085, 0.02, -0.08], 'metal', tilt), // rim, sides
      part('box', [0.016, 0.2, 0.036], [0.085, 0.02, -0.12], 'metal', tilt),
      part('box', [0.08, 0.014, 0.034], [0, 0.08, -0.105], 'dark', tilt), // view slit
      part('box', [0.13, 0.02, 0.034], [0, -0.03, -0.105], 'glow', tilt), // accent stripe
      part('box', [0.03, 0.08, 0.03], [0, -0.03, -0.06], 'dark'), // the handle behind it
    ],
    muzzle: [0, 0.02, -0.13],
    scale: 1,
  };
}

/** The hold families and their holds (hands hidden where the model is itself the hand, foot or mouth). */
export const HOLD_FAMILIES: Record<string, FamilyDef> = {
  spray: { layout: spray, hold: { grip: [0, -0.05, 0.0], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
  hose: { layout: hose, hold: { grip: [0, -0.07, 0.03], off: [0, -0.02, -0.14], offPose: 'cup' }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
  hands: { layout: hands, hold: { grip: [0, -0.01, -0.01], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
  mouth: { layout: mouth, hold: { grip: [0, 0, 0], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true, gripHidden: true }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
  foot: { layout: foot, hold: { grip: [0, 0, 0], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true, gripHidden: true }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
  head: { layout: head, hold: { grip: [0, 0, 0], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true, gripHidden: true }, shows: EMITTER_KINDS },
  whistle: { layout: whistle, hold: { grip: [0, -0.01, 0.01], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: EMITTER_KINDS },
  remote: { layout: remote, hold: { grip: [0.04, -0.02, 0.0], off: [-0.05, -0.02, 0.0], offPose: 'fist' }, shows: EMITTER_KINDS },
  shield: { layout: shield, hold: { grip: [0, -0.05, -0.05], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: EMITTER_KINDS },
  trap: { layout: trap, hold: { grip: [0, -0.02, -0.03], off: [-0.04, -0.2, 0.1], offPose: 'flat', offHidden: true }, shows: ['spread', 'beam', 'single', 'burst', 'charge', 'thrown'] },
};

/** Name words that pick each hold family (checked before the gun families' words). */
export const HOLD_WORDS: Record<string, RegExp> = {
  head: /\b(head ?butts?|head ?butting|forehead|skull ?bash|helmet ?bash|ram ?head)\b/i,
  trap: /\b(traps?|snares?|bear ?traps?|land ?mines?|mines|minelayer|mine ?layer|caltrops?|tripwires?)\b/i,
  mouth: /\b(bite|bites|biting|mouth|teeth|tooth|jaws?|chomp|chomps|fangs?|munch|shout|shouts|scream|screams|yell|yells|roar|roars|burp|burps|lick|licks|spit|spits)\b/i,
  foot: /\b(kick|kicks|kicking|foot|feet|boot|boots|stomp)\b/i,
  fist: /\b(punch|punches|punching|fist|fists|glove|gloves|knuckles?|boxing|uppercut)\b/i,
  spray: /\b(spray|sprays|sprayer|aerosol|spray ?can|fart|farts|mist|deodorant|perfume)\b/i,
  hose: /\b(hose|nozzle|squirt|super ?soaker|sprinkler|water ?gun|squirter)\b/i,
  hands: /\b(hands?|toss|tosses|hurl|hurls|chuck|chucks|bare-?handed|lob)\b/i,
};

/** The concept engine's holds (interpret/concepts/ontology.ts Hold) and the family each shows. */
export const HOLD_FAMILY: Record<string, string> = {
  whistle: 'whistle', remote: 'remote', shield: 'shield',
  sprayer: 'spray', hose: 'hose', hands: 'hands', held: 'hands', teeth: 'mouth', head: 'head', trap: 'trap', glove: 'fist', boot: 'foot', launcher: 'launcher', cannon: 'launcher',
};

/** The family for a concept hold (undefined: let the gun families decide). */
export function familyForHold(hold: string): string | undefined {
  return HOLD_FAMILY[hold];
}

for (const [name, def] of Object.entries(HOLD_FAMILIES)) registerGunFamily(name, def);
for (const [name, re] of Object.entries(HOLD_WORDS)) registerFamilyWords(name, re);
for (const [hold, fam] of Object.entries(HOLD_FAMILY)) {
  if (hold !== fam) registerGunFamily(hold, familyDef(fam));
  registerHoldFamily(hold, fam);
}
