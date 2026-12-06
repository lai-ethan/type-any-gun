// The look of a composed weapon: the payload's 3D model descriptor, trail and impact
// flavour, what the player holds, sound, tone and a name. Pure data.

import type { Look } from '../../recipe/schema';
import type { BodyPart, Delivery, Finish, Hold, Impact, Material, Props, Shape, SoundFlavour, Tone } from './ontology';

export type Trail = 'none' | 'drips' | 'stink' | 'sparkle' | 'fire' | 'frost' | 'spark' | 'smoke' | 'bubbles' | 'confetti'
  | 'leaves' | 'feathers' | 'dust' | 'hearts' | 'notes';
export type Motion = 'face' | 'tumble' | 'spin' | 'flap' | 'wobble' | 'roll';

/** What the payload looks like in flight (shotmodel.ts builds the part table). */
export interface PayloadModel {
  /** Registry key for registerShotModel: 'concept:<noun>'. */
  key: string;
  shape: Shape;
  /** Width, height, depth relative to the model's radius (≤ 1.6 on any axis). */
  proportions: [number, number, number];
  /** Main, second and accent colour (#rrggbb). */
  colors: [string, string, string];
  finish: Finish;
  /** Living or cute things get eyes. */
  eyes: 'none' | 'cute' | 'angry' | 'sleepy';
  spikes: boolean;
  motion: Motion;
}

export interface ConceptLook {
  /** null when nothing flies (a bite, a punch, an aura). */
  model: PayloadModel | null;
  trail: Trail;
  impact: Impact;
  hold: Hold;
  /** A built-in gun family that fits today (gunfamily.ts), and the family this hold WISHES existed. */
  family: string;
  wishFamily?: string;
  sound: SoundFlavour;
  tone: Tone;
  /** The recipe's own look fields. */
  recipe: Look;
}

const PROPORTIONS: Record<Shape, [number, number, number]> = {
  ball: [1, 1, 1], disc: [1.25, 0.5, 1.25], blob: [1.15, 0.8, 1.05], cloud: [1.4, 1, 1.4], stick: [0.3, 0.3, 1.6],
  blade: [0.18, 0.55, 1.6], slab: [1.2, 0.35, 0.9], creature: [0.8, 0.85, 1.15], ring: [1.25, 0.35, 1.25],
  cone: [0.8, 1.25, 0.8], shard: [0.55, 0.65, 1.35], drop: [0.8, 1.05, 0.8], box: [1, 1, 1],
};

const MATERIAL_COLOURS: Partial<Record<Material, [string, string]>> = {
  metal: ['#a0a8b0', '#606870'], stone: ['#7a7a7a', '#a0a0a0'], wood: ['#8a5a30', '#c09060'], flesh: ['#e0a080', '#b06050'],
  goo: ['#60c040', '#a0f080'], gas: ['#a0b040', '#e0e8c0'], liquid: ['#4080e0', '#a0d0ff'], fire: ['#ff6a10', '#ffd040'],
  ice: ['#c0e8ff', '#ffffff'], energy: ['#40e0ff', '#ffffff'], food: ['#d0a060', '#8a5a2a'], paper: ['#f0f0e8', '#c0c0b0'],
  glass: ['#c0e8f0', '#ffffff'], cloth: ['#4060a0', '#e0e0e0'], bone: ['#f0ead8', '#c0b8a0'], plastic: ['#e04040', '#f0f0f0'],
  rubber: ['#e04040', '#303030'], plant: ['#3a9a3a', '#7ad06a'], dirt: ['#7a6040', '#5a4030'], crystal: ['#b080ff', '#ffffff'],
  sand: ['#e0c890', '#c0a060'], smoke: ['#606060', '#a0a0a0'], light: ['#fff8c0', '#ffffff'], sound: ['#c0a0ff', '#ffffff'],
  shadow: ['#302040', '#6040a0'],
};

function finishOf(p: Props): Finish {
  if (p.traits.includes('glowing') || p.material === 'energy' || p.material === 'fire' || p.material === 'light') return 'glow';
  switch (p.material) {
    case 'metal': return 'metal';
    case 'glass': case 'ice': case 'crystal': case 'gas': case 'smoke': return 'translucent';
    case 'goo': case 'liquid': return 'wet';
    case 'cloth': return 'fuzzy';
    case 'stone': case 'dirt': case 'sand': case 'wood': return 'rough';
    case 'plastic': case 'rubber': return 'shiny';
    default: break;
  }
  if (p.surface.includes('fluffy')) return 'fuzzy';
  if (p.surface.includes('slippery')) return 'shiny';
  return 'matte';
}

