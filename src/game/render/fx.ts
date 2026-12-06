// Hit and fire effects, all presentation (wall-clock dt, Math.random):
//   - muzzle flash: a star card and a point light at the gun's muzzle, plus sparks;
//   - hit sparks in the hitting shot's colour (hit.color; the gun's colour without one),
//     a burst on kill, sparks on bounce, a puff on expire;
//   - an expanding ring and shell for area effects, sized by the event radius and
//     tinted per effect kind (pull runs inward, confetti throws confetti);
//   - a screen-edge tint for effects on the player (heal, shield, slow time, ...)
//     and for getting hurt;
//   - screen shake proportional to kick, scaled down on fast guns so sustained fire
//     stays under ~35% of maximum (feel.ts; read shakePos / shakeYaw / shakePitch);
//   - hit-stop: `hitStopped` is true for 40 ms after a kill; the game pauses its
//     frame accumulation meanwhile (the sim itself is untouched);
//   - damage numbers that rise and fade, merged per target while hits keep coming
//     (for at most 0.6 s, so a beam's number restarts), redrawn at most once a frame;
//   - a ground ring under each live `zone` for its whole duration (syncZones).
// Particles: one Points draw of PARTICLES (2,000), reusing the oldest slot when full.

import * as THREE from 'three';
import type { EffectKind, Emitter, Look } from '../../recipe/schema';
import type { SimEvent, Vec3, Zone } from '../../sim/types';
import { MAX_ZONES } from '../../sim/effect-handlers';
import { canMergeNumber, decayTrauma, fireTrauma, NUMBER_LIFE_S, numberOpacity, zoneOpacity } from './feel';
import { colorOf } from './scene';

const PARTICLES = 2000;
const RINGS = 24;
const NUMBERS = 24;
const HIT_STOP_S = 0.04;
/** Height of zone rings above the floor (y = 0), clear of the grid. */
const ZONE_Y = 0.03;
const SHAKE_MAX_M = 0.07;
const SHAKE_MAX_RAD = 0.025;
/** Distance of the screen-tint card in front of the camera (beyond the 0.05 near plane). */
const TINT_Z = 0.06;

