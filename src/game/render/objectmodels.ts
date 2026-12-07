// Hand-made models for everyday things players type ("anvil launcher", "a gun that shoots
// socks", "stapler", "trombone"...), so what flies or what is held looks like what was typed
// instead of a generic slab, stick or blob from the descriptor. Pure data and lookup: the
// same part-table format as shotmodels.ts (+z flight / forward, +y up, radius 1).
//
// Every object is one of two kinds:
//   ammo   the thing itself flies (an anvil, a sock, a hot dog, a wasp, a yo-yo...): it is the
//          shot's model, and what a throwing hand holds;
//   tool   the thing is the weapon (a stapler, a trombone, a lava lamp, a cactus): held as the
//          gun's body, shooting its own ammo (staples, notes, lava blobs, spines), unless the
//          words make it the shot ("cactus launcher", "throws staplers").
// typedObject(text) picks the thing named last in what was typed (an edit "make it a sock"
// beats the "anvil" before it). Keyed only by nouns the matcher already reads or keeps in the
// typed words; nothing here depends on the interpreter emitting anything new.

import { findShotModel, modelExtent, registerShotModelKeys, type ModelPart, type ShotModel } from './shotmodels';
import './shotmodeltable';
import './thingmodels';

const H = Math.PI / 2;

/** Scales a model's parts about the origin so it reaches at most `r` (model units). */
export function fitModel(m: ShotModel, r = 0.97): ShotModel {
  const e = modelExtent(m);
  if (e <= r) return m;
  const k = r / e;
  const parts: ModelPart[] = m.parts.map((p) => ({
    ...p, w: p.w * k, h: p.h * k, d: p.d * k,
    ...(p.x !== undefined ? { x: p.x * k } : {}), ...(p.y !== undefined ? { y: p.y * k } : {}), ...(p.z !== undefined ? { z: p.z * k } : {}),
  }));
  return { ...m, parts };
}

const IRON = '#3d4048', IRON_DARK = '#26282e', STEEL = '#a9b0ba';

const anvil = fitModel({
  motion: 'face', rate: 0.5, trail: '#8a8f98',
  matter: { material: 'metal', surface: 'hard', colours: [IRON, IRON_DARK, STEEL], alive: false, landing: 'bonk' },
  parts: [
    { s: 'box', w: 0.62, h: 0.26, d: 1.0, y: 0.3, z: -0.12, c: IRON }, // face
    { s: 'box', w: 0.6, h: 0.04, d: 0.98, y: 0.44, z: -0.12, c: STEEL }, // polished top
    { s: 'cone', w: 0.4, h: 0.62, d: 0.3, y: 0.32, z: 0.66, rx: H, c: IRON }, // horn
    { s: 'box', w: 0.1, h: 0.03, d: 0.1, y: 0.46, z: -0.48, c: '#111114' }, // hardy hole
    { s: 'box', w: 0.34, h: 0.3, d: 0.56, y: 0.04, z: -0.1, c: IRON_DARK }, // waist
    { s: 'wedge', w: 0.5, h: 0.14, d: 0.4, y: -0.17, z: 0.22, ry: 0, c: IRON }, // front foot
    { s: 'wedge', w: 0.5, h: 0.14, d: 0.4, y: -0.17, z: -0.42, ry: Math.PI, c: IRON }, // back foot
    { s: 'box', w: 0.74, h: 0.14, d: 0.96, y: -0.3, z: -0.1, c: IRON }, // base
  ],
});

const sock = fitModel({
  motion: 'tumble', rate: 7, trail: '#f2f2f2',
  matter: { material: 'cloth', surface: 'soft', colours: ['#f2f0ea', '#d23040', '#3060d0'], alive: false, landing: 'bonk' },
  parts: [
    { s: 'cyl', w: 0.42, h: 0.86, d: 0.42, y: 0.2, z: -0.24, c: '#f2f0ea' }, // leg
    { s: 'cyl', w: 0.46, h: 0.16, d: 0.46, y: 0.66, z: -0.24, c: '#f2f0ea' }, // cuff
    { s: 'cyl', w: 0.44, h: 0.08, d: 0.44, y: 0.5, z: -0.24, c: '#d23040' }, // stripes
    { s: 'cyl', w: 0.44, h: 0.08, d: 0.44, y: 0.36, z: -0.24, c: '#3060d0' },
    { s: 'ball', w: 0.46, h: 0.44, d: 0.48, y: -0.26, z: -0.24, c: '#d23040' }, // heel
    { s: 'cyl', w: 0.4, h: 0.7, d: 0.38, y: -0.3, z: 0.14, rx: H, c: '#f2f0ea' }, // foot
    { s: 'ball', w: 0.42, h: 0.38, d: 0.4, y: -0.3, z: 0.5, c: '#d23040' }, // toe
  ],
});