function motionOf(p: Props, delivery: Delivery): Motion {
  if (p.traits.includes('flying')) return 'flap';
  if (p.traits.includes('alive') || p.shape === 'creature') return p.traits.includes('swimming') ? 'wobble' : 'face';
  if (p.traits.includes('spinning') || p.shape === 'disc' || p.shape === 'ring') return 'spin';
  if (p.shape === 'blob' || p.shape === 'cloud' || p.shape === 'drop' || p.material === 'goo') return 'wobble';
  if (delivery === 'roll' || p.shape === 'ball') return 'roll';
  if (p.shape === 'stick' && p.surface.includes('sharp')) return 'face';
  return 'tumble';
}

export function soundOf(p: Props, delivery: Delivery, override?: SoundFlavour): SoundFlavour {
  if (override) return override;
  if (p.element === 'stink' && p.material === 'gas') return 'rasp';
  if (p.traits.includes('explosive')) return 'boom';
  if (delivery === 'bite') return 'crunch';
  if (delivery === 'shout') return 'roar';
  if (p.traits.includes('alive') && (p.traits.includes('scary') || p.traits.includes('angry'))) return 'growl';
  if (p.element === 'shock' || p.material === 'energy') return 'zap';
  if (p.element === 'fire' || p.material === 'fire') return 'roar';
  switch (p.material) {
    case 'goo': case 'food': return 'wet';
    case 'liquid': return 'splash';
    case 'gas': case 'smoke': return 'hiss';
    case 'rubber': return 'squeak';
    case 'metal': return 'clang';
    case 'stone': case 'wood': case 'dirt': return 'thud';
    case 'glass': case 'ice': return 'crack';
    case 'crystal': return 'chime';
    case 'paper': case 'cloth': case 'plant': return 'whoosh';
    case 'plastic': return 'pop';
    case 'bone': return 'crunch';
    case 'sound': return 'roar';
    default: break;
  }
  if (p.traits.includes('musical')) return 'twang';
  if (p.traits.includes('flying') && p.traits.includes('swarm')) return 'buzz';
  if (p.traits.includes('funny')) return 'honk';
  return 'pew';
}

export function impactOf(p: Props, delivery: Delivery, override?: Impact): Impact {
  if (override) return override;
  if (delivery === 'bite') return 'chomp';
  if (p.traits.includes('explosive')) return 'blast';
  if (p.material === 'goo' || p.material === 'food' && p.surface.includes('soft')) return 'splat';
  if (p.material === 'liquid') return 'splash';
  if (p.material === 'gas' || p.material === 'smoke' || p.shape === 'cloud') return 'puff';
  if (p.surface.includes('brittle')) return 'shatter';
  if (p.element === 'fire' || p.material === 'fire') return 'scorch';
  if (p.element === 'shock' || p.material === 'energy') return 'zap';
  if (p.element === 'magic' || p.element === 'holy' || p.traits.includes('valuable')) return 'sparkle';
  if (p.surface.includes('sharp') || p.shape === 'blade') return 'slice';
  if (p.traits.includes('alive') && p.traits.includes('biting')) return 'chomp';
  if (p.material === 'metal') return 'clang';
  if (p.surface.includes('bouncy') || p.surface.includes('soft') || p.material === 'rubber' || p.material === 'plastic') return 'bonk';
  if ((p.mass ?? 3) >= 4) return 'thud';
  return 'crunch';
}

function trailOf(p: Props, delivery: Delivery): Trail {
  if (delivery === 'bite' || delivery === 'punch' || delivery === 'kick') return 'none';
  if (p.element === 'stink') return 'stink';
  if (p.element === 'fire' || p.material === 'fire') return 'fire';
  if (p.element === 'ice') return 'frost';
  if (p.element === 'shock') return 'spark';
  if (p.traits.includes('party')) return 'confetti';
  if (p.traits.includes('love')) return 'hearts';
  if (p.traits.includes('musical')) return 'notes';
  if (p.element === 'magic' || p.element === 'holy' || p.traits.includes('valuable') || p.traits.includes('glowing')) return 'sparkle';
  if (p.material === 'goo' || p.material === 'liquid') return 'drips';
  if (p.element === 'water') return 'bubbles';
  if (p.material === 'smoke' || p.traits.includes('smoky') || p.traits.includes('explosive')) return 'smoke';
  if (p.material === 'plant') return 'leaves';
  if (p.traits.includes('flying') && p.traits.includes('alive')) return 'feathers';
  if (p.material === 'stone' || p.material === 'sand' || p.material === 'dirt') return 'dust';
  return 'none';
}

