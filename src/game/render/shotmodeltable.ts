// Part tables for the themed shot models: crisp flat-shaded blocky low-poly props.
// Pure data (format and rules in shotmodels.ts). Model space: +z is flight, +y is up;
// creatures face +z, pointed things aim their tip at +z, flat spinners lie in xz.
// A cone points +y by default: rx = H aims it along +z, rx = -H along -z, rz = -H along +x.

import { registerShotModelKeys, type ShotModel } from './shotmodels';

const H = Math.PI / 2;
const P = 'p';
const S = 's';

const chicken: ShotModel = {
  motion: 'flap', rate: 8, trail: '#ffffff',
  parts: [
    { s: 'ball', w: 0.62, h: 0.56, d: 0.8, z: -0.05, c: '#f5f2ea' },
    { s: 'box', w: 0.14, h: 0.4, d: 0.3, y: 0.26, z: -0.46, rx: -0.5, c: '#e6dfcf' },
    { s: 'ball', w: 0.34, h: 0.34, d: 0.34, y: 0.4, z: 0.3, c: '#f8f6ef' },
    { s: 'box', w: 0.08, h: 0.14, d: 0.24, y: 0.62, z: 0.3, c: '#d8281e' },
    { s: 'cone', w: 0.14, h: 0.22, d: 0.12, y: 0.38, z: 0.56, rx: H, c: '#f0a020' },
    { s: 'box', w: 0.06, h: 0.14, d: 0.06, y: 0.24, z: 0.47, c: '#d8281e' },
    { s: 'box', w: 0.05, h: 0.06, d: 0.05, x: 0.14, y: 0.46, z: 0.42, c: '#111111' },
    { s: 'box', w: 0.05, h: 0.06, d: 0.05, x: -0.14, y: 0.46, z: 0.42, c: '#111111' },
    { s: 'box', w: 0.08, h: 0.32, d: 0.5, x: 0.35, y: 0.02, z: -0.05, c: '#dcd5c3' },
    { s: 'box', w: 0.08, h: 0.32, d: 0.5, x: -0.35, y: 0.02, z: -0.05, c: '#dcd5c3' },
    { s: 'cyl', w: 0.08, h: 0.22, d: 0.08, x: 0.14, y: -0.4, c: '#e0a030' },
    { s: 'cyl', w: 0.08, h: 0.22, d: 0.08, x: -0.14, y: -0.4, c: '#e0a030' },
    { s: 'box', w: 0.16, h: 0.04, d: 0.22, x: 0.14, y: -0.52, z: 0.05, c: '#e0a030' },
    { s: 'box', w: 0.16, h: 0.04, d: 0.22, x: -0.14, y: -0.52, z: 0.05, c: '#e0a030' },
  ],
};

const banana: ShotModel = {
  motion: 'tumble', rate: 8, trail: '#ffe14a',
  parts: [
    { s: 'box', w: 0.26, h: 0.24, d: 0.38, y: 0.1, z: -0.6, rx: 0.6, c: '#f6d23a' },
    { s: 'box', w: 0.3, h: 0.28, d: 0.4, y: -0.04, z: -0.3, rx: 0.3, c: '#f6d23a' },
    { s: 'box', w: 0.32, h: 0.3, d: 0.4, y: -0.12, c: '#f9dc4a' },
    { s: 'box', w: 0.3, h: 0.28, d: 0.4, y: -0.04, z: 0.3, rx: -0.3, c: '#f6d23a' },
    { s: 'box', w: 0.26, h: 0.24, d: 0.38, y: 0.1, z: 0.6, rx: -0.6, c: '#f6d23a' },
    { s: 'box', w: 0.04, h: 0.06, d: 0.9, x: 0.15, y: -0.01, c: '#c9a21c' },
    { s: 'box', w: 0.04, h: 0.06, d: 0.9, x: -0.15, y: -0.01, c: '#c9a21c' },
    { s: 'box', w: 0.14, h: 0.14, d: 0.16, y: 0.3, z: -0.76, rx: 0.9, c: '#7a6a2a' },
    { s: 'box', w: 0.13, h: 0.13, d: 0.12, y: 0.26, z: 0.76, rx: -0.9, c: '#4a3318' },
  ],
};

const cat: ShotModel = {
  motion: 'wobble', rate: 5, trail: '#ffd9a0',
  parts: [
    { s: 'ball', w: 0.52, h: 0.46, d: 0.8, y: -0.12, z: -0.12, c: '#d9822b' },
    { s: 'box', w: 0.34, h: 0.05, d: 0.08, y: 0.08, z: -0.34, c: '#a85a18' },
    { s: 'box', w: 0.36, h: 0.05, d: 0.08, y: 0.1, z: -0.16, c: '#a85a18' },
    { s: 'box', w: 0.3, h: 0.05, d: 0.08, y: 0.1, z: 0.02, c: '#a85a18' },
    { s: 'ball', w: 0.5, h: 0.44, d: 0.42, y: 0.28, z: 0.3, c: '#e08a30' },
    { s: 'cone', w: 0.18, h: 0.24, d: 0.1, x: 0.16, y: 0.56, z: 0.28, c: '#d9822b' },
    { s: 'cone', w: 0.18, h: 0.24, d: 0.1, x: -0.16, y: 0.56, z: 0.28, c: '#d9822b' },
    { s: 'cone', w: 0.09, h: 0.13, d: 0.04, x: 0.16, y: 0.54, z: 0.33, c: '#e8a0a0' },
    { s: 'cone', w: 0.09, h: 0.13, d: 0.04, x: -0.16, y: 0.54, z: 0.33, c: '#e8a0a0' },
    { s: 'box', w: 0.2, h: 0.12, d: 0.08, y: 0.2, z: 0.5, c: '#f3e4d0' },
    { s: 'box', w: 0.07, h: 0.05, d: 0.04, y: 0.25, z: 0.55, c: '#d86a7a' },
    { s: 'box', w: 0.07, h: 0.08, d: 0.04, x: 0.12, y: 0.34, z: 0.5, c: '#58b840' },
    { s: 'box', w: 0.07, h: 0.08, d: 0.04, x: -0.12, y: 0.34, z: 0.5, c: '#58b840' },
    { s: 'box', w: 0.13, h: 0.3, d: 0.14, x: 0.14, y: -0.42, z: 0.12, c: '#c97420' },
    { s: 'box', w: 0.13, h: 0.3, d: 0.14, x: -0.14, y: -0.42, z: 0.12, c: '#c97420' },
    { s: 'box', w: 0.14, h: 0.28, d: 0.2, x: 0.16, y: -0.42, z: -0.42, c: '#c97420' },
    { s: 'box', w: 0.14, h: 0.28, d: 0.2, x: -0.16, y: -0.42, z: -0.42, c: '#c97420' },
    { s: 'box', w: 0.1, h: 0.7, d: 0.1, y: 0.02, z: -0.66, rx: -0.45, c: '#d9822b' },
  ],
};

const dog: ShotModel = {
  motion: 'wobble', rate: 5, trail: '#e0c090',
  parts: [
    { s: 'ball', w: 0.55, h: 0.5, d: 0.8, y: -0.1, z: -0.1, c: '#b07a40' },
    { s: 'box', w: 0.4, h: 0.38, d: 0.4, y: 0.3, z: 0.28, c: '#b07a40' },
    { s: 'box', w: 0.24, h: 0.2, d: 0.26, y: 0.2, z: 0.54, c: '#e0c090' },
    { s: 'box', w: 0.12, h: 0.08, d: 0.06, y: 0.27, z: 0.68, c: '#1b1b1b' },
    { s: 'box', w: 0.08, h: 0.04, d: 0.12, y: 0.08, z: 0.58, c: '#e86a7a' },
    { s: 'box', w: 0.1, h: 0.3, d: 0.2, x: 0.25, y: 0.3, z: 0.24, rz: -0.2, c: '#6a3e1a' },
    { s: 'box', w: 0.1, h: 0.3, d: 0.2, x: -0.25, y: 0.3, z: 0.24, rz: 0.2, c: '#6a3e1a' },
    { s: 'box', w: 0.06, h: 0.06, d: 0.04, x: 0.12, y: 0.38, z: 0.49, c: '#111111' },
    { s: 'box', w: 0.06, h: 0.06, d: 0.04, x: -0.12, y: 0.38, z: 0.49, c: '#111111' },
    { s: 'box', w: 0.46, h: 0.08, d: 0.1, y: 0.1, z: 0.14, c: '#c8302a' },
    { s: 'box', w: 0.15, h: 0.32, d: 0.16, x: 0.15, y: -0.4, z: 0.12, c: '#9a6a36' },
    { s: 'box', w: 0.15, h: 0.32, d: 0.16, x: -0.15, y: -0.4, z: 0.12, c: '#9a6a36' },
    { s: 'box', w: 0.16, h: 0.3, d: 0.22, x: 0.17, y: -0.4, z: -0.42, c: '#9a6a36' },
    { s: 'box', w: 0.16, h: 0.3, d: 0.22, x: -0.17, y: -0.4, z: -0.42, c: '#9a6a36' },
    { s: 'box', w: 0.09, h: 0.45, d: 0.09, y: 0.1, z: -0.62, rx: -0.7, c: '#b07a40' },
  ],
};

