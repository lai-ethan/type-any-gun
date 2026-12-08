// The per-word readback: every span of what the player typed, and what it became.
//
//   applied   the span changed the gun (read with it and without it differ): `became` says how
//   guess     as applied, but the reader guessed at a word it does not know ("zesty → homing (guess)")
//   merged    a word the reader knows whose meaning another span already carries ("bullets", "explosive
//             explosions"): taking it out changes nothing
//   filler    the, a, please, make it ...: words that only say "change it"
//   unknown   a content word that did nothing at all: NOT understood, and said so
//
// Spans: the stat edits (stats.ts) as typed, then the lexicon's phrases (longest first), then single
// words. Each non-filler span is read again without it (the same reader, the same previous gun), so
// what it did is measured, not assumed. The same pairs price the budget (balance/ledger.ts).
// Deterministic; never throws past readBack's own try.

import { priceItems, statDiff, type Budget, type BudgetKind, type PricedSpan } from '../balance/ledger';
import { normalize, type Recipe, type Rule } from '../recipe/schema';
import { ARCHETYPES, GLYPHS, LEXICON } from './lexicon';
import { CONDITIONS, genericName, withoutRename, type MatchDetail, type MatchOptions } from './matcher';
import { flatten, readStats } from './stats';
import type { IntentNote } from './intent';
import { shapedAs } from './frame';
import { thingOnly } from './oneeffect';

export type ReadStatus = 'applied' | 'guess' | 'merged' | 'filler' | 'unknown';
export interface ReadSpan {
  /** The span as typed. */
  text: string;
  /** Offsets into the typed text. */
  start: number; end: number;
  status: ReadStatus;
  /** What it became ("magazine 12 → 24", "homing shots", "not understood"). */
  became: string;
  /** Its budget colour, for applied and guessed spans. */
  kind?: BudgetKind;
  /** The words as read when they differ from the words as typed (a misspelt word: "shotgnu" read as "shotgun"). */
  read?: string;
}

type Read = (text: string, opts: MatchOptions) => Promise<MatchDetail>;

/** Words that only say "change it", or join others. */
const FILLER = new Set(('the a an of to and or with that which it its it\'s is are be been being make makes made making please pls plz can could '
  + 'would will should you i want wanna me my mine your this these those some so just now then also add adds give gives have has had get gets '
  + 'let lets put but as for in on at by from into onto very really super kinda sort like ok okay yeah hey uh um lol bro dude fr ngl tbh '
  + 'one gun weapon thing thingy deal deals dealing dealt does do totally completely absolutely utterly entirely truly seriously literally '
  + 'basically actually honestly only quite fairly rather cool coolest best greatest awesome epic neat nice amazing ever '
  // Asking words and hedges ("how", "somehow", "maybe", "kind of"): they ask, they build nothing.
  + 'how somehow maybe perhaps probably possibly kind sorta anyway anyways somewhat idk hmm umm need needs wish hope guess think '
  + 'imagine something someone thats theres heres whats').split(/\s+/));
/** Kept out of FILLER: "one" and "gun", "like", "on", "at" ... can be meaningful; these are only filler when nothing else reads them. */
const SOFT_FILLER = new Set(['one', 'gun', 'weapon', 'like', 'on', 'at', 'in', 'into', 'for', 'from', 'as', 'thing', 'thingy', 'that', 'which', 'it', 'its']);

/** Joining words: they shape how the others are read, never an idea (or a price) of their own. */
const STRUCTURE = new Set('whose who whom if when while whenever once until unless because since then after before so each every also but though although than while where wherever'.split(' '));

/** Lexicon phrases by first word: grouped spans ("big explosion", "infinite ammo") are read and priced as one. */
const PHRASES: Map<string, string[][]> = (() => {
  const m = new Map<string, string[][]>();
  for (const e of [...ARCHETYPES, ...LEXICON]) {
    for (const p of e.phrases) {
      if (p.includes('*')) continue;
      const ws = p.split(' ');
      if (ws.length < 2) continue;
      const list = m.get(ws[0]!) ?? [];
      list.push(ws);
      m.set(ws[0]!, list);
    }
  }
  for (const l of m.values()) l.sort((a, b) => b.length - a.length);
  return m;
})();
/** Weapon nouns the archetypes do not list that are the gun itself (a sword is the base, not a +1 extra). */
const BASE_NOUNS = new Set(('sword swords katana blade axe hammer spear dagger knife mace scythe club bat saber sabre rapier halberd glaive '
  + 'greatsword longsword cutlass machete lance trident flail warhammer battleaxe').split(' '));
/** Weapon words that say how a thing is fired ("shuriken launcher"): what comes before them is what they fire. */
const DELIVERY_HEAD = /^(?:launchers?|guns?|cannons?|blasters?|throwers?|shooters?|lobbers?|spitters?)$/;
const ARCH_WORDS = new Set(ARCHETYPES.flatMap((a) => a.phrases).map((p) => p.toLowerCase()));

interface Tok { w: string; start: number; end: number }

