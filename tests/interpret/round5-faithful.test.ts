// Round-5 typing judges: gun classes carry their defining rules, companions typed as a new gun,
// specific misses (hot dog, wasps, yo-yo, banana peel vs tripwire, shield, meteor shower, everyday
// objects), crouch and kill-streak triggers, and names that never repeat a word. Each phrase is a test.
import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { normalize, type Recipe } from '../../src/recipe/schema';

const full = async (t: string, prev?: Recipe) => interpret(t, prev, {});
const read = async (t: string, prev?: Recipe) => (await full(t, prev)).recipe;
const kinds = (r: Recipe) => r.rules.map((x) => x.effect.kind);
const said = async (t: string) => ((await full(t)).readback ?? []).map((s) => `${s.text}: ${s.became}`).join(' | ');

describe('gun classes carry their defining rules', () => {
  it('"bolt action rifle": one strong shot, then the bolt is worked (a magazine of 1)', async () => {
    const r = await read('bolt action rifle');
    expect(r.emitter.kind).toBe('single');
    expect(r.emitter.magazine).toBe(1);
    expect(r.projectile.damage).toBeGreaterThanOrEqual(40);
    expect(r.emitter.rate).toBeLessThanOrEqual(1.2);
  });
  it('"bolt action" alone is the same bolt-action gun', async () => {
    const r = await read('bolt action');
    expect(r.emitter.magazine).toBe(1);
    expect(r.projectile.damage).toBeGreaterThanOrEqual(40);
  });
  it('"double barrel": a shotgun with two shells', async () => {
    for (const t of ['double barrel', 'double barrel shotgun', 'double barreled shotgun', 'sawed off shotgun']) {
      const r = await read(t);
      expect(r.emitter.kind, t).toBe('spread');
      expect(r.emitter.magazine, t).toBe(2);
    }
  });
  it('"assault rifle": full auto', async () => {
    for (const t of ['assault rifle', 'ak47', 'm16']) {
      const r = await read(t);
      expect(r.emitter.kind, t).toBe('single');
      expect(r.emitter.rate, t).toBeGreaterThanOrEqual(8);
      expect(r.emitter.magazine, t).toBeGreaterThanOrEqual(25);
    }
  });
  it('"burst rifle" stays a burst', async () => {
    expect((await read('burst rifle')).emitter.kind).toBe('burst');
  });
  it('"katana" / "sword": one strong slash, no fire', async () => {
    for (const t of ['katana', 'sword']) {
      const r = await read(t);
      expect(r.emitter.kind, t).toBe('melee');
      expect(r.emitter.count, t).toBeLessThanOrEqual(3);
      expect(r.emitter.rate, t).toBeLessThanOrEqual(2);
      expect(r.projectile.damage, t).toBeGreaterThanOrEqual(30);
      expect(kinds(r), t).not.toContain('burn');
      expect(r.description, t).not.toMatch(/burn/i);
    }
  });
  it('"revolver": six rounds, harder than a pistol', async () => {
    for (const t of ['revolver', 'six shooter']) {
      const r = await read(t);
      expect(r.emitter.kind, t).toBe('single');
      expect(r.emitter.magazine, t).toBe(6);
      expect(r.projectile.damage, t).toBeGreaterThan((await read('pistol')).projectile.damage);
    }
  });
  it('"pump shotgun": a slow, heavy shotgun, not a shotgun of pumps', async () => {
    const r = await read('pump shotgun');
    expect(r.emitter.kind).toBe('spread');
    expect(r.projectile.model).toBeUndefined();
    expect(r.rules.filter((x) => x.of === 'thing')).toEqual([]);
    expect(r.emitter.rate).toBeLessThan((await read('shotgun')).emitter.rate);
  });
  it('the other classes keep theirs', async () => {
    expect((await read('smg')).emitter.rate).toBeGreaterThanOrEqual(8);
    expect((await read('minigun')).emitter.rate).toBeGreaterThanOrEqual(12);
    expect((await read('sniper')).emitter.magazine).toBeLessThanOrEqual(5);
    expect((await read('crossbow')).emitter.magazine).toBe(1);
    expect((await read('flamethrower')).emitter.kind).toBe('stream');
  });
});

