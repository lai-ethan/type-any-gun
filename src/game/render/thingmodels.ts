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

// ── More things players ask for (judge round 12): instruments, sea creatures, a dragon's head, food ──

const SPRUCE = '#d9a05a', ROSEWOOD = '#5a2e1a', BRASS = '#e0b040', BRASS_DARK = '#a07a20', STRING = '#f4efe0';

/** A banjo: a round drum body with a white head, a long neck and a peg head. */
const banjo = fit({
  motion: 'tumble', rate: 5, trail: STRING,
  parts: [
    { s: 'cyl', w: 0.78, h: 0.14, d: 0.78, z: 0.4, rx: H, c: '#b0b4bc' }, // the rim
    { s: 'cyl', w: 0.7, h: 0.15, d: 0.7, z: 0.4, rx: H, c: '#f2ede0' }, // the drum head
    { s: 'box', w: 0.12, h: 0.06, d: 1.1, y: 0.04, z: -0.36, c: ROSEWOOD }, // the neck
    { s: 'box', w: 0.2, h: 0.07, d: 0.22, y: 0.04, z: -0.94, c: ROSEWOOD }, // the peg head
    ...[-0.03, -0.01, 0.01, 0.03].map((x): ModelPart => ({ s: 'box', w: 0.008, h: 0.01, d: 1.5, x, y: 0.1, z: -0.2, c: STRING })),
  ],
});

/** A ukulele: a small guitar, a waisted body of light wood, a sound hole and a short neck. */
const ukulele = fit({
  motion: 'tumble', rate: 5, trail: SPRUCE,
  parts: [
    { s: 'ball', w: 0.66, h: 0.2, d: 0.6, z: 0.5, c: SPRUCE }, // the lower bout
    { s: 'ball', w: 0.52, h: 0.2, d: 0.48, z: 0.06, c: SPRUCE }, // the upper bout
    { s: 'cyl', w: 0.18, h: 0.04, d: 0.18, y: 0.1, z: 0.26, c: '#2a1a10' }, // the sound hole
    { s: 'box', w: 0.1, h: 0.06, d: 0.7, y: 0.05, z: -0.5, c: ROSEWOOD }, // the neck
    { s: 'box', w: 0.16, h: 0.06, d: 0.18, y: 0.05, z: -0.9, c: ROSEWOOD }, // the head
    ...[-0.03, -0.01, 0.01, 0.03].map((x): ModelPart => ({ s: 'box', w: 0.008, h: 0.01, d: 1.3, x, y: 0.12, z: -0.16, c: STRING })),
  ],
});

/** A violin: a waisted body of red-brown wood, f-holes, a black fingerboard and a curled scroll. */
const violin = fit({
  motion: 'tumble', rate: 5, trail: '#a04a20',
  parts: [
    { s: 'ball', w: 0.6, h: 0.2, d: 0.5, z: 0.48, c: '#a04a20' }, // the lower bout
    { s: 'box', w: 0.34, h: 0.18, d: 0.3, z: 0.16, c: '#8a3a18' }, // the waist
    { s: 'ball', w: 0.5, h: 0.2, d: 0.42, z: -0.12, c: '#a04a20' }, // the upper bout
    { s: 'box', w: 0.03, h: 0.03, d: 0.2, x: 0.12, y: 0.1, z: 0.2, c: '#1a0c06' }, // f-holes
    { s: 'box', w: 0.03, h: 0.03, d: 0.2, x: -0.12, y: 0.1, z: 0.2, c: '#1a0c06' },
    { s: 'box', w: 0.08, h: 0.05, d: 0.8, y: 0.12, z: -0.3, c: '#141414' }, // the fingerboard
    { s: 'ring', w: 0.14, h: 0.06, d: 0.14, y: 0.1, z: -0.82, rz: H, c: '#8a3a18' }, // the scroll
    { s: 'box', w: 0.16, h: 0.04, d: 0.05, y: 0.14, z: 0.34, c: '#e8d8b0' }, // the bridge
  ],
});

/** A harpoon: a long shaft, a barbed steel head and a rope ring at the tail. */
const harpoon = fit({
  motion: 'face', rate: 0.4, trail: '#c4cad2',
  parts: [
    { s: 'cyl', w: 0.07, h: 1.5, d: 0.07, z: 0.15, rx: H, c: WOOD }, // the shaft
    { s: 'cone', w: 0.16, h: 0.36, d: 0.16, z: -0.78, rx: -H, c: STEEL }, // the point
    { s: 'wedge', w: 0.06, h: 0.2, d: 0.16, x: 0.09, z: -0.58, rz: -0.5, c: STEEL_DARK }, // barbs
    { s: 'wedge', w: 0.06, h: 0.2, d: 0.16, x: -0.09, z: -0.58, rz: 0.5, c: STEEL_DARK },
    { s: 'ring', w: 0.18, h: 0.05, d: 0.18, z: 0.88, rx: H, c: '#d8c080' }, // the rope ring
  ],
});

