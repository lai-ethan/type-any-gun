// More everyday things a player types ("a spoon", "a gun that shoots cheese", "a wrench"), as small blocky
// models in the game's flat style, so the thing reads as itself both as the shot that flies and as the gun's
// body when the gun IS the thing (gunframes.objectGunModel falls back to these by noun). Pure data: the same
// part table as shotmodels.ts (+z forward, +y up, inside radius 1), registered by plain nouns and emoji.
// Original shapes, made here.

import { modelExtent, registerShotModelKeys, type ModelPart, type ShotModel } from './shotmodels';

const H = Math.PI / 2;

/** The model scaled about the origin to reach at most `r`. */
function fit(m: ShotModel, r = 0.97): ShotModel {
  const e = modelExtent(m);
  if (e <= r) return m;
  const k = r / e;
  const parts: ModelPart[] = m.parts.map((p) => ({
    ...p, w: p.w * k, h: p.h * k, d: p.d * k,
    ...(p.x !== undefined ? { x: p.x * k } : {}), ...(p.y !== undefined ? { y: p.y * k } : {}), ...(p.z !== undefined ? { z: p.z * k } : {}),
  }));
  return { ...m, parts };
}

const STEEL = '#c4cad2', STEEL_DARK = '#7d838c', WOOD = '#9a6a3a', WOOD_DARK = '#6a4422';

/** A spoon: a long handle and a round, dished bowl. */
const spoon = fit({
  motion: 'tumble', rate: 9, trail: STEEL,
  parts: [
    { s: 'box', w: 0.12, h: 0.05, d: 1.0, z: 0.35, c: STEEL }, // handle
    { s: 'box', w: 0.18, h: 0.05, d: 0.22, z: 0.82, c: STEEL }, // handle end
    { s: 'ball', w: 0.5, h: 0.16, d: 0.66, z: -0.48, c: STEEL }, // bowl
    { s: 'ball', w: 0.38, h: 0.08, d: 0.52, y: 0.05, z: -0.48, c: STEEL_DARK }, // its hollow
  ],
});

/** A fork: a handle and four tines. */
const fork = fit({
  motion: 'tumble', rate: 9, trail: STEEL,
  parts: [
    { s: 'box', w: 0.12, h: 0.05, d: 0.95, z: 0.4, c: STEEL },
    { s: 'box', w: 0.36, h: 0.06, d: 0.2, z: -0.16, c: STEEL },
    ...[-0.13, -0.045, 0.045, 0.13].map((x): ModelPart => ({ s: 'box', w: 0.05, h: 0.05, d: 0.6, x, z: -0.54, c: STEEL })),
  ],
});

/** A wedge of cheese with holes. */
const cheese = fit({
  motion: 'tumble', rate: 6, trail: '#f6cf4a',
  parts: [
    { s: 'wedge', w: 0.9, h: 0.7, d: 1.3, c: '#f6cf4a' },
    { s: 'box', w: 0.92, h: 0.08, d: 1.32, y: -0.33, c: '#e0b032' }, // rind
    { s: 'ball', w: 0.2, h: 0.2, d: 0.08, x: 0.2, y: -0.08, z: 0.64, c: '#c99a22' }, // holes
    { s: 'ball', w: 0.14, h: 0.14, d: 0.08, x: -0.22, y: -0.16, z: 0.64, c: '#c99a22' },
    { s: 'ball', w: 0.08, h: 0.14, d: 0.16, x: 0.46, y: -0.05, z: 0.1, c: '#c99a22' },
    { s: 'ball', w: 0.08, h: 0.1, d: 0.12, x: -0.46, y: -0.18, z: -0.2, c: '#c99a22' },
  ],
});

/** A sheet of paper with lines of writing (homework, a letter, a page). */
const paper = fit({
  motion: 'spin', rate: 6, trail: '#f4f4ec',
  parts: [
    { s: 'box', w: 0.9, h: 0.03, d: 1.2, c: '#f4f4ec' },
    ...[-0.4, -0.22, -0.04, 0.14, 0.32].map((z): ModelPart => ({ s: 'box', w: 0.66, h: 0.01, d: 0.04, y: 0.02, z, x: -0.04, c: '#3050c0' })),
    { s: 'box', w: 0.03, h: 0.01, d: 1.16, y: 0.02, x: -0.34, c: '#d04040' }, // margin
    { s: 'wedge', w: 0.2, h: 0.03, d: 0.2, x: 0.36, y: 0.03, z: -0.52, c: '#d8d8cc' }, // a dog-ear
  ],
});

