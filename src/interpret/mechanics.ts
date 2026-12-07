// Mechanic phrases read exactly. The lexicon reads words one at a time, which loses what a few
// phrases mean as a whole: "a pistol with a shield" (a held shield, not a shield on reload),
// "bounces 3 times" (a count of bounces, not a split), "three fireballs circling me" (a ring of
// three of the gun's own shots, not a satellite per shot), "ricochets between enemies" (enemy to
// enemy, not off walls), "shotgun with a bayonet" (a stab up close, not a burn). mechanicsOf finds
// these cues; the matcher (matchDetailed) reads the text with the cue words taken out, then each
// cue's apply sets the mechanic exactly. Fresh guns and edits alike. Pure.

import { LIMITS, type Recipe, type Rule } from '../recipe/schema';
import { fx } from './lexicon';
import { signatureIn } from './signatures';

export interface Mechanics {
  /** The text with the cue words taken out (what the lexicon still reads). */
  rest: string;
  /** Sets the mechanics on the reading of `rest` (`prev`: the gun an edit starts from). */
  apply: (r: Recipe, prev?: Recipe) => Recipe;
}

type Apply = (r: Recipe, prev: Recipe | undefined) => Recipe;

const NUMBER: Readonly<Record<string, number>> = {
  once: 1, one: 1, twice: 2, two: 2, thrice: 3, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};
const numberOf = (w: string | undefined): number | undefined => (w === undefined ? undefined : /^\d+$/.test(w) ? Number(w) : NUMBER[w]);

const same = (a: Rule, b: Rule): boolean => JSON.stringify(a) === JSON.stringify(b);
/** The rules of `r` this reading added (not on the gun an edit started from) that `drop` picks, taken out. */
function dropNew(r: Recipe, prev: Recipe | undefined, drop: (x: Rule) => boolean): Recipe {
  const old = prev?.rules ?? [];
  return { ...r, rules: r.rules.filter((x) => !drop(x) || old.some((o) => same(o, x))) };
}
const without = <T>(xs: readonly T[], ...out: T[]): T[] => xs.filter((x) => !out.includes(x));

const GUN_WORDS = /\b(?:gun|guns|pistol|rifle|shotgun|smg|uzi|cannon|launcher|blaster|bullets?|shots?|rounds|ammo|bow|crossbow|minigun|revolver|sniper)\b/;

// ── Shields ──────────────────────────────────────────────────────────────────
const SHIELD = /\b(?:riot |tower |kite |round )?shields?\b/;
/** A shield as an effect on a trigger, or an enemy's shield: not a held shield. */
const SHIELD_BUFF = /\b(?:reload\w*|kill\w*|dash\w*|jump\w*|land\w*|hurt|damaged|orbs?|orbit\w*|drops?|dropping|pickups?|break\w*|piercing|ignores?|every|each|start|seconds?|secs?|when|whenever|after|before|low|bubble|wave|room|timer)\b|\bshields? (?:me|you|myself|allies|friends)\b|\bon (?:hit|fire|kill|reload)\b/;
/** A shield the player holds: the shield itself, "with a shield", "riot shield", an energy shield on a gun, one that blocks or reflects. */
const SHIELD_HELD = /\b(?:with|has|have|having|add|adds|plus|give it|holds?|holding|carry|carries|and) (?:a |an |the |its own )?(?:\w+ )?shields?\b|\b(?:riot|tower|kite|round|energy|force|hard ?light|plasma|glass|wooden|metal|steel|iron) shields?\b|\bshields? (?:that|which) (?:blocks?|reflects?|deflects?|bounces?|stops?|(?:fires?|shoots?|sends?|hits?) (?:\w+ )?back)\b|^ *(?:a |an |the )?shields? *$/;
const SHIELD_NOUN = /\b(?:(?:with|and|plus|has|having|add|give it|gets?) )?(?:a |an |the )?shields?\b/g;
const GUARD_WORDS = /\b(?:that |which |and |to )?(?:blocks?|deflects?|reflects?|bounces?|sends?|fires?(?= (?:\w+ )?back)|shoots?(?= (?:\w+ )?back)|hits?(?= (?:\w+ )?back))(?: (?:back )?(?:enemy )?(?:bullets|shots|attacks|hits|projectiles|damage|fire))?(?: back)?\b/g;
const CROUCH = /\b(?:while|when|if) (?:i |you )?(?:am |are |m )?(?:crouch\w*|duck\w*)\b/g;
/** Reflect: "reflects", "sends shots back", "fires back", "shoots back", "hits back". */
const REFLECT = /\b(?:reflect\w*|deflect\w*|(?:sends?|bounces?|fires?|shoots?|hits?) (?:\w+ )?back)\b/;