/** A dragon's head: a long scaled snout, horns swept back, a glowing eye each side and a toothy jaw. */
const dragon = fit({
  motion: 'face', rate: 0.6, trail: '#ff6020',
  parts: [
    { s: 'box', w: 0.5, h: 0.42, d: 0.6, z: 0.3, c: '#2f8a3a' }, // the skull
    { s: 'wedge', w: 0.4, h: 0.26, d: 0.7, y: 0.02, z: -0.32, ry: Math.PI, c: '#2f8a3a' }, // the snout
    { s: 'box', w: 0.36, h: 0.1, d: 0.6, y: -0.2, z: -0.22, c: '#246a2c' }, // the jaw
    ...[-0.12, 0, 0.12].map((x): ModelPart => ({ s: 'cone', w: 0.05, h: 0.08, d: 0.05, x, y: -0.12, z: -0.48, rx: Math.PI, c: '#f4f0e0' })), // teeth
    { s: 'cone', w: 0.1, h: 0.44, d: 0.1, x: 0.16, y: 0.3, z: 0.6, rx: 2.2, c: '#e8dcc0' }, // horns
    { s: 'cone', w: 0.1, h: 0.44, d: 0.1, x: -0.16, y: 0.3, z: 0.6, rx: 2.2, c: '#e8dcc0' },
    { s: 'ball', w: 0.1, h: 0.08, d: 0.1, x: 0.24, y: 0.12, z: 0.1, c: '#ffd030', glow: true }, // eyes
    { s: 'ball', w: 0.1, h: 0.08, d: 0.1, x: -0.24, y: 0.12, z: 0.1, c: '#ffd030', glow: true },
    { s: 'wedge', w: 0.08, h: 0.2, d: 0.5, y: 0.28, z: 0.4, c: '#c03020' }, // a crest
    { s: 'ball', w: 0.1, h: 0.06, d: 0.06, x: 0.08, y: 0.08, z: -0.66, c: '#101010' }, // nostrils
    { s: 'ball', w: 0.1, h: 0.06, d: 0.06, x: -0.08, y: 0.08, z: -0.66, c: '#101010' },
  ],
});

/** A shark: a grey torpedo body, a white belly, a tall dorsal fin and a forked tail. */
const shark = fit({
  motion: 'wobble', rate: 3, trail: '#8a96a4',
  parts: [
    { s: 'ball', w: 0.42, h: 0.4, d: 1.3, c: '#7d8a98' }, // the body
    { s: 'ball', w: 0.34, h: 0.2, d: 1.1, y: -0.12, z: -0.04, c: '#eef0f2' }, // the belly
    { s: 'wedge', w: 0.06, h: 0.4, d: 0.36, y: 0.32, z: 0.06, c: '#6a7684' }, // the dorsal fin
    { s: 'wedge', w: 0.06, h: 0.36, d: 0.24, y: 0.16, z: 0.72, rx: -0.5, c: '#6a7684' }, // tail, upper
    { s: 'wedge', w: 0.06, h: 0.26, d: 0.2, y: -0.12, z: 0.7, rx: Math.PI + 0.5, c: '#6a7684' }, // tail, lower
    { s: 'wedge', w: 0.3, h: 0.04, d: 0.24, x: 0.24, y: -0.1, z: -0.1, rz: -0.4, c: '#6a7684' }, // side fins
    { s: 'wedge', w: 0.3, h: 0.04, d: 0.24, x: -0.24, y: -0.1, z: -0.1, rz: 0.4, c: '#6a7684' },
    { s: 'ball', w: 0.06, h: 0.06, d: 0.06, x: 0.15, y: 0.06, z: -0.46, c: '#101010' }, // eyes
    { s: 'ball', w: 0.06, h: 0.06, d: 0.06, x: -0.15, y: 0.06, z: -0.46, c: '#101010' },
    { s: 'box', w: 0.2, h: 0.03, d: 0.04, y: -0.1, z: -0.58, c: '#f8f8f8' }, // teeth
  ],
});

/** A snake: a coiled green body in rings, a head with a forked red tongue. */
const snake = fit({
  motion: 'scurry', rate: 6, trail: '#4aa040',
  parts: [
    { s: 'ring', w: 0.8, h: 0.18, d: 0.8, z: 0.24, c: '#4aa040' }, // coils
    { s: 'ring', w: 0.62, h: 0.18, d: 0.62, y: 0.14, z: 0.24, c: '#3a8a32' },
    { s: 'ring', w: 0.44, h: 0.18, d: 0.44, y: 0.28, z: 0.24, c: '#4aa040' },
    { s: 'ball', w: 0.26, h: 0.18, d: 0.36, y: 0.36, z: -0.3, c: '#3a8a32' }, // the head
    { s: 'ball', w: 0.05, h: 0.05, d: 0.05, x: 0.08, y: 0.44, z: -0.38, c: '#f0e020', glow: true }, // eyes
    { s: 'ball', w: 0.05, h: 0.05, d: 0.05, x: -0.08, y: 0.44, z: -0.38, c: '#f0e020', glow: true },
    { s: 'box', w: 0.02, h: 0.01, d: 0.2, y: 0.34, z: -0.56, c: '#d02020' }, // the tongue
  ],
});