const staple = fitModel({
  motion: 'face', rate: 1, trail: '#d8dde4',
  matter: { material: 'metal', surface: 'sharp', colours: ['#c8ced6', '#8a9098', '#ffffff'], alive: false, landing: 'sparks' },
  parts: [
    { s: 'box', w: 1.0, h: 0.14, d: 0.16, z: -0.34, c: '#c8ced6' }, // crown
    { s: 'box', w: 0.14, h: 0.14, d: 0.8, x: 0.43, z: 0.06, c: '#c8ced6' }, // legs, points first
    { s: 'box', w: 0.14, h: 0.14, d: 0.8, x: -0.43, z: 0.06, c: '#c8ced6' },
    { s: 'cone', w: 0.14, h: 0.16, d: 0.14, x: 0.43, z: 0.52, rx: H, c: '#ffffff', glow: true },
    { s: 'cone', w: 0.14, h: 0.16, d: 0.14, x: -0.43, z: 0.52, rx: H, c: '#ffffff', glow: true },
  ],
});

const stapler = fitModel({
  motion: 'tumble', rate: 6, trail: '#d02a2a',
  matter: { material: 'metal', surface: 'hard', colours: ['#d02a2a', '#202024', '#c8ccd2'], alive: false, landing: 'bonk' },
  parts: [
    { s: 'box', w: 0.42, h: 0.1, d: 1.5, y: -0.26, c: '#202024' }, // base
    { s: 'box', w: 0.3, h: 0.03, d: 0.32, y: -0.2, z: 0.56, c: '#c8ccd2' }, // anvil plate
    { s: 'box', w: 0.34, h: 0.1, d: 1.26, y: -0.13, z: 0.04, c: '#9aa0a8' }, // magazine
    { s: 'box', w: 0.4, h: 0.16, d: 1.36, y: 0.0, z: 0.05, rx: -0.05, c: '#d02a2a' }, // top arm
    { s: 'ball', w: 0.4, h: 0.16, d: 1.34, y: 0.09, z: 0.05, rx: -0.05, c: '#e03434' }, // its rounded back
    { s: 'box', w: 0.36, h: 0.2, d: 0.1, y: -0.06, z: 0.73, c: '#2c2c30' }, // nose
    { s: 'cyl', w: 0.14, h: 0.46, d: 0.14, y: -0.17, z: -0.68, rz: H, c: '#606670' }, // hinge
    { s: 'box', w: 0.2, h: 0.04, d: 0.5, y: 0.16, z: -0.3, c: '#f0f0f0' }, // label
  ],
});

const sodaCan = fitModel({
  motion: 'tumble', rate: 9, trail: '#e04050',
  matter: { material: 'metal', surface: 'hard', colours: ['#d02030', '#f4f4f4', '#c8ccd2'], alive: false, landing: 'puddle' },
  parts: [
    { s: 'cyl', w: 0.62, h: 1.06, d: 0.62, c: '#d02030' }, // can
    { s: 'cyl', w: 0.635, h: 0.16, d: 0.635, y: 0.08, c: '#f4f4f4' }, // wave band
    { s: 'cyl', w: 0.64, h: 0.05, d: 0.64, y: -0.06, rz: 0.15, c: '#f4f4f4' },
    { s: 'cyl', w: 0.54, h: 0.1, d: 0.54, y: 0.57, c: '#c8ccd2' }, // lid
    { s: 'cyl', w: 0.52, h: 0.08, d: 0.52, y: -0.56, c: '#c8ccd2' }, // bottom
    { s: 'ring', w: 0.18, h: 0.05, d: 0.12, x: 0.08, y: 0.63, c: '#e8eaee' }, // pull tab
    { s: 'box', w: 0.06, h: 0.03, d: 0.06, x: -0.12, y: 0.62, c: '#202024' }, // drinking hole
  ],
});