const frog: ShotModel = {
  motion: 'wobble', rate: 6, trail: '#9be26a',
  parts: [
    { s: 'ball', w: 0.85, h: 0.55, d: 0.9, y: -0.05, c: '#4fa23c' },
    { s: 'ball', w: 0.6, h: 0.3, d: 0.7, y: -0.28, z: 0.05, c: '#c5e08a' },
    { s: 'ball', w: 0.3, h: 0.3, d: 0.3, x: 0.22, y: 0.28, z: 0.25, c: '#5fb44a' },
    { s: 'ball', w: 0.3, h: 0.3, d: 0.3, x: -0.22, y: 0.28, z: 0.25, c: '#5fb44a' },
    { s: 'ball', w: 0.2, h: 0.2, d: 0.2, x: 0.22, y: 0.36, z: 0.34, c: '#f4f0d8' },
    { s: 'ball', w: 0.2, h: 0.2, d: 0.2, x: -0.22, y: 0.36, z: 0.34, c: '#f4f0d8' },
    { s: 'box', w: 0.08, h: 0.1, d: 0.05, x: 0.22, y: 0.37, z: 0.45, c: '#111111' },
    { s: 'box', w: 0.08, h: 0.1, d: 0.05, x: -0.22, y: 0.37, z: 0.45, c: '#111111' },
    { s: 'box', w: 0.5, h: 0.04, d: 0.06, y: 0.0, z: 0.43, c: '#2a5a20' },
    { s: 'box', w: 0.14, h: 0.3, d: 0.14, x: 0.3, y: -0.3, z: 0.3, c: '#43902f' },
    { s: 'box', w: 0.14, h: 0.3, d: 0.14, x: -0.3, y: -0.3, z: 0.3, c: '#43902f' },
    { s: 'ball', w: 0.3, h: 0.4, d: 0.5, x: 0.42, y: -0.15, z: -0.28, c: '#43902f' },
    { s: 'ball', w: 0.3, h: 0.4, d: 0.5, x: -0.42, y: -0.15, z: -0.28, c: '#43902f' },
    { s: 'box', w: 0.2, h: 0.06, d: 0.34, x: 0.42, y: -0.4, z: -0.1, c: '#4fa23c' },
    { s: 'box', w: 0.2, h: 0.06, d: 0.34, x: -0.42, y: -0.4, z: -0.1, c: '#4fa23c' },
  ],
};

const sheep: ShotModel = {
  motion: 'wobble', rate: 5, trail: '#f2eee4',
  parts: [
    { s: 'ball', w: 0.8, h: 0.7, d: 0.9, z: -0.1, c: '#f2eee4' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: 0.25, y: 0.3, c: '#ebe6d8' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: -0.25, y: 0.3, c: '#ebe6d8' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, y: 0.34, z: -0.32, c: '#f6f2e8' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: 0.28, y: 0.04, z: -0.4, c: '#ebe6d8' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: -0.28, y: 0.04, z: -0.4, c: '#ebe6d8' },
    { s: 'box', w: 0.3, h: 0.34, d: 0.34, y: 0.1, z: 0.52, c: '#3d3631' },
    { s: 'ball', w: 0.32, h: 0.2, d: 0.32, y: 0.34, z: 0.42, c: '#f2eee4' },
    { s: 'box', w: 0.22, h: 0.08, d: 0.12, x: 0.24, y: 0.16, z: 0.42, rz: 0.3, c: '#3d3631' },
    { s: 'box', w: 0.22, h: 0.08, d: 0.12, x: -0.24, y: 0.16, z: 0.42, rz: -0.3, c: '#3d3631' },
    { s: 'box', w: 0.06, h: 0.06, d: 0.04, x: 0.09, y: 0.16, z: 0.7, c: '#f5f5f5' },
    { s: 'box', w: 0.06, h: 0.06, d: 0.04, x: -0.09, y: 0.16, z: 0.7, c: '#f5f5f5' },
    { s: 'cyl', w: 0.1, h: 0.3, d: 0.1, x: 0.2, y: -0.46, z: 0.2, c: '#3d3631' },
    { s: 'cyl', w: 0.1, h: 0.3, d: 0.1, x: -0.2, y: -0.46, z: 0.2, c: '#3d3631' },
    { s: 'cyl', w: 0.1, h: 0.3, d: 0.1, x: 0.2, y: -0.46, z: -0.4, c: '#3d3631' },
    { s: 'cyl', w: 0.1, h: 0.3, d: 0.1, x: -0.2, y: -0.46, z: -0.4, c: '#3d3631' },
  ],
};

const fish: ShotModel = {
  motion: 'wobble', rate: 7, trail: '#bfefff',
  parts: [
    { s: 'ball', w: 0.44, h: 0.6, d: 1.0, z: 0.05, c: '#e8772e' },
    { s: 'ball', w: 0.3, h: 0.2, d: 0.8, y: -0.18, z: 0.05, c: '#f4dcb0' },
    { s: 'cyl', w: 0.42, h: 0.1, d: 0.56, y: 0.0, z: 0.2, rx: H, c: '#f8f4ea' },
    { s: 'cyl', w: 0.4, h: 0.1, d: 0.52, y: 0.0, z: -0.2, rx: H, c: '#f8f4ea' },
    { s: 'box', w: 0.06, h: 0.36, d: 0.24, y: 0.12, z: -0.62, rx: 0.5, c: '#d4561a' },
    { s: 'box', w: 0.06, h: 0.36, d: 0.24, y: -0.12, z: -0.62, rx: -0.5, c: '#d4561a' },
    { s: 'box', w: 0.05, h: 0.26, d: 0.4, y: 0.36, z: -0.05, c: '#d4561a' },
    { s: 'box', w: 0.22, h: 0.05, d: 0.2, x: 0.26, y: -0.12, z: 0.14, rz: -0.4, c: '#d4561a' },
    { s: 'box', w: 0.22, h: 0.05, d: 0.2, x: -0.26, y: -0.12, z: 0.14, rz: 0.4, c: '#d4561a' },
    { s: 'ball', w: 0.14, h: 0.14, d: 0.14, x: 0.19, y: 0.1, z: 0.38, c: '#f8f8f0' },
    { s: 'ball', w: 0.14, h: 0.14, d: 0.14, x: -0.19, y: 0.1, z: 0.38, c: '#f8f8f0' },
    { s: 'box', w: 0.06, h: 0.07, d: 0.05, x: 0.23, y: 0.1, z: 0.44, c: '#111111' },
    { s: 'box', w: 0.06, h: 0.07, d: 0.05, x: -0.23, y: 0.1, z: 0.44, c: '#111111' },
  ],
};