/** An octopus: a round head with big eyes and eight curling arms. */
const octopus = fit({
  motion: 'wobble', rate: 3, trail: '#d05aa0',
  parts: [
    { s: 'ball', w: 0.7, h: 0.66, d: 0.7, y: 0.26, c: '#d05aa0' }, // the head
    { s: 'ball', w: 0.14, h: 0.16, d: 0.08, x: 0.16, y: 0.24, z: -0.32, c: '#f8f8f8' }, // eyes
    { s: 'ball', w: 0.14, h: 0.16, d: 0.08, x: -0.16, y: 0.24, z: -0.32, c: '#f8f8f8' },
    { s: 'ball', w: 0.06, h: 0.08, d: 0.04, x: 0.16, y: 0.22, z: -0.36, c: '#101010' },
    { s: 'ball', w: 0.06, h: 0.08, d: 0.04, x: -0.16, y: 0.22, z: -0.36, c: '#101010' },
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((i): ModelPart => {
      const a = (i / 8) * Math.PI * 2;
      return { s: 'cone', w: 0.12, h: 0.6, d: 0.12, x: Math.sin(a) * 0.3, y: -0.3, z: Math.cos(a) * 0.3, rx: Math.PI + Math.cos(a) * 0.5, rz: -Math.sin(a) * 0.5, c: '#b84a8a' };
    }),
  ],
});

/** A pumpkin: a ribbed orange ball, a green stem and a carved face. */
const pumpkin = fit({
  motion: 'roll', rate: 4, trail: '#f08a20',
  parts: [
    { s: 'ball', w: 1.0, h: 0.78, d: 0.9, c: '#f08a20' },
    { s: 'ball', w: 0.6, h: 0.8, d: 0.96, c: '#e07a10' }, // ribs
    { s: 'ball', w: 0.98, h: 0.8, d: 0.5, c: '#e07a10' },
    { s: 'cyl', w: 0.12, h: 0.24, d: 0.12, y: 0.46, c: '#4a7a20' }, // the stem
    { s: 'tet', w: 0.14, h: 0.14, d: 0.06, x: 0.18, y: 0.12, z: -0.44, c: '#2a1404' }, // eyes
    { s: 'tet', w: 0.14, h: 0.14, d: 0.06, x: -0.18, y: 0.12, z: -0.44, c: '#2a1404' },
    { s: 'box', w: 0.4, h: 0.08, d: 0.06, y: -0.12, z: -0.44, c: '#2a1404' }, // the grin
  ],
});

/** An umbrella: a folded canopy in panels on a shaft with a hooked handle. */
const umbrellaShot = fit({
  motion: 'tumble', rate: 6, trail: '#d03040',
  parts: [
    { s: 'cone', w: 0.34, h: 1.0, d: 0.34, z: -0.2, rx: -H, c: '#d03040' }, // the folded canopy
    { s: 'cone', w: 0.3, h: 0.9, d: 0.2, z: -0.18, rx: -H, c: '#a02030' },
    { s: 'cyl', w: 0.05, h: 0.5, d: 0.05, z: 0.5, rx: H, c: '#303030' }, // the shaft
    { s: 'ring', w: 0.2, h: 0.05, d: 0.2, y: -0.1, z: 0.78, ry: H, c: '#5a3a20' }, // the hook
  ],
});

/** A trumpet: a brass tube with three valves and a flared bell. */
const trumpetShot = fit({
  motion: 'face', rate: 0.5, trail: BRASS,
  parts: [
    { s: 'cyl', w: 0.1, h: 1.1, d: 0.1, z: 0.1, rx: H, c: BRASS }, // the lead pipe
    { s: 'cone', w: 0.5, h: 0.4, d: 0.5, z: -0.6, rx: -H, c: BRASS }, // the bell
    { s: 'cyl', w: 0.44, h: 0.04, d: 0.44, z: -0.79, rx: H, c: BRASS_DARK }, // its rim
    ...[-0.08, 0.04, 0.16].map((z): ModelPart => ({ s: 'cyl', w: 0.08, h: 0.26, d: 0.08, y: 0.12, z, c: BRASS_DARK })), // valves
    { s: 'cyl', w: 0.08, h: 0.1, d: 0.08, z: 0.7, rx: H, c: '#c0c0c0' }, // the mouthpiece
  ],
});

/** A guitar: a big waisted body with a sound hole, a long neck and a head. */
const guitarShot = fit({
  motion: 'tumble', rate: 4, trail: '#c06a2a',
  parts: [
    { s: 'ball', w: 0.8, h: 0.2, d: 0.7, z: 0.48, c: '#c06a2a' },
    { s: 'ball', w: 0.62, h: 0.2, d: 0.54, z: 0.0, c: '#c06a2a' },
    { s: 'cyl', w: 0.2, h: 0.04, d: 0.2, y: 0.1, z: 0.2, c: '#1a0c06' },
    { s: 'box', w: 0.1, h: 0.06, d: 0.9, y: 0.05, z: -0.6, c: ROSEWOOD },
    { s: 'box', w: 0.16, h: 0.06, d: 0.2, y: 0.05, z: -1.04, c: ROSEWOOD },
    ...[-0.04, -0.02, 0, 0.02, 0.04].map((x): ModelPart => ({ s: 'box', w: 0.006, h: 0.01, d: 1.5, x, y: 0.12, z: -0.24, c: STRING })),
  ],
});