describe('companions typed as a new gun', () => {
  const cases: [string, string, string, string][] = [
    ['pet dog', 'summonPet', 'dog', 'whistle'],
    ['drone', 'summonDrone', 'drone', 'remote'],
    ['turret', 'summonTurret', 'turret', 'remote'],
    ['golden retriever that fetches', 'summonPet', 'golden retriever', 'whistle'],
    ['pet shark', 'summonPet', 'shark', 'whistle'],
    ['a loyal wolf companion', 'summonPet', 'wolf', 'whistle'],
  ];
  for (const [text, kind, creature, hold] of cases) {
    it(`"${text}": a ${creature} that fights for you, called with a ${hold}`, async () => {
      const r = await read(text);
      expect(kinds(r)).toContain(kind);
      expect(r.look.companion).toBe(creature);
      expect(r.look.hold).toBe(hold);
      // Not a gun that shoots the creature.
      expect(r.projectile.shape).not.toBe('glyph');
      expect(r.projectile.model).toBeUndefined();
      expect(r.description.toLowerCase()).toContain(creature.split(' ').at(-1)!);
    });
  }
  it('"golden retriever that fetches": the fetching is honoured', async () => {
    const r = await read('golden retriever that fetches');
    expect(kinds(r)).toContain('magnet');
    expect(await said('golden retriever that fetches')).toMatch(/fetch/);
  });
  it('"shoots dogs" is still a gun that shoots dogs', async () => {
    const r = await read('a gun that shoots dogs');
    expect(r.look.companion).toBeUndefined();
  });
});