const bee: ShotModel = {
  motion: 'flap', rate: 10, trail: '#ffe14a',
  parts: [
    { s: 'ball', w: 0.54, h: 0.54, d: 0.74, z: -0.1, c: '#f2c230' },
    { s: 'cyl', w: 0.56, h: 0.1, d: 0.56, z: -0.04, rx: H, c: '#1f1a14' },
    { s: 'cyl', w: 0.54, h: 0.1, d: 0.54, z: -0.24, rx: H, c: '#1f1a14' },
    { s: 'cyl', w: 0.44, h: 0.1, d: 0.44, z: -0.43, rx: H, c: '#1f1a14' },
    { s: 'ball', w: 0.34, h: 0.34, d: 0.34, y: 0.02, z: 0.38, c: '#2a2018' },
    { s: 'box', w: 0.06, h: 0.07, d: 0.04, x: 0.1, y: 0.07, z: 0.54, c: '#f4f0d8' },
    { s: 'box', w: 0.06, h: 0.07, d: 0.04, x: -0.1, y: 0.07, z: 0.54, c: '#f4f0d8' },
    { s: 'box', w: 0.03, h: 0.2, d: 0.03, x: 0.08, y: 0.24, z: 0.5, rx: 0.5, c: '#2a2018' },
    { s: 'box', w: 0.03, h: 0.2, d: 0.03, x: -0.08, y: 0.24, z: 0.5, rx: 0.5, c: '#2a2018' },
    { s: 'cone', w: 0.1, h: 0.2, d: 0.1, z: -0.78, rx: -H, c: '#1f1a14' },
    { s: 'box', w: 0.5, h: 0.03, d: 0.3, x: 0.3, y: 0.38, z: -0.05, rz: 0.4, c: '#cfe8f5' },
    { s: 'box', w: 0.5, h: 0.03, d: 0.3, x: -0.3, y: 0.38, z: -0.05, rz: -0.4, c: '#cfe8f5' },
    { s: 'box', w: 0.08, h: 0.2, d: 0.1, x: 0.14, y: -0.34, z: 0.1, c: '#2a2018' },
    { s: 'box', w: 0.08, h: 0.2, d: 0.1, x: -0.14, y: -0.34, z: 0.1, c: '#2a2018' },
  ],
};

const skull: ShotModel = {
  motion: 'tumble', rate: 6, trail: '#d8d2c0',
  parts: [
    { s: 'ball', w: 0.84, h: 0.74, d: 0.8, y: 0.12, c: '#ece6d6' },
    { s: 'box', w: 0.5, h: 0.22, d: 0.5, y: -0.34, z: 0.06, c: '#ddd6c2' },
    { s: 'box', w: 0.2, h: 0.22, d: 0.1, x: 0.19, y: 0.1, z: 0.36, c: '#1a1a1a' },
    { s: 'box', w: 0.2, h: 0.22, d: 0.1, x: -0.19, y: 0.1, z: 0.36, c: '#1a1a1a' },
    { s: 'box', w: 0.1, h: 0.1, d: 0.06, x: 0.19, y: 0.1, z: 0.4, c: '#ff4020', glow: true },
    { s: 'box', w: 0.1, h: 0.1, d: 0.06, x: -0.19, y: 0.1, z: 0.4, c: '#ff4020', glow: true },
    { s: 'box', w: 0.1, h: 0.14, d: 0.06, y: -0.08, z: 0.38, c: '#1a1a1a' },
    { s: 'box', w: 0.08, h: 0.12, d: 0.04, x: 0.16, y: -0.4, z: 0.32, c: '#f6f1e2' },
    { s: 'box', w: 0.08, h: 0.12, d: 0.04, x: 0.05, y: -0.4, z: 0.32, c: '#f6f1e2' },
    { s: 'box', w: 0.08, h: 0.12, d: 0.04, x: -0.05, y: -0.4, z: 0.32, c: '#f6f1e2' },
    { s: 'box', w: 0.08, h: 0.12, d: 0.04, x: -0.16, y: -0.4, z: 0.32, c: '#f6f1e2' },
    { s: 'box', w: 0.4, h: 0.04, d: 0.04, y: -0.3, z: 0.32, c: '#2a2a2a' },
  ],
};

const heart: ShotModel = {
  motion: 'wobble', rate: 6, trail: P,
  parts: [
    { s: 'box', w: 0.74, h: 0.74, d: 0.5, y: -0.12, rz: Math.PI / 4, c: '#d6212f' },
    { s: 'ball', w: 0.72, h: 0.72, d: 0.5, x: -0.27, y: 0.2, c: '#d6212f' },
    { s: 'ball', w: 0.72, h: 0.72, d: 0.5, x: 0.27, y: 0.2, c: '#d6212f' },
    { s: 'box', w: 0.5, h: 0.5, d: 0.1, y: -0.12, z: -0.26, rz: Math.PI / 4, c: '#a3131f' },
    { s: 'ball', w: 0.2, h: 0.16, d: 0.08, x: -0.3, y: 0.34, z: 0.25, c: '#ff9aa8', glow: true },
    { s: 'gem', w: 0.26, h: 0.26, d: 0.2, y: -0.02, z: 0.1, c: '#ff8a98', glow: true },
  ],
};

const star: ShotModel = {
  motion: 'face', rate: 6, trail: '#ffe14a',
  parts: [
    ...[0, 1, 2, 3, 4].map((k): ShotModel['parts'][number] => {
      const a = (k * 2 * Math.PI) / 5;
      return { s: 'cone', w: 0.5, h: 0.9, d: 0.3, x: -Math.sin(a) * 0.45, y: Math.cos(a) * 0.45, rz: a, c: k % 2 ? '#f2b91c' : '#f7c52a' };
    }),
    { s: 'ball', w: 0.6, h: 0.6, d: 0.36, c: '#d99a12' },
    { s: 'gem', w: 0.36, h: 0.36, d: 0.3, z: 0.06, c: '#fff3a0', glow: true },
  ],
};

const snowball: ShotModel = {
  motion: 'roll', rate: 6, trail: '#bfefff',
  parts: [
    { s: 'ball', w: 1.12, h: 1.12, d: 1.12, c: '#f4f8fc' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: 0.38, y: 0.3, z: 0.3, c: '#e4eef8' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: -0.4, y: 0.2, z: 0.28, c: '#ffffff' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: -0.1, y: -0.4, z: 0.4, c: '#dce9f5' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: 0.3, y: -0.2, z: -0.4, c: '#ffffff' },
    { s: 'ball', w: 0.4, h: 0.4, d: 0.4, x: -0.25, y: 0.4, z: -0.3, c: '#e4eef8' },
    { s: 'gem', w: 0.22, h: 0.3, d: 0.22, x: 0.1, y: 0.1, z: 0.52, c: '#bfefff' },
    { s: 'gem', w: 0.18, h: 0.26, d: 0.18, x: -0.5, y: -0.1, z: -0.1, rz: 0.6, c: '#bfefff' },
  ],
};

const fireball: ShotModel = {
  motion: 'face', rate: 4, trail: '#ff7a1a',
  parts: [
    { s: 'ball', w: 0.82, h: 0.82, d: 0.82, z: 0.15, c: '#ff6a1a', glow: true },
    { s: 'ball', w: 0.56, h: 0.56, d: 0.56, z: 0.2, c: '#ffb020', glow: true },
    { s: 'ball', w: 0.34, h: 0.34, d: 0.34, z: 0.24, c: '#fff0a0', glow: true },
    { s: 'cone', w: 0.52, h: 0.8, d: 0.52, z: -0.42, rx: -H, c: '#ff8a1a', glow: true },
    { s: 'cone', w: 0.36, h: 0.7, d: 0.36, x: 0.26, y: 0.14, z: -0.38, rx: -H, rz: -0.3, c: '#e8421a', glow: true },
    { s: 'cone', w: 0.36, h: 0.7, d: 0.36, x: -0.26, y: 0.14, z: -0.38, rx: -H, rz: 0.3, c: '#e8421a', glow: true },
    { s: 'cone', w: 0.34, h: 0.62, d: 0.34, x: 0.0, y: -0.26, z: -0.36, rx: -H, c: '#c8281a', glow: true },
    { s: 'cone', w: 0.26, h: 0.5, d: 0.26, x: 0.0, y: 0.04, z: -0.4, rx: -H, c: '#ffc83a', glow: true },
    { s: 'tet', w: 0.2, h: 0.2, d: 0.2, x: 0.3, y: 0.44, z: 0.1, c: '#ffb020', glow: true },
  ],
};