const CACTUS = '#3f9a3c', CACTUS_DARK = '#2a6e2a';
const cactus = fitModel({
  motion: 'tumble', rate: 5, trail: '#5ab84a',
  matter: { material: 'plant', surface: 'spiky', colours: [CACTUS, '#c0643a', '#ff70a0'], alive: false, landing: 'crumbs' },
  parts: [
    { s: 'cyl', w: 0.62, h: 0.4, d: 0.62, y: -0.7, c: '#c0643a' }, // pot
    { s: 'cyl', w: 0.7, h: 0.1, d: 0.7, y: -0.48, c: '#d6804e' }, // rim
    { s: 'cyl', w: 0.36, h: 1.08, d: 0.36, y: 0.0, c: CACTUS }, // trunk
    { s: 'ball', w: 0.36, h: 0.3, d: 0.36, y: 0.54, c: CACTUS },
    { s: 'box', w: 0.04, h: 1.0, d: 0.38, y: 0.02, c: CACTUS_DARK }, // ribs
    { s: 'box', w: 0.38, h: 1.0, d: 0.04, y: 0.02, c: CACTUS_DARK },
    { s: 'cyl', w: 0.2, h: 0.3, d: 0.2, x: -0.28, y: -0.06, rz: H, c: CACTUS }, // left arm
    { s: 'cyl', w: 0.2, h: 0.42, d: 0.2, x: -0.44, y: 0.12, c: CACTUS },
    { s: 'ball', w: 0.2, h: 0.18, d: 0.2, x: -0.44, y: 0.33, c: CACTUS },
    { s: 'cyl', w: 0.2, h: 0.3, d: 0.2, x: 0.28, y: 0.12, rz: H, c: CACTUS }, // right arm
    { s: 'cyl', w: 0.2, h: 0.34, d: 0.2, x: 0.44, y: 0.27, c: CACTUS },
    { s: 'ball', w: 0.2, h: 0.18, d: 0.2, x: 0.44, y: 0.44, c: CACTUS },
    { s: 'cone', w: 0.05, h: 0.16, d: 0.05, y: 0.2, z: 0.22, rx: H, c: '#f4ecc0' }, // spines
    { s: 'cone', w: 0.05, h: 0.16, d: 0.05, y: -0.2, z: 0.22, rx: H, c: '#f4ecc0' },
    { s: 'cone', w: 0.05, h: 0.16, d: 0.05, x: -0.22, y: 0.32, rz: H, c: '#f4ecc0' },
    { s: 'cone', w: 0.05, h: 0.16, d: 0.05, x: 0.22, y: -0.3, rz: -H, c: '#f4ecc0' },
    { s: 'cone', w: 0.05, h: 0.14, d: 0.05, x: -0.44, y: 0.18, z: 0.12, rx: H, c: '#f4ecc0' },
    { s: 'ball', w: 0.18, h: 0.1, d: 0.18, y: 0.7, c: '#ff70a0' }, // flower
  ],
});

const spine = fitModel({
  motion: 'face', rate: 1, trail: '#d8e8a0',
  matter: { material: 'plant', surface: 'sharp', colours: ['#f0e6b0', CACTUS, '#ffffff'], alive: false, landing: 'stick' },
  parts: [
    { s: 'cone', w: 0.16, h: 1.4, d: 0.16, z: 0.2, rx: H, c: '#f0e6b0' },
    { s: 'ball', w: 0.3, h: 0.3, d: 0.3, z: -0.55, c: CACTUS },
    { s: 'cone', w: 0.1, h: 0.4, d: 0.1, x: 0.12, y: 0.12, z: -0.4, rx: 2.2, c: '#f0e6b0' },
  ],
});

const NOODLE = '#f2d27a';
const spaghetti = fitModel({
  motion: 'tumble', rate: 5, trail: '#f2d27a',
  matter: { material: 'food', surface: 'soft', colours: [NOODLE, '#c8281e', '#7a3a1e'], alive: false, flavour: 'drips', landing: 'puddle' },
  parts: [
    { s: 'ball', w: 0.5, h: 0.46, d: 0.5, y: 0.06, c: '#7a3a1e' }, // meatball
    { s: 'ball', w: 0.56, h: 0.2, d: 0.52, y: 0.24, c: '#c8281e' }, // sauce
    { s: 'box', w: 0.1, h: 0.03, d: 0.16, x: 0.06, y: 0.35, ry: 0.5, c: '#3a9a3a' }, // basil
    { s: 'ring', w: 0.96, h: 0.08, d: 0.9, c: NOODLE },
    { s: 'ring', w: 0.86, h: 0.08, d: 0.8, rx: 1.1, c: NOODLE },
    { s: 'ring', w: 0.8, h: 0.08, d: 0.86, rz: 1.0, c: NOODLE },
    { s: 'ring', w: 0.7, h: 0.08, d: 0.7, rx: -0.7, rz: 0.6, c: '#e8c468' },
    { s: 'ring', w: 0.62, h: 0.08, d: 0.66, y: -0.16, rz: -1.2, c: NOODLE },
    { s: 'cyl', w: 0.06, h: 0.8, d: 0.06, x: 0.2, y: -0.2, z: -0.5, rx: 1.1, c: NOODLE }, // dangling strands
    { s: 'cyl', w: 0.06, h: 0.7, d: 0.06, x: -0.18, y: -0.3, z: -0.45, rx: 0.8, rz: 0.3, c: NOODLE },
    { s: 'cyl', w: 0.06, h: 0.6, d: 0.06, x: 0.0, y: -0.5, z: -0.2, rx: 0.4, c: '#e8c468' },
  ],
});