function shield(t: string): { rest: string; apply: Apply } | undefined {
  if (!SHIELD.test(t)) return undefined;
  const plain = t.replace(CROUCH, ' ');
  if (SHIELD_BUFF.test(plain) || !SHIELD_HELD.test(plain)) return undefined;
  const words = t.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  const held = signatureIn(words)?.sig.name === 'Shield';
  const reflect = REFLECT.test(t);
  // The shield itself stays in the text when it is the weapon (the Shield signature); on a gun it comes out.
  let rest = held ? t : t.replace(SHIELD_NOUN, ' ');
  rest = rest.replace(GUARD_WORDS, ' ').replace(CROUCH, ' ');
  return {
    rest,
    apply: (r, prev) => {
      let out = dropNew(r, prev, (x) => x.effect.kind === 'shield' || (reflect && x.effect.kind === 'ricochet'));
      const guard = Math.max(reflect ? 2 : 1, out.emitter.guard ?? 0);
      out = { ...out, emitter: { ...out.emitter, guard } };
      if (reflect && !(prev?.projectile.flight.includes('bouncing')) && !held) {
        out = { ...out, projectile: { ...out.projectile, flight: without(out.projectile.flight, 'bouncing') } };
      }
      if (!prev && !held && !/\bshield\b/i.test(out.look.name)) out = { ...out, look: { ...out.look, name: `Shield ${out.look.name}`.slice(0, 40) } };
      return out;
    },
  };
}

// ── Reflecting their shots ───────────────────────────────────────────────────
// "a mirror that reflects bullets": enemy shots that reach you are sent back (emitter.guard 2, the held guard
// plate that reflects), not a ricochet of your own shots.
const REFLECT_SHOTS = /\b(?:that |which |and |to )?(?:reflect\w*|deflect\w*|bounces? back|sends? back|returns?)\s+(?:enemy |enemies |enemys |their |incoming |the |all |any )*(?:bullets?|shots?|projectiles?|attacks?|fire|lasers?|missiles?|rockets?)(?:\s+back)?(?:\s+at\s+(?:them|enemies|the\s+enemy))?\b/g;

function reflectShots(t: string): { rest: string; apply: Apply } | undefined {
  if (!new RegExp(REFLECT_SHOTS.source).test(t)) return undefined;
  return {
    rest: t.replace(REFLECT_SHOTS, ' '),
    apply: (r, prev) => {
      const out = dropNew(r, prev, (x) => ['ricochet', 'shield', 'shatter', 'split'].includes(x.effect.kind));
      const flight = prev?.projectile.flight.includes('bouncing') ? out.projectile.flight : without(out.projectile.flight, 'bouncing');
      return { ...out, emitter: { ...out.emitter, guard: 2 }, projectile: { ...out.projectile, flight: flight.length ? flight : ['straight'] } };
    },
  };
}

// ── Bayonets ─────────────────────────────────────────────────────────────────
const BAYONET = /\b(?:(?:with|and|plus) )?(?:a |an )?bayonets?\b|\b(?:that |which )?(?:also|and|can) (?:slash|slashes|stab|stabs|slice|slices|cut|cuts)(?: (?:too|up close|as well))?\b|\b(?:with )?(?:a )?(?:blade|knife) (?:on|under) (?:it|the end|the barrel|the front)\b/g;

