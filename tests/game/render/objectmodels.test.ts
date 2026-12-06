import { describe, expect, it } from 'vitest';
import { OBJECT_MODELS, OBJECTS, typedObject } from '../../../src/game/render/objectmodels';
import { findShotModel, MAX_PARTS } from '../../../src/game/render/shotmodels';
import { companionVariant, COMPANION_MODELS } from '../../../src/game/render/critters';
import { companionHold, gunFamily } from '../../../src/game/render/gunfamily';
import '../../../src/game/render/holdfamilies';
import { tripwirePairs, TRIPWIRE_SPAN_M } from '../../../src/game/render/traps3d';
import { puffCentreFade, PUFF_CENTRE_HOLD_S, PUFF_CENTRE_MIN, PUFF_CENTRE_RAD } from '../../../src/game/render/feel';
import { STARTER, type Emitter, type Look, type Recipe } from '../../../src/recipe/schema';

describe('typed object models', () => {
  it('every object model fits the unit sphere in at most MAX_PARTS parts', () => {
    for (const [id, m] of Object.entries(OBJECT_MODELS)) {
      expect(m.parts.length, id).toBeLessThanOrEqual(MAX_PARTS);
      for (const p of m.parts) {
        const r = Math.hypot(p.x ?? 0, p.y ?? 0, p.z ?? 0) + Math.max(p.w, p.h, p.d) / 2;
        expect(r, `${id} ${p.s}`).toBeLessThanOrEqual(1.6);
      }
    }
  });

  it('each object has its noun keys, and a wasp is not a bee', () => {
    expect(findShotModel('wasp')).toBe(OBJECT_MODELS.wasp);
    expect(findShotModel('hornet')).toBe(OBJECT_MODELS.wasp);
    expect(findShotModel('bee')).toBeDefined();
    expect(findShotModel('bee')).not.toBe(OBJECT_MODELS.wasp);
    expect(findShotModel('🌭')).toBe(OBJECT_MODELS.hotDog);
    expect(findShotModel('nuke')).toBe(OBJECT_MODELS.nuke);
    expect(OBJECTS.map((o) => o.id)).toEqual(expect.arrayContaining(['anvil', 'sock', 'stapler', 'soda', 'cactus', 'spaghetti', 'trombone', 'lavalamp', 'hotdog', 'wasp', 'yoyo']));
  });

  it('a tool is held and shoots its own ammo; launch words make it the shot', () => {
    const stapler = typedObject('stapler');
    expect(stapler?.id).toBe('stapler');
    expect(stapler?.body).toBe(OBJECT_MODELS.stapler);
    expect(stapler?.shot).toBe(OBJECT_MODELS.staple);
    const launched = typedObject('stapler launcher');
    expect(launched?.body).toBeNull();
    expect(launched?.shot).toBe(OBJECT_MODELS.stapler);
    expect(typedObject('a gun that shoots socks')?.shot).toBe(OBJECT_MODELS.sock);
  });

  it('the interpreted thing wins, and plain guns have no object', () => {
    expect(typedObject('nuke launcher', 'Nuke Launcher', 'nuke')?.shot).toBe(OBJECT_MODELS.nuke);
    expect(typedObject(undefined, 'Hornet Cannon', 'wasp')?.shot).toBe(OBJECT_MODELS.wasp);
    expect(typedObject('pistol')).toBeNull();
    expect(typedObject('assault rifle', 'Assault Rifle')).toBeNull();
  });

  it('a nuke is metal, never goo', () => {
    expect(OBJECT_MODELS.nuke.matter?.material).toBe('metal');
  });
});