const BRASS = '#e0b040', BRASS_DARK = '#a8781e';
const trombone = fitModel({
  motion: 'face', rate: 0.6, trail: '#ffe080',
  matter: { material: 'metal', surface: 'hard', colours: [BRASS, BRASS_DARK, '#fff0b0'], alive: false, flavour: 'notes', landing: 'bonk' },
  parts: [
    { s: 'cyl', w: 0.1, h: 1.0, d: 0.1, y: 0.2, z: 0.0, rx: H, c: BRASS }, // bell section
    { s: 'cone', w: 0.64, h: 0.5, d: 0.64, y: 0.2, z: 0.66, rx: -H, c: BRASS }, // bell
    { s: 'ring', w: 0.66, h: 0.07, d: 0.66, y: 0.2, z: 0.9, rx: H, c: '#fff0b0' }, // bell rim
    { s: 'cyl', w: 0.08, h: 1.36, d: 0.08, y: -0.12, z: 0.2, rx: H, c: BRASS_DARK }, // slide
    { s: 'cyl', w: 0.08, h: 1.36, d: 0.08, y: -0.3, z: 0.2, rx: H, c: BRASS_DARK },
    { s: 'ring', w: 0.24, h: 0.07, d: 0.24, y: -0.21, z: 0.88, rz: H, c: BRASS }, // slide bend
    { s: 'ring', w: 0.4, h: 0.08, d: 0.4, y: 0.04, z: -0.52, rz: H, c: BRASS }, // crook
    { s: 'box', w: 0.04, h: 0.34, d: 0.04, y: 0.04, z: 0.3, c: BRASS_DARK }, // brace
    { s: 'box', w: 0.05, h: 0.2, d: 0.05, y: -0.21, z: -0.2, c: BRASS_DARK }, // slide grip
    { s: 'cone', w: 0.1, h: 0.18, d: 0.1, y: -0.12, z: -0.56, rx: -H, c: '#d8d8e0' }, // mouthpiece
  ],
});

const lavaLamp = fitModel({
  motion: 'tumble', rate: 4, trail: '#ff8040',
  matter: { material: 'glass', surface: 'brittle', colours: ['#7a40d0', '#ff8a20', '#b8bcc8'], alive: false, flavour: 'sparkle', landing: 'shatter' },
  parts: [
    { s: 'cyl', w: 0.66, h: 0.08, d: 0.66, y: -0.9, c: '#9aa0ae' }, // foot
    { s: 'cone', w: 0.66, h: 0.62, d: 0.66, y: -0.56, c: '#c0c4d0' }, // base, tapering up
    { s: 'ball', w: 0.48, h: 1.04, d: 0.48, y: 0.26, c: '#7a40d0' }, // the glass bottle
    { s: 'ball', w: 0.2, h: 0.26, d: 0.16, x: 0.17, y: 0.36, c: '#ff9a20', glow: true }, // lava blobs, bulging through the glass
    { s: 'ball', w: 0.22, h: 0.2, d: 0.18, x: -0.17, y: 0.08, c: '#ffb030', glow: true },
    { s: 'ball', w: 0.18, h: 0.22, d: 0.14, y: 0.2, z: 0.19, c: '#ffc040', glow: true },
    { s: 'ball', w: 0.16, h: 0.14, d: 0.14, x: 0.06, y: 0.56, z: -0.15, c: '#ffb030', glow: true },
    { s: 'ball', w: 0.32, h: 0.12, d: 0.32, y: -0.14, c: '#ff9a20', glow: true }, // the pool at the bottom
    { s: 'cyl', w: 0.24, h: 0.12, d: 0.24, y: 0.77, c: '#c0c4d0' }, // cap
    { s: 'cone', w: 0.24, h: 0.16, d: 0.24, y: 0.91, c: '#c0c4d0' },
  ],
});

const lavaBlob = fitModel({
  motion: 'wobble', rate: 6, trail: '#ff8040',
  matter: { material: 'goo', surface: 'sticky', colours: ['#ffb020', '#ff4a8a', '#fff0a0'], alive: false, landing: 'puddle' },
  parts: [
    { s: 'ball', w: 0.9, h: 0.8, d: 1.0, c: '#ffb020', glow: true },
    { s: 'ball', w: 0.5, h: 0.5, d: 0.5, x: 0.25, y: 0.35, z: -0.25, c: '#ffd040', glow: true },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: -0.3, y: -0.3, z: -0.4, c: '#ff4a8a' },
  ],
});

const hotDog = fitModel({
  motion: 'tumble', rate: 6, trail: '#e8b860',
  matter: { material: 'food', surface: 'soft', colours: ['#e8a850', '#b8452a', '#f0d020'], alive: false, landing: 'puddle' },
  parts: [
    { s: 'ball', w: 0.34, h: 0.38, d: 1.36, x: 0.17, y: -0.06, c: '#e8a850' }, // bun halves
    { s: 'ball', w: 0.34, h: 0.38, d: 1.36, x: -0.17, y: -0.06, c: '#e8a850' },
    { s: 'ball', w: 0.5, h: 0.18, d: 1.3, y: -0.2, c: '#d08a3a' }, // bun bottom
    { s: 'cyl', w: 0.26, h: 1.5, d: 0.26, y: 0.1, rx: H, c: '#b8452a' }, // sausage
    { s: 'ball', w: 0.26, h: 0.26, d: 0.2, y: 0.1, z: 0.75, c: '#a83c24' },
    { s: 'ball', w: 0.26, h: 0.26, d: 0.2, y: 0.1, z: -0.75, c: '#a83c24' },
    { s: 'box', w: 0.06, h: 0.04, d: 0.3, x: 0.05, y: 0.24, z: 0.42, ry: 0.7, c: '#f0d020' }, // mustard zigzag
    { s: 'box', w: 0.06, h: 0.04, d: 0.3, x: -0.05, y: 0.24, z: 0.16, ry: -0.7, c: '#f0d020' },
    { s: 'box', w: 0.06, h: 0.04, d: 0.3, x: 0.05, y: 0.24, z: -0.1, ry: 0.7, c: '#f0d020' },
    { s: 'box', w: 0.06, h: 0.04, d: 0.3, x: -0.05, y: 0.24, z: -0.36, ry: -0.7, c: '#f0d020' },
  ],
});

