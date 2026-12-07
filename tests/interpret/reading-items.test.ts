// The reading pass, item by item: edits replace what they name (A1-A4), spelling and ordinary guns
// (B5-B6), things with a way of working of their own (B7), laid traps (B8), "X made of Y" (B9),
// conditions (B10), made-up words (B11) and the prices (C12). Each test is the item's proof.
import { describe, expect, it } from 'vitest';
import { budgetForRoom, cost, fitToBudget, utilityShare } from '../../src/balance/budget';
import { calibrate, measure, rangeTargetDps } from '../../src/balance/range';
import { armFor } from '../../src/game/arm';
import { overrideInput } from '../../src/game/tag';
import { interpret } from '../../src/interpret/index';
import { TRADE_RE } from '../../src/interpret/edits';
import { LIMITS, type Recipe } from '../../src/recipe/schema';
import { CHARGE_AUTO_S } from '../../src/recipe/schema';
import { Sim } from '../../src/sim/sim';
import type { FireInput, SimEvent } from '../../src/sim/types';
import { damageAt, MELEE_TEST_M } from './sweep';

const read = async (text: string, prev?: Recipe) => interpret(text, prev, {});
const gun = async (text: string, prev?: Recipe) => (await read(text, prev)).recipe;
const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);
const has = (r: Recipe, trigger: string, kind: string) => r.rules.some((x) => x.trigger === trigger && x.effect.kind === kind);

describe('A1 an edit replaces what it names', () => {
  it('a delivery edit replaces the emitter, not stacks on it', async () => {
    const r = await gun('make it a shotgun', await gun('rocket launcher'));
    expect(r.emitter.kind).toBe('spread');
    expect(r.look.name).toBe('Shotgun');
    const m = await gun('make it a minigun', await gun('freezing shotgun'));
    expect(m.emitter.kind).toBe('single');
    expect(m.emitter.count).toBe(1);
    expect(kinds(m), 'the typed freeze stays').toContain('freeze');
  });

  it('an element edit swaps the element', async () => {
    const base = await gun('freezing shotgun');
    for (const [e, k] of [['make it fire', 'burn'], ['make it electric', 'shock'], ['make it poison', 'poison']] as const) {
      const r = await gun(e, base);
      expect(kinds(r), e).toContain(k);
      expect(kinds(r), e).not.toContain('freeze');
      expect(r.emitter.kind, e).toBe('spread');
    }
  });

  it('"make it a thing" re-themes the gun and keeps the typed mechanics', async () => {
    const base = await gun('shotgun that bounces and freezes');
    const r = await gun('make it a cat', base);
    // Owner ruling (judge round): a plain shotgun made a cat is a fresh cat gun; what was typed (bounce, freeze) stays.
    expect(r.emitter.kind).toBe((await gun('cat')).emitter.kind);
    expect(r.look.name).not.toMatch(/shotgun/i);
    expect(r.projectile.flight).toContain('bouncing');
    expect(kinds(r)).toContain('freeze');
    expect(r.projectile.model).toBeDefined();
    expect(r.look.name).toMatch(/Cat/);
  });
});