export function toneOf(p: Props): Tone {
  const has = (t: string) => p.traits.includes(t as never);
  if (has('gross') || has('funny')) return 'silly';
  if (has('cursed') || p.element === 'dark' || (has('scary') && !has('cute'))) return 'spooky';
  if (has('cute') || has('love') || has('sweet')) return 'cute';
  if ((p.size ?? 3) >= 5 || has('explosive') || p.element === 'fire' || p.element === 'holy') return 'epic';
  return 'serious';
}

/** The default hold for a delivery, adjusted by the body part and the payload. */
export function holdFor(delivery: Delivery, body: BodyPart | undefined, p: Props | undefined): Hold {
  if (body) {
    switch (body) {
      case 'mouth': case 'tongue': return delivery === 'bite' || delivery === 'whip' ? 'teeth' : 'none';
      case 'fist': case 'hand': case 'finger': case 'elbow': return 'hands';
      case 'foot': case 'knee': return 'boot';
      default: return 'none';
    }
  }
  switch (delivery) {
    case 'launch': return 'launcher';
    case 'shoot': return 'gun';
    case 'spray': case 'cloud': return 'sprayer';
    case 'stream': return 'hose';
    case 'beam': return 'gun';
    case 'throw': case 'roll': return 'held';
    case 'swing':
      if (p?.shape === 'blade') return 'blade';
      if ((p?.mass ?? 3) >= 4) return 'hammer';
      return 'held';
    case 'whip': return 'whip';
    case 'bite': return 'teeth';
    case 'punch': case 'slam': return 'hands';
    case 'kick': return 'boot';
    case 'trap': case 'summon': return 'box';
    case 'aura': return 'none';
    case 'shout': return 'megaphone';
    case 'rain': return 'staff';
    default: return 'gun';
  }
}

const HOLD_FAMILY: Record<Hold, { family: string; body: Look['body']; wish?: string }> = {
  launcher: { family: 'launcher', body: 'long' }, gun: { family: 'pistol', body: 'pistol' }, cannon: { family: 'heavy', body: 'blocky' },
  sprayer: { family: 'orb', body: 'orb', wish: 'sprayer' }, hose: { family: 'beam', body: 'long', wish: 'hose' },
  hands: { family: 'blade', body: 'fist', wish: 'hands' }, teeth: { family: 'blade', body: 'fist', wish: 'teeth' },
  glove: { family: 'blade', body: 'fist', wish: 'glove' }, boot: { family: 'blade', body: 'fist', wish: 'boot' },
  held: { family: 'thrown', body: 'orb', wish: 'held' }, staff: { family: 'orb', body: 'long', wish: 'staff' },
  wand: { family: 'orb', body: 'pistol', wish: 'wand' }, bow: { family: 'rifle', body: 'long', wish: 'bow' },
  blade: { family: 'blade', body: 'blade' }, hammer: { family: 'blade', body: 'hammer', wish: 'hammer' },
  whip: { family: 'blade', body: 'blade', wish: 'whip' }, megaphone: { family: 'shotgun', body: 'wide', wish: 'megaphone' },
  box: { family: 'heavy', body: 'blocky', wish: 'box' }, none: { family: 'blade', body: 'fist', wish: 'none' },
};

const LOOK_SOUND: Record<SoundFlavour, Look['sound']> = {
  wet: 'whir', squeak: 'chime', thud: 'thump', clang: 'thump', hiss: 'zap', pop: 'pew', roar: 'boom', crunch: 'thump',
  whoosh: 'whir', zap: 'zap', boom: 'boom', chime: 'chime', twang: 'chime', rasp: 'whir', splash: 'whir', crack: 'boom',
  buzz: 'zap', honk: 'chime', growl: 'thump', pew: 'pew',
};

const MELEE: readonly Delivery[] = ['swing', 'whip', 'bite', 'punch', 'kick', 'slam'];

export interface LookInput {
  delivery: Delivery; body?: BodyPart; props: Props; noun?: string; hold?: Hold; name: string;
  sound?: SoundFlavour; impact?: Impact; flying: boolean;
}