function bayonet(t: string): { rest: string; apply: Apply } | undefined {
  if (!new RegExp(BAYONET.source).test(t)) return undefined;
  return {
    rest: t.replace(BAYONET, ' '),
    apply: (r, prev) => {
      if (r.emitter.kind === 'melee') return r;
      const out = dropNew(r, prev, (x) => x.effect.kind === 'burn');
      const flight = prev?.projectile.flight.includes('piercing') ? out.projectile.flight : without(out.projectile.flight, 'piercing');
      return { ...out, emitter: { ...out.emitter, bayonet: 1 }, projectile: { ...out.projectile, flight: flight.length ? flight : ['straight'] } };
    },
  };
}

// ── Orbiting ─────────────────────────────────────────────────────────────────
const ORBIT_VERB = '(?:orbit|orbits|orbiting|circle|circles|circling|spin|spins|spinning|revolve|revolves|revolving|rotate|rotates|rotating|swirl|swirls|swirling)';
const ORBIT_ME = new RegExp(`\\b(?:that |which |to )?${ORBIT_VERB}(?: (?:a?round|about))? (?:me|you|the player|myself|my body|my head)\\b`, 'g');
const ORBITING = /\borbiting\b(?= +[a-z])/g;
const ORBIT_NOT = /\b(?:drones?|turrets?|satellites?|airstrikes?|orbital|planets?|solar|wisps?|will o|fairies|fairy|fireflies|firefly)\b/;
const ORBIT_COUNT = /\b(two|three|four|five|six|[2-6])\b/;
/** A ring's orbiters last this long; firing again tops the ring up to its count (sim joinRing). */
export const ORBIT_LIFE_S = 8;
export const ORBIT_DEFAULT_COUNT = 3;

/** Things that orbit you, as the shot they are: drawn as that model, named for them, without the extras their word brings elsewhere. */
const ORBITERS: readonly { re: RegExp; thing: string; shape: 'disc' | 'shard' | 'sphere'; name: string; drop?: string[]; keepIf?: RegExp; colours?: { primary: string; secondary: string } }[] = [
  { re: /\b(?:saw\s*blades?|buzz\s*saws?|circular\s*saws?|saws)\b/, thing: 'saw', shape: 'disc', name: 'Saw Blades', drop: ['burn'], keepIf: /\b(?:burn\w*|fire|fiery|flam\w*|bleed\w*)\b/ },
  { re: /\b(?:blades?|swords?|knife|knives|daggers?)\b/, thing: 'blade', shape: 'shard', name: 'Blades', drop: ['burn'], keepIf: /\b(?:burn\w*|fire|fiery|flam\w*|bleed\w*)\b/ },
  { re: /\bfireballs?\b/, thing: 'fireball', shape: 'sphere', name: 'Fireballs', drop: ['explode'], keepIf: /\b(?:explo\w*|boom\w*|blow\w* up)\b/ },
  { re: /\bshields?\b/, thing: 'shield', shape: 'disc', name: 'Shields' },
  // A wooden boomerang, as the one in the hand (not tinted in the gun's colours).
  { re: /\bboomerangs?\b/, thing: 'boomerang', shape: 'disc', name: 'Boomerangs', colours: { primary: '#b27640', secondary: '#e8d2a8' } },
];

