// Small blocky models that are not enemies: the critter a polymorphed enemy
// becomes (a stubby long-eared hopper in its old colours, so it still reads as
// "that one"), and the player's companions (companions3d.ts uses these).
// Builders are exported and keyed by string so a new kind is one line.
// Each returns a group with its feet (or its centre, for flyers) at the origin,
// in metres, facing +z; animated parts are in `userData.parts`.

import * as THREE from 'three';
import { findShotModel } from './shotmodels';
import { modelGeometries } from './shotmesh';
import './objectmodels';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const BALL = new THREE.IcosahedronGeometry(1, 1);
const RING = new THREE.TorusGeometry(1, 0.12, 4, 16);

function box(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, geo: THREE.BufferGeometry = BOX): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(w, h, d);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

function pivot(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}

const lit = (c: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
const glow = (c: THREE.ColorRepresentation) => new THREE.MeshBasicMaterial({ color: c });

/** The polymorph critter: a stubby hopper with long ears, in `body` with `eye` eyes, about 0.5 m tall. */
export function buildCritter(body: THREE.Color, eye: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const fur = lit(body.clone().lerp(new THREE.Color(0xffffff), 0.35));
  const dark = lit(body.clone().multiplyScalar(0.45));
  const eyes = glow(eye);
  const torso = pivot(g, 0, 0.2, 0);
  box(torso, fur, 0.3, 0.26, 0.36, 0, 0, 0);
  box(torso, dark, 0.22, 0.04, 0.26, 0, 0.14, -0.02);
  const head = pivot(torso, 0, 0.18, 0.16);
  box(head, fur, 0.24, 0.2, 0.22, 0, 0.02, 0);
  box(head, eyes, 0.05, 0.05, 0.02, -0.06, 0.05, 0.11);
  box(head, eyes, 0.05, 0.05, 0.02, 0.06, 0.05, 0.11);
  box(head, dark, 0.06, 0.04, 0.03, 0, -0.03, 0.115);
  const ears: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const ear = pivot(head, s * 0.07, 0.11, -0.02);
    box(ear, fur, 0.06, 0.24, 0.04, 0, 0.12, 0);
    box(ear, dark, 0.03, 0.17, 0.045, 0, 0.12, 0.002);
    ear.rotation.z = -s * 0.2;
    ears.push(ear);
  }
  const feet: THREE.Mesh[] = [];
  for (const s of [-1, 1]) feet.push(box(g, dark, 0.09, 0.06, 0.16, s * 0.1, 0.03, 0.04));
  box(torso, fur, 0.1, 0.1, 0.1, 0, 0.02, -0.21); // tail
  g.userData.parts = { torso, head, ears, feet };
  return g;
}

/** Animates a critter at time `t` (s), hopping when `moving`. */
export function animateCritter(g: THREE.Group, t: number, moving: boolean): void {
  const p = g.userData.parts as { torso: THREE.Group; head: THREE.Group; ears: THREE.Group[] };
  const hop = moving ? Math.abs(Math.sin(t * 9)) : Math.abs(Math.sin(t * 3)) * 0.2;
  p.torso.position.y = 0.2 + hop * 0.14;
  p.torso.rotation.x = moving ? -0.25 * Math.cos(t * 9) : 0;
  p.head.rotation.y = Math.sin(t * 1.7) * 0.3;
  p.ears[0]!.rotation.x = -0.3 * hop + Math.sin(t * 5) * 0.08;
  p.ears[1]!.rotation.x = -0.3 * hop + Math.sin(t * 5 + 1) * 0.08;
}

// ---------------------------------------------------------------- companions

/** A companion model builder: `accent` is the summoning gun's accent colour. */
export type CompanionBuilder = (accent: THREE.Color) => THREE.Group;
/** Per-frame motion for a companion model: `t` its age (s), `aim` yaw to face (rad, world) or NaN. */
export type CompanionAnimator = (g: THREE.Group, t: number, dt: number, moving: boolean) => void;

