// The mechanics vocabulary: what the player says of themself, of enemies and of the world reads
// as the new triggers, effects and passives, and prompts that used to be misread or ignored
// build what they say. Every row is a prompt a player typed or a reviewer flagged.

import { describe, expect, it } from 'vitest';
import { CONDITIONS, matchDetailed, matchRecipe } from '../../src/interpret/matcher';
import { STARTER, normalize, type EffectKind, type Recipe, type Trigger } from '../../src/recipe/schema';
import { DT, Sim } from '../../src/sim/sim';

const rulesOf = (r: Recipe): string[] => r.rules.map((x) => `${x.trigger}:${x.effect.kind}`);
const kinds = (r: Recipe): EffectKind[] => r.rules.map((x) => x.effect.kind);

/** Prompts that read as one effect on one trigger. */
const READS: readonly [string, Trigger, EffectKind][] = [
  ['double jump', 'always', 'jumpBoost'],
  ['i can fly', 'always', 'jetpack'],
  ['jetpack', 'always', 'jetpack'],
  ['jump higher', 'always', 'jumpBoost'],
  ['max health up', 'onRoomStart', 'maxPipUp'],
  ['gold coins on kill', 'onKill', 'dropPickup'],
  ['ammo regenerates', 'onTimer', 'ammoRefill'],
  ['thorns', 'always', 'thorns'],
  ['low gravity', 'always', 'lowGravitySelf'],
  ['time freezes when i stand still', 'whileStill', 'freezeTime'],
  ['summon a helper drone', 'onRoomStart', 'summonDrone'],
  ['mines behind me when i dash', 'onDash', 'spawn'],
  ['shockwave when i land', 'onLand', 'explode'],
  ['enemies explode when they die', 'onHit', 'corpseExplode'],
  ['add speed boost', 'always', 'speedBoost'],
  ['hearts on kill', 'onKill', 'dropPickup'],
  ['gives me a speed boost when i kill', 'onKill', 'speedBoost'],
  ['makes me faster', 'always', 'speedBoost'],
  ['extra life', 'onRoomStart', 'extraLife'],
  ['more hearts', 'onRoomStart', 'maxPipUp'],
  ['enemies drop hearts', 'onKill', 'dropPickup'],
  ['kills give ammo', 'onKill', 'ammoRefill'],
  ['makes me invisible', 'always', 'invisibility'],
  ['wall hack', 'always', 'reveal'],
  ['shoots while i dash', 'onDash', 'spawn'],
  ['kills make me bigger', 'onKill', 'growSelf'],
  ['makes enemies dance', 'onHit', 'stunDance'],
  ['double score', 'always', 'scoreMult'],
  ['dash resets on kill', 'onKill', 'dashReset'],
  ['enemies move slower', 'onHit', 'slowEnemies'],
  ['slow everyone', 'onHit', 'slowEnemies'],
  ['pet dog that bites enemies', 'onRoomStart', 'summonPet'],
  ['bullets get stronger each room', 'onRoomStart', 'rampDamage'],
  ['infinite ammo', 'always', 'ammoRefill'],
  ['turns enemies into frogs', 'onHit', 'polymorph'],
  ['sheep gun', 'onHit', 'polymorph'],
  ['music notes', 'onHit', 'stunDance'],
  ['makes enemies run away', 'onHit', 'fear'],
  ['blink when i dash', 'onDash', 'blink'],
  ['grappling hook', 'onHit', 'grapple'],
  ['yanks enemies to me', 'onHit', 'yank'],
  ['puts a bounty on enemies', 'onHit', 'bounty'],
  ['launches enemies into the air', 'onHit', 'launchEnemy'],
  ['makes enemies bigger', 'onHit', 'enlarge'],
  ['moon gravity', 'always', 'gravityWorld'],
  ['statuses spread on death', 'onHit', 'chainOnDeath'],
  ['more powerups', 'always', 'luck'],
  ['enemies drop shields', 'onKill', 'dropPickup'],
  ['armor', 'onRoomStart', 'armor'],
  ['invincible when i get hit', 'onDamaged', 'invulnerable'],
  ['pickup magnet', 'always', 'magnet'],
  ['makes me smaller', 'always', 'shrinkSelf'],
  ['glide', 'always', 'glide'],
  ['dash further', 'always', 'dashBoost'],
  ['turret', 'onReload', 'summonTurret'],
  ['guardian orbs', 'always', 'summonOrbs'],
  ['leaves a decoy when i dash', 'onDash', 'summonDecoy'],
  ['blast jump', 'onExpire', 'rocketJump'],
  ['reload boost on kill', 'onKill', 'reloadBoost'],
];