function orbit(t: string, armed: boolean): { rest: string; apply: Apply } | undefined {
  const me = new RegExp(ORBIT_ME.source).test(t);
  if ((!me && !new RegExp(ORBITING.source).test(t)) || ORBIT_NOT.test(t) || armed || /\bin a (?:circle|ring)\b/.test(t)) return undefined;
  const m = ORBIT_COUNT.exec(t);
  const n = numberOf(m?.[1]) ?? ORBIT_DEFAULT_COUNT;
  let rest = t.replace(ORBIT_ME, ' ').replace(ORBITING, ' ');
  if (m) rest = rest.replace(ORBIT_COUNT, ' ');
  return {
    rest,
    apply: (r, prev) => {
      // What orbits is the thing named (N blades, fireballs, boomerangs), drawn as itself, with only what was typed.
      const orb = ORBITERS.find((o) => o.re.test(t));
      const out = dropNew(r, prev, (x) => (x.effect.kind === 'spawn' && x.trigger === 'onFire') || x.effect.kind === 'thorns'
        || (!!orb && (orb.drop ?? []).includes(x.effect.kind) && !(orb.keepIf?.test(t) ?? false)));
      const flight = without(out.projectile.flight, 'boomerang', 'bouncing', 'homing', 'straight', 'orbiting', 'sliding', 'airdrop');
      const p = out.projectile;
      return {
        ...out,
        emitter: { ...out.emitter, kind: n > 1 ? 'spread' : 'single', count: n, spreadDeg: 0, rate: Math.min(out.emitter.rate, 0.6),
          magazine: Math.max(out.emitter.magazine, n * 3), chargeS: 0, trap: undefined },
        projectile: { ...p, flight: ['orbiting', ...flight.filter((f) => f === 'piercing')], lifeS: ORBIT_LIFE_S, gravity: 0,
          speed: Math.max(8, Math.min(p.speed, 20)), damage: Math.max(p.damage, 10), size: Math.min(Math.max(p.size, 0.25), 0.5),
          ...(orb ? { thing: orb.thing, shape: orb.shape, model: undefined } : {}) },
        look: { ...out.look, ...(orb?.colours ?? {}),
          name: orb ? `Orbiting ${orb.name}` : /\borbit/i.test(out.look.name) ? out.look.name : `Orbiting ${out.look.name}`.slice(0, 40) },
      };
    },
  };
}

// ── A thrown boomerang ───────────────────────────────────────────────────────
const BOOMERANG = /\bboomerangs?\b/;
/** A yo-yo is thrown and comes back the same way, on a short string. */
const YOYO = /\byo-? ?yos?\b/;
/** A boomerang is a single throw that flies out about 17 m in an arc and back (sim flight.ts): slower than a bullet so it reads. */
export const BOOMERANG_SPEED = 22;
export const BOOMERANG_LIFE_S = 1.6;
/** A yo-yo's string is shorter: about 11 m out. */
export const YOYO_LIFE_S = 1;

function boomerang(t: string, orbits: boolean, armed: boolean): { rest: string; apply: Apply } | undefined {
  const yoyo = YOYO.test(t);
  if (orbits || !(BOOMERANG.test(t) || yoyo) || armed) return undefined;
  return {
    rest: t,
    apply: (r) => {
      if (r.emitter.kind === 'melee' || !r.projectile.flight.includes('boomerang')) return r;
      const p = r.projectile;
      return {
        ...r,
        emitter: { ...r.emitter, kind: 'single', count: 1, spreadDeg: 0, rate: Math.min(r.emitter.rate, 1.5), chargeS: 0 },
        projectile: yoyo
          ? { ...p, speed: BOOMERANG_SPEED, lifeS: YOYO_LIFE_S, gravity: 0, size: Math.max(p.size, 0.25), damage: Math.max(p.damage, 18) }
          : { ...p, speed: BOOMERANG_SPEED, lifeS: BOOMERANG_LIFE_S, gravity: 0, size: Math.max(p.size, 0.3), damage: Math.max(p.damage, 22),
            thing: 'boomerang', model: undefined, shape: 'disc' },
        look: { ...r.look, hold: 'hands', name: r.look.name.replace(/\s*\bGun\b/, '').trim() || 'Boomerang' },
      };
    },
  };
}

// ── Bounces ──────────────────────────────────────────────────────────────────
const BOUNCE_N = /\b(bounc\w*|ricochet\w*)((?: off(?: of)?(?: the)? (?:walls?|floors?|surfaces?|everything|things))?) (\d+|once|twice|thrice|two|three|four|five|six|seven|eight|nine|ten)(?: times?)?\b/;
const THEN_EXPLODE = /\b(?:bounc\w*|ricochet\w*)\b.*\bthen (?:\w+ )?(?:explode|explodes|exploding|blows? up|bursts?|detonates?)\b/;
const SPLIT_WORDS = /\b(?:split\w*|splinter\w*|fragment\w*|cluster\w*|shatter\w*|divide\w*|multipl\w*)\b/;