const STEEL = 0x3a414c;
const STEEL_DARK = 0x1f242b;

/** Drone: a flat hex-ish hull with two ducted rotors, a sensor eye and an under-slung barrel; hovers. */
export function buildDrone(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const hull = lit(STEEL), dark = lit(STEEL_DARK), lamp = glow(accent);
  const body = pivot(g, 0, 0, 0);
  box(body, hull, 0.36, 0.1, 0.3, 0, 0, 0);
  box(body, dark, 0.26, 0.06, 0.22, 0, 0.07, -0.02);
  box(body, lamp, 0.1, 0.04, 0.02, 0, 0.0, 0.16);
  box(body, dark, 0.04, 0.04, 0.16, 0, -0.07, 0.08);
  const rotors: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const duct = pivot(body, s * 0.27, 0.02, 0);
    const ring = new THREE.Mesh(RING, dark);
    ring.scale.setScalar(0.11);
    ring.rotation.x = Math.PI / 2;
    duct.add(ring);
    const blade = pivot(duct, 0, 0, 0);
    box(blade, lamp, 0.2, 0.008, 0.03, 0, 0, 0);
    rotors.push(blade);
  }
  g.userData.parts = { body, rotors };
  return g;
}

/** Pet: a low four-legged runner bot with a big friendly visor and a wagging antenna; feet at the origin. */
export function buildPet(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const hull = lit(0xd8d2c4), dark = lit(STEEL_DARK), lamp = glow(accent);
  const body = pivot(g, 0, 0.32, 0);
  box(body, hull, 0.3, 0.2, 0.46, 0, 0, 0);
  box(body, dark, 0.24, 0.05, 0.3, 0, 0.12, -0.04);
  const head = pivot(body, 0, 0.12, 0.26);
  box(head, hull, 0.24, 0.18, 0.2, 0, 0.04, 0.04);
  box(head, lamp, 0.2, 0.05, 0.02, 0, 0.06, 0.15);
  const tail = pivot(body, 0, 0.08, -0.23);
  box(tail, dark, 0.02, 0.2, 0.02, 0, 0.1, 0);
  box(tail, lamp, 0.05, 0.05, 0.05, 0, 0.2, 0);
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-0.12, 0.16], [0.12, 0.16], [-0.12, -0.16], [0.12, -0.16]] as const) {
    const hip = pivot(body, x, -0.08, z);
    box(hip, dark, 0.06, 0.24, 0.07, 0, -0.12, 0);
    legs.push(hip);
  }
  g.userData.parts = { body, head, tail, legs };
  return g;
}

/** Turret: a tripod base, a turning head with twin barrels and a lamp; feet at the origin. */
export function buildTurret(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const hull = lit(STEEL), dark = lit(STEEL_DARK), lamp = glow(accent);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const leg = box(g, dark, 0.05, 0.42, 0.05, Math.sin(a) * 0.18, 0.18, Math.cos(a) * 0.18);
    leg.rotation.set(Math.cos(a) * 0.45, 0, -Math.sin(a) * 0.45);
  }
  box(g, hull, 0.14, 0.12, 0.14, 0, 0.42, 0);
  const head = pivot(g, 0, 0.55, 0);
  box(head, hull, 0.28, 0.16, 0.26, 0, 0, 0);
  box(head, dark, 0.3, 0.04, 0.2, 0, 0.09, -0.02);
  box(head, lamp, 0.12, 0.03, 0.02, 0, 0.02, 0.135);
  const barrels: THREE.Mesh[] = [];
  for (const s of [-1, 1]) barrels.push(box(head, dark, 0.045, 0.045, 0.3, s * 0.07, -0.02, 0.26));
  g.userData.parts = { head, barrels };
  return g;
}