describe('the vocabulary reads what the player says', () => {
  it.each(READS)('%s → %s %s', async (text, trigger, kind) => {
    const r = await matchRecipe(text);
    expect(rulesOf(r)).toContain(`${trigger}:${kind}`);
  });

  it.each(['double jump', 'i can fly', 'jetpack', 'jump higher'])('%s is not a recoil jump', async (text) => {
    expect(kinds(await matchRecipe(text))).not.toContain('recoilJump');
  });

  it('"max health up" is a max pip, not a heal', async () => {
    expect(kinds(await matchRecipe('max health up'))).not.toContain('heal');
  });

  it('"makes me faster" and "speed boost on kill" move the player; they leave the shot speed alone', async () => {
    for (const text of ['makes me faster', 'speed boost on kill', 'slow everyone']) {
      expect((await matchRecipe(text)).projectile.speed, text).toBe(STARTER.projectile.speed);
    }
  });

  it('gold coins drop the score pickup; hearts the pip; shields the shield', async () => {
    const count = async (t: string) => (await matchRecipe(t)).rules.find((x) => x.effect.kind === 'dropPickup')!.effect.count;
    expect(await count('gold coins on kill')).toBe(10);
    expect(await count('hearts on kill')).toBe(1);
    expect(await count('enemies drop shields')).toBe(2);
  });

  it('mines behind me when i dash: the dash drops a mine; the gun keeps firing its own shots', async () => {
    const r = await matchRecipe('mines behind me when i dash');
    const rule = r.rules.find((x) => x.trigger === 'onDash')!;
    expect(rule.effect.child!.projectile.flight).toContain('sticky');
    expect(kinds(rule.effect.child!)).toContain('explode');
    expect(r.projectile.flight).not.toContain('sticky');
    expect(r.description).toMatch(/dash.*drops a mine/);
  });

  it('shoots while i dash fires the gun\'s own shots on the dash', async () => {
    const r = await matchRecipe('shoots while i dash');
    expect(r.description).toMatch(/when you dash, fires 3 shots/);
  });

  it('handling passives: aim assist, zoom, two guns, crits, backwards', async () => {
    expect((await matchRecipe('auto aim')).emitter.aimAssist).toBe(1);
    expect((await matchRecipe('aimbot')).emitter.aimAssist).toBe(1);
    expect((await matchRecipe('zoom scope')).emitter.zoom).toBe(3);
    expect((await matchRecipe('third arm')).emitter.hands).toBe(2);
    expect((await matchRecipe('two guns')).emitter.hands).toBe(2);
    expect((await matchRecipe('akimbo pistols')).emitter.hands).toBe(2);
    expect((await matchRecipe('crit chance')).emitter.critBonus).toBe(1);
    expect((await matchRecipe('shoots backwards too')).emitter.rear).toBe(1);
  });

  it('"no recoil" takes the kick off and is not named "Recoil"', async () => {
    const r = await matchRecipe('pistol with no recoil');
    expect(r.emitter.kick).toBe(0);
    expect(r.look.name).not.toMatch(/^Recoil/);
  });

  it('"every 3rd shot" fires on every third shot (rule.n)', async () => {
    const r = await matchRecipe('explodes every 3rd shot');
    const rule = r.rules.find((x) => x.trigger === 'everyNthShot')!;
    expect(rule.n).toBe(3);
    expect((await matchRecipe('heals me every fifth shot')).rules.find((x) => x.trigger === 'everyNthShot')!.n).toBe(5);
  });

  it('every new trigger has a condition phrase whose example reads as it', async () => {
    const wanted: Trigger[] = ['onDash', 'onJump', 'onLand', 'onSlide', 'whileMoving', 'whileStill', 'whileSliding', 'onHeadshot',
      'onMultiKill', 'onRoomStart', 'onPickup', 'onEnemyDeathNear', 'whenFullHealth', 'onShieldBreak', 'everyNthShot', 'onLastShot',
      'onFirstShot', 'onMiss'];
    for (const t of wanted) {
      const c = CONDITIONS.find((x) => x.trigger === t);
      expect(c, t).toBeDefined();
      const r = await matchRecipe(c!.example);
      expect(r.rules.map((x) => x.trigger), `${t}: ${c!.example}`).toContain(t);
    }
  });

  it('a payload under a shot trigger stays the gun\'s shot ("mines" alone is a minelayer)', async () => {
    const r = await matchRecipe('mines');
    expect(r.projectile.flight).toContain('sticky');
  });

  it('coverage: the listed prompts are read in full', async () => {
    for (const [text] of READS) expect((await matchDetailed(text)).coverage, text).toBeGreaterThanOrEqual(0.99);
  });
});

describe('a backwards twin (emitter.rear)', () => {
  it('each shot also flies straight back', () => {
    const sim = new Sim({ seed: 1, bounds: { min: [-30, 0, -30], max: [30, 10, 30] }, solids: [] });
    sim.setRecipe(normalize({ ...STARTER, emitter: { ...STARTER.emitter, rear: 1 } }));
    sim.step({ held: true, pressed: true, reload: false });
    for (let i = 0; i < 3; i++) sim.step({ held: false, pressed: false, reload: false });
    const zs = sim.shots.map((s) => Math.sign(s.vel[2]));
    expect(zs).toContain(-1);
    expect(zs).toContain(1);
    void DT;
  });
});