/** Tint per effect kind. */
export const EFFECT_TINT: Record<EffectKind, string> = {
  spawn: '#ffd75a', explode: '#ff7a1a', freeze: '#8fe3ff', burn: '#ff4a12', shock: '#c9a7ff', pull: '#7a5cff',
  push: '#5ce1ff', swap: '#ff5ce1', shrink: '#b0ff5c', grow: '#ffb05c', slowTime: '#5c8cff', split: '#ffe75c',
  teleport: '#e15cff', heal: '#5cff8a', shield: '#5cc8ff', zone: '#c8ff3a', charm: '#ff8ad8', damageBoost: '#ff3a3a',
  rateBoost: '#ffea3a', recoilJump: '#ffffff', ricochet: '#d0d0d0', leech: '#b0003a', mark: '#ff2a6a',
  gravityFlip: '#9a7aff', confetti: '#ffffff',
};
/** Effects felt by the player: they also tint the screen edge. */
const SCREEN_TINT: Partial<Record<EffectKind, number>> = {
  heal: 0.35, shield: 0.3, slowTime: 0.45, damageBoost: 0.3, rateBoost: 0.3, teleport: 0.4, swap: 0.4,
  gravityFlip: 0.4, recoilJump: 0.2, leech: 0.25,
};
const CONFETTI = ['#ff4d6d', '#ffd23f', '#3bceac', '#4d96ff', '#c77dff', '#ffffff'];

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
uniform float uScale;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.05, -mv.z);
  vColor = aColor;
}`;
const POINT_FRAG = /* glsl */ `
varying vec3 vColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.15, d);
  gl_FragColor = vec4(vColor * a, 1.0);
  #include <colorspace_fragment>
}`;

function rand(a: number, b: number): number {
  return a + Math.random() * (b - a);
}

/** A canvas texture made once: a radial gradient, or a four-point star. */
function canvasTexture(draw: (c: CanvasRenderingContext2D, size: number) => void, size = 128): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

class Particles {
  private readonly pos = new Float32Array(PARTICLES * 3);
  private readonly col = new Float32Array(PARTICLES * 3);
  private readonly size = new Float32Array(PARTICLES);
  private readonly vel = new Float32Array(PARTICLES * 3);
  private readonly base = new Float32Array(PARTICLES * 3);
  private readonly baseSize = new Float32Array(PARTICLES);
  private readonly life = new Float32Array(PARTICLES);
  private readonly maxLife = new Float32Array(PARTICLES);
  private readonly grav = new Float32Array(PARTICLES);
  private readonly drag = new Float32Array(PARTICLES);
  private readonly geo = new THREE.BufferGeometry();
  private readonly attrs: THREE.BufferAttribute[];
  private readonly mat: THREE.ShaderMaterial;
  private next = 0;
  /** Live particles, so update can skip work when there are none. */
  private live = 0;

  constructor(scene: THREE.Scene) {
    this.attrs = [
      new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage),
      new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage),
      new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage),
    ];
    this.geo.setAttribute('position', this.attrs[0]!);
    this.geo.setAttribute('aColor', this.attrs[1]!);
    this.geo.setAttribute('aSize', this.attrs[2]!);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT, fragmentShader: POINT_FRAG, uniforms: { uScale: { value: 500 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(this.geo, this.mat);
    points.frustumCulled = false;
    scene.add(points);
  }

  /** Pixels per metre at 1 m for this camera and window height. */
  setScale(camera: THREE.PerspectiveCamera, heightPx: number): void {
    this.mat.uniforms.uScale!.value = heightPx / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color,
    life: number, size: number, gravity: number, drag: number): void {
    const i = this.next;
    this.next = (i + 1) % PARTICLES;
    if (this.life[i]! <= 0) this.live++;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.base[i3] = c.r; this.base[i3 + 1] = c.g; this.base[i3 + 2] = c.b;
    this.life[i] = life; this.maxLife[i] = life;
    this.baseSize[i] = size;
    this.grav[i] = gravity;
    this.drag[i] = drag;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    let live = 0;
    for (let i = 0; i < PARTICLES; i++) {
      let l = this.life[i]!;
      if (l <= 0) continue;
      l -= dt;
      const i3 = i * 3;
      if (l <= 0) {
        this.life[i] = 0;
        this.col[i3] = 0; this.col[i3 + 1] = 0; this.col[i3 + 2] = 0;
        this.size[i] = 0;
        continue;
      }
      live++;
      this.life[i] = l;
      const k = Math.max(0, 1 - this.drag[i]! * dt);
      const vx = this.vel[i3]! * k;
      const vy = (this.vel[i3 + 1]! - this.grav[i]! * dt) * k;
      const vz = this.vel[i3 + 2]! * k;
      this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
      this.pos[i3] = this.pos[i3]! + vx * dt;
      this.pos[i3 + 1] = Math.max(0.02, this.pos[i3 + 1]! + vy * dt);
      this.pos[i3 + 2] = this.pos[i3 + 2]! + vz * dt;
      const f = l / this.maxLife[i]!;
      this.col[i3] = this.base[i3]! * f;
      this.col[i3 + 1] = this.base[i3 + 1]! * f;
      this.col[i3 + 2] = this.base[i3 + 2]! * f;
      this.size[i] = this.baseSize[i]! * (0.4 + 0.6 * f);
    }
    this.live = live;
    for (const a of this.attrs) a.needsUpdate = true;
  }
}

/** An expanding (or, for pull, contracting) flat ring plus a faint shell. */
interface Ring { group: THREE.Group; ring: THREE.Mesh; shell: THREE.Mesh; mat: THREE.MeshBasicMaterial; shellMat: THREE.MeshBasicMaterial;
  t: number; dur: number; radius: number; inward: boolean }

/** `t`: seconds since the last hit merged in; `age`: since it appeared; `dirty`: redraw the canvas in update. */
interface DamageNumber { sprite: THREE.Sprite; ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mat: THREE.SpriteMaterial;
  t: number; age: number; target: number; total: number; big: boolean; dirty: boolean }

/** A pooled ground ring and faint disc for one live zone. */
interface ZoneRing { group: THREE.Group; ringMat: THREE.MeshBasicMaterial; discMat: THREE.MeshBasicMaterial }

export class Fx {
  /** Camera shake for this frame: add to the eye position and the view angles before rendering. */
  readonly shakePos = new THREE.Vector3();
  shakeYaw = 0;
  shakePitch = 0;

  private readonly particles: Particles;
  private readonly rings: Ring[] = [];
  private nextRing = 0;
  private readonly numbers: DamageNumber[] = [];
  private nextNumber = 0;
  private readonly zoneRings: ZoneRing[] = [];
  private zoneTime = 0;

  // Muzzle flash, parented to the gun's muzzle by setGun.
  private readonly flash: THREE.Mesh;
  private readonly flashMat: THREE.MeshBasicMaterial;
  private readonly light = new THREE.PointLight(0xffffff, 0, 7, 2);
  private flashT = 0;
  private flashSize = 0.1;
  private muzzle: THREE.Object3D | null = null;
  private look: Look | null = null;
  private emitter: Emitter | null = null;

  // Screen-edge tint, a card just in front of the camera.
  private readonly tint: THREE.Mesh;
  private readonly tintMat: THREE.MeshBasicMaterial;
  private tintT = 0;
  private tintDur = 1;
  private tintPeak = 0;

  private trauma = 0;
  private stopLeft = 0;

  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();

  constructor(scene: THREE.Scene, private readonly camera: THREE.Camera) {
    this.particles = new Particles(scene);

    const ringGeo = new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2);
    const shellGeo = new THREE.IcosahedronGeometry(1, 2);
    for (let i = 0; i < RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const shellMat = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true });
      const ring = new THREE.Mesh(ringGeo, mat);
      const shell = new THREE.Mesh(shellGeo, shellMat);
      const group = new THREE.Group();
      group.add(ring, shell);
      group.visible = false;
      scene.add(group);
      this.rings.push({ group, ring, shell, mat, shellMat, t: 0, dur: 1, radius: 1, inward: false });
    }

    for (let i = 0; i < NUMBERS; i++) {
      const canvas = document.createElement('canvas');
      canvas.width = 128; canvas.height = 64;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
      const sprite = new THREE.Sprite(mat);
      sprite.renderOrder = 20;
      sprite.visible = false;
      scene.add(sprite);
      this.numbers.push({ sprite, ctx: canvas.getContext('2d')!, tex, mat, t: NUMBER_LIFE_S, age: 0, target: -1, total: 0, big: false, dirty: false });
    }

    // Zone rings: one per possible zone (the sim keeps at most MAX_ZONES), shown by syncZones.
    const zoneRingGeo = new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2);
    const zoneDiscGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
    const zoneCol = colorOf(EFFECT_TINT.zone);
    for (let i = 0; i < MAX_ZONES; i++) {
      const ringMat = new THREE.MeshBasicMaterial({ color: zoneCol, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const discMat = new THREE.MeshBasicMaterial({ color: zoneCol, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const group = new THREE.Group();
      group.add(new THREE.Mesh(zoneRingGeo, ringMat), new THREE.Mesh(zoneDiscGeo, discMat));
      group.visible = false;
      scene.add(group);
      this.zoneRings.push({ group, ringMat, discMat });
    }

    const star = canvasTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.8)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g;
      c.beginPath();
      // Four long points and four short ones.
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const r = (k % 4 === 0 ? 0.5 : k % 2 === 0 ? 0.22 : 0.12) * s;
        c.lineTo(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
      }
      c.closePath();
      c.fill();
    });
    this.flashMat = new THREE.MeshBasicMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.flashMat);
    this.flash.visible = false;
    this.flash.renderOrder = 5;

    const vignette = canvasTexture((c, s) => {
      const g = c.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s * 0.72);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(1, 'rgba(255,255,255,1)');
      c.fillStyle = g;
      c.fillRect(0, 0, s, s);
    });
    this.tintMat = new THREE.MeshBasicMaterial({ map: vignette, transparent: true, depthTest: false, depthWrite: false, opacity: 0 });
    this.tint = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.tintMat);
    this.tint.position.set(0, 0, -TINT_Z);
    this.tint.renderOrder = 1000;
    this.tint.visible = false;
    camera.add(this.tint);

    // Particle size and the tint card follow the window (GameScene updates the camera first).
    if (camera instanceof THREE.PerspectiveCamera) {
      const onResize = () => {
        this.particles.setScale(camera, window.innerHeight);
        const h = 2 * TINT_Z * Math.tan((camera.fov * Math.PI) / 360);
        this.tint.scale.set(h * camera.aspect, h, 1);
      };
      onResize();
      window.addEventListener('resize', onResize);
    }
  }

  /** The gun now in hand: colours for sparks, its kick, and the muzzle to flash at. */
  setGun(look: Look, emitter: Emitter, muzzle: THREE.Object3D): void {
    this.look = look;
    this.emitter = emitter;
    if (muzzle !== this.muzzle) {
      muzzle.add(this.flash, this.light);
      this.muzzle = muzzle;
    }
    this.flashMat.color.copy(colorOf(look.secondary)).lerp(colorOf('#ffffff'), 0.35);
    this.light.color.copy(colorOf(look.secondary));
    // Beams barely flash; big kickers flash big.
    this.flashSize = emitter.kind === 'beam' ? 0.07 : 0.08 + 0.22 * emitter.kick + 0.01 * Math.min(8, emitter.count);
  }

  /** True during hit-stop: the game should not advance the sim this frame. */
  get hitStopped(): boolean {
    return this.stopLeft > 0;
  }

  onEvent(e: SimEvent): void {
    const primary = colorOf(this.look?.primary ?? '#ffffff');
    const secondary = colorOf(this.look?.secondary ?? '#ffffff');
    switch (e.t) {
      case 'fire': {
        this.flashT = 0.06;
        this.trauma = fireTrauma(this.trauma, e.kick, this.emitter?.rate ?? 1);
        this.muzzleSparks(secondary, 4 + Math.round(e.kick * 10));
        break;
      }
      case 'hit': {
        const n = 5 + Math.min(22, Math.round(e.damage / 3));
        // The hitting shot's own colour (a child shot sparks in the child's); effect damage has none.
        this.burst(e.pos, e.color ? colorOf(e.color) : primary, n, 3, 8, 0.35, 0.07, 9, true);
        this.burst(e.pos, colorOf('#ffffff'), 2, 1, 3, 0.15, 0.12, 0, true);
        this.damageNumber(e.target, e.pos, e.damage);
        break;
      }
      case 'kill':
        this.stopLeft = HIT_STOP_S;
        this.trauma = Math.min(1, this.trauma + 0.3);
        this.burst(e.pos, primary, 40, 4, 11, 0.7, 0.09, 10, false);
        this.burst(e.pos, colorOf('#ffffff'), 14, 2, 6, 0.4, 0.13, 3, false);
        this.ring(e.pos, 1.6, 0.35, '#ffffff', false);
        break;
      case 'bounce':
        this.burst(e.pos, secondary, 5, 2, 5, 0.25, 0.05, 9, false);
        break;
      case 'expire':
        this.burst(e.pos, primary, 6, 0.3, 1.2, 0.45, 0.08, -0.5, false);
        break;
      case 'effect':
        this.effect(e.kind, e.pos, e.radius);
        break;
      case 'playerHurt':
        this.trauma = Math.min(1, this.trauma + 0.5);
        this.screenTint('#ff2020', 0.5, 0.45);
        break;
      default:
        break;
    }
  }

  update(dt: number): void {
    if (!(dt > 0)) dt = 0;
    this.stopLeft = Math.max(0, this.stopLeft - dt);
    this.particles.update(dt);

    // Muzzle flash: a quick star with a random roll, and the light.
    if (this.flashT > 0) {
      this.flashT -= dt;
      const on = this.flashT > 0;
      this.flash.visible = on;
      const f = on ? this.flashT / 0.06 : 0;
      this.light.intensity = on ? 3 + 30 * this.flashSize * f : 0;
      if (on) {
        this.flash.scale.setScalar(this.flashSize * (0.7 + 0.6 * Math.random()) * (0.5 + f));
        this.flash.rotation.set(0, 0, Math.random() * Math.PI);
        this.flashMat.opacity = f;
      }
    }

    for (const r of this.rings) {
      if (!r.group.visible) continue;
      r.t += dt;
      const u = r.t / r.dur;
      if (u >= 1) { r.group.visible = false; continue; }
      const ease = 1 - (1 - u) * (1 - u) * (1 - u);
      const s = Math.max(0.01, r.radius * (r.inward ? 1 - ease * 0.95 : ease));
      r.ring.scale.setScalar(s);
      r.shell.scale.setScalar(s * 0.98);
      r.mat.opacity = (1 - u) * 0.9;
      r.shellMat.opacity = (1 - u) * 0.25;
    }

    for (const d of this.numbers) {
      if (!d.sprite.visible) continue;
      if (d.dirty) this.drawNumber(d);
      d.t += dt;
      d.age += dt;
      if (d.t >= NUMBER_LIFE_S) { d.sprite.visible = false; d.target = -1; continue; }
      d.sprite.position.y += dt * 1.1 * (1 - d.t / NUMBER_LIFE_S);
      const pop = d.t < 0.08 ? 1 + 4 * d.t : 1.32 - Math.min(0.32, (d.t - 0.08) * 2);
      const s = (d.big ? 0.75 : 0.5) * pop;
      d.sprite.scale.set(s, s / 2, 1);
      d.mat.opacity = numberOpacity(d.t);
    }

    if (this.tintT > 0) {
      this.tintT -= dt;
      const f = Math.max(0, this.tintT / this.tintDur);
      this.tintMat.opacity = this.tintPeak * f;
      this.tint.visible = f > 0;
    }

    // Shake: trauma squared, so small kicks stay subtle; decays linearly.
    this.trauma = decayTrauma(this.trauma, dt);
    const s = this.trauma * this.trauma;
    if (s > 0) {
      this.shakePos.set(rand(-1, 1), rand(-1, 1), 0).multiplyScalar(s * SHAKE_MAX_M);
      this.shakeYaw = rand(-1, 1) * s * SHAKE_MAX_RAD;
      this.shakePitch = rand(-1, 1) * s * SHAKE_MAX_RAD;
    } else {
      this.shakePos.set(0, 0, 0);
      this.shakeYaw = 0;
      this.shakePitch = 0;
    }
  }

  /**
   * A ground ring and faint disc under each live zone, every frame for its whole
   * duration, pulsing gently and fading over its last 0.5 s. Reads the sim's list.
   */
  syncZones(zones: readonly Zone[], dt: number): void {
    if (dt > 0) this.zoneTime += dt;
    const n = Math.min(zones.length, MAX_ZONES);
    const pulse = 0.85 + 0.15 * Math.sin(this.zoneTime * 6);
    for (let i = 0; i < MAX_ZONES; i++) {
      const zr = this.zoneRings[i]!;
      const z = i < n ? zones[i]! : null;
      const f = z ? zoneOpacity(z.secondsLeft) : 0;
      zr.group.visible = f > 0;
      if (!z || f <= 0) continue;
      zr.group.position.set(z.pos[0], ZONE_Y, z.pos[2]);
      zr.group.scale.setScalar(Math.max(0.3, z.radius));
      zr.ringMat.opacity = 0.8 * f * pulse;
      zr.discMat.opacity = 0.12 * f;
    }
  }

  private effect(kind: EffectKind, pos: Vec3, radius: number): void {
    const tint = EFFECT_TINT[kind] ?? '#ffffff';
    const col = colorOf(tint);
    if (kind === 'confetti') {
      for (let i = 0; i < 60; i++) {
        const c = colorOf(CONFETTI[i % CONFETTI.length]!);
        this.particles.spawn(pos[0], pos[1], pos[2], rand(-3, 3), rand(2, 7), rand(-3, 3), c, rand(1, 1.8), rand(0.06, 0.11), 7, 1.2);
      }
    } else if (radius > 0) {
      const dur = kind === 'explode' ? 0.5 : kind === 'zone' ? 0.9 : kind === 'freeze' ? 0.65 : 0.45;
      this.ring(pos, radius, dur, tint, kind === 'pull');
      const n = Math.min(60, 10 + Math.round(radius * 6));
      if (kind === 'pull') {
        // Particles from the rim rushing in.
        for (let i = 0; i < n; i++) {
          const a = rand(0, Math.PI * 2);
          const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
          this.particles.spawn(pos[0] + x, pos[1] + rand(-0.3, 0.6), pos[2] + z, -x * 2.2, 0, -z * 2.2, col, 0.45, 0.09, 0, 0);
        }
      } else {
        this.burst(pos, col, n, radius * 1.5, radius * 4, kind === 'explode' ? 0.6 : 0.5, 0.11, kind === 'freeze' ? 1 : 4, false);
      }
      if (kind === 'explode') {
        this.burst(pos, colorOf('#fff1c0'), 20, 2, 6, 0.3, 0.16, 0, false);
        this.camShakeAt(pos, 0.25 + 0.06 * radius);
      }
    } else {
      // A small puff where it happened.
      this.burst(pos, col, 14, 1, 3, 0.45, 0.08, 1, false);
    }
    const peak = SCREEN_TINT[kind];
    if (peak !== undefined) this.screenTint(tint, peak, kind === 'slowTime' ? 1.2 : 0.5);
  }

  private ring(pos: Vec3, radius: number, dur: number, css: string, inward: boolean): void {
    const r = this.rings[this.nextRing]!;
    this.nextRing = (this.nextRing + 1) % RINGS;
    r.group.position.set(pos[0], pos[1], pos[2]);
    r.group.visible = true;
    r.t = 0;
    r.dur = dur;
    r.radius = Math.max(0.3, radius);
    r.inward = inward;
    r.mat.color.copy(colorOf(css));
    r.shellMat.color.copy(colorOf(css));
    r.ring.scale.setScalar(inward ? r.radius : 0.01);
    r.shell.scale.setScalar(inward ? r.radius : 0.01);
  }

  /** `n` particles flying out from `pos`; `towardCamera` biases them back toward the shooter. */
  private burst(pos: Vec3, c: THREE.Color, n: number, vMin: number, vMax: number, life: number, size: number,
    gravity: number, towardCamera: boolean): void {
    if (towardCamera) this.camera.getWorldPosition(this.w).sub(this.v.set(pos[0], pos[1], pos[2])).normalize();
    for (let i = 0; i < n; i++) {
      this.v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1));
      if (this.v.lengthSq() < 1e-4) this.v.set(0, 1, 0);
      this.v.normalize();
      if (towardCamera) this.v.addScaledVector(this.w, 1.2).normalize();
      const sp = rand(vMin, vMax);
      this.particles.spawn(pos[0], pos[1], pos[2], this.v.x * sp, this.v.y * sp, this.v.z * sp, c,
        life * rand(0.6, 1.2), size * rand(0.7, 1.3), gravity, 2);
    }
  }

  private muzzleSparks(c: THREE.Color, n: number): void {
    if (!this.muzzle) return;
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(this.w);
    this.camera.getWorldDirection(this.v);
    const fwd = this.v;
    const x = this.w.x, y = this.w.y, z = this.w.z;
    const beam = this.emitter?.kind === 'beam';
    for (let i = 0; i < n; i++) {
      const sp = rand(3, beam ? 6 : 10);
      this.particles.spawn(x, y, z,
        fwd.x * sp + rand(-1.5, 1.5), fwd.y * sp + rand(-1.5, 1.5), fwd.z * sp + rand(-1.5, 1.5),
        c, rand(0.08, 0.2), rand(0.03, 0.06), 0, 4);
    }
  }

  private camShakeAt(pos: Vec3, amount: number): void {
    this.camera.getWorldPosition(this.w);
    const d = this.w.distanceTo(this.v.set(pos[0], pos[1], pos[2]));
    this.trauma = Math.min(1, this.trauma + amount / (1 + d * 0.15));
  }

  private screenTint(css: string, peak: number, dur: number): void {
    this.tintMat.color.copy(colorOf(css));
    this.tintPeak = Math.max(peak, this.tintT > 0 ? this.tintMat.opacity : 0);
    this.tintT = dur;
    this.tintDur = dur;
    this.tint.visible = true;
  }

  private damageNumber(target: number, pos: Vec3, damage: number): void {
    // Hits on the same target in quick succession add up in one number, until it is NUMBER_MAX_AGE_S old.
    let d: DamageNumber | null = null;
    for (const x of this.numbers) {
      if (x.sprite.visible && x.target === target && canMergeNumber(x.age, x.t)) { d = x; break; }
    }
    if (d) {
      d.total += damage;
    } else {
      // A new number; an older one on this target (a beam past 0.6 s) fades out where it is.
      d = this.numbers[this.nextNumber]!;
      this.nextNumber = (this.nextNumber + 1) % NUMBERS;
      d.total = damage;
      d.target = target;
      d.age = 0;
      d.sprite.position.set(pos[0] + rand(-0.25, 0.25), pos[1] + 0.5, pos[2] + rand(-0.25, 0.25));
    }
    d.t = 0;
    d.sprite.visible = true;
    d.big = d.total >= 40;
    d.dirty = true; // drawn once in update, however many hits merged this frame
  }

  private drawNumber(d: DamageNumber): void {
    d.dirty = false;
    const text = String(Math.round(d.total));
    const c = d.ctx;
    c.clearRect(0, 0, 128, 64);
    c.font = 'bold 44px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = 7;
    c.strokeStyle = 'rgba(0,0,0,0.9)';
    c.strokeText(text, 64, 34);
    c.fillStyle = d.big ? '#ffd23f' : '#ffffff';
    c.fillText(text, 64, 34);
    d.tex.needsUpdate = true;
  }
}