const WASP = '#f5c518', WASP_BLACK = '#141418';
const wasp = fitModel({
  motion: 'flap', rate: 14, trail: '#f5c518',
  matter: { material: 'bone', surface: 'hard', colours: [WASP, WASP_BLACK, '#ff3020'], alive: true, landing: 'crumbs' },
  parts: [
    { s: 'ball', w: 0.22, h: 0.24, d: 0.22, y: 0.04, z: 0.62, c: WASP }, // head
    { s: 'box', w: 0.24, h: 0.08, d: 0.06, y: 0.08, z: 0.72, c: '#e02010', glow: true }, // angry eyes
    { s: 'box', w: 0.16, h: 0.06, d: 0.08, y: -0.06, z: 0.74, c: WASP_BLACK }, // mandibles
    { s: 'cyl', w: 0.025, h: 0.3, d: 0.025, x: 0.07, y: 0.24, z: 0.76, rx: 0.7, c: WASP_BLACK }, // antennae
    { s: 'cyl', w: 0.025, h: 0.3, d: 0.025, x: -0.07, y: 0.24, z: 0.76, rx: 0.7, c: WASP_BLACK },
    { s: 'ball', w: 0.26, h: 0.26, d: 0.34, y: 0.04, z: 0.34, c: WASP_BLACK }, // thorax
    { s: 'box', w: 0.2, h: 0.04, d: 0.2, y: 0.17, z: 0.36, c: WASP }, // thorax mark
    { s: 'cyl', w: 0.06, h: 0.16, d: 0.06, y: 0.02, z: 0.12, rx: H, c: WASP_BLACK }, // pinched waist
    { s: 'ball', w: 0.3, h: 0.28, d: 0.78, y: -0.02, z: -0.3, rx: 0.12, c: WASP }, // abdomen
    { s: 'cyl', w: 0.3, h: 0.08, d: 0.28, y: 0.0, z: -0.14, rx: H + 0.12, c: WASP_BLACK }, // bands
    { s: 'cyl', w: 0.32, h: 0.08, d: 0.3, y: -0.02, z: -0.3, rx: H + 0.12, c: WASP_BLACK },
    { s: 'cyl', w: 0.29, h: 0.08, d: 0.27, y: -0.04, z: -0.46, rx: H + 0.12, c: WASP_BLACK },
    { s: 'cone', w: 0.08, h: 0.2, d: 0.08, y: -0.08, z: -0.76, rx: -H, c: WASP_BLACK }, // stinger
    { s: 'box', w: 0.5, h: 0.02, d: 0.16, x: 0.26, y: 0.2, z: 0.2, ry: 0.45, rz: 0.25, c: '#cfe4f0' }, // wings, slim and swept
    { s: 'box', w: 0.5, h: 0.02, d: 0.16, x: -0.26, y: 0.2, z: 0.2, ry: -0.45, rz: -0.25, c: '#cfe4f0' },
    { s: 'box', w: 0.36, h: 0.02, d: 0.1, x: 0.2, y: 0.17, z: 0.08, ry: 0.7, rz: 0.2, c: '#b8d4e4' },
    { s: 'box', w: 0.36, h: 0.02, d: 0.1, x: -0.2, y: 0.17, z: 0.08, ry: -0.7, rz: -0.2, c: '#b8d4e4' },
    { s: 'cyl', w: 0.03, h: 0.3, d: 0.03, x: 0.12, y: -0.16, z: 0.36, rz: 0.4, c: WASP }, // legs
    { s: 'cyl', w: 0.03, h: 0.3, d: 0.03, x: -0.12, y: -0.16, z: 0.36, rz: -0.4, c: WASP },
    { s: 'cyl', w: 0.03, h: 0.34, d: 0.03, x: 0.12, y: -0.18, z: 0.24, rx: -0.4, rz: 0.4, c: WASP },
    { s: 'cyl', w: 0.03, h: 0.34, d: 0.03, x: -0.12, y: -0.18, z: 0.24, rx: -0.4, rz: -0.4, c: WASP },
  ],
});

