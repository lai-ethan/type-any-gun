// The perks' and chips' hooks (progress/mods.ts Hook): on a named event, check the
// hook's perRun / perRoom counters, its cooldown since it last fired and its
// `every` count, roll its `chance` with the SIM's rng (so a replay of the same
// inputs fires the same hooks), then apply its action to the sim or the run.
// Buffs reuse the sim's own timed boosts, so the same source refreshes rather
// than stacks. A 'lethal' revive is carried by the sim's spare lives (the hit
// that would end the run is cancelled there), counted against the hook's perRun.
//
// No DOM, no clock: the run owns one and calls fire() from its event handling.

import { dealDamage } from '../sim/effect-handlers';
import { buff, buffsOf, maxPips, perksOf } from '../sim/buffs';
import type { Sim } from '../sim/sim';
import type { SimEvent, Vec3 } from '../sim/types';
import { addDrop, worldOf } from '../sim/world';
import type { Hook, HookEvent } from './progress/index';

interface Slot { hook: Hook; perRun: number; perRoom: number; lastAt: number; count: number }

/** What a hook may ask of the run (scrap, score, the body's dash). */
export interface HookSink {
  scrap?(n: number): void;
  score?(n: number): void;
  dashRefill?(n: number): void;
}

export class HookRunner {
  private slots: Slot[] = [];
  /** Spare lives the runner added to the sim's perks for lethal revives (taken back before re-adding). */
  private lives = 0;
  sink: HookSink = {};
  /** Every hook firing, newest last (tests and the HUD). */
  readonly log: { on: HookEvent; do: string; source?: string }[] = [];

  /** New hooks (a new run, or perks changed: `keep` keeps the counters of hooks that stay). */
  reset(hooks: readonly Hook[], keep = false): void {
    const old = keep ? this.slots : [];
    this.slots = hooks.map((h) => {
      const i = old.findIndex((s) => s.hook.source === h.source && s.hook.on === h.on && s.hook.do === h.do);
      if (i >= 0) { const s = old[i]!; old.splice(i, 1); return { ...s, hook: h }; }
      return { hook: h, perRun: 0, perRoom: 0, lastAt: -Infinity, count: 0 };
    });
    if (!keep) { this.lives = 0; this.log.length = 0; }
  }

  /** A room started: per-room counters reset. */
  roomStart(): void {
    for (const s of this.slots) s.perRoom = 0;
  }

  /** Keeps the sim's spare lives in step with the lethal revives still owed (call at each room start). */
  armLethal(sim: Sim): void {
    const perks = perksOf(sim);
    let want = 0;
    for (const s of this.slots) if (s.hook.on === 'lethal' && s.hook.do === 'revive' && (s.hook.perRun === undefined || s.perRun < s.hook.perRun)) want++;
    perks.lives = Math.max(0, perks.lives - this.lives) + want;
    this.lives = want;
  }

  /** The sim spent a spare life: if one of ours, its hook has fired. Returns true when it was a hook's. */
  onRevive(sim: Sim): boolean {
    if (this.lives <= 0) return false;
    const s = this.slots.find((x) => x.hook.on === 'lethal' && x.hook.do === 'revive' && (x.hook.perRun === undefined || x.perRun < x.hook.perRun));
    if (!s) return false;
    s.perRun++;
    s.perRoom++;
    this.lives--;
    // Revived at the hook's pips rather than the sim's REVIVE_PIPS.
    sim.player.pips = Math.min(maxPips(sim), Math.max(1, Math.round(s.hook.amount)));
    this.log.push({ on: 'lethal', do: 'revive', source: s.hook.source });
    return true;
  }

  /** Event `on` happened (at `at`, the kill or the player): every matching hook that passes its gates acts. */
  fire(on: HookEvent, sim: Sim, events: SimEvent[], at?: Vec3): void {
    for (const s of this.slots) {
      const h = s.hook;
      if (h.on !== on || h.on === 'lethal') continue;
      if (h.perRun !== undefined && s.perRun >= h.perRun) continue;
      if (h.perRoom !== undefined && s.perRoom >= h.perRoom) continue;
      if (h.cooldownS !== undefined && sim.time - s.lastAt < h.cooldownS) continue;
      s.count++;
      if (h.every !== undefined && h.every > 1 && s.count % h.every !== 0) continue;
      if (h.chance !== undefined && h.chance < 1 && sim.rng.next() >= h.chance) continue;
      s.perRun++;
      s.perRoom++;
      s.lastAt = sim.time;
      this.apply(h, sim, events, at ?? sim.player.pos);
      this.log.push({ on, do: h.do, source: h.source });
    }
  }

  private apply(h: Hook, sim: Sim, events: SimEvent[], at: Vec3): void {
    const p = sim.player;
    const dur = h.durationS ?? 4;
    switch (h.do) {
      case 'heal': p.pips = Math.min(maxPips(sim), p.pips + Math.max(0, Math.round(h.amount))); break;
      case 'shield': buffsOf(sim).armor += Math.max(0, Math.round(h.amount)); break;
      case 'scrap': this.sink.scrap?.(h.amount); break;
      case 'score': this.sink.score?.(h.amount); break;
      case 'damageBuff':
        sim.damageBoostS = Math.max(sim.damageBoostS, dur);
        sim.damageBoostMult = Math.max(sim.damageBoostMult, 1 + h.amount);
        break;
      case 'fireRateBuff':
        sim.rateBoostS = Math.max(sim.rateBoostS, dur);
        sim.rateBoostMult = Math.max(sim.rateBoostMult, 1 + h.amount);
        break;
      case 'speedBuff': buff(sim, 'speed', dur, Math.min(1, h.amount)); break;
      case 'blast': {
        const r = h.radius ?? 3;
        for (const t of sim.targets) {
          if (!t.alive || t.kind === 'dummy') continue;
          if (Math.hypot(t.pos[0] - at[0], t.pos[1] - at[1], t.pos[2] - at[2]) <= r + t.radius) dealDamage(sim, t, h.amount, events, true);
        }
        worldOf(sim).feed.push({ t: 'blast', pos: [at[0], at[1], at[2]], kind: 'perk', value: r });
        break;
      }
      case 'dashRefill': this.sink.dashRefill?.(h.amount); break;
      case 'ammoRefill': sim.ammo = Math.min(sim.magazine, sim.ammo + Math.max(1, Math.ceil(sim.magazine * h.amount))); break;
      case 'reloadInstant': if (sim.reloadLeft > 0) sim.reloadLeft = 1e-6; break;
      case 'slowTime': sim.slowTimeS = Math.max(sim.slowTimeS, dur); break;
      case 'invuln': p.invulnS = Math.max(p.invulnS, h.amount); break;
      case 'revive': break; // carried by the sim's spare lives (armLethal / onRevive)
      case 'echoShot': sim.echoShots += Math.max(0, Math.round(h.amount)); break;
      case 'dropPip': for (let i = 0; i < Math.max(1, Math.round(h.amount)); i++) addDrop(worldOf(sim), 'pip', [at[0], 0.5, at[2]]); break;
    }
  }
}