describe('specific misses', () => {
  it('"hot dog gun" fires hot dogs, not puppies', async () => {
    for (const t of ['hot dog gun', 'hot dog launcher']) {
      const r = await read(t);
      expect(r.projectile.glyph, t).not.toBe('🐶');
      expect(r.projectile.thing, t).toBe('hot dog');
      expect(r.look.name, t).toMatch(/Hot Dog/);
    }
  });
  it('"wasps" are wasps, not bees', async () => {
    for (const t of ['wasps', 'a gun that shoots wasps', 'wasp gun']) {
      const r = await read(t);
      expect(r.look.name, t).toMatch(/Wasp/);
      expect(r.look.name, t).not.toMatch(/Bee/);
      expect(r.projectile.glyph, t).not.toBe('🐝');
      expect(r.projectile.thing, t).toBe('wasp');
    }
  });
  it('"yo-yo" goes out and comes back, named and drawn as a yo-yo', async () => {
    for (const t of ['yo-yo', 'yoyo', 'yo yo gun']) {
      const r = await read(t);
      expect(r.projectile.flight, t).toContain('boomerang');
      expect(r.look.name, t).toMatch(/Yo-Yo/);
      expect(r.projectile.thing, t).toBe('yo-yo');
    }
  });
  it('"banana peel" (a slip) differs from "tripwire" (a line across the floor)', async () => {
    const peel = await read('banana peel');
    const wire = await read('tripwire');
    expect(peel.emitter.trap).toBe(1);
    expect(wire.emitter.trap).toBe(1);
    // One obvious effect each (owner ruling): both trip enemies over; they differ in what is laid.
    expect(kinds(peel)).toEqual(['knockDown']);
    expect(kinds(wire)).toEqual(['knockDown']);
    expect(peel.description).not.toBe(wire.description);
    // The wire is strung across: a line of posts, wider than a peel.
    expect(wire.emitter.count).toBeGreaterThan(1);
    expect(peel.projectile.thing).toBe('banana peel');
    expect(wire.projectile.thing).toBe('tripwire');
  });
  // Was: an onFire shield rule (an invisible one-hit buff on every swing). Now a held shield (Emitter.guard): raised by aim or crouch.
  it('"shield" is a block: raised, it stops hits from the front; swung, it bashes enemies back', async () => {
    for (const [t, name] of [['shield', 'Shield'], ['riot shield', 'Riot Shield']] as const) {
      const r = await read(t);
      expect(r.emitter.kind, t).toBe('melee');
      expect(r.look.hold, t).toBe('shield');
      expect(r.look.name, t).toBe(name);
      expect(r.emitter.guard, t).toBe(1);
      expect(kinds(r), t).toEqual(['push']);
      expect(r.description, t).toMatch(/hold aim \(right mouse\) or crouch to raise a shield/);
    }
  });
  it('"shield gun" / "gun that shields me" keep the shield effect', async () => {
    expect(kinds(await read('pistol that shields me when I reload'))).toContain('shield');
  });
  it('"meteor shower" rains meteors from above over an area (like the other weather guns)', async () => {
    const r = await read('meteor shower');
    expect(r.projectile.flight).toContain('airdrop');
    expect(r.emitter.count).toBeGreaterThanOrEqual(5);
    expect(r.projectile.thing).toBe('meteor');
    expect(kinds(r)).toContain('explode');
    expect(r.look.name).toBe('Meteor Shower');
  });
  // Each object: its look key and its one obvious effect (any one of those listed).
  const objects: [string, string, string[]][] = [
    ['anvil', 'anvil', ['push', 'knockDown']], ['sock', 'sock', ['repelAura', 'gasCloud']], ['stapler', 'stapler', ['glue']],
    ['soda can', 'soda can', ['explode']], ['cactus', 'cactus', []], ['spaghetti', 'spaghetti', ['slowEnemies']],
    // The owner: a thing brings an effect only when it is obvious (a cactus pricks nothing extra, a trombone makes no one dance).
    ['trombone', 'trombone', []], ['lava lamp', 'lava lamp', ['burn']],
  ];
  for (const [text, thing, effects] of objects) {
    it(`"${text}": drawn as a ${thing}, with its one obvious effect (${effects.join(' or ') || 'none'})`, async () => {
      const r = await read(text);
      expect(r.projectile.thing).toBe(thing);
      if (effects.length === 0) expect(kinds(r).filter((k) => k !== 'push'), kinds(r).join(',')).toEqual([]);
      else expect(kinds(r).some((k) => effects.includes(k)), kinds(r).join(',')).toBe(true);
      const own = new Set(r.rules.filter((x) => x.of === 'thing').map((x) => x.effect.kind));
      expect(own.size).toBeLessThanOrEqual(2);
      expect(r.emitter.kind).not.toBe('melee');
    });
  }
});

describe('crouch and kill-streak triggers', () => {
  it('"explodes when I crouch": onCrouch', async () => {
    const r = await read('pistol that explodes when I crouch');
    expect(r.rules.some((x) => x.trigger === 'onCrouch' && x.effect.kind === 'explode')).toBe(true);
    expect(kinds(r)).not.toContain('lowGravitySelf');
    expect(await said('pistol that explodes when I crouch')).toMatch(/crouch/);
  });
  it('"heals me while crouching": whileCrouching, no "crushing" guess', async () => {
    const r = await read('shotgun that heals me while crouching');
    expect(r.rules.some((x) => x.trigger === 'whileCrouching' && x.effect.kind === 'heal')).toBe(true);
    expect(kinds(r)).not.toContain('explode');
  });
  it('"every 3 kills": onKill every 3rd', async () => {
    const r = await read('smg that shields me every 3 kills');
    const k = r.rules.find((x) => x.trigger === 'onKill' && x.effect.kind === 'shield');
    expect(k?.n).toBe(3);
    expect(r.rules.some((x) => x.trigger === 'onReload')).toBe(false);
  });
  it('"on a kill streak": onKillStreak, nothing guessed from "streak"', async () => {
    const r = await read('rifle that freezes enemies on a kill streak');
    expect(r.rules.some((x) => x.trigger === 'onKillStreak' && x.effect.kind === 'freeze')).toBe(true);
    expect(kinds(r)).not.toContain('fear');
    expect(r.description).toMatch(/kill streak/);
  });
  it('the new triggers survive normalize and an edit', async () => {
    const base = await read('pistol');
    const r = await read('explode when I crouch', base);
    expect(r.rules.some((x) => x.trigger === 'onCrouch')).toBe(true);
    expect(normalize(r).rules.some((x) => x.trigger === 'onCrouch')).toBe(true);
  });
});