/** A giraffe: a spotted body on four long legs, a very long neck and a small horned head. */
const giraffe = fit({
  motion: 'scurry', rate: 4, trail: '#e0b040',
  parts: [
    { s: 'ball', w: 0.42, h: 0.36, d: 0.62, y: 0.0, z: 0.2, c: '#e0b040' }, // the body
    ...[[0.14, 0.4], [-0.14, 0.4], [0.14, 0.02], [-0.14, 0.02]].map(([x, z]): ModelPart => ({ s: 'cyl', w: 0.07, h: 0.6, d: 0.07, x, y: -0.44, z, c: '#e0b040' })), // legs
    { s: 'cyl', w: 0.12, h: 0.8, d: 0.12, y: 0.42, z: -0.18, rx: 0.5, c: '#e0b040' }, // the neck
    { s: 'box', w: 0.16, h: 0.16, d: 0.32, y: 0.82, z: -0.46, c: '#e0b040' }, // the head
    { s: 'cyl', w: 0.03, h: 0.1, d: 0.03, x: 0.05, y: 0.94, z: -0.38, c: '#704020' }, // ossicones
    { s: 'cyl', w: 0.03, h: 0.1, d: 0.03, x: -0.05, y: 0.94, z: -0.38, c: '#704020' },
    ...[[0.1, 0.08, 0.3], [-0.12, 0.1, 0.1], [0.08, -0.06, 0.0], [-0.06, 0.14, 0.42], [0.0, 0.2, 0.2]].map(([x, y, z]): ModelPart => ({ s: 'ball', w: 0.12, h: 0.12, d: 0.12, x, y, z, c: '#8a5020' })), // spots
  ],
});

/** A penguin: a black egg of a body with a white front, an orange beak and feet, little flippers. */
const penguin = fit({
  motion: 'wobble', rate: 4, trail: '#202020',
  parts: [
    { s: 'ball', w: 0.6, h: 0.9, d: 0.56, c: '#1c1c22' },
    { s: 'ball', w: 0.44, h: 0.72, d: 0.3, y: -0.06, z: -0.16, c: '#f6f6f6' }, // the front
    { s: 'cone', w: 0.1, h: 0.18, d: 0.1, y: 0.22, z: -0.36, rx: -H, c: '#f09020' }, // the beak
    { s: 'ball', w: 0.06, h: 0.06, d: 0.04, x: 0.1, y: 0.3, z: -0.26, c: '#101010' }, // eyes
    { s: 'ball', w: 0.06, h: 0.06, d: 0.04, x: -0.1, y: 0.3, z: -0.26, c: '#101010' },
    { s: 'wedge', w: 0.06, h: 0.4, d: 0.2, x: 0.32, y: -0.02, rz: -0.3, c: '#1c1c22' }, // flippers
    { s: 'wedge', w: 0.06, h: 0.4, d: 0.2, x: -0.32, y: -0.02, rz: 0.3, c: '#1c1c22' },
    { s: 'box', w: 0.14, h: 0.04, d: 0.18, x: 0.12, y: -0.46, z: -0.08, c: '#f09020' }, // feet
    { s: 'box', w: 0.14, h: 0.04, d: 0.18, x: -0.12, y: -0.46, z: -0.08, c: '#f09020' },
  ],
});

/** A crab: a wide red shell, two big claws forward, little legs each side and eyes on stalks. */
const crab = fit({
  motion: 'scurry', rate: 7, trail: '#d04020',
  parts: [
    { s: 'ball', w: 0.8, h: 0.3, d: 0.6, c: '#d04020' },
    { s: 'ball', w: 0.26, h: 0.2, d: 0.3, x: 0.38, y: 0.04, z: -0.44, c: '#e05030' }, // claws
    { s: 'ball', w: 0.26, h: 0.2, d: 0.3, x: -0.38, y: 0.04, z: -0.44, c: '#e05030' },
    { s: 'wedge', w: 0.1, h: 0.1, d: 0.16, x: 0.38, y: 0.06, z: -0.62, c: '#f06040' },
    { s: 'wedge', w: 0.1, h: 0.1, d: 0.16, x: -0.38, y: 0.06, z: -0.62, c: '#f06040' },
    ...[-0.12, 0.08, 0.26].flatMap((z): ModelPart[] => [
      { s: 'box', w: 0.3, h: 0.04, d: 0.05, x: 0.48, y: -0.12, z, rz: -0.5, c: '#b03018' },
      { s: 'box', w: 0.3, h: 0.04, d: 0.05, x: -0.48, y: -0.12, z, rz: 0.5, c: '#b03018' },
    ]),
    { s: 'ball', w: 0.07, h: 0.12, d: 0.07, x: 0.1, y: 0.22, z: -0.24, c: '#101010' }, // eyes
    { s: 'ball', w: 0.07, h: 0.12, d: 0.07, x: -0.1, y: 0.22, z: -0.24, c: '#101010' },
  ],
});

/** A cupcake: a pleated paper cup, a swirl of frosting and a cherry. */
const cupcake = fit({
  motion: 'tumble', rate: 5, trail: '#f8a0c0',
  parts: [
    { s: 'cyl', w: 0.6, h: 0.42, d: 0.6, y: -0.24, c: '#60a8e8' }, // the cup
    { s: 'ball', w: 0.74, h: 0.36, d: 0.74, y: 0.06, c: '#f8a0c0' }, // frosting
    { s: 'ball', w: 0.5, h: 0.3, d: 0.5, y: 0.24, c: '#f8b8d0' },
    { s: 'ball', w: 0.16, h: 0.16, d: 0.16, y: 0.44, c: '#d01830' }, // the cherry
  ],
});

