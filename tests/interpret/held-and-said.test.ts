// The judge's round: what is typed is built (and drawn), what is not built is said, and edits say what they replaced.
import { thingPalette } from '../../src/interpret/oneeffect';
import { describe, expect, it } from 'vitest';
import { interpret, type InterpretResult } from '../../src/interpret/index';
import type { Recipe } from '../../src/recipe/schema';

async function chain(...steps: string[]): Promise<InterpretResult[]> {
  const out: InterpretResult[] = [];
  let prev: Recipe | undefined;
  for (const s of steps) {
    const r = await interpret(s, prev, {});
    out.push(r);
    prev = r.recipe;
  }
  return out;
}
const said = (r: InterpretResult) => (r.readback ?? []).map((s) => `${s.text}: ${s.status}: ${s.became}`).join(' | ');
const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);

describe('the gun in hand is what was typed', () => {
  it('weapon classes name their frame', async () => {
    const cases: [string, string][] = [['bolt-action rifle', 'bolt'], ['revolver', 'revolver'], ['double barrel shotgun', 'double'],
      ['pump shotgun', 'pump'], ['minigun', 'minigun'], ['rocket launcher', 'launcher'], ['bow', 'bow'], ['crossbow', 'crossbow'],
      ['flamethrower', 'flamer'], ['magic staff', 'staff'], ['wand', 'wand'], ['sniper rifle', 'sniper'], ['assault rifle', 'rifle'], ['smg', 'smg']];
    for (const [t, f] of cases) expect((await chain(t))[0]!.recipe.look.frame, t).toBe(f);
  });

  it('attachments are on the look; object-guns are the object; typed colours are the colours', async () => {
    const [a] = await chain('bolt-action rifle with a scope, a bayonet and a drum mag');
    expect(a!.recipe.look.attach).toEqual(expect.arrayContaining(['scope', 'bayonet', 'drum']));
    // A "duck cannon" shoots ducks from a cannon; a duck-shaped cannon is the duck.
    expect((await chain('duck cannon'))[0]!.recipe.look.object).toBeUndefined();
    expect((await chain('duck-shaped cannon'))[0]!.recipe.look.object).toBe('duck');
    const [p] = await chain('purple pistol');
    expect(p!.recipe.look.paint).toBe(1);
    expect(p!.recipe.look.primary).toBe('#8b3dff');
  });

  it('"3 more barrels" adds three, said as one row; purple and silent both apply; a new weapon drops the old count word', async () => {
    const [, more, ps, dbl] = await chain('revolver', '3 more barrels', 'make it purple and silent', 'make it a double barrel shotgun');
    expect(more!.recipe.look.barrels).toBe(4);
    expect(more!.recipe.emitter.count).toBe(4);
    expect(more!.readback!.filter((s) => s.status === 'applied')).toHaveLength(1);
    expect(ps!.recipe.look.paint).toBe(1);
    expect(ps!.recipe.look.silent).toBe(1);
    expect(dbl!.recipe.look.name).not.toMatch(/Quad/);
    expect(dbl!.replaced).toContain('revolver');
  });
});

describe('ideas are kept, or said plainly', () => {
  it('typos of known words only; sounds and similes are flavour; aim, jams and heat say not built', async () => {
    const [bees] = await chain('shotgnu taht fires beez');
    expect(bees!.recipe.look.frame).toBe('pump');
    expect(bees!.recipe.projectile.glyph).toBe('🐝');
    expect(said((await chain('pistol that hums a lullaby'))[0]!)).toMatch(/flavour only/i);
    expect(said((await chain('shotgun that kicks like a mule'))[0]!)).toMatch(/flavour only/i);
    expect(said((await chain('rifle that jams if it overheats'))[0]!)).toMatch(/not built/i);
    expect((await chain('pistol that becomes a sniper when I aim'))[0]!.recipe.look.attach).toContain('scope');
  });

  it('sweep findings: whispers is silent, "sounds like" is only a sound, "as fast as" is fast, "six barrel" is barrels, "full of" is what it fires', async () => {
    expect((await chain('gun that whispers'))[0]!.recipe.look.silent).toBe(1);
    const [duck] = await chain('gun that sounds like a duck');
    expect(duck!.recipe.rules).toEqual([]);
    expect(said(duck!)).toMatch(/sounds: merged: flavour only/i);
    const [plain, fast] = [(await chain('gun'))[0]!, (await chain('shoots as fast as a hummingbird'))[0]!];
    expect(fast.recipe.emitter.rate).toBeGreaterThan(plain.recipe.emitter.rate);
    const [six] = await chain('six barrel pistol');
    expect(six!.recipe.look.barrels).toBe(6);
    expect(six!.recipe.projectile.model).toBeUndefined();
    expect(said((await chain('blunderbuss full of nails'))[0]!)).not.toMatch(/guess/);
  });

  it('made-up words build the plain gun: the first tints it, the next is not built, each said', async () => {
    const [r] = await chain('glorptastic zibber');
    expect(r!.recipe.look.name).toBe('Gun');
    expect(r!.recipe.rules).toEqual([]);
    expect(said(r!)).toMatch(/glorptastic: applied: MADE-UP · COLOUR ONLY/);
    expect(said(r!)).toMatch(/zibber: unknown: NOT BUILT · MADE-UP/);
  });

  it('a mirror that reflects bullets sends their shots back; a laser sight helps the aim, it marks nothing', async () => {
    const [m] = await chain('mirror that reflects bullets');
    expect(m!.recipe.emitter.guard).toBe(2);
    expect(kinds(m!.recipe)).not.toContain('ricochet');
    const [l] = await chain('pistol with a laser sight');
    expect(l!.recipe.emitter.aimAssist).toBeGreaterThan(0);
    expect(kinds(l!.recipe)).not.toContain('mark');
  });

  it('no unasked extras: a bow and a crossbow do not pierce, a wand does not home, bees sting without homing', async () => {
    for (const t of ['bow', 'crossbow']) expect((await chain(t))[0]!.recipe.projectile.flight, t).not.toContain('piercing');
    expect((await chain('wand'))[0]!.recipe.projectile.flight).not.toContain('homing');
    const [b] = await chain('shotgun that fires bees');
    expect(b!.recipe.projectile.flight).not.toContain('homing');
    expect(kinds(b!.recipe)).toEqual(['poison']);
  });

  it('an owl on my shoulder is a pet; "then" orders the effects', async () => {
    const [o] = await chain('owl on my shoulder that hoots');
    expect(kinds(o!.recipe)).toContain('summonPet');
    const [t] = await chain('gun that pulls then flings');
    expect(kinds(t!.recipe).indexOf('pull')).toBeLessThan(kinds(t!.recipe).indexOf('push'));
    expect(said(t!)).toMatch(/then: merged: orders them/i);
  });
});