/** Decoy: a hologram of a standing figure: a lit frame with scanline bands, flickering; feet at the origin. */
export function buildDecoy(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const holo = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.AdditiveBlending });
  const base = lit(STEEL_DARK);
  box(g, base, 0.5, 0.06, 0.5, 0, 0.03, 0);
  box(g, glow(accent), 0.52, 0.015, 0.52, 0, 0.065, 0);
  const fig = pivot(g, 0, 0.07, 0);
  box(fig, holo, 0.36, 0.5, 0.2, 0, 1.0, 0); // torso
  box(fig, holo, 0.24, 0.24, 0.22, 0, 1.42, 0); // head
  for (const s of [-1, 1]) {
    box(fig, holo, 0.12, 0.62, 0.14, s * 0.12, 0.42, 0); // legs
    box(fig, holo, 0.1, 0.5, 0.12, s * 0.26, 1.0, 0); // arms
  }
  g.userData.parts = { fig, holo };
  return g;
}

/** Shield orb: a glowing core inside a spinning ring (one of the orbiting orbs); centred at the origin. */
export function buildOrb(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  box(g, glow(accent.clone().lerp(new THREE.Color(0xffffff), 0.4)), 0.16, 0.16, 0.16, 0, 0, 0, BALL);
  const ring = new THREE.Mesh(RING, new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
  ring.scale.setScalar(0.26);
  g.add(ring);
  g.userData.parts = { ring };
  return g;
}

const animDrone: CompanionAnimator = (g, t) => {
  const p = g.userData.parts as { body: THREE.Group; rotors: THREE.Object3D[] };
  p.body.position.y = Math.sin(t * 2.2) * 0.06;
  p.body.rotation.z = Math.sin(t * 1.3) * 0.08;
  for (const r of p.rotors) r.rotation.y = t * 60;
};
const animPet: CompanionAnimator = (g, t, _dt, moving) => {
  const p = g.userData.parts as { body: THREE.Group; head: THREE.Group; tail: THREE.Group; legs: THREE.Group[] };
  const f = moving ? 14 : 0;
  p.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(t * f + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.6 : 0; });
  p.body.position.y = 0.32 + (moving ? Math.abs(Math.sin(t * f)) * 0.04 : Math.sin(t * 2) * 0.01);
  p.tail.rotation.z = Math.sin(t * 12) * 0.5;
  p.head.rotation.x = moving ? 0.1 : Math.sin(t * 0.9) * 0.1;
};
const animTurret: CompanionAnimator = (g, t) => {
  const p = g.userData.parts as { head: THREE.Group };
  p.head.rotation.x = Math.sin(t * 0.7) * 0.05;
};
const animDecoy: CompanionAnimator = (g, t) => {
  const p = g.userData.parts as { fig: THREE.Group; holo: THREE.MeshBasicMaterial };
  p.holo.opacity = 0.35 + 0.15 * Math.sin(t * 13) + (Math.sin(t * 37) > 0.93 ? -0.3 : 0);
  p.fig.position.x = Math.sin(t * 53) > 0.96 ? 0.03 : 0;
  p.fig.rotation.y = Math.sin(t * 0.6) * 0.4;
};
const animOrb: CompanionAnimator = (g, t) => {
  const p = g.userData.parts as { ring: THREE.Mesh };
  p.ring.rotation.set(t * 3, t * 2, 0);
};