/** A pineapple: a crosshatched golden body and a spiky green crown. */
const pineapple = fit({
  motion: 'tumble', rate: 4, trail: '#e8b830',
  parts: [
    { s: 'ball', w: 0.56, h: 0.8, d: 0.56, y: -0.12, c: '#e8b830' },
    { s: 'gem', w: 0.58, h: 0.82, d: 0.58, y: -0.12, c: '#c08a20' }, // its crosshatch
    ...[0, 1, 2, 3, 4].map((i): ModelPart => ({ s: 'cone', w: 0.1, h: 0.4, d: 0.1, x: Math.sin(i * 1.26) * 0.08, y: 0.42, z: Math.cos(i * 1.26) * 0.08,
      rx: Math.cos(i * 1.26) * 0.4, rz: -Math.sin(i * 1.26) * 0.4, c: '#3a8a2a' })),
  ],
});

/** A burger: a sesame bun, a patty, cheese and lettuce. */
const burger = fit({
  motion: 'spin', rate: 4, trail: '#c88030',
  parts: [
    { s: 'ball', w: 0.9, h: 0.4, d: 0.9, y: 0.2, c: '#d8902c' }, // the top bun
    { s: 'box', w: 0.9, h: 0.06, d: 0.9, y: 0.0, ry: 0.78, c: '#f0c020' }, // cheese
    { s: 'cyl', w: 0.92, h: 0.06, d: 0.92, y: 0.04, c: '#4ab030' }, // lettuce
    { s: 'cyl', w: 0.86, h: 0.16, d: 0.86, y: -0.08, c: '#5a2e18' }, // the patty
    { s: 'cyl', w: 0.86, h: 0.16, d: 0.86, y: -0.24, c: '#d8902c' }, // the bottom bun
    ...[[0.18, 0.1], [-0.2, 0.0], [0.0, -0.2], [0.08, 0.24]].map(([x, z]): ModelPart => ({ s: 'ball', w: 0.05, h: 0.03, d: 0.08, x, y: 0.4, z, c: '#fff4d0' })), // seeds
  ],
});


// ── Round 12: things a judge typed as the gun itself, made to read from behind and above (the player's view):
// the far end (-z) is the front, the telling parts sit on top. ──

/** A skateboard: a long deck with kicked-up ends, grip tape on top, red wheels and silver trucks below. */
const skateboard = fit({
  motion: 'spin', rate: 4, trail: '#e04040',
  parts: [
    { s: 'box', w: 0.56, h: 0.06, d: 1.5, c: '#c8803a' }, // the deck
    { s: 'box', w: 0.5, h: 0.02, d: 1.36, y: 0.04, c: '#202020' }, // grip tape
    { s: 'box', w: 0.1, h: 0.025, d: 0.9, y: 0.055, c: '#e04040' }, // a stripe down the tape, seen from above
    { s: 'box', w: 0.56, h: 0.06, d: 0.22, y: 0.07, z: -0.82, rx: -0.45, c: '#c8803a' }, // nose kick
    { s: 'box', w: 0.56, h: 0.06, d: 0.22, y: 0.07, z: 0.82, rx: 0.45, c: '#c8803a' }, // tail kick
    { s: 'box', w: 0.5, h: 0.05, d: 0.08, y: -0.07, z: -0.5, c: '#c4cad2' }, // trucks
    { s: 'box', w: 0.5, h: 0.05, d: 0.08, y: -0.07, z: 0.5, c: '#c4cad2' },
    ...[-0.5, 0.5].flatMap((z) => [-0.32, 0.32].map((x): ModelPart => ({ s: 'cyl', w: 0.14, h: 0.1, d: 0.14, x, y: -0.12, z, rz: H, c: '#e04040' }))), // wheels, out at the sides
  ],
});

/** A cloud: a puff of white balls, a grey belly underneath. */
const cloud = fit({
  motion: 'face', rate: 0.5, trail: '#e8eef4',
  parts: [
    { s: 'ball', w: 0.9, h: 0.55, d: 1.1, c: '#f4f8fc' },
    { s: 'ball', w: 0.6, h: 0.5, d: 0.6, x: 0.35, y: 0.15, z: -0.25, c: '#ffffff' },
    { s: 'ball', w: 0.6, h: 0.55, d: 0.6, x: -0.3, y: 0.2, z: 0.15, c: '#ffffff' },
    { s: 'ball', w: 0.5, h: 0.45, d: 0.5, y: 0.3, z: -0.4, c: '#f8fbff' },
    { s: 'ball', w: 0.85, h: 0.25, d: 1.0, y: -0.2, c: '#b8c4d0' }, // the grey belly
  ],
});

/** A tree branch: a crooked brown stick with twigs and green leaf clumps at the far end. */
const branch = fit({
  motion: 'tumble', rate: 5, trail: '#6a4a2a',
  parts: [
    { s: 'cyl', w: 0.12, h: 1.3, d: 0.12, z: 0.15, rx: H, c: '#6a4a2a' }, // the stick
    { s: 'cyl', w: 0.07, h: 0.5, d: 0.07, x: 0.16, y: 0.1, z: -0.35, rx: H, rz: -0.6, c: '#5a3c20' }, // twigs
    { s: 'cyl', w: 0.06, h: 0.4, d: 0.06, x: -0.14, y: 0.12, z: -0.15, rx: H, rz: 0.7, c: '#5a3c20' },
    { s: 'ball', w: 0.34, h: 0.26, d: 0.34, x: 0.3, y: 0.2, z: -0.6, c: '#3a8a2a' }, // leaves
    { s: 'ball', w: 0.3, h: 0.24, d: 0.3, x: -0.28, y: 0.22, z: -0.32, c: '#4a9a32' },
    { s: 'ball', w: 0.36, h: 0.28, d: 0.36, y: 0.12, z: -0.78, c: '#3a8a2a' },
  ],
});

