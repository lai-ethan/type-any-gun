// The concept engine's look, drawn: model descriptors become payload models, hold words pick the
// hold family, trail and impact flavours ride on the model's matter.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GunView, HELD_SIZE } from '../../../src/game/render/gunview';
import { FLAVOUR_TRAILS, IMPACT_LANDING, descriptorModel, drawsModel, recipeModel } from '../../../src/game/render/conceptlook';
import { landingOf, type Landing } from '../../../src/game/render/matterfx';
import { shotLook } from '../../../src/game/render/shotstyle';
import { gunFamily } from '../../../src/game/render/gunfamily';
import '../../../src/game/render/holdfamilies';
import '../../../src/game/render/shotmodeltable';
import { HELD_PAYLOAD, HOLD_FAMILY } from '../../../src/game/render/holdfamilies';
import { gunLayout } from '../../../src/game/render/gunparts';
import { matchRecipe } from '../../../src/interpret/matcher';
import { STARTER, type Recipe } from '../../../src/recipe/schema';

const withModel = (model: string, look: Partial<Recipe['look']> = {}): Recipe =>
  ({ ...STARTER, projectile: { ...STARTER.projectile, model }, look: { ...STARTER.look, ...look } });

describe('model descriptors', () => {
  it('build a payload model once per descriptor, with its matter', () => {
    const a = descriptorModel('blob.goo.st.a.6b4423.462c17')!;
    expect(a).toBeTruthy();
    expect(descriptorModel('blob.goo.st.a.6b4423.462c17')).toBe(a);
    expect(a.matter).toMatchObject({ material: 'goo', alive: true });
    expect(a.parts.length).toBeGreaterThan(2);
    expect(descriptorModel('nonsense')).toBeNull();
    expect(descriptorModel(undefined)).toBeNull();
  });

  it('make the shot a model shot, a plain shot stays plain', () => {
    expect(drawsModel(withModel('disc.bone.ha.-.3aa040.f0f0e0'))).toBe(true);
    expect(shotLook(withModel('disc.bone.ha.-.3aa040.f0f0e0')).style).toBe('glyph');
    expect(drawsModel(STARTER)).toBe(false);
    expect(recipeModel(STARTER)).toBeNull();
    // A beam stays a beam.
    expect(shotLook({ ...withModel('cloud.gas.-.a.a0b040.706020'), emitter: { ...STARTER.emitter, kind: 'beam' } }).style).toBe('beam');
  });

  it('a hand-made glyph model wins, but takes the descriptor\'s matter', () => {
    const r: Recipe = { ...STARTER, projectile: { ...STARTER.projectile, shape: 'glyph', glyph: '🐱', model: 'creature.flesh.so.a.e0a060.92683e' } };
    const m = recipeModel(r)!;
    expect(m.parts).toBe(recipeModel({ ...r, projectile: { ...r.projectile, model: undefined } })!.parts);
    expect(m.matter?.alive).toBe(true);
    expect(recipeModel(r)).toBe(m);
  });

  it('a pour (liquid, goo, gas, fire) is drawn as itself even when the matcher picked a creature glyph', () => {
    const soup: Recipe = { ...STARTER, projectile: { ...STARTER.projectile, shape: 'glyph', glyph: '🐔', model: 'blob.liquid.so.-.e0c060.927d3e' } };
    expect(recipeModel(soup)!.parts).toBe(descriptorModel('blob.liquid.so.-.e0c060.927d3e')!.parts);
    const fart: Recipe = { ...STARTER, projectile: { ...STARTER.projectile, shape: 'glyph', glyph: '🐔', model: 'cloud.gas.-.a.a0b040.706020' } };
    expect(recipeModel(fart)!.parts).toBe(descriptorModel('cloud.gas.-.a.a0b040.706020')!.parts);
  });

  it('trail and impact flavours ride on the matter, cached per flavour', () => {
    const r = withModel('blob.goo.st.a.6b4423.462c17', { trail: 'stink', impact: 'bonk' });
    const m = recipeModel(r)!;
    expect(m.matter).toMatchObject({ flavour: 'stink', landing: 'bonk', material: 'goo' });
    expect(recipeModel(withModel('blob.goo.st.a.6b4423.462c17', { trail: 'stink', impact: 'bonk' }))).toBe(m);
    expect(recipeModel(withModel('blob.goo.st.a.6b4423.462c17'))).toBe(descriptorModel('blob.goo.st.a.6b4423.462c17'));
    for (const l of Object.values(IMPACT_LANDING)) expect(['puddle', 'cloud', 'shatter', 'bonk', 'stick', 'crumbs', 'poof', 'embers', 'sparks', 'grit', 'splinters', 'confetti', 'flare']).toContain(l);
    expect(landingOf({ material: 'stone', surface: null, alive: false, landing: 'confetti' } as never)).toBe<Landing>('confetti');
    expect(FLAVOUR_TRAILS).toEqual(expect.arrayContaining(['stink', 'drips', 'confetti', 'hearts', 'notes']));
  });
});