/** The look for a composed weapon. */
export function composeLook(i: LookInput): ConceptLook {
  const p = i.props;
  const hold = i.hold ?? holdFor(i.delivery, i.body, p);
  const fam = HOLD_FAMILY[hold];
  const mc = p.material ? MATERIAL_COLOURS[p.material] : undefined;
  const c0 = p.colors[0] ?? mc?.[0] ?? '#e0e0e0';
  const c1 = p.colors[1] ?? shade(c0, 0.65);
  const c2 = p.colors[2] ?? (p.traits.includes('glowing') ? '#ffffff' : '#202020');
  const alive = p.traits.includes('alive') || p.shape === 'creature';
  const cuteFace = p.traits.includes('cute') || p.traits.includes('funny');
  const model: PayloadModel | null = !i.flying || !i.noun ? null : {
    key: `concept:${i.noun}`,
    shape: p.shape ?? 'ball',
    proportions: PROPORTIONS[p.shape ?? 'ball'],
    colors: [c0, c1, c2],
    finish: finishOf(p),
    eyes: alive ? (p.traits.includes('scary') || p.traits.includes('angry') ? 'angry' : p.traits.includes('sleepy') ? 'sleepy' : 'cute')
      : cuteFace && (p.shape === 'blob' || p.shape === 'ball' || p.shape === 'cloud') ? 'cute' : 'none',
    spikes: p.surface.includes('spiky'),
    motion: motionOf(p, i.delivery),
  };
  const sound = soundOf(p, i.delivery, i.sound);
  const melee = MELEE.includes(i.delivery);
  const heavy = (p.mass ?? 3) >= 4 || i.delivery === 'launch' || i.delivery === 'slam';
  return {
    model,
    trail: i.flying ? trailOf(p, i.delivery) : 'none',
    impact: impactOf(p, i.delivery, i.impact),
    hold,
    family: fam.family,
    wishFamily: fam.wish,
    sound,
    tone: toneOf(p),
    recipe: {
      name: i.name, primary: c0, secondary: c1, sound: LOOK_SOUND[sound],
      recoil: melee || i.delivery === 'aura' ? 'none' : p.traits.includes('floaty') ? 'float' : heavy ? 'heavy' : 'snap',
      body: fam.body,
    },
  };
}

// ── names ───────────────────────────────────────────────────────────────────

const DELIVERY_NOUN: Record<Delivery, string> = {
  launch: 'Launcher', shoot: 'Blaster', spray: 'Spray', cloud: 'Cloud', stream: 'Hose', beam: 'Ray', throw: 'Toss',
  swing: 'Club', whip: 'Whip', bite: 'Bite', punch: 'Punch', kick: 'Kick', slam: 'Slam', trap: 'Trap', summon: 'Caller',
  aura: 'Aura', shout: 'Shout', rain: 'Rain', roll: 'Bowler',
};

/** A darker (k < 1) or lighter (k > 1) shade of a #rrggbb colour. */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0');
  return `#${ch(n >> 16)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

const title = (s: string) => s.split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase() + w.slice(1)).join(' ');

export interface NameInput {
  delivery: Delivery;
  /** The payload as the player wrote it (singular), if any. */
  noun?: string;
  /** The payload noun is itself a melee weapon ("sword"): it names the weapon. */
  nounIsWeapon?: boolean;
  /** A material/theme word typed before or after ("cheese" in "sword made of cheese"). */
  theme?: string;
  /** The first typed modifier ("giant"). */
  mod?: string;
  /** The weapon head as typed ("launcher", "zooka"), or a made-up word holding one ("fartzooka"). */
  head?: string;
  compound?: string;
  /** The typed verb, when there is no head ("sneeze", "headbutt"). */
  verb?: string;
}

/** "Shell Launcher", "Fart Spray", "The Bite", "Cheese Sword", "Fartzooka". At most 4 words, 28 characters. */
export function nameFor(n: NameInput): string {
  let words: string[];
  if (n.compound) words = [title(n.compound)];
  else if (n.noun && n.nounIsWeapon) words = [n.theme, n.noun].filter(Boolean).map((w) => title(w!));
  else if (n.noun) {
    const tail = n.head ? title(n.head) : n.verb && ['spray', 'shout', 'rain', 'whip', 'kick', 'punch', 'slam', 'trap', 'beam', 'bite'].includes(n.verb) ? title(n.verb) : DELIVERY_NOUN[n.delivery];
    words = [n.mod, n.theme, n.noun].filter(Boolean).map((w) => title(w!));
    words.push(tail);
  } else if (n.head) words = [n.mod, n.theme].filter(Boolean).map((w) => title(w!)).concat(title(n.head));
  else words = ['The', title(n.verb ?? DELIVERY_NOUN[n.delivery])];
  let out = words.join(' ');
  while (out.length > 28 && words.length > 2) { words.splice(0, 1); out = words.join(' '); }
  if (words.length > 4) out = words.slice(-4).join(' ');
  return out.slice(0, 28).trim();
}