const yoyo = fitModel({
  motion: 'face', rate: 0, trail: '#ff4060', keep: true,
  matter: { material: 'plastic', surface: 'bouncy', colours: ['#e02040', '#f4f4f4', '#202024'], alive: false, landing: 'bonk' },
  parts: [
    { s: 'ball', w: 0.24, h: 0.86, d: 0.86, x: 0.16, z: 0.24, c: '#e02040' }, // the two domed halves, axle along x
    { s: 'ball', w: 0.24, h: 0.86, d: 0.86, x: -0.16, z: 0.24, c: '#e02040' },
    { s: 'ring', w: 0.8, h: 0.06, d: 0.8, x: 0.22, z: 0.24, rz: H, c: '#f4f4f4' }, // white rims
    { s: 'ring', w: 0.8, h: 0.06, d: 0.8, x: -0.22, z: 0.24, rz: H, c: '#f4f4f4' },
    { s: 'cyl', w: 0.3, h: 0.04, d: 0.3, x: 0.28, z: 0.24, rz: H, c: '#ffd040' }, // hub caps
    { s: 'cyl', w: 0.3, h: 0.04, d: 0.3, x: -0.28, z: 0.24, rz: H, c: '#ffd040' },
    { s: 'cyl', w: 0.12, h: 0.1, d: 0.12, z: 0.24, rz: H, c: '#202024' }, // axle
    { s: 'cyl', w: 0.05, h: 0.9, d: 0.05, y: 0.06, z: -0.24, rx: H + 0.12, c: '#f8f4e8' }, // the string
    { s: 'ring', w: 0.22, h: 0.05, d: 0.22, y: 0.12, z: -0.72, rx: H, c: '#f8f4e8' }, // finger loop
  ],
});

const bagel = fitModel({
  motion: 'spin', rate: 9, trail: '#e0a860',
  matter: { material: 'food', surface: 'soft', colours: ['#d8984a', '#f4ead8', '#3a2a1a'], alive: false, landing: 'crumbs' },
  parts: [
    { s: 'ring', w: 1.7, h: 0.5, d: 1.7, c: '#d8984a' }, // the ring of dough
    { s: 'ring', w: 1.5, h: 0.2, d: 1.5, y: 0.2, c: '#b87430' }, // its glazed top
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: 0.5, y: 0.33, ry: 0.4, c: '#f4ead8' }, // sesame
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: -0.45, y: 0.33, z: 0.2, ry: -0.7, c: '#f4ead8' },
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: 0.1, y: 0.33, z: -0.55, ry: 1.2, c: '#f4ead8' },
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: -0.2, y: 0.33, z: 0.5, ry: 0.2, c: '#f4ead8' },
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: 0.42, y: 0.33, z: 0.38, ry: 2.0, c: '#3a2a1a' },
    { s: 'box', w: 0.06, h: 0.03, d: 0.12, x: -0.5, y: 0.33, z: -0.3, ry: 0.9, c: '#3a2a1a' },
  ],
});

const pianoKeys: ModelPart[] = [];
for (let i = 0; i < 7; i++) pianoKeys.push({ s: 'box', w: 0.15, h: 0.05, d: 0.26, x: -0.48 + i * 0.16, y: 0.02, z: 0.5, c: '#f8f6f0' });
for (const i of [0, 1, 3, 4, 5]) pianoKeys.push({ s: 'box', w: 0.08, h: 0.06, d: 0.15, x: -0.4 + i * 0.16, y: 0.06, z: 0.44, c: '#141418' });
const piano = fitModel({
  motion: 'tumble', rate: 2.5, trail: '#6a4a30',
  matter: { material: 'wood', surface: 'hard', colours: ['#2a1c14', '#f8f6f0', '#c8a040'], alive: false, flavour: 'notes', landing: 'crumbs' },
  parts: [
    { s: 'box', w: 1.3, h: 1.1, d: 0.5, y: 0.25, z: -0.05, c: '#2a1c14' }, // upright case
    { s: 'box', w: 1.34, h: 0.08, d: 0.56, y: 0.82, z: -0.05, c: '#3a2a1e' }, // lid
    { s: 'box', w: 1.3, h: 0.1, d: 0.34, y: -0.03, z: 0.42, c: '#2a1c14' }, // key bed
    ...pianoKeys,
    { s: 'box', w: 0.5, h: 0.24, d: 0.03, y: 0.32, z: 0.22, rx: -0.2, c: '#f0e8d0' }, // sheet music
    { s: 'box', w: 0.1, h: 0.4, d: 0.1, x: 0.58, y: -0.28, z: 0.5, c: '#2a1c14' }, // legs
    { s: 'box', w: 0.1, h: 0.4, d: 0.1, x: -0.58, y: -0.28, z: 0.5, c: '#2a1c14' },
    { s: 'box', w: 1.3, h: 0.06, d: 0.56, y: -0.46, z: 0.0, c: '#3a2a1e' }, // plinth
  ],
});