const rock: ShotModel = {
  motion: 'tumble', rate: 5, trail: '#a8a49e',
  parts: [
    { s: 'ball', w: 0.9, h: 0.8, d: 0.9, rx: 0.2, ry: 0.5, c: '#7d7b78' },
    { s: 'box', w: 0.6, h: 0.5, d: 0.6, x: 0.2, y: 0.12, z: 0.1, rx: 0.5, ry: 0.4, rz: 0.2, c: '#8d8a86' },
    { s: 'box', w: 0.5, h: 0.5, d: 0.5, x: -0.22, y: -0.1, z: 0.15, rx: 0.3, ry: 0.9, rz: 0.4, c: '#6a6866' },
    { s: 'box', w: 0.42, h: 0.4, d: 0.5, x: 0.0, y: 0.25, z: -0.25, rx: 0.6, ry: 0.2, rz: 0.5, c: '#9a9793' },
    { s: 'tet', w: 0.4, h: 0.4, d: 0.4, x: -0.3, y: 0.3, z: 0.1, rx: 0.4, ry: 0.3, c: '#a39f9a' },
    { s: 'tet', w: 0.36, h: 0.36, d: 0.36, x: 0.3, y: -0.3, z: -0.1, rx: 0.2, rz: 0.8, c: '#5f5d5b' },
    { s: 'box', w: 0.2, h: 0.14, d: 0.2, x: 0.1, y: 0.0, z: 0.5, rx: 0.4, ry: 0.5, c: '#b5b1ab' },
  ],
};

const bomb: ShotModel = {
  motion: 'roll', rate: 5, trail: '#555a62',
  parts: [
    { s: 'ball', w: 0.92, h: 0.92, d: 0.92, y: -0.25, c: '#25272b' },
    { s: 'ring', w: 0.94, h: 0.07, d: 0.94, y: -0.25, c: '#4a4d52' },
    { s: 'cyl', w: 0.3, h: 0.16, d: 0.3, y: 0.23, c: '#4a4d52' },
    { s: 'cyl', w: 0.18, h: 0.08, d: 0.18, y: 0.33, c: '#6b6f76' },
    { s: 'box', w: 0.06, h: 0.3, d: 0.06, x: 0.04, y: 0.49, rz: -0.35, c: '#8a6a3a' },
    { s: 'box', w: 0.06, h: 0.22, d: 0.06, x: 0.2, y: 0.69, rz: 0.4, c: '#8a6a3a' },
    { s: 'gem', w: 0.22, h: 0.26, d: 0.22, x: 0.26, y: 0.79, c: '#ffd040', glow: true },
    { s: 'ball', w: 0.2, h: 0.14, d: 0.08, x: -0.2, y: -0.03, z: 0.36, rz: 0.6, c: '#5a5e66' },
  ],
};

const grenade: ShotModel = {
  motion: 'tumble', rate: 6, trail: '#8a9a60',
  parts: [
    { s: 'ball', w: 0.8, h: 0.96, d: 0.8, y: -0.05, c: '#4f5d2f' },
    { s: 'ring', w: 0.84, h: 0.08, d: 0.84, y: -0.3, c: '#3d4824' },
    { s: 'ring', w: 0.84, h: 0.08, d: 0.84, y: -0.05, c: '#3d4824' },
    { s: 'ring', w: 0.84, h: 0.08, d: 0.84, y: 0.2, c: '#3d4824' },
    { s: 'cyl', w: 0.26, h: 0.16, d: 0.26, y: 0.46, c: '#8a8f94' },
    { s: 'box', w: 0.24, h: 0.08, d: 0.2, y: 0.57, c: '#6f747a' },
    { s: 'box', w: 0.08, h: 0.7, d: 0.14, x: 0.32, y: 0.14, rz: -0.12, c: '#9a9ea3' },
    { s: 'ring', w: 0.34, h: 0.05, d: 0.34, x: -0.1, y: 0.62, z: 0.1, rx: 0.8, c: '#c8ccd0' },
  ],
};

const rocket: ShotModel = {
  motion: 'face', rate: 1.5, trail: '#b8b8c0',
  parts: [
    { s: 'cyl', w: 0.36, h: 0.9, d: 0.36, z: -0.12, rx: H, c: '#e8e8ea' },
    { s: 'cone', w: 0.36, h: 0.46, d: 0.36, z: 0.54, rx: H, c: '#d8282a' },
    { s: 'cyl', w: 0.38, h: 0.1, d: 0.38, z: -0.22, rx: H, c: '#d8282a' },
    { s: 'ball', w: 0.14, h: 0.14, d: 0.06, y: 0.17, z: 0.12, c: '#5ab0e8' },
    { s: 'box', w: 0.06, h: 0.7, d: 0.3, y: 0.0, z: -0.42, c: '#d8282a' },
    { s: 'box', w: 0.7, h: 0.06, d: 0.3, y: 0.0, z: -0.42, c: '#d8282a' },
    { s: 'cyl', w: 0.24, h: 0.14, d: 0.24, z: -0.66, rx: H, c: '#444850' },
    { s: 'ball', w: 0.2, h: 0.2, d: 0.2, z: -0.76, c: '#ffa030', glow: true },
  ],
};

const arrow: ShotModel = {
  motion: 'face', rate: 1, trail: '#d8d0c0',
  parts: [
    { s: 'cyl', w: 0.07, h: 1.4, d: 0.07, z: -0.1, rx: H, c: '#8a5a2a' },
    { s: 'cone', w: 0.26, h: 0.36, d: 0.12, z: 0.73, rx: H, c: '#a4abb4' },
    { s: 'box', w: 0.1, h: 0.04, d: 0.1, z: 0.58, c: '#6b727a' },
    { s: 'box', w: 0.03, h: 0.34, d: 0.28, z: -0.68, c: '#c8302a' },
    { s: 'box', w: 0.34, h: 0.03, d: 0.28, z: -0.68, c: '#f2ede0' },
    { s: 'box', w: 0.03, h: 0.26, d: 0.2, z: -0.5, c: '#c8302a' },
    { s: 'box', w: 0.1, h: 0.1, d: 0.08, z: -0.83, c: '#d8a040' },
  ],
};

const axe: ShotModel = {
  motion: 'tumble', rate: 8, trail: '#b5bcc6',
  parts: [
    { s: 'cyl', w: 0.11, h: 1.4, d: 0.11, z: -0.22, rx: H, c: '#6b4423' },
    { s: 'box', w: 0.15, h: 0.15, d: 0.1, z: -0.92, c: '#5a3a1a' },
    { s: 'box', w: 0.16, h: 0.3, d: 0.24, y: 0.0, z: 0.42, c: '#5d6168' },
    { s: 'box', w: 0.08, h: 0.66, d: 0.34, y: 0.2, z: 0.60, c: '#aab0b8' },
    { s: 'box', w: 0.1, h: 0.7, d: 0.08, y: 0.2, z: 0.79, c: '#e0e5ea' },
    { s: 'box', w: 0.06, h: 0.2, d: 0.2, y: -0.08, z: 0.30, c: '#8a9096' },
    { s: 'box', w: 0.13, h: 0.06, d: 0.06, z: 0.10, c: '#3a2410' },
    { s: 'box', w: 0.13, h: 0.06, d: 0.06, z: -0.20, c: '#3a2410' },
  ],
};

const sword: ShotModel = {
  motion: 'face', rate: 1, trail: '#dfe6ee',
  parts: [
    { s: 'box', w: 0.16, h: 0.05, d: 0.9, z: 0.2, c: '#d8dde2' },
    { s: 'box', w: 0.04, h: 0.08, d: 0.9, z: 0.2, c: '#a9b0b8' },
    { s: 'cone', w: 0.16, h: 0.05, d: 0.28, z: 0.79, rx: H, c: '#d8dde2' },
    { s: 'box', w: 0.5, h: 0.09, d: 0.1, z: -0.28, c: '#c9a227' },
    { s: 'cyl', w: 0.09, h: 0.4, d: 0.09, z: -0.5, rx: H, c: '#4a2e1a' },
    { s: 'ball', w: 0.17, h: 0.17, d: 0.17, z: -0.74, c: '#c9a227' },
    { s: 'box', w: 0.1, h: 0.1, d: 0.04, z: -0.28, y: 0.0, c: '#b02a2a' },
  ],
};