describe('edits say what they replaced; undo is exact', () => {
  it('make it a sniper replaces the revolver and its bees, and says so; undo brings it all back', async () => {
    const [a, b, c] = await chain('revolver that fires homing poison bees', 'make it a sniper', 'undo');
    expect(b!.replaced).toEqual(expect.arrayContaining(['revolver', 'bees', 'homing', 'poison']));
    expect(said(b!)).toMatch(/replaced revolver/i);
    expect(c!.recipe.look.name).toBe(a!.recipe.look.name);
    expect(c!.recipe.rules).toEqual(a!.recipe.rules);
  });

  it('a typed colour stays through later edits; a new weapon is named for what was typed', async () => {
    const [, red, burn] = await chain('pistol', 'make it red', 'shots burn');
    expect(burn!.recipe.look.primary).toBe(red!.recipe.look.primary);
    const [, , xbow] = await chain('bow', 'arrows catch fire', 'make it a crossbow');
    // Named for the new weapon; the old gun's other words go, the word for the fire it keeps stays.
    expect(xbow!.recipe.look.name).toMatch(/^(?:Burning )?Crossbow$/);
  });

  it('"shots bounce twice" adds bouncing and nothing else', async () => {
    const [p, b] = await chain('pistol', 'shots bounce twice');
    expect(b!.recipe.projectile.bounces).toBe(2);
    expect(b!.recipe.rules.length).toBe(p!.recipe.rules.length);
  });
});

describe('orbiters and areas are the things named', () => {
  it('N blades, fireballs, boomerangs and saw blades orbit as themselves, named for them, with nothing unasked', async () => {
    const cases: [string, string, string][] = [['blades that orbit me', 'blade', 'Orbiting Blades'], ['three fireballs circling me', 'fireball', 'Orbiting Fireballs'],
      ['orbiting saw blades', 'saw', 'Orbiting Saw Blades'], ['a boomerang that circles around me', 'boomerang', 'Orbiting Boomerangs'], ['shields orbiting me', 'shield', 'Orbiting Shields']];
    for (const [t, thing, name] of cases) {
      const [r] = await chain(t);
      expect(r!.recipe.projectile.thing, t).toBe(thing);
      expect(r!.recipe.look.name, t).toBe(name);
      expect(r!.recipe.projectile.flight, t).toContain('orbiting');
    }
    expect(kinds((await chain('blades that orbit me'))[0]!.recipe)).not.toContain('burn');
    expect(kinds((await chain('three fireballs circling me'))[0]!.recipe)).not.toContain('explode');
    // Drawn in the boomerang's own colours (the thing's palette: oneeffect.ts thingColours).
    expect((await chain('a boomerang that circles around me'))[0]!.recipe.look.primary).toBe(thingPalette('boomerang')![0]);
  });

  // One obvious effect (owner ruling): a black hole is its lasting pull, and that pull's area is drawn as the black hole.
  it('a black hole says what its area is', async () => {
    for (const t of ['black hole gun', 'shots leave a black hole']) {
      const [r] = await chain(t);
      expect(r!.recipe.rules.some((x) => x.effect.kind === 'pull' && x.effect.thing === 'black hole'), t).toBe(true);
    }
  });
});