const peelParts: ModelPart[] = [];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2 + 0.4, c = Math.sin(a), k = Math.cos(a);
  peelParts.push({ s: 'ball', w: 0.26, h: 0.07, d: 0.62, x: c * 0.42, y: -0.04, z: k * 0.42, ry: a, rx: -0.15, c: '#f2d23a' });
  peelParts.push({ s: 'ball', w: 0.18, h: 0.05, d: 0.42, x: c * 0.4, y: 0.0, z: k * 0.4, ry: a, c: '#f6ecc0' });
  peelParts.push({ s: 'ball', w: 0.14, h: 0.1, d: 0.14, x: c * 0.78, y: 0.06, z: k * 0.78, c: '#c8a020' });
}
const bananaPeel = fitModel({
  motion: 'spin', rate: 7, trail: '#ffe14a',
  matter: { material: 'food', surface: 'slippery', colours: ['#f2d23a', '#f6ecc0', '#5a3a1a'], alive: false, landing: 'puddle' },
  parts: [
    ...peelParts,
    { s: 'ball', w: 0.3, h: 0.2, d: 0.3, y: 0.02, c: '#f2d23a' },
    { s: 'cyl', w: 0.08, h: 0.26, d: 0.08, y: 0.18, c: '#5a3a1a' },
  ],
});

/** A nuke: a fat olive bomb with a yellow radiation band and a finned tail (never a goo blob). */
const nukeFins: ModelPart[] = [];
for (let i = 0; i < 4; i++) {
  const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
  nukeFins.push({ s: 'box', w: 0.04, h: 0.36, d: 0.3, x: Math.sin(a) * 0.2, y: Math.cos(a) * 0.2, z: -0.66, rz: -a, c: '#3a4220' });
}
const nuke = fitModel({
  motion: 'face', rate: 0.6, trail: '#ffd84a',
  matter: { material: 'metal', surface: 'hard', colours: ['#5a6430', '#ffd020', '#1a1a1a'], alive: false, landing: 'blast' },
  parts: [
    { s: 'ball', w: 0.56, h: 0.56, d: 1.1, z: 0.06, c: '#5a6430' }, // body
    { s: 'cyl', w: 0.58, h: 0.2, d: 0.58, z: 0.06, rx: H, c: '#ffd020' }, // radiation band
    { s: 'box', w: 0.1, h: 0.04, d: 0.12, y: 0.3, z: 0.06, c: '#1a1a1a' }, // trefoil blades on the band
    { s: 'box', w: 0.04, h: 0.1, d: 0.12, x: 0.28, y: -0.08, z: 0.06, rz: -0.5, c: '#1a1a1a' },
    { s: 'box', w: 0.04, h: 0.1, d: 0.12, x: -0.28, y: -0.08, z: 0.06, rz: 0.5, c: '#1a1a1a' },
    { s: 'cone', w: 0.3, h: 0.36, d: 0.3, z: -0.56, rx: -H, c: '#3a4220' }, // tail taper
    { s: 'cyl', w: 0.44, h: 0.06, d: 0.44, z: -0.76, rx: H, c: '#3a4220' }, // tail ring
    ...nukeFins,
  ],
});

/** One typed thing: its words, the model it flies as and, for a tool, the ammo it shoots. */
export interface ObjectEntry {
  id: string;
  re: RegExp;
  model: ShotModel;
  /** A tool's own shots (staples, notes, lava, spines); absent for ammo things (they fly themselves). */
  ammo?: () => ShotModel | undefined;
}

export const OBJECTS: readonly ObjectEntry[] = [
  { id: 'anvil', re: /\banvils?\b/gi, model: anvil },
  { id: 'sock', re: /\bsocks?\b/gi, model: sock },
  { id: 'stapler', re: /\bstaplers?\b|\bstaple ?guns?\b/gi, model: stapler, ammo: () => staple },
  { id: 'staple', re: /\bstaples\b|\bstaple\b(?! ?gun)/gi, model: staple },
  { id: 'soda', re: /\b(soda|cola|pop|beer|energy drink|tin) ?cans?\b|\bsodas?\b|\bcolas?\b/gi, model: sodaCan },
  { id: 'cactus', re: /\b(cactus|cacti|cactuses|saguaros?)\b/gi, model: cactus, ammo: () => spine },
  { id: 'spaghetti', re: /\b(spaghetti|pasta|noodles?|linguine|meatballs?)\b/gi, model: spaghetti },
  { id: 'trombone', re: /\btrombones?\b/gi, model: trombone, ammo: () => findShotModel('note') },
  { id: 'lavalamp', re: /\blava ?lamps?\b/gi, model: lavaLamp, ammo: () => lavaBlob },
  { id: 'hotdog', re: /\bhot ?-?dogs?\b|\b(frankfurters?|wieners?|weiners?)\b/gi, model: hotDog },
  { id: 'wasp', re: /\b(wasps?|hornets?|yellow ?jackets?)\b/gi, model: wasp },
  { id: 'yoyo', re: /\byo-? ?yos?\b/gi, model: yoyo },
  { id: 'bagel', re: /\bbagels?\b/gi, model: bagel },
  { id: 'piano', re: /\b(pianos?|grand pianos?|keyboards?)\b/gi, model: piano },
  { id: 'nuke', re: /\b(nukes?|nuclear (bombs?|warheads?|missiles?)|atom(ic)? bombs?|a-bombs?|warheads?)\b/gi, model: nuke },
  { id: 'peel', re: /\bbanana ?peels?\b|\bpeels?\b/gi, model: bananaPeel },
];