const shuriken: ShotModel = {
  motion: 'spin', rate: 25, trail: '#c8d0da',
  parts: [
    { s: 'cone', w: 0.3, h: 0.8, d: 0.08, z: 0.5, rx: H, c: '#b5bcc6' },
    { s: 'cone', w: 0.3, h: 0.8, d: 0.08, z: -0.5, rx: -H, c: '#b5bcc6' },
    { s: 'cone', w: 0.08, h: 0.8, d: 0.3, x: 0.5, rz: -H, c: '#b5bcc6' },
    { s: 'cone', w: 0.08, h: 0.8, d: 0.3, x: -0.5, rz: H, c: '#b5bcc6' },
    { s: 'cone', w: 0.26, h: 0.5, d: 0.07, x: 0.26, z: 0.26, rz: -Math.PI / 4, rx: H, c: '#7c8590' },
    { s: 'cone', w: 0.26, h: 0.5, d: 0.07, x: -0.26, z: 0.26, rz: Math.PI / 4, rx: H, c: '#7c8590' },
    { s: 'cone', w: 0.26, h: 0.5, d: 0.07, x: 0.26, z: -0.26, rz: -Math.PI / 4, rx: -H, c: '#7c8590' },
    { s: 'cone', w: 0.26, h: 0.5, d: 0.07, x: -0.26, z: -0.26, rz: Math.PI / 4, rx: -H, c: '#7c8590' },
    { s: 'cyl', w: 0.34, h: 0.12, d: 0.34, c: '#4a5058' },
    { s: 'cyl', w: 0.14, h: 0.14, d: 0.14, c: '#111111' },
  ],
};

/** A boomerang: two flat wooden arms in a wide V with painted bands, spinning flat. */
const boomerang: ShotModel = {
  motion: 'spin', rate: 18, trail: '#e8d2a8',
  parts: [
    { s: 'box', w: 0.2, h: 0.06, d: 0.78, x: 0.2, z: 0.18, ry: 0.62, c: '#c98a4b' },
    { s: 'box', w: 0.2, h: 0.06, d: 0.78, x: -0.2, z: 0.18, ry: -0.62, c: '#c98a4b' },
    { s: 'cyl', w: 0.22, h: 0.065, d: 0.22, z: -0.1, c: '#b27640' },
    { s: 'box', w: 0.21, h: 0.07, d: 0.08, x: 0.32, z: 0.34, ry: 0.62, c: P },
    { s: 'box', w: 0.21, h: 0.07, d: 0.08, x: -0.32, z: 0.34, ry: -0.62, c: P },
    { s: 'box', w: 0.21, h: 0.07, d: 0.06, x: 0.12, z: 0.06, ry: 0.62, c: S },
    { s: 'box', w: 0.21, h: 0.07, d: 0.06, x: -0.12, z: 0.06, ry: -0.62, c: S },
  ],
};

const disc: ShotModel = {
  motion: 'spin', rate: 22, trail: P,
  parts: [
    { s: 'cyl', w: 1.34, h: 0.07, d: 1.34, c: P },
    { s: 'ring', w: 1.32, h: 0.12, d: 1.32, c: S },
    { s: 'ring', w: 0.94, h: 0.05, d: 0.94, y: 0.04, c: S },
    { s: 'ring', w: 0.94, h: 0.05, d: 0.94, y: -0.04, c: S },
    { s: 'cyl', w: 0.42, h: 0.1, d: 0.42, c: '#e8ecf0' },
    { s: 'cyl', w: 0.16, h: 0.12, d: 0.16, c: '#111111' },
    { s: 'box', w: 0.5, h: 0.09, d: 0.07, x: 0.3, z: 0.34, ry: 0.8, c: '#ffffff' },
  ],
};

const FUR = '#a8723f', FUR_LIGHT = '#e8c79a';
/** A teddy bear: a round brown body and head, round ears, a pale muzzle and belly, button eyes. */
const teddy: ShotModel = {
  motion: 'tumble', rate: 5, trail: FUR,
  parts: [
    { s: 'ball', w: 0.9, h: 0.95, d: 0.8, y: -0.3, c: FUR }, // body
    { s: 'ball', w: 0.55, h: 0.6, d: 0.2, y: -0.3, z: 0.34, c: FUR_LIGHT }, // belly
    { s: 'ball', w: 0.75, h: 0.7, d: 0.7, y: 0.45, c: FUR }, // head
    { s: 'ball', w: 0.3, h: 0.3, d: 0.18, x: 0.32, y: 0.8, c: FUR }, { s: 'ball', w: 0.3, h: 0.3, d: 0.18, x: -0.32, y: 0.8, c: FUR }, // ears
    { s: 'ball', w: 0.32, h: 0.24, d: 0.22, y: 0.35, z: 0.32, c: FUR_LIGHT }, // muzzle
    { s: 'ball', w: 0.1, h: 0.08, d: 0.08, y: 0.42, z: 0.44, c: '#1a1210' }, // nose
    { s: 'ball', w: 0.09, h: 0.09, d: 0.06, x: 0.15, y: 0.56, z: 0.3, c: '#111111' }, { s: 'ball', w: 0.09, h: 0.09, d: 0.06, x: -0.15, y: 0.56, z: 0.3, c: '#111111' },
    { s: 'ball', w: 0.3, h: 0.5, d: 0.3, x: 0.5, y: -0.2, rz: 0.5, c: FUR }, { s: 'ball', w: 0.3, h: 0.5, d: 0.3, x: -0.5, y: -0.2, rz: -0.5, c: FUR }, // arms
    { s: 'ball', w: 0.32, h: 0.3, d: 0.4, x: 0.25, y: -0.75, z: 0.1, c: FUR }, { s: 'ball', w: 0.32, h: 0.3, d: 0.4, x: -0.25, y: -0.75, z: 0.1, c: FUR }, // legs
  ],
};

/** A black hole: a pitch-black ball inside a glowing purple ring of matter, spinning flat. */
const blackHole: ShotModel = {
  motion: 'spin', rate: 9, trail: '#8040ff',
  parts: [
    { s: 'ball', w: 0.9, h: 0.9, d: 0.9, c: '#050208' },
    { s: 'ring', w: 1.5, h: 0.1, d: 1.5, c: '#a060ff', glow: true },
    { s: 'ring', w: 1.15, h: 0.08, d: 1.15, c: '#ff9a40', glow: true },
    { s: 'ring', w: 1.0, h: 0.06, d: 1.0, rx: 1.2, c: '#6030c0', glow: true },
  ],
};

/** A circular saw blade: a steel disc with a ring of teeth and a hub, spinning flat. */
const sawBlade: ShotModel = {
  motion: 'spin', rate: 26, trail: '#c8ced6',
  parts: [
    { s: 'cyl', w: 1.3, h: 0.06, d: 1.3, c: '#b8c0ca' },
    { s: 'ring', w: 0.86, h: 0.08, d: 0.86, c: '#8a929c' },
    { s: 'cyl', w: 0.34, h: 0.1, d: 0.34, c: '#4a4f57' },
    { s: 'cyl', w: 0.12, h: 0.12, d: 0.12, c: '#111111' },
    ...Array.from({ length: 12 }, (_, i) => {
      const a = (i / 12) * Math.PI * 2;
      return { s: 'tet' as const, w: 0.2, h: 0.06, d: 0.2, x: Math.cos(a) * 0.7, z: Math.sin(a) * 0.7, ry: -a, c: '#e8ecf0' };
    }),
  ],
};

const bolt: ShotModel = {
  motion: 'face', rate: 2, trail: P,
  parts: [
    { s: 'box', w: 0.4, h: 0.66, d: 0.2, x: 0.16, y: 0.5, rz: 0.35, c: P },
    { s: 'box', w: 0.8, h: 0.22, d: 0.2, y: 0.02, c: P },
    { s: 'cone', w: 0.42, h: 0.8, d: 0.2, x: -0.12, y: -0.5, rz: Math.PI, c: P },
    { s: 'box', w: 0.16, h: 0.5, d: 0.26, x: 0.16, y: 0.5, rz: 0.35, c: '#fffbe0', glow: true },
    { s: 'box', w: 0.6, h: 0.08, d: 0.26, y: 0.02, c: '#fffbe0', glow: true },
    { s: 'cone', w: 0.18, h: 0.6, d: 0.26, x: -0.12, y: -0.46, rz: Math.PI, c: '#fffbe0', glow: true },
  ],
};