function tokens(text: string): Tok[] {
  const flat = flatten(text);
  const out: Tok[] = [];
  for (const m of flat.matchAll(/[\p{L}\p{M}\p{N}']+|\p{Extended_Pictographic}/gu)) {
    out.push({ w: m[0].replace(/'/g, ''), start: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

const plural = (p: string, t: string): boolean => t === p || t === `${p}s` || t === `${p}es` || (p.endsWith('y') && t === `${p.slice(0, -1)}ies`);

const TIME_NUM = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|half)';
const CHARGE_TIME = new RegExp(`\\b(?:${TIME_NUM}[\\s-]*(?:a\\s+)?(?:seconds?|secs?)(?:\\s+(?:long|of))?\\s+(?:charge|charging|charge\\s+time|charge\\s+up|wind\\s*up)|(?:charges?|charging)(?:\\s+up)?\\s+(?:for\\s+)?${TIME_NUM}\\s*(?:seconds?|secs?))\\b`, 'g');

/** The span kind of a condition phrase (spansOf). */
const COND = 'condition';
/** The span kind of a shape phrase ("shaped like a duck"): one row, said as the shape. */
const SHAPE = 'shape';
/** A known word that changes nothing alone. */
const ALREADY = 'ALREADY SAID';

/**
 * A condition phrase and the effect span right before it (or, failing that, right after it, with only filler
 * between) are one span: "speed boost when I slide" reads and prices as one row.
 */
function mergeConditions(text: string, spans: { start: number; end: number; stat?: string }[]): { start: number; end: number; stat?: string }[] {
  const isFill = (s: { start: number; end: number; stat?: string }) => !s.stat && flatten(text.slice(s.start, s.end)).replace(/'/g, '').trim().split(/\s+/).every((w) => FILLER.has(w));
  const out = spans.map((s) => ({ ...s }));
  for (let i = 0; i < out.length; i++) {
    if (out[i]!.stat !== COND) continue;
    let j = i - 1;
    while (j >= 0 && isFill(out[j]!)) j--;
    let k = i + 1;
    while (k < out.length && isFill(out[k]!)) k++;
    const pick = j >= 0 && !out[j]!.stat ? j : k < out.length && !out[k]!.stat ? k : -1;
    if (pick < 0) { delete out[i]!.stat; continue; }
    const lo = Math.min(pick, i);
    const hi = Math.max(pick, i);
    const merged = { start: out[lo]!.start, end: out[hi]!.end };
    out.splice(lo, hi - lo + 1, merged);
    i = lo;
  }
  return out.map((s) => (s.stat === COND ? { start: s.start, end: s.end } : s));
}

/** Spans: stat edits as typed, the lexicon's phrases (longest first), single words. */
function spansOf(text: string, edit: boolean): { start: number; end: number; stat?: string }[] {
  const ops: { start: number; end: number; stat: string }[] = [...readStats(text, edit).ops];
  // A typed charge time ("a 3 second charge", "charges for 4 seconds") is one phrase, read and priced as one.
  const flat = flatten(text).toLowerCase();
  for (const m of flat.matchAll(CHARGE_TIME)) {
    const start = m.index!;
    const end = start + m[0].length;
    if (!ops.some((o) => start < o.end && end > o.start)) ops.push({ start, end, stat: 'charge' });
  }
  // A condition ("when I slide", "every 3rd shot") is one phrase: it joins the effect next to it (mergeConditions).
  for (const c of CONDITIONS) {
    const re = new RegExp(c.re.source, 'g');
    for (const m of flat.matchAll(re)) {
      const start = m.index!;
      const end = start + m[0].length;
      if (end > start && !ops.some((o) => start < o.end && end > o.start)) ops.push({ start, end, stat: COND });
    }
  }
  // "shaped like a duck", "duck-shaped": the gun's shape is one phrase, read and priced as one.
  const shaped = shapedAs(text);
  if (shaped && !ops.some((o) => shaped.span[0] < o.end && shaped.span[1] > o.start)) ops.push({ start: shaped.span[0], end: shaped.span[1], stat: SHAPE });
  const toks = tokens(text);
  const out: { start: number; end: number; stat?: string }[] = ops.map((o) => ({ start: o.start, end: o.end, stat: o.stat }));
  const inStat = (t: Tok) => ops.some((o) => t.start >= o.start && t.end <= o.end);
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i]!;
    if (inStat(t)) continue;
    let len = 1;
    for (const ws of PHRASES.get(t.w) ?? []) {
      if (i + ws.length > toks.length) continue;
      let ok = true;
      for (let k = 1; k < ws.length; k++) {
        const tk = toks[i + k]!;
        if (inStat(tk) || !(k === ws.length - 1 ? plural(ws[k]!, tk.w) : tk.w === ws[k])) { ok = false; break; }
      }
      if (ok) { len = ws.length; break; }
    }
    // A thing of more than one word ("rubber duck", "hair dryer", "water balloon") is one thing.
    for (let n = 3; n > len && n >= 2; n--) {
      if (i + n > toks.length || toks.slice(i + 1, i + n).some(inStat)) continue;
      const p = toks.slice(i, i + n).map((x) => x.w.toLowerCase()).join(' ');
      if (thingOnly(`${p} gun`) === p || thingOnly(`${p} gun`) === p.replace(/s$/, '')) { len = n; break; }
    }
    out.push({ start: t.start, end: toks[i + len - 1]!.end });
    i += len - 1;
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Neighbouring spans the reader guessed at together ("sings opera → homing (guess)") are one span. */
function mergeGuesses(text: string, spans: { start: number; end: number; stat?: string }[], notes: readonly string[]): { start: number; end: number; stat?: string }[] {
  const groups = notes.map((n) => /^(.+?) → .+ \(guess\)$/.exec(n)?.[1]?.toLowerCase().split(/\s+/)).filter((g): g is string[] => !!g && g.length > 1);
  if (groups.length === 0) return spans;
  const out: { start: number; end: number; stat?: string }[] = [];
  const wordOf = (s: { start: number; end: number }) => flatten(text.slice(s.start, s.end)).replace(/'/g, '').trim();
  for (const s of spans) {
    const last = out[out.length - 1];
    const w = wordOf(s);
    if (last && !last.stat && !s.stat && groups.some((g) => g.includes(w) && wordOf(last).split(/\s+/).every((x) => g.includes(x)))) last.end = s.end;
    else out.push({ ...s });
  }
  return out;
}

/** `text` with [start, end) blanked (same length). */
const blank = (text: string, start: number, end: number): string => text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);

const playKey = (r: Recipe): string => {
  const n = normalize(r);
  return JSON.stringify([n.emitter, n.projectile, n.rules, n.look.glow ?? 0, n.look.silent ?? 0, n.look.scale ?? 1, n.look.body, n.look.hold ?? '',
    n.look.companion ?? '']);
};
const colourKey = (r: Recipe): string => `${r.look.primary}${r.look.secondary}${r.look.faint ? '|faint' : ''}`;
/** What the hand shows (frame.ts): the weapon's silhouette, barrels, attachments, the thing it is. */
const shapeKey = (r: Recipe): string => `${r.look.frame ?? ''}|${r.look.barrels ?? ''}|${(r.look.attach ?? []).join('+')}|${r.look.object ?? ''}`;
const FRAME_SAID: Record<string, string> = {
  bolt: 'BOLT-ACTION', double: 'DOUBLE-BARREL', pump: 'PUMP SHOTGUN', launcher: 'LAUNCHER TUBE', flamer: 'FLAMETHROWER',
};
/** How the gun in hand changed, in a few words ("in hand: a scope, 4 barrels"). */
function shapeSummary(a: Recipe, b: Recipe): string {
  const parts: string[] = [];
  if (b.look.object && b.look.object !== a.look.object) parts.push(`${b.look.object.toUpperCase()}-SHAPED GUN`);
  if (b.look.frame && b.look.frame !== a.look.frame) parts.push(`${FRAME_SAID[b.look.frame] ?? b.look.frame.toUpperCase()} FRAME`);
  if ((b.look.barrels ?? 0) !== (a.look.barrels ?? 0) && b.look.barrels) parts.push(`${b.look.barrels} BARREL${b.look.barrels === 1 ? '' : 'S'}`);
  const attach = (x: string) => (x === 'laser' ? 'LASER SIGHT' : x === 'drum' ? 'DRUM MAG' : x.toUpperCase());
  for (const x of b.look.attach ?? []) if (!(a.look.attach ?? []).includes(x)) parts.push(`${attach(x)} ON`);
  for (const x of a.look.attach ?? []) if (!(b.look.attach ?? []).includes(x)) parts.push(`${attach(x)} OFF`);
  return parts.join(' · ') || 'LOOK';
}

const TRIGGER_WORDS: Record<string, string> = {
  onHit: 'on hit', onExpire: 'where it lands', onKill: 'on kill', onFire: 'when fired', always: 'always', onReload: 'on reload',
  onRoomStart: 'each room', onTimer: 'every few seconds', whileHeld: 'while held',
  onSlide: 'when you slide', whileSliding: 'while sliding', onDash: 'when you dash', onJump: 'when you jump', onDoubleJump: 'on a double jump',
  onLand: 'when you land', onDamaged: 'when you get hit', whenLowHealth: 'when almost dead', whenFullHealth: 'at full health',
  onMultiKill: 'on a multi-kill', onPickup: 'on a pickup', everyNthShot: 'every few shots', onEmpty: 'when empty', onHeadshot: 'on a headshot',
  whenAirborne: 'in the air', whileMoving: 'while moving', whileStill: 'standing still', onBounce: 'on a bounce', onMiss: 'on a miss',
  onLastShot: 'on the last shot', onFirstShot: 'on the first shot', onEnemyDeathNear: 'when enemies die near you', onShieldBreak: 'when your shield breaks',
  onCrouch: 'when you crouch', whileCrouching: 'while crouching', whileAiming: 'while aiming', onKillStreak: 'on a kill streak',
};

/** The noun a glyph stands for ("🦆" → "duck"). */
const GLYPH_NOUN = new Map<string, string>();
for (const [noun, g] of Object.entries(GLYPHS)) if (!GLYPH_NOUN.has(g)) GLYPH_NOUN.set(g, noun);

/** The base row's words when no weapon noun was typed: what the gun is ("lightning gun", "bolt gun"). */
function baseWords(r: Recipe): string {
  const n = r.look.name.toLowerCase().replace(/\s*\(base\)$/, '').trim();
  return n !== '' ? n : 'the gun';
}

/** How a flight is said in a row. */
const FLIGHT_SAID: Record<string, string> = { boomerang: 'COMES BACK', airdrop: 'FROM THE SKY', phasing: 'THROUGH WALLS', accelerating: 'SPEEDS UP', sliding: 'SLIDES' };

/** A rule's trigger, said after its effect ("EXPLODE ON KILL"); nothing for on hit and always. */
const whenSaid = (x: Rule): string => {
  if (x.trigger === 'onHit' || x.trigger === 'always') return '';
  // A typed teleport is the player's own blink on a dash (the owner's ruling): "BLINK · ON DASH".
  if (x.effect.kind === 'blink' && x.trigger === 'onDash') return ' · ON DASH';
  const when = x.trigger === 'onKill' && (x.n ?? 1) > 1 ? `every ${x.n} kills`
    : x.trigger === 'onKillStreak' ? `on a ${x.n ?? 3}-kill streak` : x.trigger === 'everyNthShot' ? `every ${x.n ?? 3} shots` : TRIGGER_WORDS[x.trigger];
  return when ? ` ${when.toUpperCase()}` : '';
};

/** What reading `full` instead of `without` changed, in terse caps fragments ("DUCK SHOT · PUSH · RELOAD 1.2 S → 0.8 S"). */
export function changeSummary(without: Recipe, full: Recipe, words?: string): string {
  const a = normalize(without);
  const b = normalize(full);
  const parts: string[] = [];
  // The exact mechanics (interpret/mechanics.ts), said first.
  const ga = a.emitter.guard ?? 0;
  const gb = b.emitter.guard ?? 0;
  if (gb > ga) parts.push(gb >= 2 && ga >= 1 ? 'SHIELD REFLECTS' : `HELD SHIELD · RIGHT MOUSE OR CROUCH${gb >= 2 ? ' · REFLECTS' : ''}`);
  // Said plainly as what it is: a mild pull of the aim onto a target, not homing.
  if ((b.emitter.aimAssist ?? 0) > (a.emitter.aimAssist ?? 0)) parts.push('AIM ASSIST');
  if ((b.emitter.bayonet ?? 0) > (a.emitter.bayonet ?? 0)) parts.push('BAYONET');
  if ((b.emitter.rear ?? 0) > (a.emitter.rear ?? 0)) parts.push('FIRES BACK TOO');
  if ((b.emitter.ring ?? 0) > (a.emitter.ring ?? 0)) parts.push('RING OF SHOTS');
  if ((b.emitter.hands ?? 1) > (a.emitter.hands ?? 1)) parts.push('TWIN GUN');
  const bb = b.projectile.bounces;
  if (bb !== undefined && bb !== a.projectile.bounces) parts.push(bb === 1 ? 'BOUNCES ONCE' : `BOUNCES ×${bb}`);
  const hops = (r: Recipe) => r.rules.find((x) => x.effect.kind === 'ricochet')?.effect.count ?? 0;
  if (hops(b) > Math.max(1, hops(a))) parts.push(`HOPS ×${hops(b)}`);
  if (b.projectile.flight.includes('orbiting') && !a.projectile.flight.includes('orbiting')) parts.push(b.emitter.count > 1 ? `RING OF ${b.emitter.count}` : 'ORBITS YOU');
  if ((b.emitter.reach ?? 0) !== (a.emitter.reach ?? 0) && b.emitter.kind === 'melee' && b.emitter.reach) parts.push(`REACH ${Math.round(b.emitter.reach * 10) / 10} M`);
  // What it shoots, said before what it does; a thing that only changed its look (a glass chicken, a gold bullet) is a look.
  if (b.projectile.model !== a.projectile.model || b.projectile.glyph !== a.projectile.glyph || b.projectile.thing !== a.projectile.thing) {
    const noun = b.projectile.thing ?? (b.projectile.glyph ? GLYPH_NOUN.get(b.projectile.glyph) : undefined);
    if (noun && noun === a.projectile.thing) parts.push(SHOT_LOOK);
    else if (noun) parts.push(`${noun.toUpperCase()} SHOT`);
    else if (b.projectile.glyph || b.projectile.model) parts.push(SHOT_LOOK);
  }
  const kinds = new Set(a.rules.map((x) => `${x.trigger}:${x.effect.kind}`));
  for (const x of b.rules) {
    if (kinds.has(`${x.trigger}:${x.effect.kind}`)) continue;
    if (x.effect.kind === 'critter') { parts.push('LANDS · CHASES'); continue; }
    // A cluster: the shots it lets go only blow up, so it is a blast.
    const c = x.effect.child;
    if (x.effect.kind === 'spawn' && c && c.rules.length > 0 && c.rules.every((y) => y.effect.kind === 'explode')) { parts.push(`EXPLODES · CLUSTER${whenSaid(x)}`); continue; }
    const name = String(x.effect.kind).replace(/[A-Z]/g, (c) => ` ${c}`).toUpperCase();
    parts.push(`${name}${whenSaid(x)}`);
  }
  // How it fires, after what it fires and does ("SHOCK · SINGLE SHOTS", not "SINGLE SHOTS" for a lightning bolt).
  if (a.emitter.kind !== b.emitter.kind) parts.push(b.emitter.kind === 'single' ? 'SINGLE SHOTS' : b.emitter.kind.toUpperCase());
  // A swing cuts through by being a swing: a melee weapon's cut-through is not said as a flight.
  for (const f of b.projectile.flight) if (f !== 'straight' && f !== 'orbiting' && !a.projectile.flight.includes(f) && !(f === 'piercing' && b.emitter.kind === 'melee')) parts.push(FLIGHT_SAID[f] ?? f.toUpperCase());
  if ((b.look.companion ?? '') !== (a.look.companion ?? '') && b.look.companion) parts.push(`${b.look.companion.toUpperCase()} ALLY`);
  // What it does (its mechanics, shot, effects and flights) is always said; the stats only fill out a short row.
  const core = parts.length;
  for (const d of statDiff(a, b)) {
    if (d.to === 'new' || d.to === 'gone') continue;
    parts.push(`${d.label} ${d.from} → ${d.to}`.toUpperCase());
  }
  if (b.projectile.size > a.projectile.size * 1.05) parts.push('BIGGER SHOTS');
  if (b.projectile.size < a.projectile.size * 0.95) parts.push('SMALLER SHOTS');
  if (b.emitter.selfDamage > a.emitter.selfDamage) parts.push('HURTS YOU');
  if (b.emitter.kick > a.emitter.kick + 0.05) parts.push('MORE RECOIL');
  if (b.emitter.kick < a.emitter.kick - 0.05 && !parts.some((p) => p.startsWith('RECOIL'))) parts.push('STEADY · LESS KICK');
  if (b.projectile.speed > a.projectile.speed * 1.05 && !parts.some((p) => p.startsWith('RANGE'))) parts.push('FASTER SHOTS');
  if (b.projectile.speed < a.projectile.speed * 0.95 && !parts.some((p) => p.startsWith('RANGE'))) parts.push('SLOWER SHOTS');
  if ((b.look.glow ?? 0) !== (a.look.glow ?? 0)) parts.push('GLOWS');
  if ((b.look.silent ?? 0) !== (a.look.silent ?? 0)) parts.push('QUIET SHOT');
  if ((b.look.scale ?? 1) !== (a.look.scale ?? 1)) parts.push((b.look.scale ?? 1) > (a.look.scale ?? 1) ? 'DRAWN BIGGER' : 'DRAWN SMALLER');
  if (a.emitter.count !== b.emitter.count && !parts.some((p) => p.startsWith('SHOTS'))) parts.push(`${b.emitter.count} AT ONCE`);
  if (parts.length === 0) {
    if (a.look.body !== b.look.body || (a.look.hold ?? '') !== (b.look.hold ?? '')) parts.push('LOOK');
    else parts.push('SMALL CHANGE');
  }
  return parts.slice(0, core >= 3 ? Math.min(core, 6) : 3).join(' · ').replace(SHOT_LOOK, words ? `${words.toUpperCase()} LOOK` : 'NEW LOOK');
}

/** A shot whose thing stayed and only its look changed: the row's words name the look ("GLASS LOOK"). */
const SHOT_LOOK = 'SHOT LOOK';
/** Verbs that only say the gun fires what follows ("shoots", "launches"): their row says so, at no price. */
const FIRE_VERBS = new Set(['shoots', 'shoot', 'fires', 'launches', 'launch', 'throws', 'throw', 'spits', 'spit', 'lobs', 'lob', 'sprays', 'spray',
  'shooting', 'firing', 'launching', 'flings', 'fling', 'hurls', 'hurl']);
/** How a shot is delivered (what a firing verb may really change). */
const DELIVERY_SAID = /\b(?:THROWN|STREAM|SPRAY|BEAM|MELEE|CHARGE|BURST|SPREAD|FROM THE SKY|LOBBED)\b/;

/** Words of what a thing is made of: a look, never a number or an effect of their own. */
const MATERIAL_WORDS = new Set(('plush plushie plushy fluffy fuzzy furry wooden wood glass golden gold silver metal metallic steel iron plastic rubber '
  + 'stone crystal paper cardboard leather velvet chrome ceramic porcelain bone brass bronze copper marble').split(' '));
/** Two guns that do the same things (the same effects, flights and firing), whatever their numbers and looks. */
function sameDoing(a: Recipe, b: Recipe): boolean {
  const k = (r: Recipe) => JSON.stringify([normalize(r).rules.map((x) => `${x.trigger}:${x.effect.kind}`).sort(), [...normalize(r).projectile.flight].sort(), normalize(r).emitter.kind]);
  return k(a) === k(b);
}

/** True when the text names a weapon (an archetype phrase or a melee weapon noun). */
function hasWeaponNoun(text: string): boolean {
  const ws = flatten(text).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  return ws.some((w) => ARCH_WORDS.has(w) || ARCH_WORDS.has(w.replace(/s$/, '')) || BASE_NOUNS.has(w) || BASE_NOUNS.has(w.replace(/s$/, '')))
    || ws.some((w, i) => i + 1 < ws.length && ARCH_WORDS.has(`${w} ${ws[i + 1]}`));
}

/** A note in terse caps ("flavour only: hums a lullaby" → "FLAVOUR ONLY · HUMS A LULLABY"). */
const terse = (s: string): string => s.replace(/:\s+/g, ' · ').replace(/;\s+/g, ' · ').toUpperCase();

const COLOUR_WORDS = new Set(['red', 'crimson', 'scarlet', 'blue', 'navy', 'green', 'lime', 'purple', 'violet', 'pink', 'orange', 'yellow', 'gold',
  'golden', 'black', 'white', 'silver', 'grey', 'gray', 'brown', 'cyan', 'teal', 'magenta', 'rainbow']);

/** Words a span is read as by the matcher's notes: "pistl → pistol", "zesty → homing (guess)". */
function noteFor(notes: readonly string[], words: string): { guess: boolean; to: string } | undefined {
  for (const n of notes) {
    const m = /^(.+?) → (.+?)( \(guess\))?$/.exec(n);
    if (!m) continue;
    const typed = m[1]!.replace(/^'|'$/g, '').toLowerCase();
    if (typed === words || words.split(' ').includes(typed)) return { guess: m[3] !== undefined || m[2] === 'a theme', to: m[2]! };
  }
  return undefined;
}

/** Words that may say again what the gun already is ("bullets", "shoots"): never NOT BUILT for being said twice. */
const BENIGN = /^(?:bullets?|rounds?|shots?|ammo|projectiles?|shells?|pellets?|shoot\w*|fir(?:e|es|ing)|launch\w*|throw\w*|gun\w*|weapons?|blasts?|hits?|enemies|enemy|them|things?|leaves?|breathes?|makes?|turns?|puts?|gets?|becomes?|has|have|keeps?|sets?|drops?|looks?|style|vibes?|theme|skin)$/;
/** Words that only turn another word around ("never", "no"): with nothing to turn around they built nothing. */
const NEGATING = /^(?:never|no|not|without|dont|doesnt|cant|wont|none)$/;

/** True when `full` carries what `alone` built over the plain gun (its firing, effects, flights and shot). */
function carries(full: Recipe, alone: Recipe, plain: Recipe): boolean {
  const f = normalize(full);
  if (alone.emitter.kind !== plain.emitter.kind && f.emitter.kind !== alone.emitter.kind) return false;
  // A summon of any kind is the summon ("robot turret": the robot is the turret).
  const k = (x: Rule) => (String(x.effect.kind).startsWith('summon') ? 'summon' : x.effect.kind);
  const kinds = new Set(f.rules.map(k));
  if (alone.rules.some((x) => !plain.rules.some((p) => k(p) === k(x)) && !kinds.has(k(x)))) return false;
  if (alone.projectile.flight.some((x) => x !== 'straight' && !f.projectile.flight.includes(x))) return false;
  const shot = (r: Recipe) => r.projectile.thing ?? r.projectile.glyph ?? '';
  if (shot(alone) !== '' && shot(alone) !== shot(plain) && shot(f) !== shot(alone)) return false;
  return true;
}

/** At most this many spans are read again; the rest are classed by whether the reader knows the word. */
const MAX_ABLATIONS = 14;

export interface ReadBack { readback: ReadSpan[]; budget: Budget }

/**
 * The readback and budget of `text` read onto `previous` (an edit) or as a new gun. `read` is the
 * matcher (matchDetailed); `full` is what it read of the whole text. `known` says whether the reader
 * knows a word (matcher.knowsWord).
 */
export async function readBack(text: string, previous: Recipe | undefined, full: MatchDetail, read: Read, known: (w: string) => boolean): Promise<ReadBack> {
  const spans = mergeConditions(text, mergeGuesses(text, spansOf(text, previous !== undefined), full.readNotes ?? []));
  const fullKey = playKey(full.recipe);
  const out: ReadSpan[] = [];
  const priced: PricedSpan[] = [];
  let base: { words: string; became: string } | undefined;
  let ablations = 0;
  const notes = full.readNotes ?? [];
  const statText = new Map((full.statChanges ?? []).map((c) => [`${c.op.start}:${c.op.end}`, c.text]));
  // "call it Big Bertha": the name given is one item, the gun's name, not words to read.
  const cut = withoutRename(text);
  let named: { start: number; end: number } | undefined;
  if (cut !== text) {
    let i = 0;
    while (i < text.length && text[i] === cut[i]) i++;
    named = { start: i, end: i + text.length - cut.length + 1 };
  }
  let namedSaid = false;
  // What the intent pass (intent.ts) took out or rewrote: flavour and unbuilt words are said as such and cost
  // nothing; a phrase it rewrote ("fan the hammer", "becomes a sniper when I aim") is read and priced as one.
  const intents = full.intent ?? [];
  const intentOf = (ws: string[]): IntentNote | undefined => {
    const content = ws.filter((w) => !FILLER.has(w));
    if (content.length === 0) return undefined;
    return intents.find((n) => content.every((w) => n.words.includes(w)));
  };
  const madeUp = new Map<string, boolean>();
  for (const n of notes) { const m = /^'(.+)' is made up: (colour only|not built)$/.exec(n); if (m) madeUp.set(m[1]!.toLowerCase(), m[2] === 'colour only'); }
  const intentDone = new Set<IntentNote>();
  /** Spans read as part of the one before ("cannon" of "laser cannon"). */
  const joinedSpans = new Set<(typeof spans)[number]>();
  const phraseEnd = new Map<IntentNote, number>();
  for (const s of spans) {
    if (joinedSpans.has(s)) continue;
    const typed = text.slice(s.start, s.end);
    const iws = flatten(typed).replace(/'/g, '').trim().split(/\s+/);
    const intentAny = s.stat !== COND ? intentOf(iws) : undefined;
    // A stat-like phrase the intent pass rewrote ("with 6 shots" → a 6-round magazine) is read as the intent says.
    const intent = !s.stat || (intentAny?.kind === 'read' && intentAny.words.length > 1) ? intentAny : undefined;
    if (intent && (intent.kind !== 'read' || intent.words.length > 1)) {
      if (intent.kind === 'flavour') { out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: terse(intent.note) }); continue; }
      if (intent.kind === 'notBuilt') { out.push({ text: typed, start: s.start, end: s.end, status: 'unknown', became: terse(intent.note) }); continue; }
      if (intentDone.has(intent)) {
        // A later span of a phrase already said (adjacent: one row; apart: "part of").
        if (!phraseEnd.has(intent) || s.start > phraseEnd.get(intent)!) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: `PART OF "${intent.words.join(' ').toUpperCase()}"` });
        continue;
      }
      intentDone.add(intent);
      // Every span of the rewritten phrase taken out together; the row covers the run of them that starts here.
      let rest = text;
      let end = s.end, run = true;
      for (const o of spans) {
        const ows = flatten(text.slice(o.start, o.end)).replace(/'/g, '').trim().split(/\s+/);
        const mine = !o.stat && intentOf(ows) === intent;
        if (mine) rest = blank(rest, o.start, o.end);
        if (o.start >= s.end && run) {
          if (mine || ows.every((w) => FILLER.has(w))) { if (mine) end = o.end; } else run = false;
        }
      }
      phraseEnd.set(intent, end);
      const phrase = text.slice(s.start, end);
      const without = /[\p{L}\p{N}]/u.test(rest) ? (await read(rest, previous ? { previous } : {})).recipe : previous ? normalize(previous) : (await read('pistol', {})).recipe;
      const mag = /^mag (\d+)$/.exec(intent.note);
      const became = mag ? `MAG ${normalize(full.recipe).emitter.magazine}`
        : playKey(without) !== fullKey ? `${terse(intent.note)} · ${changeSummary(without, full.recipe)}` : terse(intent.note);
      out.push({ text: phrase, start: s.start, end, status: 'applied', became });
      if (playKey(without) !== fullKey) priced.push({ words: phrase, became, full: full.recipe, without });
      continue;
    }
    // A typo of a joining word ("taht") joins like the word it stands for.
    if (intent && intent.kind === 'read' && /^read as "(.+)" \(a typo\)$/.test(intent.note)) {
      const to = /^read as "(.+)" \(a typo\)$/.exec(intent.note)![1]!;
      if (FILLER.has(to) || STRUCTURE.has(to)) { out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: terse(intent.note) }); continue; }
    }
    if (named && s.start >= named.start && s.end <= named.end) {
      if (!namedSaid) {
        namedSaid = true;
        out.push({ text: text.slice(named.start, named.end).trim(), start: named.start, end: named.end, status: 'applied',
          became: `NAME · ${full.recipe.look.name}`, kind: 'look' });
      }
      continue;
    }
    const words = flatten(typed).replace(/'/g, '').trim();
    const ws = words.split(/\s+/);
    // "how long", "as long as", "so long": asking or joining, not a long gun.
    const prevWord = flatten(text.slice(0, s.start)).replace(/'/g, '').trim().split(/\s+/).at(-1) ?? '';
    const asked = !s.stat && /^(?:long|much|many|far|often)$/.test(words) && /^(?:how|as|so)$/.test(prevWord);
    if (asked || (!s.stat && ws.every((w) => FILLER.has(w)) && !ws.some((w) => SOFT_FILLER.has(w) && ARCH_WORDS.has(w)))) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'filler', became: '' });
      continue;
    }
    // A made-up word ("xyzzy"): never the gun, its name or an effect; the first one tints the gun, the rest are not built.
    const made = madeUp.get(words.toLowerCase());
    if (made !== undefined) {
      out.push(made ? { text: typed, start: s.start, end: s.end, status: 'applied', became: 'MADE-UP · COLOUR ONLY', kind: 'look' }
        : { text: typed, start: s.start, end: s.end, status: 'unknown', became: 'NOT BUILT · MADE-UP' });
      continue;
    }
    const archWord = (w: string) => ARCH_WORDS.has(w) || ARCH_WORDS.has(w.replace(/s$/, '')) || BASE_NOUNS.has(w) || BASE_NOUNS.has(w.replace(/s$/, ''));
    // A weapon noun right before another ("laser harpoon"): the last is the gun, this one how it looks.
    const nextSpan = spans.find((o) => o.start >= s.end);
    const nextWords = nextSpan ? flatten(text.slice(nextSpan.start, nextSpan.end)).replace(/'/g, '').trim() : '';
    // A launcher word after it ("shuriken launcher", "rocket launcher") fires it: not a look.
    const beforeArch = !previous && nextSpan !== undefined && /^[\s-]*$/.test(text.slice(s.end, nextSpan.start))
      && archWord(nextWords) && !DELIVERY_HEAD.test(nextWords);
    const isArch = archWord(words) && !beforeArch;
    if (archWord(words) && beforeArch && !s.stat) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `${words.toUpperCase()} LOOK · LOOK ONLY`, kind: 'look' });
      continue;
    }
    let without: Recipe | undefined;
    if (ablations < MAX_ABLATIONS) {
      ablations++;
      const rest = blank(text, s.start, s.end);
      const other = rest.trim() === '' || !/[\p{L}\p{N}]/u.test(rest)
        ? previous ? normalize(previous) : (await read('pistol', {})).recipe
        : (await read(rest, previous ? { previous } : {})).recipe;
      without = other;
    }
    const note = noteFor(notes, words);
    const changed = without !== undefined && playKey(without) !== fullKey;
    if (s.stat === SHAPE) {
      const obj = full.recipe.look.object;
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: obj ? `${obj.toUpperCase()}-SHAPED GUN` : 'HOW IT LOOKS', kind: 'look' });
      continue;
    }
    if (s.stat) {
      const t = (statText.get(`${s.start}:${s.end}`) ?? (without ? changeSummary(without, full.recipe) : 'stat change')).toUpperCase();
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: t });
      if (without) priced.push({ words: typed, became: t, full: full.recipe, without });
      continue;
    }
    if (isArch && !base && !previous) {
      // "laser cannon": a launcher word right after the weapon is the same base, one row ("BASE GUN · LASER CANNON").
      const joined = nextSpan !== undefined && /^[\s-]{0,2}$/.test(text.slice(s.end, nextSpan.start)) && DELIVERY_HEAD.test(nextWords) && archWord(nextWords);
      const typed2 = joined ? text.slice(s.start, nextSpan!.end) : typed;
      const words2 = joined ? flatten(typed2).replace(/'/g, '').trim() : words;
      // A maker's name is said with the kind of gun it is named as ("UZI · SMG"): the house names it generically.
      const titled = words2.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      const kind = genericName(titled) !== titled ? ` · ${genericName(titled).toUpperCase()}` : '';
      base = { words: typed2, became: `BASE GUN · ${words2.toUpperCase()}${kind}` };
      out.push({ text: typed2, start: s.start, end: joined ? nextSpan!.end : s.end, status: 'applied', became: `BASE GUN · ${words2.toUpperCase()}${kind}`, kind: 'damage' });
      if (joined) joinedSpans.add(nextSpan!);
      continue;
    }
    if (changed && STRUCTURE.has(words)) {
      // A joining word ("whose", "if", "then") shapes how the others are read: it is not an idea of its own.
      out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: 'JOINS WORDS' });
      continue;
    }
    // "a wooden spoon that launches soup": with no weapon named, the thing that fires is the gun itself.
    if (!base && !previous && !isArch && new RegExp(`(?:^|\\b(?:a|an|the|my)\\s+)${words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(?:(?:that|which|who)\\s+(?:shoots|fires|throws|launches|spits|lobs|sprays|flings|hurls)|full\\s+of|filled\\s+with)\\b`, 'i').test(flatten(text))
      && !hasWeaponNoun(text) && !full.recipe.look.object) {
      base = { words: typed, became: `BASE GUN · ${words.toUpperCase()}` };
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `${words.toUpperCase()} · THE GUN ITSELF`, kind: 'look' });
      continue;
    }
    if (changed && FIRE_VERBS.has(words) && !DELIVERY_SAID.test(changeSummary(without!, full.recipe))) {
      // "a crossbow that shoots chickens": "shoots" says what follows is fired; the chickens' row says what they are.
      out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: 'SAYS WHAT IT FIRES' });
      continue;
    }
    if (changed && ws.every((w) => MATERIAL_WORDS.has(w)) && sameDoing(without!, full.recipe)) {
      // "plush", "wooden", "glass": what it is made of is its look (the numbers it nudged are the fit's to settle).
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `${words.toUpperCase()} LOOK`, kind: 'look' });
      continue;
    }
    if (changed) {
      const summary = changeSummary(without!, full.recipe, words);
      // A colour word whose only change is too small to name is the colour it is.
      const became = summary === 'SMALL CHANGE' && ws.some((w) => COLOUR_WORDS.has(w)) ? 'COLOUR' : summary;
      const guess = note?.guess === true;
      out.push({ text: typed, start: s.start, end: s.end, status: guess ? 'applied' : 'applied', became: guess ? `${became} (guess)` : became });
      if (guess) out[out.length - 1]!.status = 'guess';
      priced.push({ words: typed, became, full: full.recipe, without: without! });
      continue;
    }
    // "invisible": the gun is hard to see (look only).
    if (without && !without.look.faint && full.recipe.look.faint && /^(?:invisible|transparent)$/.test(words)) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `${words.toUpperCase()} · GUN HARD TO SEE · LOOK ONLY`, kind: 'look' });
      continue;
    }
    if (without && shapeKey(without) !== shapeKey(full.recipe)) {
      // A thing that is the gun and fires the shots, with no weapon noun, is the base ("toaster (base)").
      if (full.recipe.look.object && without.look.object !== full.recipe.look.object && !base && !previous
        && new RegExp(`\\b${words}\\s+(?:that|which|who)\\s+(?:shoots|fires|throws|launches|spits|lobs|sprays)\\b`, 'i').test(flatten(text))) {
        base = { words: typed, became: 'BASE GUN · THE THING' };
      }
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: shapeSummary(without, full.recipe), kind: 'look' });
      continue;
    }
    if (without && colourKey(without) !== colourKey(full.recipe) && ws.some((w) => COLOUR_WORDS.has(w))) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: 'COLOUR', kind: 'look' });
      continue;
    }
    // A word that only changed how the gun looks ("cursed": a dark finish) says so.
    if (without && colourKey(without) !== colourKey(full.recipe) && ws.length === 1 && !FILLER.has(words) && !SOFT_FILLER.has(words) && known(words)
      && full.recipe.look.name.toLowerCase().split(/[\s-]+/).includes(words)) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied', became: `${words.toUpperCase()} LOOK`, kind: 'look' });
      continue;
    }
    if (FILLER.has(words) || SOFT_FILLER.has(words)) {
      out.push({ text: typed, start: s.start, end: s.end, status: 'filler', became: '' });
      continue;
    }
    // Only the name carries it ("a toaster that shoots bagels": the bagels are shot, the toaster names the gun).
    const inName = (r: Recipe) => r.look.name.toLowerCase().split(/[\s-]+/);
    if (without && !isArch && !ws.every((w) => known(w)) && ws.some((w) => inName(full.recipe).includes(w) || inName(full.recipe).includes(w.replace(/s$/, '')))
      && !ws.some((w) => inName(without!).includes(w) || inName(without!).includes(w.replace(/s$/, '')))) {
      // With no weapon noun, the thing that fires the shots is the gun itself ("toaster (base)").
      const fires = new RegExp(`\\b${words}\\s+(?:that|which|who)\\s+(?:shoots|fires|throws|launches|spits|lobs|sprays)\\b`, 'i').test(flatten(text));
      if (fires && !base && !previous) base = { words: typed, became: 'BASE GUN · THE THING' };
      out.push({ text: typed, start: s.start, end: s.end, status: 'applied',
        became: fires ? `THE GUN ITSELF · NAME · ${full.recipe.look.name}` : `NAME ONLY · ${full.recipe.look.name}`, kind: 'look' });
      continue;
    }
    const knows = ws.every((w) => known(w));
    if (note && !note.guess) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: `READ AS ${note.to.toUpperCase()}` });
    else if (knows && FIRE_VERBS.has(words)) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: 'SAYS WHAT IT FIRES' });
    else if (knows) out.push({ text: typed, start: s.start, end: s.end, status: 'merged', became: ALREADY });
    else out.push({ text: typed, start: s.start, end: s.end, status: 'unknown', became: `NOT BUILT · ${words.toUpperCase()}` });
  }
  // Neighbouring words that did the very same thing ("orbiting knives": a ring of blades) are one row, one price.
  for (let i = out.length - 2; i >= 0; i--) {
    const a = out[i]!;
    const b = out[i + 1]!;
    if (a.status !== 'applied' || b.status !== 'applied' || a.became !== b.became || /^BASE GUN\b/.test(a.became) || text.slice(a.end, b.start).trim() !== '') continue;
    const pa = priced.findIndex((p) => p.words === a.text);
    const pb = priced.findIndex((p) => p.words === b.text);
    const words = text.slice(a.start, b.end);
    out.splice(i, 2, { ...a, text: words, end: b.end });
    if (pa >= 0) priced[pa] = { ...priced[pa]!, words };
    if (pb >= 0) priced.splice(pb, 1);
  }
  // No weapon noun: the thing the gun is or shoots ("a toaster", "a pet dog") is the base gun, not an extra.
  if (!base && !previous) {
    // What it fires first ("TROMBONE SHOT"), never a count of barrels.
    const thingAt = priced.findIndex((p) => /\bSHOT\b/.test(p.became) && !/\bBARRELS?\b/.test(p.became));
    const at = thingAt >= 0 ? thingAt : priced.findIndex((p) => /\b(?:SHOT|SINGLE SHOTS|STREAM|SPREAD|BEAM|THROWN|MELEE|SUMMON\w*)\b/.test(p.became) && !/\bBARRELS?\b/.test(p.became));
    if (at >= 0) {
      const p = priced.splice(at, 1)[0]!;
      base = { words: p.words, became: `BASE GUN · ${p.became}` };
    }
  }
  // Known words that each look redundant alone may say the same thing ("cursed" and "hurts me"): read again
  // without both, and if that changes the gun they are one item together.
  const redundant = out.map((x, i) => [x, i] as const).filter(([x]) => x.status === 'merged' && x.became === ALREADY);
  for (let a = 0; a < redundant.length && ablations < MAX_ABLATIONS + 6; a++) {
    for (let b = a + 1; b < redundant.length && ablations < MAX_ABLATIONS + 6; b++) {
      const [x] = redundant[a]!;
      const [y] = redundant[b]!;
      if (x.status !== 'merged' || y.status !== 'merged') continue;
      ablations++;
      const rest = blank(blank(text, x.start, x.end), y.start, y.end);
      const without = /[\p{L}\p{N}]/u.test(rest) ? (await read(rest, previous ? { previous } : {})).recipe : previous ? normalize(previous) : (await read('pistol', {})).recipe;
      if (playKey(without) === fullKey) continue;
      const became = changeSummary(without, full.recipe);
      const words = `${x.text} + ${y.text}`;
      x.status = 'applied'; x.became = `${became} · WITH ${y.text.toUpperCase()}`;
      y.status = 'applied'; y.became = `${became} · WITH ${x.text.toUpperCase()}`;
      priced.push({ words, became, full: full.recipe, without });
    }
  }
  // A known word that still reads as said already, though no other row says its idea and the gun does not
  // carry what it builds alone ("laser" on a sniper, "never" with nothing after it): NOT BUILT, said so.
  if (!previous) {
    let plainGun: Recipe | undefined;
    for (const x of out) {
      if (x.status !== 'merged' || x.became !== ALREADY || ablations >= MAX_ABLATIONS + 14) continue;
      const w = flatten(x.text).replace(/'/g, '').toLowerCase().trim();
      if (BENIGN.test(w) || FILLER.has(w) || SOFT_FILLER.has(w) || STRUCTURE.has(w)) continue;
      // A doing word after "that"/"and" ("that scratches", "and stuns") says how a thing already built acts.
      const before = flatten(text.slice(0, x.start)).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).at(-1) ?? '';
      if (/^(?:that|which|who|and|to|also|it|then|they|he|she)$/.test(before) && !NEGATING.test(w)) continue;
      // A word right before the weapon it describes ("robot turret") is that weapon's.
      const next = out.find((o) => o.start >= x.end && o.status !== 'filler');
      if (next && (/^BASE GUN\b/.test(next.became) || base?.words === next.text) && text.slice(x.end, next.start).trim() === '') continue;
      const stem = w.slice(0, Math.max(3, Math.min(5, w.length - 1)));
      if (out.some((o) => o !== x && o.status !== 'filler' && o.status !== 'unknown' && (o.text.toLowerCase().includes(stem) || o.became.toLowerCase().includes(stem)))) continue;
      ablations++;
      plainGun ??= normalize((await read('gun', {})).recipe);
      const alone = normalize((await read(w, {})).recipe);
      if (playKey(alone) !== playKey(plainGun) && carries(full.recipe, alone, plainGun)) continue;
      if (playKey(alone) === playKey(plainGun) && shapeKey(alone) === shapeKey(plainGun) && !NEGATING.test(w)) {
        // Alone it only names or tints the gun ("doom"): a look, when the gun's name carries it.
        if (full.recipe.look.name.toLowerCase().split(/[\s-]+/).includes(w)) { x.status = 'applied'; x.became = `${w.toUpperCase()} LOOK`; x.kind = 'look'; }
        continue;
      }
      x.status = 'unknown';
      x.became = `NOT BUILT · ${w.toUpperCase()}`;
    }
  }
  // Kinds for the spans that were priced.
  const budget = priceItems(full.recipe, previous ? { words: normalize(previous).look.name, became: 'GUN BEFORE' }
    : base ?? { words: baseWords(full.recipe), became: 'BASE GUN' }, priced);
  for (const sp of out) {
    if (sp.status !== 'applied' && sp.status !== 'guess') continue;
    const it = budget.items.find((x) => !x.base && (x.words === sp.text || x.words.split(' + ').includes(sp.text)));
    if (it && sp.status === 'guess') it.guess = true;
    if (it) sp.kind = it.kind;
    else if (!sp.kind) sp.kind = 'look';
  }
  // "pulls then flings": "then" orders the effects; the rules run in the order typed.
  if (full.recipe.rules.length >= 2) {
    for (const row of out) if (row.status === 'filler' && /^(?:and\s+)?then$/i.test(row.text.trim())) { row.status = 'merged'; row.became = 'ORDERS THEM'; }
  }
  return { readback: out, budget };
}