describe('A2 these edits work', () => {
  it('size, colour, glow, silent, undo', async () => {
    const base = await gun('pistol');
    const big = await gun('make it bigger', base);
    expect(big.projectile.size).toBeGreaterThan(base.projectile.size);
    expect(big.look.scale).toBeGreaterThan(1);
    const red = await gun('make it red', base);
    expect(red.look.primary).not.toBe(base.look.primary);
    expect((await gun('make it glow', base)).look.glow).toBe(1);
    const quiet = await gun('make it silent', base);
    expect(quiet.look.silent).toBe(1);
    const back = await gun('undo', quiet);
    expect(back.look.silent).toBeUndefined();
  });

  it('remove spread, fewer explosions, remove/less X', async () => {
    const shot = await gun('remove the spread', await gun('freezing shotgun'));
    expect(shot.emitter.count).toBe(1);
    expect(shot.emitter.spreadDeg).toBe(0);
    expect(shot.look.name, 'the name keeps a head').toBe('Freezing Gun');
    const boom = await gun('rocket launcher');
    const fewer = await gun('fewer explosions', boom);
    const p = (r: Recipe) => Math.max(...r.rules.filter((x) => x.effect.kind === 'explode').map((x) => x.effect.power));
    expect(p(fewer)).toBeLessThan(p(boom));
    const none = await gun('remove the explosions', boom);
    expect(kinds(none)).not.toContain('explode');
  });

  it('add a drone, fire three at once', async () => {
    const base = await gun('pistol');
    expect(kinds(await gun('add a drone', base))).toContain('summonDrone');
    const three = await gun('fire three at once', base);
    expect(three.emitter.count).toBe(3);
    expect(three.look.name).toMatch(/Triple/);
  });
});

describe('A3 an edit that changes nothing says so', () => {
  it('"no change: already …"', async () => {
    const red = await gun('make it red', await gun('pistol'));
    const again = await read('make it red', red);
    expect(again.noChange).toMatch(/^no change: already /);
    expect((await read('undo', await gun('pistol'))).noChange).toMatch(/^no change/);
  });
});

describe('A4 names follow what was typed', () => {
  it.each([
    ['a black hole', /^Black Hole/], ['snowballs', /^Snowball/], ['rocks', /^Rock/], ['a launcher that shoots rocks', /^Rock Launcher$/],
    ['launcher that shoots snowballs', /^Snowball Launcher$/], ['bees', /Bee/], ['vacuum', /Vacuum/],
  ])('%s → %s', async (t, re) => {
    const n = (await gun(t)).look.name;
    expect(n).toMatch(re);
    expect(n).not.toMatch(/Magnetic|Knockback|Freezing|Cleaver|Burning/);
  });

  it('no word twice, no slang', async () => {
    for (const t of ['bruh gun lol', 'gun gun', 'fire fire gun', 'yeet cannon', 'spicy pit of spice']) {
      const ws = (await gun(t)).look.name.toLowerCase().split(' ');
      expect(new Set(ws).size, t).toBe(ws.length);
      expect(ws, t).not.toContain('bruh');
      expect(ws, t).not.toContain('lol');
    }
  });
});

describe('reported prompts read as written', () => {
  it('enemies drop hearts: a pickup on kill and nothing else', async () => {
    const r = await gun('enemies drop hearts when they die');
    expect(r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)).toEqual(['onKill:dropPickup']);
    expect(r.look.name).toBe('Heart Dropper');
  });
  it('a pet dog that bites is a companion, not a jaw gun', async () => {
    const r = await gun('pet dog that bites enemies');
    expect(kinds(r)).toContain('summonPet');
    expect(r.emitter.kind).not.toBe('melee');
    expect(kinds(r)).not.toContain('mark');
  });
  it('chickens and dogs do not burn', async () => {
    for (const t of ['a gun that shoots chickens', 'dogs']) expect(kinds(await gun(t)), t).not.toContain('burn');
  });
});

describe('B5 spelling', () => {
  it('a typo reads as the weapon; a real word is never turned into another', async () => {
    expect((await gun('shotgnu')).emitter.kind).toBe('spread');
    expect((await gun('shotgnu')).look.name).toBe('Shotgun');
    for (const t of ['near', 'last', 'philosophy', 'unread']) {
      const notes = (await read(`pistol ${t}`)).readNotes.join(' ');
      // A spelling fix reads "shotgnu → shotgun"; a guess at meaning is marked "(guess)".
      expect(notes, t).not.toMatch(new RegExp(`\\b${t} → \\w+(?!.*guess)(?:,|$)`));
    }
  });
});