/** A mug with a handle. */
const mug = fit({
  motion: 'tumble', rate: 7, trail: '#e8e0d0',
  parts: [
    { s: 'cyl', w: 0.7, h: 0.8, d: 0.7, c: 'p' },
    { s: 'cyl', w: 0.56, h: 0.04, d: 0.56, y: 0.39, c: '#3a2214' }, // coffee
    { s: 'ring', w: 0.46, h: 0.1, d: 0.46, x: 0.42, rz: H, c: 'p' }, // handle
    { s: 'cyl', w: 0.72, h: 0.06, d: 0.72, y: -0.38, c: 's' },
  ],
});

/** A pencil: a yellow hexagonal stick, a sharpened tip and an eraser. */
const pencil = fit({
  motion: 'face', rate: 4, trail: '#f2c230',
  parts: [
    { s: 'cyl', w: 0.2, h: 1.2, d: 0.2, z: 0.1, rx: H, c: '#f2c230' },
    { s: 'cone', w: 0.2, h: 0.36, d: 0.2, z: -0.68, rx: -H, c: '#e8c898' },
    { s: 'cone', w: 0.07, h: 0.12, d: 0.07, z: -0.84, rx: -H, c: '#2a2a2a' },
    { s: 'cyl', w: 0.21, h: 0.1, d: 0.21, z: 0.74, rx: H, c: '#b8bcc4' }, // ferrule
    { s: 'cyl', w: 0.2, h: 0.14, d: 0.2, z: 0.86, rx: H, c: '#f08a9a' }, // eraser
  ],
});

/** An apple: round, a stalk and a leaf. */
const apple = fit({
  motion: 'roll', rate: 6, trail: '#d83a2a',
  parts: [
    { s: 'ball', w: 0.86, h: 0.8, d: 0.86, c: '#d83a2a' },
    { s: 'ball', w: 0.5, h: 0.3, d: 0.5, y: 0.3, x: 0.12, c: '#e8604a' }, // shine
    { s: 'cyl', w: 0.06, h: 0.26, d: 0.06, y: 0.46, c: '#5a3a1a' },
    { s: 'ball', w: 0.24, h: 0.06, d: 0.12, y: 0.5, x: 0.14, rz: -0.4, c: '#4aa040' },
  ],
});

/** A watermelon: a striped green oval. */
const watermelon = fit({
  motion: 'roll', rate: 4, trail: '#3a8a3a',
  parts: [
    { s: 'ball', w: 0.86, h: 0.8, d: 1.2, c: '#3a8a3a' },
    ...[-0.3, 0, 0.3].map((x): ModelPart => ({ s: 'ball', w: 0.1, h: 0.82, d: 1.18, x, c: '#1f5a24' })),
  ],
});

/** An ice-cream cone with a scoop on top. */
const iceCream = fit({
  motion: 'tumble', rate: 6, trail: '#f4b8c8',
  parts: [
    { s: 'cone', w: 0.5, h: 0.9, d: 0.5, y: -0.3, rz: Math.PI, c: '#d8a058' },
    { s: 'ball', w: 0.6, h: 0.56, d: 0.6, y: 0.3, c: '#f4b8c8' },
    { s: 'ball', w: 0.12, h: 0.12, d: 0.12, y: 0.62, c: '#d02030' }, // a cherry
  ],
});

/** A lollipop: a swirl disc on a white stick. */
const lollipop = fit({
  motion: 'spin', rate: 8, trail: '#f05aa0',
  parts: [
    { s: 'cyl', w: 0.8, h: 0.16, d: 0.8, z: -0.3, rx: H, c: '#f05aa0' },
    { s: 'ring', w: 0.5, h: 0.08, d: 0.5, z: -0.3, rx: H, c: '#ffffff' },
    { s: 'cyl', w: 0.08, h: 0.9, d: 0.08, y: -0.12, z: 0.36, rx: H, c: '#f4f4f4' },
  ],
});