/** A dog: a four-legged body, a head with a snout, floppy ears, a wagging tail; feet at the origin, facing +z. Fur and ear colours by breed. */
function buildDogOf(fur: number, ear: number, collar: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const coat = lit(fur), dark = lit(ear), nose = lit(0x18181c), band = glow(collar), tongue = lit(0xe86080), white = lit(0xf4f0e8);
  const body = pivot(g, 0, 0.3, 0);
  box(body, coat, 0.24, 0.22, 0.46, 0, 0, 0); // barrel
  box(body, coat, 0.26, 0.24, 0.16, 0, 0.02, 0.18); // chest
  const head = pivot(body, 0, 0.16, 0.27);
  box(head, coat, 0.2, 0.18, 0.18, 0, 0.02, 0);
  box(head, coat, 0.12, 0.1, 0.14, 0, -0.02, 0.14); // snout
  box(head, nose, 0.06, 0.05, 0.04, 0, 0.02, 0.215);
  box(head, tongue, 0.05, 0.02, 0.06, 0, -0.07, 0.17);
  box(head, nose, 0.035, 0.035, 0.02, -0.055, 0.06, 0.09); // eyes
  box(head, nose, 0.035, 0.035, 0.02, 0.055, 0.06, 0.09);
  box(head, white, 0.012, 0.012, 0.01, -0.048, 0.068, 0.1);
  box(head, white, 0.012, 0.012, 0.01, 0.062, 0.068, 0.1);
  const ears: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const ear = pivot(head, s * 0.1, 0.08, -0.02);
    box(ear, dark, 0.04, 0.14, 0.09, s * 0.01, -0.06, 0);
    ears.push(ear);
  }
  box(body, band, 0.27, 0.04, 0.06, 0, 0.12, 0.24); // collar
  const tail = pivot(body, 0, 0.08, -0.23);
  box(tail, coat, 0.05, 0.05, 0.2, 0, 0.06, -0.08).rotation.x = -0.6;
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[-0.08, 0.16], [0.08, 0.16], [-0.08, -0.17], [0.08, -0.17]] as const) {
    const hip = pivot(body, x, -0.08, z);
    box(hip, coat, 0.07, 0.24, 0.08, 0, -0.1, 0);
    box(hip, dark, 0.075, 0.04, 0.1, 0, -0.21, 0.01);
    legs.push(hip);
  }
  g.userData.parts = { body, head, tail, legs, ears };
  return g;
}

/** A wolf: grey, pointed ears up, a little bigger than a dog. */
export function buildWolf(accent: THREE.Color): THREE.Group {
  const g = buildDogOf(0x8a8e96, 0x4a4e56, accent);
  const p = g.userData.parts as { ears: THREE.Object3D[] };
  for (const e of p.ears) { e.rotation.x = 0; e.scale.set(1, -1, 1); }
  g.scale.setScalar(1.15);
  return g;
}

/** A cat: orange tabby, small, pointed ears up, a tall tail. */
export function buildCat(accent: THREE.Color): THREE.Group {
  const g = buildDogOf(0xe08a3a, 0xb05a20, accent);
  const p = g.userData.parts as { ears: THREE.Object3D[]; tail: THREE.Group };
  for (const e of p.ears) e.scale.set(1, -1, 0.7);
  p.tail.scale.set(0.8, 1, 1.6);
  g.scale.setScalar(0.8);
  return g;
}

/** A pet dog: brown and white, dark floppy ears, a collar in the gun's accent. */
export function buildDog(accent: THREE.Color): THREE.Group {
  return buildDogOf(0xb07a46, 0x5a3a22, accent);
}
/** A golden retriever: golden coat, a shade darker on the ears, a little bigger. */
export function buildRetriever(accent: THREE.Color): THREE.Group {
  const g = buildDogOf(0xe0b060, 0xc08a3a, accent);
  g.scale.setScalar(1.12);
  return g;
}