const cube: ShotModel = {
  motion: 'tumble', rate: 6, trail: P,
  parts: [
    { s: 'box', w: 1.04, h: 1.04, d: 1.04, c: P },
    { s: 'box', w: 0.2, h: 0.2, d: 0.04, z: 0.53, c: '#ffffff' },
    { s: 'box', w: 0.04, h: 0.2, d: 0.2, x: 0.53, y: 0.22, z: 0.22, c: '#ffffff' },
    { s: 'box', w: 0.04, h: 0.2, d: 0.2, x: 0.53, y: -0.22, z: -0.22, c: '#ffffff' },
    { s: 'box', w: 0.2, h: 0.04, d: 0.2, x: -0.25, y: 0.53, z: -0.25, c: '#ffffff' },
    { s: 'box', w: 0.2, h: 0.04, d: 0.2, y: 0.53, c: '#ffffff' },
    { s: 'box', w: 0.2, h: 0.04, d: 0.2, x: 0.25, y: 0.53, z: 0.25, c: '#ffffff' },
    { s: 'box', w: 0.2, h: 0.2, d: 0.04, x: 0.0, y: 0.0, z: -0.53, c: '#ffffff' },
    { s: 'box', w: 0.04, h: 1.06, d: 1.06, x: 0.0, y: 0.0, z: 0.0, c: S },
  ],
};

const gear: ShotModel = {
  motion: 'spin', rate: 12, trail: '#9aa1a9',
  parts: [
    { s: 'cyl', w: 1.2, h: 0.2, d: 1.2, c: '#8b929a' },
    ...[0, 1, 2, 3, 4, 5, 6, 7].map((k): ShotModel['parts'][number] => {
      const a = (k * Math.PI) / 4;
      return { s: 'box', w: 0.3, h: 0.24, d: 0.22, x: Math.sin(a) * 0.74, z: Math.cos(a) * 0.74, ry: a, c: '#9aa1a9' };
    }),
    { s: 'ring', w: 0.8, h: 0.06, d: 0.8, y: 0.11, c: '#6d747c' },
    { s: 'cyl', w: 0.38, h: 0.28, d: 0.38, c: '#2a2e33' },
  ],
};

const bone: ShotModel = {
  motion: 'tumble', rate: 8, trail: '#efe8d5',
  parts: [
    { s: 'cyl', w: 0.2, h: 1.1, d: 0.2, rx: H, c: '#efe8d5' },
    { s: 'cyl', w: 0.14, h: 0.8, d: 0.14, y: -0.06, rx: H, c: '#d8cfb8' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: 0.14, y: 0.0, z: 0.62, c: '#f6f0e0' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: -0.14, y: 0.0, z: 0.62, c: '#f6f0e0' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: 0.14, y: 0.0, z: -0.62, c: '#f6f0e0' },
    { s: 'ball', w: 0.36, h: 0.36, d: 0.36, x: -0.14, y: 0.0, z: -0.62, c: '#f6f0e0' },
  ],
};

const bottle: ShotModel = {
  motion: 'tumble', rate: 8, trail: '#bfe8c8',
  parts: [
    { s: 'cyl', w: 0.44, h: 0.8, d: 0.44, z: -0.22, rx: H, c: '#2d6a3a' },
    { s: 'ball', w: 0.42, h: 0.42, d: 0.36, z: 0.2, c: '#2d6a3a' },
    { s: 'cyl', w: 0.2, h: 0.5, d: 0.2, z: 0.46, rx: H, c: '#2d6a3a' },
    { s: 'cyl', w: 0.26, h: 0.1, d: 0.26, z: 0.74, rx: H, c: '#d8b030' },
    { s: 'cyl', w: 0.46, h: 0.32, d: 0.46, z: -0.2, rx: H, c: '#efe6c8' },
    { s: 'box', w: 0.2, h: 0.04, d: 0.12, y: 0.235, z: -0.2, c: '#a63a2a' },
    { s: 'box', w: 0.04, h: 0.04, d: 0.5, y: 0.2, z: -0.1, c: '#9ee0b0' },
    { s: 'cyl', w: 0.46, h: 0.06, d: 0.46, z: -0.62, rx: H, c: '#1f4a28' },
  ],
};

const boot: ShotModel = {
  motion: 'tumble', rate: 7, trail: '#8a5a30',
  parts: [
    { s: 'box', w: 0.5, h: 0.8, d: 0.46, y: 0.22, z: -0.2, c: '#6b4423' },
    { s: 'box', w: 0.56, h: 0.14, d: 0.5, y: 0.62, z: -0.2, c: '#8a5a30' },
    { s: 'box', w: 0.5, h: 0.3, d: 0.76, y: -0.28, z: 0.15, c: '#6b4423' },
    { s: 'ball', w: 0.5, h: 0.36, d: 0.42, y: -0.26, z: 0.5, c: '#5a3a1c' },
    { s: 'box', w: 0.54, h: 0.1, d: 1.0, y: -0.5, z: 0.12, c: '#2b2b2b' },
    { s: 'box', w: 0.54, h: 0.16, d: 0.2, y: -0.56, z: -0.22, c: '#1e1e1e' },
    { s: 'box', w: 0.4, h: 0.04, d: 0.06, y: 0.4, z: 0.04, c: '#e8dcc0' },
    { s: 'box', w: 0.4, h: 0.04, d: 0.06, y: 0.22, z: 0.04, c: '#e8dcc0' },
    { s: 'box', w: 0.4, h: 0.04, d: 0.06, y: 0.04, z: 0.04, c: '#e8dcc0' },
    { s: 'box', w: 0.06, h: 0.7, d: 0.04, y: 0.22, z: 0.05, c: '#4a2e14' },
  ],
};

const book: ShotModel = {
  motion: 'tumble', rate: 8, trail: '#f2ecda',
  parts: [
    { s: 'box', w: 0.9, h: 0.24, d: 1.2, x: 0.04, c: '#f2ecda' },
    { s: 'box', w: 0.96, h: 0.06, d: 1.24, x: 0.02, y: 0.15, c: '#8e1f2a' },
    { s: 'box', w: 0.96, h: 0.06, d: 1.24, x: 0.02, y: -0.15, c: '#8e1f2a' },
    { s: 'box', w: 0.08, h: 0.36, d: 1.24, x: -0.46, c: '#701820' },
    { s: 'box', w: 0.5, h: 0.02, d: 0.14, x: 0.06, y: 0.19, z: 0.3, c: '#d8b04a' },
    { s: 'box', w: 0.3, h: 0.02, d: 0.08, x: 0.06, y: 0.19, z: 0.1, c: '#d8b04a' },
    { s: 'box', w: 0.04, h: 0.2, d: 0.05, x: 0.2, y: 0.0, z: 0.62, c: '#d8c8a0' },
    { s: 'box', w: 0.1, h: 0.02, d: 0.34, x: 0.3, y: 0.19, z: -0.5, c: '#d8b04a' },
  ],
};

const pizza: ShotModel = {
  motion: 'spin', rate: 12, trail: '#f2c540',
  parts: [
    { s: 'cyl', w: 1.24, h: 0.1, d: 1.24, c: '#e0a850' },
    { s: 'ring', w: 1.28, h: 0.2, d: 1.28, y: 0.04, c: '#c98a3a' },
    { s: 'cyl', w: 1.04, h: 0.14, d: 1.04, y: 0.04, c: '#f4c540' },
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, x: 0.0, y: 0.06, z: 0.0, c: '#b3261e' },
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, x: 0.34, y: 0.06, z: 0.22, c: '#b3261e' },
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, x: -0.34, y: 0.06, z: 0.2, c: '#b3261e' },
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, x: 0.2, y: 0.06, z: -0.34, c: '#b3261e' },
    { s: 'cyl', w: 0.24, h: 0.2, d: 0.24, x: -0.24, y: 0.06, z: -0.3, c: '#b3261e' },
    { s: 'cyl', w: 0.22, h: 0.2, d: 0.22, x: 0.0, y: 0.06, z: 0.42, c: '#b3261e' },
    { s: 'box', w: 0.1, h: 0.06, d: 0.1, x: 0.18, y: 0.12, z: 0.1, ry: 0.5, c: '#3f8a3a' },
    { s: 'box', w: 0.1, h: 0.06, d: 0.1, x: -0.14, y: 0.12, z: -0.1, ry: 0.9, c: '#3f8a3a' },
    { s: 'box', w: 0.1, h: 0.06, d: 0.1, x: 0.42, y: 0.12, z: -0.14, ry: 0.3, c: '#3f8a3a' },
  ],
};