describe('companions', () => {
  it('maps the named creature to its model', () => {
    expect(companionVariant('pet', '', 'golden retriever')).toBe('pet:retriever');
    expect(companionVariant('pet', '', 'shark')).toBe('pet:shark');
    expect(companionVariant('pet', '', 'wolf')).toBe('pet:wolf');
    expect(companionVariant('pet', '', 'cat')).toBe('pet:cat');
    expect(companionVariant('pet', 'pet dog', '')).toBe('pet:dog');
    expect(companionVariant('pet', 'hot dog gun', '')).toBe('pet');
    expect(companionVariant('drone', 'drone', '')).toBe('drone');
    for (const k of ['pet:dog', 'pet:retriever', 'pet:shark', 'pet:wolf', 'pet:cat']) expect(COMPANION_MODELS.has(k), k).toBe(true);
  });

  const summon = (kind: string): Pick<Recipe, 'rules'> => ({ rules: [{ trigger: 'onRoomStart', everyS: 0, effect: { kind: kind as never, power: 1, radius: 0, durationS: 0, count: 1 } }] });
  const look = (name: string, hold?: string): Look => ({ ...STARTER.look, name, ...(hold ? { hold } : {}) } as Look);
  const em = (e: Partial<Emitter> = {}): Emitter => ({ ...STARTER.emitter, ...e });

  it('the hand holds a whistle for a pet and a remote for a drone or turret', () => {
    expect(companionHold(look('Pet Dog'), summon('summonPet'))).toBe('whistle');
    expect(companionHold(look('Drone'), summon('summonDrone'))).toBe('remote');
    expect(companionHold(look('Turret'), summon('summonTurret'))).toBe('remote');
    expect(companionHold(look('Dog Rifle'), summon('summonPet'))).toBeUndefined();
    expect(companionHold(look('Pet Dog'), { rules: [] })).toBeUndefined();
  });

  it('the concept holds pick their families', () => {
    expect(gunFamily(look('Dog Whistle', 'whistle'), em())).toBe('whistle');
    expect(gunFamily(look('Drone Remote', 'remote'), em())).toBe('remote');
    expect(gunFamily(look('Riot Shield', 'shield'), em())).toBe('shield');
    expect(gunFamily(look('Bear Trap'), em({ trap: 1 } as Partial<Emitter>))).toBe('trap');
  });
});

describe('tripwire', () => {
  it('joins each post to the next laid one within the span', () => {
    const posts = [
      { id: 3, pos: [4, 0, 0] as [number, number, number] },
      { id: 1, pos: [0, 0, 0] as [number, number, number] },
      { id: 2, pos: [2, 0, 0] as [number, number, number] },
      { id: 4, pos: [4 + TRIPWIRE_SPAN_M + 1, 0, 0] as [number, number, number] },
    ];
    expect(tripwirePairs(posts)).toEqual([[1, 2], [2, 3]]);
    expect(tripwirePairs([])).toEqual([]);
  });
});

describe('explosion puffs over the crosshair', () => {
  it('flash at full strength, then thin on the line of sight only', () => {
    expect(puffCentreFade(0, 0)).toBe(1);
    expect(puffCentreFade(0, PUFF_CENTRE_HOLD_S)).toBe(1);
    expect(puffCentreFade(0, 1)).toBeCloseTo(PUFF_CENTRE_MIN);
    expect(puffCentreFade(PUFF_CENTRE_RAD * 2, 1)).toBe(1);
    const mid = puffCentreFade(PUFF_CENTRE_RAD * 1.5, 1);
    expect(mid).toBeGreaterThan(PUFF_CENTRE_MIN);
    expect(mid).toBeLessThan(1);
  });
});

describe('viewmodel centre cover', () => {
  it('a gun in hand keeps its estimated cover of the central region under VIEW_CENTRE_CAP', async () => {
    const THREE = await import('three');
    const { GunView, VIEW_CENTRE_CAP } = await import('../../../src/game/render/gunview');
    const { matchRecipe } = await import('../../../src/interpret/matcher');
    for (const typed of ['shotgun', 'piano launcher', 'pistol']) {
      const r = { ...(await matchRecipe(typed)), typed };
      const v = new GunView(new THREE.PerspectiveCamera(75, 16 / 9, 0.05, 500));
      v.build(r.look, r.emitter, r);
      for (let i = 0; i < 120; i++) v.update(1 / 60, 0, 0);
      expect(v.viewCentre, typed).toBeLessThanOrEqual(VIEW_CENTRE_CAP + 0.01);
    }
  });
});