/** A clock: a round face on top (white, with hands and a red rim), two bells and little feet. */
const clock = fit({
  motion: 'face', rate: 0.5, trail: '#d03030',
  parts: [
    { s: 'cyl', w: 0.9, h: 0.22, d: 0.9, c: '#d03030' }, // the case
    { s: 'cyl', w: 0.76, h: 0.06, d: 0.76, y: 0.12, c: '#f8f4e8' }, // the face, up
    { s: 'box', w: 0.04, h: 0.03, d: 0.3, y: 0.16, z: -0.12, c: '#141414' }, // the hands
    { s: 'box', w: 0.22, h: 0.03, d: 0.04, x: 0.09, y: 0.16, c: '#141414' },
    { s: 'ball', w: 0.3, h: 0.22, d: 0.3, x: 0.3, y: 0.14, z: -0.42, c: '#e0b040' }, // bells
    { s: 'ball', w: 0.3, h: 0.22, d: 0.3, x: -0.3, y: 0.14, z: -0.42, c: '#e0b040' },
  ],
});

/** A car: a red body, a cabin with a blue windscreen at the front, four black wheels. */
const car = fit({
  motion: 'face', rate: 0.5, trail: '#d02828',
  parts: [
    { s: 'box', w: 0.7, h: 0.3, d: 1.5, c: '#d02828' }, // the body
    { s: 'box', w: 0.6, h: 0.28, d: 0.7, y: 0.28, z: 0.1, c: '#b01e1e' }, // the cabin
    { s: 'box', w: 0.56, h: 0.22, d: 0.04, y: 0.28, z: -0.26, rx: 0.4, c: '#80c8f0' }, // windscreen
    { s: 'box', w: 0.5, h: 0.04, d: 0.5, y: 0.43, z: 0.12, c: '#80c8f0' }, // roof light
    ...[-0.5, 0.5].flatMap((z) => [-0.38, 0.38].map((x): ModelPart => ({ s: 'cyl', w: 0.3, h: 0.12, d: 0.3, x, y: -0.14, z, rz: H, c: '#181818' }))),
    { s: 'box', w: 0.16, h: 0.08, d: 0.04, x: 0.22, z: -0.76, c: '#fff4c0', glow: true }, // headlights
    { s: 'box', w: 0.16, h: 0.08, d: 0.04, x: -0.22, z: -0.76, c: '#fff4c0', glow: true },
  ],
});

/** A rocket ship: a white body with a red nose cone at the front, a round window, red fins and a flame. */
const rocketShip = fit({
  motion: 'face', rate: 0.5, trail: '#ff8030',
  parts: [
    { s: 'cyl', w: 0.42, h: 1.1, d: 0.42, rx: H, c: '#f0f0f0' }, // the body
    { s: 'cone', w: 0.42, h: 0.45, d: 0.42, z: -0.77, rx: -H, c: '#d02828' }, // the nose
    { s: 'cyl', w: 0.18, h: 0.04, d: 0.18, y: 0.2, z: -0.15, c: '#60b0f0' }, // the window, on top
    { s: 'wedge', w: 0.06, h: 0.3, d: 0.36, x: 0.26, z: 0.4, c: '#d02828' }, // fins
    { s: 'wedge', w: 0.06, h: 0.3, d: 0.36, x: -0.26, z: 0.4, c: '#d02828' },
    { s: 'wedge', w: 0.36, h: 0.3, d: 0.06, y: 0.26, z: 0.4, rz: H, c: '#d02828' },
    { s: 'cone', w: 0.26, h: 0.3, d: 0.26, z: 0.72, rx: H, c: '#ff9a30', glow: true }, // the flame
  ],
});

/** A boxing glove: a big red padded fist pointing forward, a white cuff and laces on top. */
const boxingGlove = fit({
  motion: 'face', rate: 0.5, trail: '#d02828',
  parts: [
    { s: 'ball', w: 0.8, h: 0.7, d: 0.9, z: -0.25, c: '#d02828' }, // the fist
    { s: 'ball', w: 0.32, h: 0.3, d: 0.4, x: -0.4, y: -0.05, z: -0.1, c: '#b01e1e' }, // the thumb
    { s: 'cyl', w: 0.6, h: 0.5, d: 0.6, z: 0.4, rx: H, c: '#f0f0f0' }, // the cuff
    { s: 'box', w: 0.12, h: 0.04, d: 0.36, y: 0.3, z: 0.38, c: '#d0d0d0' }, // laces
  ],
});

/** A teapot: a round body, a spout at the front, a lid knob on top and a handle at the back. */
const teapot = fit({
  motion: 'tumble', rate: 4, trail: '#4a8ac8',
  parts: [
    { s: 'ball', w: 0.8, h: 0.6, d: 0.8, c: '#4a8ac8' },
    { s: 'cyl', w: 0.5, h: 0.08, d: 0.5, y: 0.3, c: '#3a70a8' }, // the lid
    { s: 'ball', w: 0.12, h: 0.12, d: 0.12, y: 0.38, c: '#e8e0c8' }, // the knob
    { s: 'cyl', w: 0.12, h: 0.5, d: 0.12, y: 0.1, z: -0.52, rx: -0.9, c: '#4a8ac8' }, // the spout
    { s: 'ring', w: 0.34, h: 0.08, d: 0.34, z: 0.46, rx: H, rz: H, c: '#3a70a8' }, // the handle
  ],
});