function bounces(t: string): { rest: string; apply: Apply } | undefined {
  const m = BOUNCE_N.exec(t);
  const boom = THEN_EXPLODE.test(t);
  if (!m && !boom) return undefined;
  const n = m ? Math.max(LIMITS.bounces[0], Math.min(LIMITS.bounces[1], numberOf(m[3]) ?? 3)) : undefined;
  return {
    rest: m ? t.replace(BOUNCE_N, `${m[1]}${m[2]}`) : t,
    apply: (r, prev) => {
      let out = r;
      if (n !== undefined) {
        out = SPLIT_WORDS.test(t) ? out : dropNew(out, prev, (x) => x.effect.kind === 'split');
        const flight = out.projectile.flight.includes('bouncing') ? out.projectile.flight : [...without(out.projectile.flight, 'straight', 'sticky'), 'bouncing' as const];
        out = { ...out, projectile: { ...out.projectile, flight, bounces: n } };
      }
      if (boom) {
        // It explodes where it ends (after the last bounce), not on every touch.
        out = dropNew(out, prev, (x) => x.effect.kind === 'explode' && x.trigger === 'onHit');
        if (!out.rules.some((x) => x.effect.kind === 'explode' && x.trigger === 'onExpire')) out = { ...out, rules: [...out.rules, fx('explode', 'onExpire')] };
      }
      return out;
    },
  };
}

// ── Enemy to enemy ───────────────────────────────────────────────────────────
const BETWEEN = /\b(ricochet\w*|bounc\w*|jump\w*|hop\w*|chain\w*|arc\w*)( (?:between|among|from enemy to enemy|from target to target|enemy to enemy|to other enemies|to the next enemy|to nearby enemies|off enemies|between targets)(?: (?:enemies|targets|them|foes))?)\b/;
const HOP_COUNT = /\b(two|three|four|five|six|seven|eight|[2-8])(?: (?:enemies|targets|foes|times|hops))\b/;
export const RICOCHET_DEFAULT_HOPS = 3;

function between(t: string): { rest: string; apply: Apply } | undefined {
  const m = BETWEEN.exec(t);
  if (!m) return undefined;
  const c = HOP_COUNT.exec(t);
  const n = numberOf(c?.[1]) ?? RICOCHET_DEFAULT_HOPS;
  const word = /^(?:ricochet|bounc)/.test(m[1]!) ? 'ricochets' : m[1]!;
  let rest = t.replace(BETWEEN, word === 'ricochets' ? ' ' : word);
  if (c) rest = rest.replace(HOP_COUNT, ' ');
  return {
    rest,
    apply: (r, prev) => {
      // Not off walls: enemy to enemy only (unless the gun already bounced).
      const flight = prev?.projectile.flight.includes('bouncing') || /\bwalls?\b/.test(t) ? r.projectile.flight : without(r.projectile.flight, 'bouncing');
      const rules = r.rules.filter((x) => x.effect.kind !== 'ricochet' || prev?.rules.some((o) => same(o, x)));
      const old = rules.find((x) => x.effect.kind === 'ricochet');
      const hop = fx('ricochet', 'onHit', { count: Math.max(n, old?.effect.count ?? 0) });
      return { ...r, projectile: { ...r.projectile, flight: flight.length ? flight : ['straight'] }, rules: [...rules.filter((x) => x !== old), hop] };
    },
  };
}

// ── Melee weapons, each with its own reach and swing ─────────────────────────
const SPEAR = /\b(?:spear|spears|pike|pikes|lance|lances|trident|tridents|halberd|halberds|naginata|polearm)\b/;
const THROWN_SPEAR = /\b(?:throws?|throwing|thrown|shoots?|shooting|fires?|firing|launch\w*|rain\w*|volley|of spears|spear ?gun|harpoon)\b/;
/** A spear thrusts far and narrow; it lunges in further than a sword. */
export const SPEAR_REACH_M = 4.8;