describe('names never repeat a word', () => {
  for (const t of ['mighty mighty pistol', 'strong strong gun', 'fire fire fire gun', 'homing homing rockets']) {
    it(`"${t}"`, async () => {
      const ws = (await read(t)).look.name.toLowerCase().split(' ');
      expect(new Set(ws).size).toBe(ws.length);
    });
  }
  it('edits never stack the same word', async () => {
    let r = await read('mighty pistol');
    for (const t of ['make it stronger', 'make it mighty', 'more damage']) {
      r = await read(t, r);
      const ws = r.look.name.toLowerCase().split(' ');
      expect(new Set(ws).size, r.look.name).toBe(ws.length);
    }
  });
  it('no stray verb stays in a made-up name', async () => {
    expect((await read('a pillow that puts enemies to sleep')).look.name).not.toMatch(/Puts/);
    expect((await read('mirror that reflects bullets')).look.name).not.toMatch(/Reflects/);
  });
});

describe('the wide sweep: what was found dropped, each as its own prompt', () => {
  it('"a toaster that shoots flaming bagels": the bagels are shot, the toaster is the gun', async () => {
    const r = await read('a toaster that shoots flaming bagels');
    expect(r.projectile.thing).toBe('bagel');
    expect(r.look.name).toMatch(/Toaster/);
    expect(await said('a toaster that shoots flaming bagels')).toMatch(/toaster: TOASTER-SHAPED GUN/);
  });
  it('"umbrella that shoots rain": rain from an umbrella, named for both', async () => {
    const r = await read('umbrella that shoots rain');
    expect(r.projectile.flight).toContain('airdrop');
    expect(r.look.name).toBe('Rain Umbrella');
  });
  it('"drone that shoots lasers": the drone fights beside you; the remote fires the laser', async () => {
    const r = await read('drone that shoots lasers');
    expect(kinds(r)).toContain('summonDrone');
    expect(r.look.companion).toBe('drone');
    expect(r.emitter.kind).toBe('beam');
  });
  it('"drone gun" is still a gun of homing drones, not a companion', async () => {
    const r = await read('drone gun');
    expect(r.look.companion).toBeUndefined();
    expect(r.projectile.flight).toContain('homing');
  });
  it('"assault rifle with a pet cat": the rifle fires bullets and the cat fights beside it', async () => {
    const r = await read('assault rifle with a pet cat');
    expect(r.look.companion).toBe('cat');
    expect(r.projectile.shape).not.toBe('glyph');
    expect(r.emitter.rate).toBeGreaterThanOrEqual(8);
    expect(r.look.name).toMatch(/Cat/);
  });
  it('companions beside a weapon are companions: not the shot, not an effect, not the weapon\'s shape', async () => {
    const dragon = await read('pistol with a pet dragon');
    expect(dragon.look.companion).toBe('dragon');
    expect(dragon.projectile.thing).toBeUndefined();
    expect(kinds(dragon)).toEqual(['summonPet']);
    expect(dragon.look.name).toBe('Pet Dragon Pistol');
    const drone = await read('pistol with a drone');
    expect(drone.look.companion).toBe('drone');
    expect(kinds(drone)).toContain('summonDrone');
    expect(drone.projectile.flight).not.toContain('homing');
    const dog = await read('katana with a pet dog');
    expect(dog.look.companion).toBe('dog');
    expect(dog.emitter.kind).toBe('melee');
    expect(dog.look.name).toBe('Pet Dog Katana');
    // A homing typed with it stays.
    expect((await read('homing pistol with a drone')).projectile.flight).toContain('homing');
  });
  it('"turret that deploys when I reload" keeps the typed moment', async () => {
    const r = await read('turret that deploys when I reload');
    expect(r.rules.map((x) => `${x.trigger}:${x.effect.kind}`)).toEqual(['onReload:summonTurret']);
  });
  it('"piano dropped from the sky": the strike that falls is the piano', async () => {
    const r = await read('piano dropped from the sky');
    const child = r.rules.find((x) => x.effect.kind === 'spawn')?.effect.child;
    expect(child?.projectile.thing).toBe('piano');
    expect(child?.projectile.flight).toContain('airdrop');
  });
  it('"a shield that burns" is a burning shield; "shield gun" and "enemies drop shields" are not shields held', async () => {
    const r = await read('a shield that burns');
    expect(r.look.hold).toBe('shield');
    expect(kinds(r)).toContain('burn');
    expect((await read('shield gun')).look.hold).not.toBe('shield');
    expect(kinds(await read('enemies drop shields'))).toContain('dropPickup');
  });
  it('"ninja stars" are throwing stars', async () => {
    expect((await read('ninja stars')).emitter.kind).toBe('thrown');
  });
  it('"call it Big Bertha" reads back as the name, not as words', async () => {
    const base = await read('shotgun');
    const out = await full('call it Big Bertha', base);
    expect(out.readback?.map((s) => `${s.text}: ${s.became}`)).toEqual(['call it Big Bertha: NAME · Big Bertha']);
  });
  it('a companion is named only while something summons it', async () => {
    const r = normalize({ ...(await read('pet dog')), rules: [] });
    expect(r.look.companion).toBeUndefined();
  });
  it('"gun that shoots bike pump": "pump" alone is a thing, not the pump shotgun', async () => {
    expect((await read('gun that shoots bike pump')).projectile.thing).toBe('bike pump');
  });
  // Every typed idea is mentioned: nothing in these reads back as "not understood".
  const SWEEP = ['a toaster that shoots flaming bagels', 'crossbow that fires rubber chickens', 'angry bees in a jar',
    'a cursed violin that makes enemies dance', 'glitter cannon', 'a ghost pepper launcher', 'boomerang made of ice', 'umbrella that shoots rain',
    'tornado in a bottle', 'laser cat', 'a pillow that puts enemies to sleep', 'chainsaw', 'piano dropped from the sky', 'black hole grenade',
    'shotgun that heals me when I crouch', 'rifle that gets faster every 5 kills', 'frog that eats enemies', 'bubble wand', 'pet cat that scratches',
    'a disco ball that blinds', 'nail gun', 'time freeze pocket watch', 'bowling ball launcher', 'a flute that charms snakes', 'cheese grater',
    'slingshot with marbles', 'potato cannon', 'frying pan', 'confetti popper', 'lightning staff', 'healing beam', 'a jar of fireflies',
    'pizza cutter frisbee', 'taser', 'harpoon that pulls enemies in', 'drone that shoots lasers', 'a dragon that breathes ice', 'ninja stars',
    'a cloud that rains acid', 'spiky hedgehog launcher', 'flaming pinecones', 'sound cannon', 'a robot turret', 'a sock full of bees',
    'trombone of doom', 'a meteor shower that freezes', 'a tripwire that explodes', 'hot dog launcher that heals', 'wasp nest grenade',
    'a golden retriever that fetches and bites', 'a revolver that ricochets', 'double barrel that sets enemies on fire', 'katana that freezes',
    'bolt action that pierces walls', 'assault rifle with a pet cat', 'a pet dragon', 'yo-yo', 'riot shield', 'anvil cannon', 'soda can grenade'];
  it(`${SWEEP.length} strange prompts: every word reads back as something`, async () => {
    const bad: string[] = [];
    for (const t of SWEEP) {
      // A word that built nothing says so on its own NOT BUILT row ("pizza cutter frisbee": NOT BUILT · FRISBEE).
      for (const s of (await full(t)).readback ?? []) if (s.status === 'unknown' && !/^NOT BUILT · /.test(s.became)) bad.push(`${t}: ${s.text}`);
    }
    expect(bad).toEqual([]);
  }, 120_000);
});