/** A shark: a grey torpedo body with a pale belly, a tall dorsal fin, pectoral fins and a forked tail, swimming through the air; centred at its belly height. */
export function buildShark(accent: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const skin = lit(0x6f8496), belly = lit(0xe8eef2), dark = lit(0x46586a), eye = lit(0x101014), teeth = lit(0xffffff), band = glow(accent);
  const body = pivot(g, 0, 0.45, 0);
  box(body, skin, 0.26, 0.24, 0.6, 0, 0, 0, BALL).scale.set(0.15, 0.14, 0.38);
  box(body, belly, 0.2, 0.1, 0.5, 0, -0.07, 0.02, BALL).scale.set(0.12, 0.07, 0.32);
  box(body, skin, 0.16, 0.15, 0.2, 0, 0.0, 0.34, BALL).scale.set(0.11, 0.1, 0.16); // snout
  box(body, eye, 0.03, 0.03, 0.02, -0.095, 0.04, 0.3);
  box(body, eye, 0.03, 0.03, 0.02, 0.095, 0.04, 0.3);
  box(body, dark, 0.14, 0.03, 0.1, 0, -0.07, 0.36); // mouth
  for (let i = 0; i < 4; i++) box(body, teeth, 0.022, 0.03, 0.02, -0.045 + i * 0.03, -0.06, 0.41);
  const fin = box(body, dark, 0.03, 0.2, 0.16, 0, 0.19, -0.02); // dorsal fin
  fin.rotation.x = -0.45;
  for (const s of [-1, 1]) {
    const p = box(body, dark, 0.18, 0.02, 0.1, s * 0.16, -0.06, 0.08);
    p.rotation.set(0.2, -s * 0.5, -s * 0.35);
  }
  for (let i = 0; i < 3; i++) box(body, dark, 0.005, 0.05, 0.012, -0.13, 0.0, 0.18 - i * 0.04); // gills
  box(body, band, 0.03, 0.06, 0.06, 0, 0.13, -0.16); // tag in the gun's accent
  const tail = pivot(body, 0, 0.0, -0.36);
  box(tail, skin, 0.1, 0.1, 0.16, 0, 0, -0.02, BALL).scale.set(0.05, 0.06, 0.1);
  const lobe = box(tail, dark, 0.03, 0.22, 0.1, 0, 0.08, -0.12);
  lobe.rotation.x = 0.55;
  const lobe2 = box(tail, dark, 0.03, 0.14, 0.08, 0, -0.06, -0.1);
  lobe2.rotation.x = -0.6;
  g.userData.parts = { body, tail };
  return g;
}

const animDog: CompanionAnimator = (g, t, _dt, moving) => {
  const p = g.userData.parts as { body: THREE.Group; head: THREE.Group; tail: THREE.Group; legs: THREE.Group[]; ears: THREE.Object3D[] };
  const f = moving ? 15 : 0;
  p.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(t * f + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.7 : 0; });
  p.body.position.y = 0.3 + (moving ? Math.abs(Math.sin(t * f)) * 0.05 : Math.sin(t * 2.4) * 0.008);
  p.tail.rotation.y = Math.sin(t * 16) * 0.7;
  p.head.rotation.x = moving ? -0.1 + Math.sin(t * f) * 0.05 : Math.sin(t * 0.9) * 0.12;
  p.head.rotation.z = moving ? 0 : Math.sin(t * 0.7) * 0.15;
  for (const [i, e] of p.ears.entries()) e.rotation.x = (moving ? 0.5 : 0.1) + Math.sin(t * (moving ? f : 3) + i) * 0.15;
};
const animShark: CompanionAnimator = (g, t, _dt, moving) => {
  const p = g.userData.parts as { body: THREE.Group; tail: THREE.Group };
  const f = moving ? 9 : 4;
  p.tail.rotation.y = Math.sin(t * f) * 0.6;
  p.body.rotation.y = -Math.sin(t * f) * 0.12;
  p.body.position.y = 0.45 + Math.sin(t * 1.6) * 0.05;
  p.body.rotation.z = Math.sin(t * 1.1) * 0.08;
};

/** Companion models by kind (sim/companions.ts CompanionKind): builder and animator. */
export const COMPANION_MODELS = new Map<string, { build: CompanionBuilder; animate: CompanionAnimator; flyer: boolean }>([
  ['drone', { build: buildDrone, animate: animDrone, flyer: true }],
  ['pet', { build: buildPet, animate: animPet, flyer: false }],
  ['turret', { build: buildTurret, animate: animTurret, flyer: false }],
  ['decoy', { build: buildDecoy, animate: animDecoy, flyer: false }],
  ['orbs', { build: buildOrb, animate: animOrb, flyer: true }],
  // Typed variants of the pet (companionVariant): what the player named is what follows them.
  ['pet:dog', { build: buildDog, animate: animDog, flyer: false }],
  ['pet:retriever', { build: buildRetriever, animate: animDog, flyer: false }],
  ['pet:shark', { build: buildShark, animate: animShark, flyer: false }],
  ['pet:wolf', { build: buildWolf, animate: animDog, flyer: false }],
  ['pet:cat', { build: buildCat, animate: animDog, flyer: false }],
]);