const donut: ShotModel = {
  motion: 'spin', rate: 10, trail: '#ee6fa8',
  parts: [
    { s: 'ring', w: 1.24, h: 0.42, d: 1.24, c: '#d9a060' },
    { s: 'ring', w: 1.2, h: 0.3, d: 1.2, y: 0.1, c: '#ee6fa8' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: 0.4, y: 0.27, z: 0.2, ry: 0.4, c: '#ffffff' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: -0.38, y: 0.27, z: 0.3, ry: 1.4, c: '#5ac8fa' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: 0.0, y: 0.28, z: 0.5, ry: 0.9, c: '#ffe14a' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: 0.3, y: 0.28, z: -0.36, ry: 2.2, c: '#7be26a' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: -0.34, y: 0.27, z: -0.28, ry: 0.2, c: '#ffffff' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: 0.0, y: 0.28, z: -0.52, ry: 1.1, c: '#5ac8fa' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: -0.52, y: 0.26, z: -0.02, ry: 1.9, c: '#ffe14a' },
    { s: 'box', w: 0.12, h: 0.04, d: 0.04, x: 0.52, y: 0.26, z: -0.06, ry: 0.7, c: '#7be26a' },
  ],
};

const egg: ShotModel = {
  motion: 'roll', rate: 5, trail: '#f6efdc',
  parts: [
    { s: 'ball', w: 0.88, h: 0.9, d: 0.88, y: -0.12, c: '#efe3c8' },
    { s: 'ball', w: 0.64, h: 0.74, d: 0.64, y: 0.3, c: '#f3e9d2' },
    { s: 'box', w: 0.08, h: 0.06, d: 0.04, x: 0.2, y: 0.1, z: 0.4, c: '#b89868' },
    { s: 'box', w: 0.06, h: 0.06, d: 0.04, x: -0.22, y: -0.05, z: 0.38, c: '#b89868' },
    { s: 'box', w: 0.07, h: 0.06, d: 0.04, x: 0.06, y: -0.3, z: 0.4, c: '#b89868' },
    { s: 'box', w: 0.06, h: 0.05, d: 0.04, x: -0.12, y: 0.36, z: 0.3, c: '#b89868' },
    { s: 'box', w: 0.2, h: 0.1, d: 0.06, x: -0.15, y: 0.4, z: 0.28, rz: 0.4, c: '#ffffff' },
  ],
};

const mushroom: ShotModel = {
  motion: 'tumble', rate: 7, trail: '#d6342b',
  parts: [
    { s: 'ball', w: 1.06, h: 0.74, d: 1.06, y: 0.24, c: '#d6342b' },
    { s: 'cyl', w: 0.9, h: 0.08, d: 0.9, y: -0.02, c: '#c9a77a' },
    { s: 'cyl', w: 0.42, h: 0.6, d: 0.42, y: -0.34, c: '#f0e6d0' },
    { s: 'ball', w: 0.54, h: 0.2, d: 0.54, y: -0.62, c: '#e6d8bc' },
    { s: 'ball', w: 0.26, h: 0.1, d: 0.26, y: 0.6, c: '#f8f4ea' },
    { s: 'ball', w: 0.24, h: 0.14, d: 0.24, x: 0.32, y: 0.5, z: 0.2, rz: -0.5, c: '#f8f4ea' },
    { s: 'ball', w: 0.24, h: 0.14, d: 0.24, x: -0.32, y: 0.5, z: 0.2, rz: 0.5, c: '#f8f4ea' },
    { s: 'ball', w: 0.22, h: 0.14, d: 0.22, x: 0.18, y: 0.5, z: -0.32, rx: -0.5, c: '#f8f4ea' },
    { s: 'ball', w: 0.22, h: 0.14, d: 0.22, x: -0.22, y: 0.46, z: -0.3, rx: -0.5, c: '#f8f4ea' },
    { s: 'ball', w: 0.2, h: 0.14, d: 0.2, x: 0.0, y: 0.42, z: 0.4, rx: 0.5, c: '#f8f4ea' },
  ],
};

const carrot: ShotModel = {
  motion: 'tumble', rate: 7, trail: '#ee7a1c',
  parts: [
    { s: 'cone', w: 0.5, h: 1.3, d: 0.5, z: 0.12, rx: H, c: '#ee7a1c' },
    { s: 'cyl', w: 0.42, h: 0.05, d: 0.42, z: -0.2, rx: H, c: '#cf5f10' },
    { s: 'cyl', w: 0.31, h: 0.05, d: 0.31, z: 0.14, rx: H, c: '#cf5f10' },
    { s: 'cyl', w: 0.2, h: 0.05, d: 0.2, z: 0.4, rx: H, c: '#cf5f10' },
    { s: 'cyl', w: 0.2, h: 0.08, d: 0.2, z: -0.52, rx: H, c: '#8a4a10' },
    { s: 'cone', w: 0.16, h: 0.4, d: 0.16, x: 0.0, y: 0.0, z: -0.68, rx: -H, c: '#3f9a3a' },
    { s: 'cone', w: 0.16, h: 0.4, d: 0.16, x: 0.1, y: 0.06, z: -0.66, rx: -H, rz: 0.35, c: '#4fae44' },
    { s: 'cone', w: 0.16, h: 0.4, d: 0.16, x: -0.1, y: 0.06, z: -0.66, rx: -H, rz: -0.35, c: '#2f8a2e' },
  ],
};

const coin: ShotModel = {
  motion: 'spin', rate: 14, trail: '#ffe14a',
  parts: [
    { s: 'cyl', w: 1.3, h: 0.1, d: 1.3, c: '#f2c230' },
    { s: 'ring', w: 1.3, h: 0.14, d: 1.3, c: '#d9a020' },
    { s: 'ring', w: 0.92, h: 0.04, d: 0.92, y: 0.06, c: '#d9a020' },
    { s: 'ring', w: 0.92, h: 0.04, d: 0.92, y: -0.06, c: '#d9a020' },
    { s: 'box', w: 0.34, h: 0.03, d: 0.34, y: 0.06, ry: Math.PI / 4, c: '#d9a020' },
    { s: 'box', w: 0.34, h: 0.03, d: 0.34, y: -0.06, ry: Math.PI / 4, c: '#d9a020' },
    { s: 'box', w: 0.1, h: 0.04, d: 0.5, x: 0.0, y: 0.07, c: '#fbe27a' },
    { s: 'box', w: 0.1, h: 0.04, d: 0.5, x: 0.0, y: -0.07, c: '#fbe27a' },
  ],
};

const gem: ShotModel = {
  motion: 'tumble', rate: 5, trail: P,
  parts: [
    { s: 'gem', w: 0.96, h: 1.4, d: 0.96, c: P },
    { s: 'ring', w: 1.0, h: 0.08, d: 1.0, y: 0.0, c: S },
    { s: 'gem', w: 0.5, h: 0.64, d: 0.5, c: '#ffffff', glow: true },
    { s: 'gem', w: 0.28, h: 0.4, d: 0.28, x: 0.34, y: 0.3, z: 0.3, c: S },
    { s: 'gem', w: 0.24, h: 0.34, d: 0.24, x: -0.36, y: -0.25, z: 0.3, c: S },
  ],
};

const note: ShotModel = {
  motion: 'face', rate: 2, trail: P,
  parts: [
    { s: 'ball', w: 0.54, h: 0.4, d: 0.28, x: -0.42, y: -0.5, rz: 0.4, c: P },
    { s: 'ball', w: 0.54, h: 0.4, d: 0.28, x: 0.32, y: -0.38, rz: 0.4, c: P },
    { s: 'box', w: 0.1, h: 1.0, d: 0.18, x: -0.24, y: 0.04, c: P },
    { s: 'box', w: 0.1, h: 1.0, d: 0.18, x: 0.5, y: 0.16, c: P },
    { s: 'box', w: 0.88, h: 0.2, d: 0.2, x: 0.13, y: 0.6, rz: 0.12, c: S },
  ],
};

const bubble: ShotModel = {
  motion: 'wobble', rate: 6, trail: P,
  parts: [
    { s: 'ball', w: 1.1, h: 1.1, d: 1.1, c: P },
    { s: 'ring', w: 1.12, h: 0.04, d: 1.12, rx: 0.4, c: S },
    { s: 'ball', w: 0.3, h: 0.18, d: 0.1, x: -0.26, y: 0.28, z: 0.4, rz: 0.7, c: '#ffffff', glow: true },
    { s: 'ball', w: 0.1, h: 0.1, d: 0.06, x: 0.24, y: -0.3, z: 0.42, c: '#ffffff', glow: true },
  ],
};