/** A key: a ring head, a shaft and its teeth. */
const key = fit({
  motion: 'spin', rate: 9, trail: '#e0c050',
  parts: [
    { s: 'ring', w: 0.5, h: 0.12, d: 0.5, z: 0.6, c: '#e0c050' },
    { s: 'box', w: 0.12, h: 0.1, d: 1.0, z: -0.1, c: '#e0c050' },
    { s: 'box', w: 0.12, h: 0.1, d: 0.12, x: 0.12, z: -0.5, c: '#e0c050' },
    { s: 'box', w: 0.12, h: 0.1, d: 0.12, x: 0.12, z: -0.3, c: '#e0c050' },
  ],
});

/** A phone: a dark slab with a glowing screen. */
const phone = fit({
  motion: 'spin', rate: 7, trail: '#60a0ff',
  parts: [
    { s: 'box', w: 0.6, h: 0.1, d: 1.2, c: '#22252c' },
    { s: 'box', w: 0.52, h: 0.02, d: 1.0, y: 0.06, c: '#60a0ff', glow: true },
    { s: 'box', w: 0.16, h: 0.02, d: 0.04, y: 0.07, z: -0.54, c: '#101114' },
  ],
});

/** A light bulb: a glass globe, a neck and a screw base. */
const lightbulb = fit({
  motion: 'tumble', rate: 7, trail: '#fff0a0',
  parts: [
    { s: 'ball', w: 0.8, h: 0.8, d: 0.8, z: -0.2, c: '#fff4b0', glow: true },
    { s: 'cyl', w: 0.4, h: 0.3, d: 0.4, z: 0.3, rx: H, c: '#f4f0d8' },
    { s: 'cyl', w: 0.36, h: 0.36, d: 0.36, z: 0.58, rx: H, c: '#a8adb5' },
    { s: 'cone', w: 0.2, h: 0.14, d: 0.2, z: 0.82, rx: H, c: '#4a4d54' },
  ],
});

/** A plunger: a wooden stick and a red rubber cup. */
const plunger = fit({
  motion: 'face', rate: 3, trail: '#c02a2a',
  parts: [
    { s: 'cyl', w: 0.12, h: 1.2, d: 0.12, z: 0.3, rx: H, c: WOOD },
    { s: 'cone', w: 0.7, h: 0.4, d: 0.7, z: -0.5, rx: H, c: '#c02a2a' },
    { s: 'cyl', w: 0.7, h: 0.06, d: 0.7, z: -0.7, rx: H, c: '#8a1a1a' },
  ],
});

/** A claw hammer: a wooden handle and a steel head. */
const hammer = fit({
  motion: 'tumble', rate: 9, trail: STEEL,
  parts: [
    { s: 'box', w: 0.16, h: 0.14, d: 1.1, z: 0.25, c: WOOD },
    { s: 'box', w: 0.18, h: 0.16, d: 0.3, z: 0.7, c: WOOD_DARK }, // grip
    { s: 'box', w: 0.26, h: 0.62, d: 0.26, z: -0.42, c: STEEL_DARK }, // head
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, y: 0.36, z: -0.42, c: STEEL }, // striking face
    { s: 'wedge', w: 0.2, h: 0.3, d: 0.18, y: -0.42, z: -0.42, rx: Math.PI, c: STEEL }, // claw
  ],
});

/** An open-ended wrench. */
const wrench = fit({
  motion: 'tumble', rate: 9, trail: STEEL,
  parts: [
    { s: 'box', w: 0.18, h: 0.08, d: 1.1, c: STEEL },
    { s: 'ring', w: 0.42, h: 0.1, d: 0.42, z: -0.62, c: STEEL }, // jaw
    { s: 'box', w: 0.16, h: 0.12, d: 0.24, z: -0.84, c: '#1a1c20' }, // its opening
    { s: 'ring', w: 0.32, h: 0.1, d: 0.32, z: 0.62, c: STEEL }, // ring end
  ],
});

/** A frying pan: a dark round pan and a handle. */
const fryingPan = fit({
  motion: 'spin', rate: 7, trail: '#3a3d44',
  parts: [
    { s: 'cyl', w: 1.0, h: 0.14, d: 1.0, z: -0.3, c: '#2a2c32' },
    { s: 'cyl', w: 0.86, h: 0.04, d: 0.86, y: 0.06, z: -0.3, c: '#44484f' },
    { s: 'box', w: 0.14, h: 0.08, d: 0.8, z: 0.55, c: '#1c1d21' },
  ],
});

