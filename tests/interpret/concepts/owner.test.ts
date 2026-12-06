// The owner's four examples, literally.
import { describe, expect, it } from 'vitest';
import { understand } from '../../../src/interpret/concepts';
import { flights, hasRule, main, schemaLegal } from './helpers';

describe("the owner's examples", () => {
  it('mario bros shell launcher: a shell that slides on the ground, bounces off walls and knocks enemies down', () => {
    const u = understand('mario bros shell launcher');
    expect(u.delivery).toBe('launch');
    expect(u.hold).toBe('launcher');
    expect(main(u)!.shape).toBe('disc');
    expect(main(u)!.surface).toEqual(expect.arrayContaining(['hard', 'slippery']));
    // Flight 'sliding' drops it to the floor, rebounds it off walls and knocks over what it hits.
    expect(flights(u)).toContain('sliding');
    expect(flights(u)).not.toContain('bouncing');
    expect(u.parts.projectile.gravity).toBeGreaterThanOrEqual(1.5);
    expect(u.behaviours.some((b) => /slides along the ground/.test(b.note) && b.from === 'surface:slippery')).toBe(true);
    expect(u.wishes).toEqual([]);
    expect(u.look.model!.shape).toBe('disc');
    expect(u.look.model!.colors[0]).toMatch(/^#[0-9a-f]{6}$/);
    expect(u.name).toBe('Shell Launcher');
    expect(u.notes.join(' ')).toMatch(/'shell' read as/);
    expect(schemaLegal(u)).toBe(true);
  });

  it('poop launcher: a lobbed blob that splats, sticks and leaves a slippery stinking puddle', () => {
    const u = understand('poop launcher');
    expect(u.delivery).toBe('launch');
    expect(u.parts.projectile.gravity).toBeGreaterThan(0);
    const p = main(u)!;
    expect(p.shape).toBe('blob');
    expect(p.surface).toEqual(expect.arrayContaining(['sticky', 'slippery']));
    expect(p.traits).toEqual(expect.arrayContaining(['gross', 'smelly']));
    expect(u.feel.impact).toBe('splat');
    expect(u.feel.trail).toBe('stink');
    // One intrinsic effect per typed noun (the standing ruling): the stink that repels, not also glue and a puddle.
    expect(hasRule(u, 'repelAura')).toBe(true); // the stink repels
    expect(hasRule(u, 'glue', 'onHit') || hasRule(u, 'puddle', 'onExpire')).toBe(false);
    expect(u.wishes).toEqual([]);
    expect(u.feel.tone).toBe('silly');
    expect(u.name).toBe('Poop Launcher');
    expect(schemaLegal(u)).toBe(true);
  });

  it('fart spray: a short cone of gas that lingers as a cloud and repels', () => {
    const u = understand('fart spray');
    expect(u.delivery).toBe('spray');
    expect(u.parts.emitter.kind).toBe('spread');
    expect(u.parts.projectile.lifeS).toBeLessThanOrEqual(0.5);
    const p = main(u)!;
    expect(p.material).toBe('gas');
    expect(p.element).toBe('stink');
    const linger = u.parts.rules.find((r) => r.effect.kind === 'gasCloud' && r.trigger === 'onExpire');
    expect(linger?.effect.durationS).toBeGreaterThanOrEqual(2);
    expect(linger?.effect.count).toBe(2); // enemies inside flee
    expect(linger?.effect.fuel).toBe(1); // fire sets it off
    expect(u.wishes).toEqual([]);
    expect(u.hold).toBe('sprayer');
    expect(u.feel.sound).toBe('rasp');
    expect(u.name).toBe('Fart Spray');
    expect(schemaLegal(u)).toBe(true);
  });

  it('bite with my mouth: a lunging melee bite, no gun held, heals a little', () => {
    const u = understand('bite with my mouth');
    expect(u.delivery).toBe('bite');
    expect(u.body).toBe('mouth');
    expect(u.parts.emitter.kind).toBe('melee');
    expect(u.hold).toBe('teeth');
    expect(u.look.model).toBeNull();
    expect(u.look.wishFamily).toBe('teeth');
    expect(hasRule(u, 'eat', 'onHit')).toBe(true);
    expect(u.parts.emitter.lunge).toBe(3);
    expect(u.wishes).toEqual([]);
    expect(u.feel.impact).toBe('chomp');
    expect(u.name).toBe('The Bite');
    expect(schemaLegal(u)).toBe(true);
  });
});
