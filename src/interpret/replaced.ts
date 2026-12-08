// What an edit took away: every idea the gun had before the change that it no longer has (its weapon,
// the thing it shot, a companion, a flight, an effect). "Make it a sniper" replacing a homing poison
// bee revolver is intended (ruling D), and the readback lists exactly what went: "replaced: revolver,
// bees, homing, poison". Pure.

import { normalize, type Recipe } from '../recipe/schema';
import { GLYPHS } from './lexicon';

/** A shot's glyph as the noun it stands for ('🐝' → 'bees'). */
const GLYPH_NOUN = new Map<string, string>();
for (const [noun, g] of Object.entries(GLYPHS)) if (!GLYPH_NOUN.has(g)) GLYPH_NOUN.set(g, noun.endsWith('s') ? noun : `${noun}s`);

const EFFECT_SAID: Record<string, string> = {
  explode: 'explosions', freeze: 'freezing', burn: 'fire', shock: 'shock', pull: 'pull', push: 'knockback', split: 'splitting',
  teleport: 'teleport', heal: 'healing', shield: 'shield', zone: 'zone', charm: 'charm', leech: 'lifesteal', mark: 'marking',
  ricochet: 'ricochet', poison: 'poison', critter: 'critters', summonPet: 'pet', summonDrone: 'drone', summonTurret: 'turret',
  summonOrbs: 'orbs', summonDecoy: 'decoy', glue: 'glue', blind: 'blinding', gasCloud: 'gas cloud', puddle: 'puddle', shatter: 'shatter',
  slowTime: 'slow time', shrink: 'shrinking', grow: 'growing', confetti: 'confetti', knockDown: 'knock down', repelAura: 'repel',
  slam: 'slam', eat: 'eating', damageBoost: 'damage boost', rateBoost: 'rate boost', spawn: 'spawned shots', fear: 'fear',
  launchEnemy: 'launch', yank: 'yank', slowEnemies: 'slow', polymorph: 'polymorph', stunDance: 'dance',
};
const FLIGHT_SAID: Record<string, string> = {
  homing: 'homing', bouncing: 'bouncing', orbiting: 'orbiting', boomerang: 'boomerang', piercing: 'piercing', sticky: 'sticky',
  phasing: 'through walls', accelerating: 'speeding up', airdrop: 'airdrop', sliding: 'sliding',
};

/** The ideas a recipe has, as the player would name them. */
function ideas(r: Recipe): string[] {
  const out: string[] = [];
  const name = r.look.name.toLowerCase();
  if (r.look.frame) out.push(r.look.frame === 'double' ? 'double barrel' : r.look.frame === 'bolt' ? 'bolt-action rifle' : r.look.frame === 'flamer' ? 'flamethrower' : r.look.frame);
  else if (r.cls && name.includes(r.cls)) out.push(r.cls);
  if (r.look.object) out.push(r.look.object);
  // The thing as the player says it, plural when its shot is drawn as one of many ("bees").
  const many = r.projectile.glyph ? GLYPH_NOUN.get(r.projectile.glyph) : undefined;
  if (r.projectile.thing) out.push(many && many.replace(/s$/, '') === r.projectile.thing ? many : r.projectile.thing);
  else if (r.projectile.glyph && GLYPH_NOUN.has(r.projectile.glyph)) out.push(GLYPH_NOUN.get(r.projectile.glyph)!);
  if (r.look.companion) out.push(r.look.companion);
  for (const f of r.projectile.flight) if (FLIGHT_SAID[f]) out.push(FLIGHT_SAID[f]!);
  for (const x of r.rules) {
    const s = EFFECT_SAID[x.effect.kind];
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

/** What `before` had that `after` lost, in the player's words (empty when nothing went). */
export function lostIdeas(beforeIn: Recipe, afterIn: Recipe): string[] {
  const before = ideas(normalize(beforeIn));
  const after = new Set(ideas(normalize(afterIn)));
  return before.filter((x) => !after.has(x));
}

/** Name words that came from an idea that is gone ("Poison Sniper" after the poison went → "Sniper"). */
export function nameWithout(name: string, lost: readonly string[]): string {
  if (lost.length === 0) return name;
  const stems = lost.flatMap((x) => x.toLowerCase().split(/\s+/)).map((w) => w.replace(/(?:ing|s)$/, '').slice(0, 4)).filter((w) => w.length >= 3);
  const ws = name.split(/\s+/);
  const kept = ws.filter((w, i) => i === ws.length - 1 || !stems.some((st) => w.toLowerCase().startsWith(st)));
  return kept.join(' ') || name;
}