function spear(t: string, armed: boolean): { rest: string; apply: Apply } | undefined {
  if (!SPEAR.test(t) || THROWN_SPEAR.test(t) || armed) return undefined;
  return {
    rest: t,
    apply: (r) => ({
      ...r,
      emitter: { ...r.emitter, kind: 'melee', count: 1, spreadDeg: 8, rate: Math.min(Math.max(r.emitter.rate, 1.3), 2), reach: SPEAR_REACH_M,
        lunge: Math.max(r.emitter.lunge ?? 0, 4.5), magazine: Math.max(r.emitter.magazine, 12), kick: 0.35 },
      projectile: { ...r.projectile, shape: 'shard', size: 0.3, speed: 40, lifeS: 0.3, gravity: 0, damage: Math.max(r.projectile.damage, 34), flight: ['piercing'] },
      look: { ...r.look, body: 'blade', hold: 'blade', name: r.look.name.replace(/\s*\bGun\b/, '').trim() || 'Spear' },
    }),
  };
}

// ── Pulled to me ─────────────────────────────────────────────────────────────
const PULL_TO_ME = /\b(?:pull|pulls|pulling|yank|yanks|drag|drags|reel|reels|hook|hooks)(?: (?:in|back))? (?:enemies|them|targets|foes|it|things|the enemy)(?: (?:in|back))? (?:to|towards|toward|over to|at) (?:me|you|the player)\b/;

/** "a grappling hook that pulls enemies to me": the enemy comes to the player; the player is not pulled anywhere. */
function pullToMe(t: string): { rest: string; apply: Apply } | undefined {
  if (!PULL_TO_ME.test(t)) return undefined;
  return {
    rest: t,
    apply: (r, prev) => {
      const out = dropNew(r, prev, (x) => x.effect.kind === 'grapple');
      return out.rules.some((x) => x.effect.kind === 'pull') ? out : { ...out, rules: [...out.rules, fx('pull', 'onHit', { power: 0.6, radius: 4 })] };
    },
  };
}

/** What a melee weapon is held as, when its reading left it a pistol body. */
function meleeBody(r: Recipe): Recipe {
  if (r.emitter.kind !== 'melee' || r.look.body !== 'pistol') return r;
  const h = r.look.hold;
  const body = h === 'hammer' ? 'hammer' : h === 'blade' || h === 'whip' ? 'blade' : undefined;
  return body ? { ...r, look: { ...r.look, body } } : r;
}

/**
 * The mechanic cues in `text`, or undefined when it has none. `weapon` says whether a word is a gun's
 * weapon noun (matcher isWeaponWord): a gun named by one keeps how it fires (an "orbiting revolver" still
 * shoots outward; its shots release orbiters).
 */
export function mechanicsOf(text: string, weapon: (w: string) => boolean = () => false, editing = false): Mechanics | undefined {
  const t = ` ${text.toLowerCase().replace(/[’']/g, '')} `;
  const armedBy = (skip: RegExp): boolean => editing || GUN_WORDS.test(t)
    || t.split(/[^\p{L}\p{N}]+/u).some((w) => w !== '' && !skip.test(w) && weapon(w));
  const steps: Apply[] = [];
  let rest = t;
  const take = (c: { rest: string; apply: Apply } | undefined): void => {
    if (!c) return;
    rest = c.rest;
    steps.push(c.apply);
  };
  const o = orbit(rest, armedBy(/^(?:boomerangs?|blades?|fireballs?|orbs?|knives|knife|swords?|axes?|discs?|saws?)$/));
  take(o);
  take(boomerang(rest, o !== undefined, armedBy(/^boomerangs?$/)));
  // Shields that orbit you are the orbiters, not a shield held up.
  if (!(o && /\bshields?\b/.test(t))) take(shield(rest));
  take(reflectShots(rest));
  take(bayonet(rest));
  take(between(rest));
  take(bounces(rest));
  take(pullToMe(rest));
  take(spear(rest, armedBy(/^(?:spears?|pikes?|lances?|tridents?|halberds?|naginata|polearm)$/)));
  if (steps.length === 0) return undefined;
  rest = rest.replace(/\s+/g, ' ').replace(/^\s*(?:that|which|and|with|to)\b/, ' ').replace(/\b(?:that|which|and|with|to|a|an|the)\s*$/, ' ').trim();
  return { rest, apply: (r, prev) => meleeBody(steps.reduce((acc, f) => f(acc, prev), r)) };
}