/** Words that make a tool the shot instead of the gun ("cactus launcher", "throws staplers", "rain of trombones"). */
const AS_AMMO = /\b(launch\w*|cannon|catapult|mortar|throw\w*|toss\w*|hurl\w*|lob\w*|shoots?|shooting|fires?|firing|spits?|rains? of|showers? of)\b/i;

/** The thing named last in `text`, or null. */
export function lastObject(text: string): { entry: ObjectEntry; at: number; end: number } | null {
  let best: { entry: ObjectEntry; at: number; end: number } | null = null;
  for (const e of OBJECTS) {
    e.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = e.re.exec(text)) !== null) {
      if (!best || m.index >= best.at) best = { entry: e, at: m.index, end: m.index + m[0].length };
      if (m[0].length === 0) e.re.lastIndex++;
    }
  }
  return best;
}

export interface TypedObject {
  id: string;
  /** What flies. */
  shot: ShotModel;
  /** What the hand holds as the gun's body (a tool), or null (an ammo thing: the gun stays a gun, or the hand holds the shot). */
  body: ShotModel | null;
}

const cache = new Map<string, TypedObject | null>();

/**
 * The typed thing for a gun's words (what was typed, else its name): an anvil flies as an anvil;
 * a stapler is held and shoots staples, unless the words around it make it the shot.
 */
export function typedObject(typed: string | undefined, name?: string, thing?: string): TypedObject | null {
  const text = (`${typed ?? ''}`.trim() || `${name ?? ''}`).toLowerCase();
  const key = `${text}|${thing ?? ''}|${name ?? ''}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  let out: TypedObject | null = null;
  let m = lastObject(text);
  // The recipe's own thing (projectile.thing) wins over a word typed earlier; its words decide tool or shot.
  const byThing = thing ? lastObject(thing) : null;
  let ctx = text;
  if (byThing && byThing.entry !== m?.entry) {
    const lname = (name ?? '').toLowerCase();
    const inName = lastObject(lname);
    const named = !!inName && inName.entry === byThing.entry;
    m = named ? inName : byThing;
    ctx = named ? lname : thing!;
  }
  if (m) {
    const e = m.entry;
    const ammo = e.ammo?.();
    // The words just around the noun ("shoots X", "X launcher") make a tool the shot.
    const near = ctx.slice(Math.max(0, m.at - 14), Math.min(ctx.length, m.end + 12));
    const asShot = !ammo || AS_AMMO.test(near.replace(/\b(gun|blaster|pistol|rifle)\b/g, ''));
    out = asShot ? { id: e.id, shot: e.model, body: null } : { id: e.id, shot: ammo, body: e.model };
  }
  if (cache.size > 256) cache.clear();
  cache.set(key, out);
  return out;
}

/** Noun and emoji keys, so a glyph or a plain noun finds the model too (wasps are no longer bees). */
const KEYS: Record<string, readonly string[]> = {
  anvil: ['anvil', 'anvils'], sock: ['sock', 'socks', '🧦'], stapler: ['stapler', 'staplers', 'staple gun'], staple: ['staple', 'staples'],
  soda: ['soda', 'sodas', 'soda can', 'cola', 'pop can', '🥫'], cactus: ['cactus', 'cacti', 'saguaro', '🌵'],
  spaghetti: ['spaghetti', 'pasta', 'noodles', 'meatball', '🍝'], trombone: ['trombone', 'trombones', '🎺'],
  lavalamp: ['lava lamp', 'lavalamp'], hotdog: ['hot dog', 'hotdog', 'hot dogs', 'frankfurter', 'wiener', '🌭'],
  wasp: ['wasp', 'wasps', 'hornet', 'hornets', 'yellow jacket'], yoyo: ['yoyo', 'yo-yo', 'yo yo', '🪀'],
  bagel: ['bagel', 'bagels', '🥯'], piano: ['piano', 'pianos', 'grand piano', '🎹'], peel: ['banana peel', 'peel', 'peels'],
  nuke: ['nuke', 'nukes', 'nuclear bomb', 'atom bomb', 'warhead', '☢️', '☢'],
};
for (const e of OBJECTS) registerShotModelKeys(KEYS[e.id] ?? [e.id], e.model);

export const OBJECT_MODELS = { bagel, piano, bananaPeel, anvil, sock, staple, stapler, sodaCan, cactus, spine, spaghetti, trombone, lavaLamp, lavaBlob, hotDog, wasp, yoyo, nuke } as const;