describe('B6 ordinary guns stay ordinary', () => {
  it('an SMG that sprays fires fast; a sniper is sane; a flamethrower streams; a heavy minigun is a minigun', async () => {
    const smg = await gun('smg that sprays');
    expect(smg.emitter.rate).toBeGreaterThanOrEqual(10);
    expect(smg.emitter.count).toBe(1);
    const sn = await gun('sniper');
    expect(sn.emitter.rate).toBeLessThanOrEqual(1.5);
    expect(sn.projectile.damage).toBeGreaterThan(30);
    expect((await gun('flamethrower')).emitter.kind).toBe('stream');
    const hm = await gun('heavy minigun');
    expect(hm.cls).toBe('minigun');
    expect(hm.emitter.rate).toBeGreaterThanOrEqual(10);
  });

  it('"charges for one second" is 1 s', async () => {
    expect((await gun('railgun that charges for one second')).emitter.chargeS).toBe(1);
  });
});

describe('B7 never a letter: each thing has its own look and behaviour', () => {
  const THINGS = ['vomit', 'hair dryer', 'airhorn', 'traps', 'giant squid', 'fire extinguisher', 'garden hose', 'nerf', 'web shooter', 'pigeons',
    'bees', 'a fish made of bees', 'water balloon', 'rain', 'weather', 'dragon', 'baseball bat', 'soda can', 'stapler', 'fidget spinner',
    'zombie hand', 'spinning top', 'sand'];
  it.each(THINGS)('%s', async (t) => {
    const r = await gun(t);
    expect(r.projectile.shape === 'glyph' && /^\p{Lu}$/u.test(r.projectile.glyph), 'a letter glyph').toBe(false);
    expect(r.projectile.model ?? (r.projectile.glyph !== '' ? r.projectile.glyph : undefined), 'a descriptor').toBeDefined();
    const plain = r.rules.length === 0 && r.projectile.flight.every((f) => f === 'straight') && r.emitter.kind === 'single';
    expect(plain, 'a behaviour of its own').toBe(false);
  });

  it('the behaviours are not all one', async () => {
    const keys = new Set<string>();
    for (const t of THINGS) {
      const r = await gun(t);
      keys.add(`${r.emitter.kind}|${r.projectile.flight.join('+')}|${kinds(r).join('+')}`);
    }
    expect(keys.size).toBeGreaterThanOrEqual(20);
  });
});

describe('B8 a trap is a laid trap', () => {
  it.each(['traps', 'landmine', 'bear trap', 'tripwire', 'banana peel trap', 'spike pit', 'lego'])('%s: Emitter.trap, a card that says so', async (t) => {
    const r = await gun(t);
    expect(r.emitter.trap).toBe(1);
    expect(r.description.toLowerCase()).toMatch(/trap|laid|lays|sets|floor/);
  });

  it('a gun that is not a trap never claims one', async () => {
    for (const t of ['pistol that traps enemies', 'shotgun', 'freeze ray']) {
      const r = await gun(t);
      expect(r.emitter.trap ?? 0, t).toBe(0);
    }
  });
});

describe('B9 "X made of Y" and long sentences', () => {
  it('a sword made of ice freezes and does not burn', async () => {
    for (const t of ['sword made of ice', 'ice sword']) {
      const r = await gun(t);
      expect(kinds(r), t).toContain('freeze');
      expect(kinds(r), t).not.toContain('burn');
    }
  });

  it('a long sentence keeps every clause', async () => {
    const r = await gun('a shotgun that freezes enemies, bounces off walls, heals me on kill and explodes when it lands');
    expect(r.emitter.kind).toBe('spread');
    expect(kinds(r)).toContain('freeze');
    expect(r.projectile.flight).toContain('bouncing');
    expect(has(r, 'onKill', 'heal')).toBe(true);
    expect(kinds(r)).toContain('explode');
  });
});