// ── Effect sentences ─────────────────────────────────────────────────────────
// "add a freezing slow effect to every hit": "effect" is a frame word (not a thing to guess at), "to
// every hit" is on hit, and "slow" said of an effect slows enemies (not the shots).
const EFFECT_WORDS = /\b(?:freez\w*|frozen|ice|icy|chill\w*|burn\w*|fire|fiery|flam\w*|poison\w*|toxic|venom\w*|shock\w*|electr\w*|stun\w*|bleed\w*|explo\w*|lightning|knock\w*|push\w*|pull\w*|heal\w*|vampir\w*|acid\w*|slow\w*|blind\w*|confus\w*|charm\w*|weak\w*|mark\w*|curse\w*)\b/i;
const EFFECT_FRAME = /\beffects?\b|\b(?:every|each|on|per) (?:hit|shot|bullet)s?\b/i;

/** What "slow" says of the gun itself when it comes before one of these: slow shots, a slow fire rate, a slow gun. */
const SLOW_THING = String.raw`(?:shots?|bullets?|projectiles?|rockets?|missiles?|grenades?|arrows?|bolts?|balls?|orbs?|lasers?|beams?|fire|firing|rate|reload\w*|moving|motion|speed|guns?|pistols?|rifles?|cannons?|launchers?|shooting|swings?|but)`;
const EFFECT_NEAR_SLOW = new RegExp(String.raw`\b(?:freez\w*|frozen|ic[ey]|chill\w*|burn\w*|poison\w*|shock\w*|stun\w*|electr\w*|sticky|glue)\b(?: \w+)? slow\b|\bslow (?:and )?(?:freez\w*|ic[ey]|chill\w*|poison\w*|shock\w*|stun\w*)\b`, 'i');

/** The effect sentence's frame words made plain for the reader (see above); other text is returned as is. */
export function plainEffects(text: string): string {
  const framed = EFFECT_FRAME.test(text) && EFFECT_WORDS.test(text);
  if (!framed && !EFFECT_NEAR_SLOW.test(text)) return text;
  let t = !framed ? text : text
    .replace(/(?<!\barea (?:of )?)\b(?:(?:status|special|elemental) )?effects?\b/gi, ' ')
    .replace(/\b(?:to|on|for|with) (?:every|each|all|all of (?:my|its|the)|my|its|the) (?:hits?|shots?|bullets?|rounds?|attacks?)\b/gi, ' on hit')
    .replace(/\bmake (?:every|each) (?:hit|shot|bullet)\b/gi, 'make it')
    .replace(/\b(?:every|each) (?:hit|shot|bullet)\b(?= +(?:freez|burn|poison|shock|stun|slow|bleed|explod|knock|push|pull|heal|blind|mark))/gi, ' ');
  // "slow" said of an effect (not of the shots, the fire rate or the gun) slows enemies.
  t = t.replace(new RegExp(String.raw`\bslow\b(?! +${SLOW_THING}\b)`, 'gi'), 'slowing');
  return t.replace(/\s+/g, ' ').trim();
}

/** Words that only say "change it" or join words: an edit made of these and a cue changes only the mechanic. */
const FILLER = new Set(['add', 'adds', 'a', 'an', 'the', 'give', 'gives', 'it', 'its', 'make', 'makes', 'with', 'and', 'me', 'my', 'gun', 'put', 'on',
  'to', 'that', 'which', 'now', 'also', 'plus', 'please', 'can', 'you', 'i', 'want', 'let', 'have', 'has', 'some', 'this', 'one', 'weapon', 'should', 'so']);
export function onlyFiller(rest: string): boolean {
  return rest.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean).every((w) => FILLER.has(w));
}

/** Melee bodies are drawn from: a reading that is melee always gets meleeBody. */
export { meleeBody };