describe('holds', () => {
  it('the concept hold picks the family before name words and emitters', () => {
    const pick = (hold: Recipe['look']['hold'], name = 'Thing') => gunFamily({ body: 'pistol', name, hold }, { ...STARTER.emitter, kind: 'single' });
    expect(pick('teeth')).toBe('mouth');
    expect(pick('boot')).toBe('foot');
    expect(pick('glove')).toBe('fist');
    expect(pick('sprayer', 'Fart Pistol')).toBe('spray');
    expect(pick('hands')).toBe('hands');
    expect(pick('launcher', 'Poop Launcher')).toBe('launcher');
    expect(pick(undefined, 'Poop Launcher')).toBe('launcher');
    for (const f of Object.values(HOLD_FAMILY)) expect(typeof f).toBe('string');
  });

  it('the four examples are held as they should be', async () => {
    const fam = async (t: string) => { const r = await matchRecipe(t); return gunFamily(r.look, r.emitter, r); };
    expect(await fam('bite with my mouth')).toBe('mouth');
    expect(await fam('fart spray')).toBe('spray');
    expect(await fam('poop launcher')).toBe('launcher');
    expect(await fam('mario bros shell launcher')).toBe('launcher');
  });

  it('teeth are white, the boot and the jaw move when they strike', () => {
    const mouth = gunLayout({ ...STARTER.look, name: '' }, STARTER.emitter, undefined, 'mouth');
    const teeth = mouth.parts.filter((p) => p.paint === 'white');
    expect(teeth.length).toBeGreaterThanOrEqual(6);
    expect(mouth.parts.some((p) => p.paint === 'glow')).toBe(false);
    expect(mouth.parts.filter((p) => p.role === 'snap').length).toBeGreaterThanOrEqual(6);
    const foot = gunLayout({ ...STARTER.look, name: '' }, STARTER.emitter, undefined, 'foot');
    expect(foot.parts.filter((p) => p.role === 'thrust').length).toBeGreaterThanOrEqual(3);
  });

  it('the boxing glove is one glove: every part touches the next, one cuff', () => {
    const fist = gunLayout({ ...STARTER.look, name: 'Boxing Glove', body: 'fist' }, { ...STARTER.emitter, kind: 'melee' }, undefined, 'fist');
    const xs = fist.parts.map((p) => p.pos[0]);
    // Parts sit within one glove's width of each other (no detached second lump).
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(0.14);
  });
});

describe('GunView draws the hold', () => {
  const rig = (c: THREE.Camera) => c.children[0]!.children[0]!;
  const settle = (g: GunView) => { for (let i = 0; i < 90; i++) g.update(1 / 60, 0, 0); };

  it('bare hands hold the payload\'s own model, not the stand-in ball', async () => {
    const r = await matchRecipe('throw a cat');
    expect(r.look.hold).toBe('held');
    const camera = new THREE.PerspectiveCamera();
    const gun = new GunView(camera);
    gun.build(r.look, r.emitter, r);
    settle(gun);
    const meshes = rig(camera).children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh);
    const held = meshes.filter((m) => Math.abs(m.scale.x - HELD_SIZE) < 1e-9);
    expect(held).toHaveLength(1);
    expect(held[0]!.position.distanceTo(new THREE.Vector3(...HELD_PAYLOAD))).toBeLessThan(0.02);
  });

  it('a bite snaps the jaw up, a kick drives the boot forward, both come back', () => {
    for (const [fam, hold, axis, sign] of [['mouth', 'teeth', 'y', 1], ['foot', 'boot', 'z', -1]] as const) {
      const camera = new THREE.PerspectiveCamera();
      const gun = new GunView(camera);
      gun.build({ ...STARTER.look, name: 'x', hold }, { ...STARTER.emitter, kind: 'melee' });
      settle(gun);
      const m = rig(camera).children.find((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh;
      const rest = m.position[axis];
      gun.onEvent({ t: 'fire', kick: 0.3 });
      let peak = 0;
      for (let i = 0; i < 20; i++) { gun.update(1 / 60, 0, 0); peak = Math.max(peak, (m.position[axis] - rest) * sign); }
      expect(peak, fam).toBeGreaterThan(0.02);
      settle(gun);
      expect(Math.abs(m.position[axis] - rest), fam).toBeLessThan(0.005);
    }
  });
});