describe('B10 conditions', () => {
  it.each([
    ['pistol that explodes on headshot', (r: Recipe) => has(r, 'onHeadshot', 'explode')],
    ['shockwave when i slide', (r: Recipe) => r.rules.some((x) => x.trigger === 'onSlide')],
    ['shockwave when i land', (r: Recipe) => r.rules.some((x) => x.trigger === 'onLand')],
    ['pistol that fires super fast', (r: Recipe) => r.emitter.rate >= 10],
    ['pistol that never needs reloading', (r: Recipe) => has(r, 'always', 'ammoRefill') && r.emitter.magazine === LIMITS.magazine[1]],
    ['shoots around corners', (r: Recipe) => r.projectile.flight.includes('homing')],
    ['explodes when i double jump', (r: Recipe) => kinds(r).includes('jumpBoost') && r.rules.some((x) => x.effect.kind === 'explode' && x.trigger !== 'onHit')],
  ])('%s', async (t, ok) => {
    expect(ok(await gun(t))).toBe(true);
  });
});

describe('B11 made-up words', () => {
  const MADE_UP = ['blorp', 'zindle', 'quaxor', 'flimbo', 'snarfle', 'grubnik', 'wozzle', 'vexmo', 'skronk', 'yabbit', 'murfle', 'glimbo',
    'frizzop', 'brontle', 'quibbo', 'zorpin', 'splonk', 'nimbex', 'klarf', 'thwizzle', 'droobly', 'fennix', 'squanch', 'blivet', 'yonk',
    'plorkus', 'gribble', 'snozzle', 'vorpix', 'twindle'];
  it('30 made-up words: an honest note each; each builds the plain gun, never named for it, no effect, in at least 20 tints', async () => {
    expect(MADE_UP).toHaveLength(30);
    const tints = new Set<string>();
    let honest = 0;
    for (const w of MADE_UP) {
      const res = await read(w);
      const r = res.recipe;
      if (!res.readNotes.some((n) => n.includes(`'${w}' is made up`))) continue; // read as a real word after all ("gribble")
      honest++;
      // The owner: a made-up word never replaces the gun or its name and never adds an effect.
      expect(r.look.name.toLowerCase(), w).not.toContain(w);
      expect(r.rules, w).toEqual([]);
      expect(r.emitter.kind, w).toBe('single');
      expect(r.projectile.flight, w).toEqual(['straight']);
      tints.add(r.look.primary);
    }
    expect(honest).toBeGreaterThanOrEqual(25);
    expect(tints.size).toBeGreaterThanOrEqual(20);
  });
});

describe('C12 prices', () => {
  const room1 = budgetForRoom(1);
  it('an extra life, heals, refills, infinite ammo and a jetpack are not free', async () => {
    const bare = cost(await gun('pistol'));
    for (const t of ['pistol that gives me an extra life', 'pistol that heals me on kill', 'pistol that never needs reloading', 'pistol with a jetpack']) {
      const r = await gun(t);
      expect(cost(r) - bare, t).toBeGreaterThan(0.2 * bare);
      expect(fitToBudget(r, room1).projectile.damage, t).toBeLessThan(fitToBudget(await gun('pistol'), room1).projectile.damage);
    }
  });

  it('a burn keeps a floor of power when fitted to room 1', async () => {
    const f = fitToBudget(await gun('pistol that burns'), room1);
    expect(f.rules.find((x) => x.effect.kind === 'burn')!.effect.power).toBeGreaterThanOrEqual(0.3);
  });

  it('at most one confetti rule, and none on a gun that is not silly', async () => {
    for (const t of ['party popper', 'confetti gun that explodes', 'balloon gun', 'fireworks launcher']) {
      expect(kinds(await gun(t)).filter((k) => k === 'confetti').length, t).toBeLessThanOrEqual(1);
    }
    for (const t of ['rocket launcher', 'sniper', 'pistol that explodes']) expect(kinds(await gun(t)), t).not.toContain('confetti');
  });

  it('a charge fires by itself after at most CHARGE_AUTO_S, and the card says hold to charge', async () => {
    const r = await gun('railgun that charges for one second');
    expect(r.emitter.chargeS).toBeLessThanOrEqual(CHARGE_AUTO_S);
    expect(r.description.toLowerCase()).toMatch(/hold/);
  });

  it('melee damages a dummy and spends no ammo', async () => {
    const bat = armFor(await gun('baseball bat'), room1, fitToBudget);
    expect(bat.emitter.kind).toBe('melee');
    expect(damageAt(bat, MELEE_TEST_M)).toBeGreaterThan(0);
    const s = new Sim({ seed: 1, bounds: { min: [-20, 0, -20], max: [20, 10, 20] }, solids: [] });
    s.setRecipe(bat);
    const ammo = s.ammo;
    const hold: FireInput = { held: true, pressed: true, reload: false };
    for (let i = 0; i < 120; i++) s.step(hold);
    expect(s.ammo).toBe(ammo);
  });

  it('debug: killAll clears dummies (Sim.killEnemies with dummies), input({ads:true}) aims down sights', () => {
    const s = new Sim({ seed: 1, bounds: { min: [-20, 0, -20], max: [20, 10, 20] }, solids: [] });
    s.addTarget({ kind: 'dummy', pos: [0, 1, -5] });
    s.addTarget({ kind: 'dummy', pos: [2, 1, -5] });
    const ev: SimEvent[] = [];
    expect(s.killEnemies(ev, true)).toBe(2);
    expect(s.targets.filter((t) => t.alive)).toHaveLength(0);
    const f: FireInput = { held: false, pressed: false, reload: false };
    overrideInput({ ads: true }, { fwd: 0, right: 0, jump: false, crouch: false, dash: false, sprint: false } as never, f, false);
    expect(f.ads).toBe(true);
  });
});