const leaf: ShotModel = {
  motion: 'spin', rate: 10, trail: '#8ac85a',
  parts: [
    { s: 'ball', w: 0.7, h: 0.06, d: 1.7, z: 0.04, c: '#4f9a3a' },
    { s: 'box', w: 0.05, h: 0.05, d: 1.4, z: 0.04, c: '#2f6a26' },
    { s: 'box', w: 0.05, h: 0.04, d: 0.34, x: 0.16, y: 0.01, z: 0.2, ry: 0.9, c: '#3d8530' },
    { s: 'box', w: 0.05, h: 0.04, d: 0.34, x: -0.16, y: 0.01, z: 0.2, ry: -0.9, c: '#3d8530' },
    { s: 'box', w: 0.05, h: 0.04, d: 0.34, x: 0.16, y: 0.01, z: -0.2, ry: 0.9, c: '#3d8530' },
    { s: 'box', w: 0.05, h: 0.04, d: 0.34, x: -0.16, y: 0.01, z: -0.2, ry: -0.9, c: '#3d8530' },
    { s: 'box', w: 0.07, h: 0.06, d: 0.2, z: -0.88, c: '#6b4a22' },
  ],
};

const ghost: ShotModel = {
  motion: 'wobble', rate: 6, trail: '#e8ecf6',
  parts: [
    { s: 'ball', w: 0.92, h: 0.84, d: 0.84, y: 0.2, c: '#f2f4f8' },
    { s: 'box', w: 0.92, h: 0.6, d: 0.8, y: -0.2, c: '#f2f4f8' },
    { s: 'ball', w: 0.32, h: 0.34, d: 0.32, x: -0.3, y: -0.55, c: '#f2f4f8' },
    { s: 'ball', w: 0.32, h: 0.34, d: 0.32, x: 0.0, y: -0.58, c: '#f2f4f8' },
    { s: 'ball', w: 0.32, h: 0.34, d: 0.32, x: 0.3, y: -0.55, c: '#f2f4f8' },
    { s: 'box', w: 0.14, h: 0.4, d: 0.2, x: 0.5, y: -0.05, z: 0.1, rz: 0.5, c: '#e4e8f0' },
    { s: 'box', w: 0.14, h: 0.4, d: 0.2, x: -0.5, y: -0.05, z: 0.1, rz: -0.5, c: '#e4e8f0' },
    { s: 'box', w: 0.16, h: 0.24, d: 0.06, x: 0.18, y: 0.25, z: 0.42, c: '#90f0ff', glow: true },
    { s: 'box', w: 0.16, h: 0.24, d: 0.06, x: -0.18, y: 0.25, z: 0.42, c: '#90f0ff', glow: true },
    { s: 'box', w: 0.16, h: 0.2, d: 0.05, y: -0.02, z: 0.41, c: '#3a3f55' },
  ],
};

export const SHOT_MODELS: Readonly<Record<string, { keys: readonly string[]; model: ShotModel }>> = {
  chicken: { keys: ['chicken', 'chickens', 'hen', 'chick', 'rooster', 'bird', '🐔', '🐥', '🐤', '🐣', '🐓'], model: chicken },
  banana: { keys: ['banana', 'bananas', '🍌'], model: banana },
  cat: { keys: ['cat', 'cats', 'kitten', 'kitty', '🐱', '🐈', '🐈‍⬛'], model: cat },
  dog: { keys: ['dog', 'dogs', 'puppy', '🐶', '🐕', '🐩'], model: dog },
  frog: { keys: ['frog', 'frogs', 'toad', '🐸'], model: frog },
  sheep: { keys: ['sheep', 'lamb', 'ram', '🐑', '🐏'], model: sheep },
  fish: { keys: ['fish', 'fishes', '🐟', '🐠', '🐡'], model: fish },
  bee: { keys: ['bee', 'bees', 'bumblebee', '🐝'], model: bee },
  skull: { keys: ['skull', 'skulls', '💀', '☠️', '☠'], model: skull },
  heart: { keys: ['heart', 'hearts', 'love', '❤️', '❤', '💖', '💗', '💕', '♥️', '♥', '💓', '💘'], model: heart },
  star: { keys: ['star', 'stars', '⭐', '🌟', '✨', '✶', '★', '💫'], model: star },
  snowball: { keys: ['snowball', 'snowballs', 'snow', 'snowflake', 'snowman', '❄️', '❄', '☃️', '☃', '⛄'], model: snowball },
  fireball: { keys: ['fireball', 'fireballs', 'fire', 'flame', 'flames', 'meteor', 'comet', '🔥', '☄️', '☄'], model: fireball },
  rock: { keys: ['rock', 'rocks', 'stone', 'boulder', 'brick', 'bricks', '🪨', '🧱'], model: rock },
  bomb: { keys: ['bomb', 'bombs', '💣'], model: bomb },
  grenade: { keys: ['grenade', 'grenades', 'dynamite', 'tnt', '🧨'], model: grenade },
  rocket: { keys: ['rocket', 'rockets', 'missile', 'missiles', '🚀'], model: rocket },
  arrow: { keys: ['arrow', 'arrows', '🏹'], model: arrow },
  axe: { keys: ['axe', 'axes', 'hatchet', 'tomahawk', '🪓'], model: axe },
  sword: { keys: ['sword', 'swords', 'knife', 'knives', 'dagger', 'blade', '🗡️', '🗡', '⚔️', '⚔', '🔪'], model: sword },
  shuriken: { keys: ['shuriken', 'shurikens', 'ninja star', 'throwing star'], model: shuriken },
  boomerang: { keys: ['boomerang', 'boomerangs', '🪃'], model: boomerang },
  disc: { keys: ['disc', 'discs', 'disk', 'frisbee', 'cd', 'dvd', '💿', '📀', '🥏'], model: disc },
  teddy: { keys: ['teddy bear', 'teddy bears', 'teddy', 'teddies', 'plushie', 'plushies', 'stuffed bear', '🧸'], model: teddy },
  blackHole: { keys: ['black hole', 'black holes', 'blackhole', 'singularity', 'vortex', 'wormhole'], model: blackHole },
  sawBlade: { keys: ['saw', 'sawblade', 'saw blade', 'buzzsaw', 'buzz saw', 'circular saw'], model: sawBlade },
  bolt: { keys: ['bolt', 'bolts', 'lightning', 'thunderbolt', 'thunder', 'zap', 'electric', '⚡'], model: bolt },
  cube: { keys: ['cube', 'cubes', 'dice', 'die', 'ice cube', 'block', 'blocks', '🧊', '🎲'], model: cube },
  gear: { keys: ['gear', 'gears', 'cog', 'cogs', '⚙️', '⚙'], model: gear },
  bone: { keys: ['bone', 'bones', '🦴'], model: bone },
  bottle: { keys: ['bottle', 'bottles', 'beer', 'champagne', 'baby bottle', '🍾', '🍼', '🧴', '🍺'], model: bottle },
  boot: { keys: ['boot', 'boots', 'shoe', 'shoes', 'sneaker', 'sneakers', '👢', '🥾', '👟'], model: boot },
  book: { keys: ['book', 'books', '📖', '📚', '📕', '📗', '📘', '📙'], model: book },
  pizza: { keys: ['pizza', 'pizzas', '🍕'], model: pizza },
  donut: { keys: ['donut', 'donuts', 'doughnut', 'doughnuts', '🍩'], model: donut },
  egg: { keys: ['egg', 'eggs', '🥚'], model: egg },
  mushroom: { keys: ['mushroom', 'mushrooms', 'shroom', '🍄'], model: mushroom },
  carrot: { keys: ['carrot', 'carrots', '🥕'], model: carrot },
  coin: { keys: ['coin', 'coins', 'money', 'cash', 'gold', '🪙', '💵', '💰'], model: coin },
  gem: { keys: ['gem', 'gems', 'diamond', 'crystal', 'jewel', 'jewels', '💎'], model: gem },
  note: { keys: ['note', 'notes', 'music', 'musical note', 'song', '🎵', '🎶', '🎼'], model: note },
  bubble: { keys: ['bubble', 'bubbles', '🫧'], model: bubble },
  leaf: { keys: ['leaf', 'leaves', '🍃', '🍂', '🍁', '🌿', '🌱'], model: leaf },
  ghost: { keys: ['ghost', 'ghosts', 'spirit', 'phantom', '👻'], model: ghost },
};

for (const { keys, model } of Object.values(SHOT_MODELS)) registerShotModelKeys(keys, model);