/** Pet words and the model they summon (checked in order: a golden retriever is not just any dog; a hot dog is not a dog). */
const PET_VARIANTS: readonly (readonly [string, RegExp])[] = [
  ['pet:shark', /\b(sharks?|megalodons?|jaws)\b/i],
  ['pet:retriever', /\b(golden|retrievers?|labradors?)\b/i],
  ['pet:dog', /\b(dogs?|doggos?|doggies|doggy|pupp(y|ies)|pups?|hounds?|corgis?|poodles?|beagles?|pugs?|terriers?|huskies|husky|dachshunds?|shepherds?|wolf|wolves)\b/i],
];

/** Look.companion nouns (interpret/companion.ts) and the pet model each is drawn as. */
const COMPANION_NOUNS: readonly (readonly [string, RegExp])[] = [
  ['pet:shark', /\b(sharks?|megalodons?|orcas?|dolphins?|whales?)\b/],
  ['pet:retriever', /\b(golden|retrievers?|labradors?|labs?)\b/],
  ['pet:wolf', /\b(wolf|wolves|huskies|husky|foxe?s?|coyotes?)\b/],
  ['pet:cat', /\b(cats?|kittens?|kitty|tigers?|lions?|panthers?)\b/],
  ['pet:dog', /\b(dogs?|pupp(y|ies)|pups?|doggos?|hounds?|corgis?|poodles?|beagles?|pugs?|terriers?|dachshunds?|shepherds?)\b/],
];

/**
 * The model key for a companion of `kind`: the creature the gun names (Look.companion), else what was typed (a pet the player
 * named a dog is a dog); a creature with no model of its own but a shot model (a frog, a chicken) is drawn as that ('shot:<noun>').
 */
export function companionVariant(kind: string, typed: string, companion = ''): string {
  if (kind !== 'pet') return kind;
  const c = companion.toLowerCase();
  if (c) {
    for (const [key, re] of COMPANION_NOUNS) if (re.test(c)) return key;
    if (shotCompanion(c)) return `shot:${c}`;
  }
  if (!typed) return kind;
  const t = typed.replace(/\bhot ?-?dogs?\b/gi, ' ');
  for (const [key, re] of PET_VARIANTS) if (re.test(t)) return key;
  return kind;
}

/** A creature drawn from its shot model (shotmodels.ts), about half a metre, bobbing along; registered on first use. */
function shotCompanion(noun: string): boolean {
  const key = `shot:${noun}`;
  if (COMPANION_MODELS.has(key)) return true;
  const m = findShotModel(noun);
  if (!m) return false;
  const { lit: l, glow: gl } = modelGeometries(m);
  const build: CompanionBuilder = () => {
    const g = new THREE.Group();
    const body = pivot(g, 0, 0.4, 0);
    for (const [geo, mat] of [[l, SHOT_LIT], [gl, SHOT_GLOW]] as const) if (geo) { const x = new THREE.Mesh(geo, mat); x.scale.setScalar(0.32); body.add(x); }
    g.userData.parts = { body };
    return g;
  };
  const animate: CompanionAnimator = (g, t, _dt, moving) => {
    const p = g.userData.parts as { body: THREE.Group };
    p.body.position.y = 0.4 + Math.abs(Math.sin(t * (moving ? 10 : 3))) * (moving ? 0.1 : 0.03);
    p.body.rotation.z = Math.sin(t * (moving ? 10 : 2)) * 0.08;
  };
  COMPANION_MODELS.set(key, { build, animate, flyer: false });
  return true;
}
const SHOT_LIT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const SHOT_GLOW = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Adds or replaces a companion model by kind: one line for a new companion. */
export function registerCompanionModel(kind: string, build: CompanionBuilder, animate: CompanionAnimator, flyer = false): void {
  COMPANION_MODELS.set(kind, { build, animate, flyer });
}