describe('D edits never weaken the gun unless the player asked for a trade', () => {
  const BASES = ['pistol', 'shotgun', 'rocket launcher', 'sniper', 'smg', 'flamethrower', 'freezing shotgun', 'bees', 'hair dryer', 'katana',
    'railgun', 'minigun', 'bow', 'crossbow', 'laser', 'grenade launcher', 'a black hole', 'snowballs', 'water balloon', 'boomerang',
    'garden hose', 'burst rifle', 'poison darts', 'lightning gun', 'nerf', 'magic wand', 'spinning top', 'rain', 'stapler', 'landmine'];
  const EDITS = ['make it bigger', 'make it red', 'make it glow', 'make it silent', 'add a drone', 'fire three at once', 'make it fire',
    'make it bounce', 'make it a cat', 'make it explode'];
  it('300 pairs: armed, the edited gun keeps its dps (within the calibration band) or gains utility', async () => {
    const budget = budgetForRoom(3);
    const pairs: string[] = [];
    const weaker: string[] = [];
    for (const b of BASES) {
      const before = await gun(b);
      const armedBefore = armFor(before, budget, calibrate);
      // Against the dps each gun is aimed at on the range (a homing gun's is lower: range.HOMING_SEEN).
      const dpsBefore = measure(armedBefore).dps / rangeTargetDps(before, budget);
      for (const e of EDITS) {
        pairs.push(`${b} + ${e}`);
        if (TRADE_RE.test(e)) continue;
        const typed = await gun(e, before);
        const after = armFor(typed, budget, calibrate);
        const dps = measure(after).dps / rangeTargetDps(typed, budget);
        // Arming calibrates every gun to the room's dps target within ±25% (scripts/bulk-range.ts): an edit
        // weakens the gun when its armed dps falls out of that band below the old one and it gained no utility.
        const kept = dps >= 0.75 * dpsBefore || utilityShare(after) > utilityShare(armedBefore);
        if (!kept) weaker.push(`${b} + ${e}: ${dpsBefore.toFixed(2)} → ${dps.toFixed(2)} of target`);
      }
    }
    expect(pairs).toHaveLength(300);
    // Calibration lands ~96% of guns inside its band (bulk-range): a pair or two may miss it by chance
    // (a capped charge shot that cannot reach the target). More than 1% is an edit that weakens.
    expect(weaker.length, weaker.join('\n')).toBeLessThanOrEqual(3);
  }, 120_000);
});