/** A lawnmower: a red deck with wheels, an engine on top, and the handle reaching back to the player. */
const lawnmower = fit({
  motion: 'face', rate: 0.5, trail: '#d02020',
  parts: [
    { s: 'box', w: 0.8, h: 0.24, d: 0.8, z: -0.3, c: '#d02020' }, // the deck
    { s: 'cyl', w: 0.3, h: 0.25, d: 0.3, y: 0.24, z: -0.3, c: '#303030' }, // the engine
    ...[-0.6, 0.0].flatMap((z) => [-0.42, 0.42].map((x): ModelPart => ({ s: 'cyl', w: 0.22, h: 0.08, d: 0.22, x, y: -0.1, z, rz: H, c: '#181818' }))),
    { s: 'cyl', w: 0.05, h: 0.8, d: 0.05, x: 0.28, y: 0.25, z: 0.3, rx: H - 0.6, c: '#c4cad2' }, // the handle bars
    { s: 'cyl', w: 0.05, h: 0.8, d: 0.05, x: -0.28, y: 0.25, z: 0.3, rx: H - 0.6, c: '#c4cad2' },
    { s: 'cyl', w: 0.05, h: 0.6, d: 0.05, y: 0.48, z: 0.62, rz: H, c: '#202020' }, // the grip
  ],
});

/** A pirate sword (cutlass): a curved steel blade at the front, a gold basket guard and a black grip. */
const cutlass = fit({
  motion: 'face', rate: 0.5, trail: '#d8dde4',
  parts: [
    { s: 'box', w: 0.1, h: 0.03, d: 0.8, x: 0.02, z: -0.3, ry: 0.06, c: '#d8dde4' }, // the blade
    { s: 'wedge', w: 0.12, h: 0.03, d: 0.3, x: 0.06, z: -0.78, ry: 0.2, c: '#d8dde4' }, // the curved point
    { s: 'ball', w: 0.34, h: 0.12, d: 0.24, z: 0.16, c: '#e0b040' }, // the basket guard
    { s: 'cyl', w: 0.08, h: 0.3, d: 0.08, z: 0.4, rx: H, c: '#1a1a1a' }, // the grip
  ],
});

// ------------------------------------------------------------------ creatures (also the gun when typed alone: gunframes.ts)

export type V3 = readonly [number, number, number];
/** A cylinder of radius `r` from `a` to `b` (a leg, a tail, a whisker). */
export function limb(a: V3, b: V3, r: number, c: string, glow = false): ModelPart {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  // Euler XYZ taking +y onto the limb: rz tips it sideways, rx forward.
  const rz = Math.asin(Math.max(-1, Math.min(1, -dx / len)));
  const rx = Math.atan2(dz, dy);
  return { s: 'cyl', w: r, h: len, d: r, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, rx, rz, c, ...(glow ? { glow } : {}) };
}
/** The same part mirrored to the other side (x → -x). */
export const mirrorX = (p: ModelPart): ModelPart => ({ ...p, ...(p.x !== undefined ? { x: -p.x } : {}), ...(p.ry !== undefined ? { ry: -p.ry } : {}), ...(p.rz !== undefined ? { rz: -p.rz } : {}) });
export const both = (...ps: ModelPart[]): ModelPart[] => [...ps, ...ps.map(mirrorX)];

/** A spider: a round abdomen with a red mark, a small head with fangs and a cluster of red eyes, eight long bent legs with orange knees. */
const SPIDER_KNEE = '#e0701c', SPIDER_EYE = '#ff3030';
const spiderLegs: ModelPart[] = [];
for (const [i, hz] of [-0.4, -0.24, -0.08, 0.08].entries()) {
  const spread = [-0.42, -0.14, 0.1, 0.36][i]!;
  const hip: V3 = [0.2, 0.02, hz], knee: V3 = [0.62, 0.46, hz + spread], foot: V3 = [0.98, -0.42, hz + spread * 1.75];
  spiderLegs.push(...both(limb(hip, knee, 0.075, 'p'), limb(knee, foot, 0.06, 'p'),
    { s: 'ball', w: 0.11, h: 0.11, d: 0.11, x: knee[0], y: knee[1], z: knee[2], c: SPIDER_KNEE },
    { s: 'ball', w: 0.07, h: 0.05, d: 0.07, x: foot[0], y: foot[1], z: foot[2], c: SPIDER_KNEE }));
}
export const spider = fit({
  parts: [
    { s: 'ball', w: 0.82, h: 0.66, d: 0.92, y: 0.12, z: 0.46, c: 'p' }, // the abdomen
    { s: 'cone', w: 0.2, h: 0.14, d: 0.06, y: 0.45, z: 0.36, rx: -H, c: '#d02020' }, // its red hourglass
    { s: 'cone', w: 0.2, h: 0.14, d: 0.06, y: 0.45, z: 0.52, rx: H, c: '#d02020' },
    { s: 'ball', w: 0.56, h: 0.38, d: 0.6, y: 0.03, z: -0.2, c: 'p' }, // the body the legs grow from
    { s: 'ball', w: 0.36, h: 0.28, d: 0.3, y: 0.06, z: -0.5, c: 'p' }, // the head
    ...both({ s: 'ball', w: 0.08, h: 0.08, d: 0.06, x: 0.07, y: 0.16, z: -0.63, c: SPIDER_EYE, glow: true }, // eyes
      { s: 'ball', w: 0.05, h: 0.05, d: 0.04, x: 0.15, y: 0.12, z: -0.58, c: SPIDER_EYE, glow: true },
      { s: 'cone', w: 0.07, h: 0.16, d: 0.07, x: 0.07, y: -0.12, z: -0.62, rx: Math.PI - 0.3, c: '#e8dcc0' }), // fangs
    ...spiderLegs,
  ],
  motion: 'scurry', rate: 9, trail: '#3a2a20',
});
/** The same part turned end for end (z → -z): a gun's creature faces the player, the one in flight faces where it flies. */
const flipZ = (p: ModelPart): ModelPart => ({ ...p, ...(p.z !== undefined ? { z: -p.z } : {}), ...(p.rx !== undefined ? { rx: -p.rx } : {}), ...(p.ry !== undefined ? { ry: -p.ry } : {}) });
/** In flight, small: no knees, feet, fangs or little eyes (the legs and the red eyes still read). */
const spiderShot: ShotModel = { ...spider, parts: spider.parts.filter((p) => p.c !== SPIDER_KNEE && p.c !== '#e8dcc0' && !(p.glow && p.w < 0.06)).map(flipZ) };