/** A pillow: a soft square, plumped. */
const pillow = fit({
  motion: 'tumble', rate: 4, trail: '#f0f0f8',
  parts: [
    { s: 'ball', w: 1.1, h: 0.36, d: 0.9, c: '#f0f0f8' },
    { s: 'box', w: 1.0, h: 0.2, d: 0.8, c: '#e4e4f0' },
  ],
});

/** A rubber duck: a round yellow body, a head and an orange beak. */
const duck = fit({
  motion: 'wobble', rate: 4, trail: '#ffd83a',
  parts: [
    { s: 'ball', w: 0.8, h: 0.6, d: 1.0, z: 0.1, c: '#ffd83a' },
    { s: 'ball', w: 0.5, h: 0.5, d: 0.5, y: 0.4, z: -0.3, c: '#ffd83a' },
    { s: 'wedge', w: 0.3, h: 0.12, d: 0.26, y: 0.36, z: -0.62, c: '#f08a20' },
    { s: 'ball', w: 0.08, h: 0.1, d: 0.06, x: 0.16, y: 0.5, z: -0.5, c: '#111111' },
    { s: 'ball', w: 0.08, h: 0.1, d: 0.06, x: -0.16, y: 0.5, z: -0.5, c: '#111111' },
    { s: 'wedge', w: 0.4, h: 0.2, d: 0.3, y: 0.24, z: 0.6, c: '#f4c62a' }, // tail
  ],
});

/** Every thing here, by noun and emoji. */
export const THING_MODELS: Readonly<Record<string, { keys: readonly string[]; model: ShotModel }>> = {
  spoon: { keys: ['spoon', 'spoons', 'wooden spoon', 'ladle', '🥄'], model: spoon },
  fork: { keys: ['fork', 'forks', 'pitchfork', '🍴'], model: fork },
  cheese: { keys: ['cheese', 'cheeses', 'cheese wedge', 'cheddar', 'swiss cheese', '🧀'], model: cheese },
  paper: { keys: ['paper', 'papers', 'homework', 'page', 'pages', 'sheet of paper', 'paper plane', 'essay', 'report card', 'tax return', '📄', '📃', '📝'], model: paper },
  mug: { keys: ['mug', 'mugs', 'coffee mug', 'coffee', 'cup of coffee', 'teacup', '☕'], model: mug },
  pencil: { keys: ['pencil', 'pencils', 'crayon', 'crayons', '✏️', '✏'], model: pencil },
  apple: { keys: ['apple', 'apples', '🍎', '🍏'], model: apple },
  watermelon: { keys: ['watermelon', 'watermelons', 'melon', 'melons', '🍉'], model: watermelon },
  iceCream: { keys: ['ice cream', 'ice creams', 'ice cream cone', '🍦', '🍨'], model: iceCream },
  lollipop: { keys: ['lollipop', 'lollipops', 'lolly', 'sucker', '🍭'], model: lollipop },
  key: { keys: ['key', 'keys', '🔑', '🗝️', '🗝'], model: key },
  phone: { keys: ['phone', 'phones', 'smartphone', 'iphone', 'cellphone', 'mobile phone', '📱'], model: phone },
  lightbulb: { keys: ['light bulb', 'lightbulb', 'light bulbs', 'lightbulbs', 'bulb', 'bulbs', '💡'], model: lightbulb },
  plunger: { keys: ['plunger', 'plungers', '🪠'], model: plunger },
  hammer: { keys: ['hammer', 'hammers', 'claw hammer', 'mallet', '🔨'], model: hammer },
  wrench: { keys: ['wrench', 'wrenches', 'spanner', 'spanners', '🔧'], model: wrench },
  fryingPan: { keys: ['frying pan', 'frying pans', 'pan', 'pans', 'skillet', '🍳'], model: fryingPan },
  pillow: { keys: ['pillow', 'pillows', 'cushion', 'cushions'], model: pillow },
  duck: { keys: ['duck', 'ducks', 'rubber duck', 'rubber ducks', 'rubber ducky', 'duckie', '🦆'], model: duck },
};

for (const { keys, model } of Object.values(THING_MODELS)) registerShotModelKeys(keys, model);