/** Every thing here, by noun and emoji. */
export const THING_MODELS: Readonly<Record<string, { keys: readonly string[]; model: ShotModel }>> = {
  skateboard: { keys: ['skateboard', 'skateboards', 'skate board', 'longboard', '🛹'], model: skateboard },
  cloud: { keys: ['cloud', 'clouds', 'raincloud', 'storm cloud', '☁️', '☁'], model: cloud },
  branch: { keys: ['branch', 'branches', 'tree branch', 'tree branches', 'twig', 'twigs'], model: branch },
  clock: { keys: ['clock', 'clocks', 'alarm clock', 'alarm clocks', '⏰', '🕰️'], model: clock },
  car: { keys: ['car', 'cars', 'race car', 'racecar', 'toy car', '🚗', '🏎️'], model: car },
  rocketShip: { keys: ['rocket ship', 'rocket ships', 'rocketship', 'spaceship', 'spaceships', 'space ship', '🚀'], model: rocketShip },
  boxingGlove: { keys: ['boxing glove', 'boxing gloves', 'glove', 'gloves', '🥊'], model: boxingGlove },
  teapot: { keys: ['teapot', 'teapots', 'kettle', 'tea pot', '🫖'], model: teapot },
  lawnmower: { keys: ['lawnmower', 'lawnmowers', 'lawn mower', 'lawn mowers'], model: lawnmower },
  cutlass: { keys: ['cutlass', 'cutlasses', 'pirate sword', 'pirate swords', 'scimitar'], model: cutlass },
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
  banjo: { keys: ['banjo', 'banjos'], model: banjo },
  ukulele: { keys: ['ukulele', 'ukuleles', 'uke', 'ukes'], model: ukulele },
  violin: { keys: ['violin', 'violins', 'fiddle', 'fiddles', 'viola', 'cello', '🎻'], model: violin },
  harpoon: { keys: ['harpoon', 'harpoons'], model: harpoon },
  dragon: { keys: ['dragon', 'dragons', 'dragon head', 'wyvern', 'drake', '🐉', '🐲'], model: dragon },
  shark: { keys: ['shark', 'sharks', 'great white', '🦈'], model: shark },
  snake: { keys: ['snake', 'snakes', 'serpent', 'serpents', 'cobra', 'python', 'viper', '🐍'], model: snake },
  octopus: { keys: ['octopus', 'octopi', 'octopuses', 'squid', 'kraken', '🐙', '🦑'], model: octopus },
  pumpkin: { keys: ['pumpkin', 'pumpkins', 'jack o lantern', 'jackolantern', '🎃'], model: pumpkin },
  umbrella: { keys: ['umbrella', 'umbrellas', 'parasol', '☂️', '☂', '🌂'], model: umbrellaShot },
  trumpet: { keys: ['trumpet', 'trumpets', 'bugle', 'cornet'], model: trumpetShot },
  guitar: { keys: ['guitar', 'guitars', 'electric guitar', '🎸'], model: guitarShot },
  giraffe: { keys: ['giraffe', 'giraffes', '🦒'], model: giraffe },
  penguin: { keys: ['penguin', 'penguins', '🐧'], model: penguin },
  crab: { keys: ['crab', 'crabs', '🦀'], model: crab },
  cupcake: { keys: ['cupcake', 'cupcakes', 'muffin', 'muffins', '🧁'], model: cupcake },
  pineapple: { keys: ['pineapple', 'pineapples', '🍍'], model: pineapple },
  spider: { keys: ['spider', 'spiders', 'tarantula', 'tarantulas', '🕷️', '🕷'], model: spiderShot },
  burger: { keys: ['burger', 'burgers', 'hamburger', 'hamburgers', 'cheeseburger', '🍔'], model: burger },
};

for (const { keys, model } of Object.values(THING_MODELS)) registerShotModelKeys(keys, model);
