// The game shell: one arena in range mode (six dummies), the first-person player,
// the HUD with its text box, and the typed gun firing in the live sim.
//
// Each frame accumulates real time and runs the sim in fixed DT steps (at most
// MAX_STEPS per frame). The game owns the player's movement: before each sim step
// it copies position, velocity, aim and airborne into `sim.player`; the sim owns
// pips, shield, invulnerability, the shots and any enemies and their orbs
// (enemies spawn only through debug.spawn for now). `playerMove` events (teleport, swap, recoil jump)
// are copied back onto the game's player. The sim pauses while the text box is
// open, while the pointer is not locked, and while the window is not focused.
//
// Presentation (gun view, shots, effects, sound) reads the sim's events and state
// after the steps. Hit-stop on a kill pauses the frame accumulation for 40 ms;
// screen shake moves only the rendered camera. Neither touches the sim.

import { interpret, type InterpretResult } from '../interpret/index';
import { DEFAULT_MODEL, loadModel, webgpuAvailable, type GunModel } from '../interpret/model';
import { STARTER, type Recipe } from '../recipe/schema';
import { DT, Sim } from '../sim/sim';
import { spawnEnemy, type EnemyKind } from '../sim/enemies';
import type { FireInput, PlayerState, SimEvent, Vec3 } from '../sim/types';
import { arm } from './arm';
import { createHud } from './hud';
import { Input, PITCH_LIMIT } from './input';
import { PLAYER, stepPlayer, type MoveInput } from './player';
import { Audio as GunAudio } from './render/audio';
import { Fx } from './render/fx';
import { GunView } from './render/gunview';
import { GameScene, type ArenaLayout } from './render/scene';
import { ShotLayer } from './render/shots';

declare global {
  interface Window {
    __tag: {
      sim: Sim;
      typeGun(text: string): Promise<InterpretResult>;
      state(): { room: number; pips: number; live: number; phase: string };
      /** For automated checks; no effect unless called. */
      debug: {
        /** true: the sim runs without pointer lock or window focus (an open text box still pauses). */
        play(on: boolean): void;
        /** Overrides these input fields every step until input(null); fire holds the trigger; yaw/pitch set the aim. */
        input(i: Partial<DebugInput> | null): void;
        /**
         * Runs `n` whole game frames now at a fixed `dt` (default 1/60), paused or not (an open
         * text box still stops the sim), then renders once. Returns mean CPU ms per frame in the
         * sim, and in presentation (update + sync, plus the one render call).
         */
        frames(n: number, dt?: number): { simMs: number; drawMs: number };
        /**
         * Spawns an enemy (chaser, shooter, shield, swarm = a group of 8, boss) standing at
         * (x, z), hp scaled for `room` (default 1). Returns its id (a swarm's first).
         */
        spawn(kind: string, x: number, z: number, room?: number): number;
      };
    };
  }
}

/** Sim steps per frame at most; a longer stall is dropped rather than caught up. */
const MAX_STEPS = 5;
/** Real seconds counted per frame at most (a frame after a long stall). */
const MAX_FRAME_S = 0.25;
const SEED = 1;
/** How long the gun's building animation is planned to last, by interpreter (seconds). */
const MODEL_BUILD_S = 6;
const MATCHER_BUILD_S = 0.5;

/** 30 × 30 m with 6 m walls. Shots may fly above the walls; the bounds stop them 20 m up. */
export const ARENA: ArenaLayout = {
  bounds: { min: [-15, 0, -15], max: [15, 20, 15] },
  wallHeight: 6,
  solids: [
    // Pillars
    { min: [-9.75, 0, -0.75], max: [-8.25, 6, 0.75] },
    { min: [8.25, 0, -0.75], max: [9.75, 6, 0.75] },
    // Low crates, jumpable (jump apex ≈ 0.84 m)
    { min: [-5, 0, 3], max: [-3.5, 0.7, 4.5] },
    { min: [3.5, 0, 3], max: [5, 0.7, 4.5] },
  ],
};
const PLAYER_START: Vec3 = [0, 0, 10];

/** Range mode: six dummies, hp 100, back 3 s after dying. Centres at chest height so a level shot hits. */
const DUMMY_HP = 100;
const DUMMY_RADIUS = 0.6;
const DUMMY_RESPAWN_S = 3;
const DUMMY_SPOTS: Vec3[] = [
  [-7, 1.3, -6], [-3.5, 1.3, -9], [0, 1.3, -11], [3.5, 1.3, -9], [7, 1.3, -6], [0, 1.3, -3],
];

const ENEMY_KINDS: readonly EnemyKind[] = ['chaser', 'shooter', 'shield', 'swarm', 'boss'];

interface DebugInput { fwd: number; right: number; jump: boolean; dash: boolean; fire: boolean; reload: boolean; yaw: number; pitch: number }
type DebugOverride = Partial<DebugInput>;

type Phase = 'typing' | 'building' | 'paused' | 'playing';

export function boot(root: HTMLElement, canvas: HTMLCanvasElement): void {
  const hud = createHud(root);
  const view = new GameScene(canvas, ARENA);
  const shots = new ShotLayer(view.scene);
  const gun = new GunView(view.camera);
  const fx = new Fx(view.scene, view.camera);
  const audio = new GunAudio();

  const sim = new Sim({ seed: SEED, bounds: ARENA.bounds, solids: ARENA.solids });
  const me: PlayerState = {
    pos: [...PLAYER_START], vel: [0, 0, 0], aim: [0, 0, -1], pips: PLAYER.pips, airborne: false, shieldS: 0, invulnS: 0,
  };
  sim.player.pips = PLAYER.pips;

  // Dummies: home position by target id, and the sim time each one died.
  const homes = new Map<number, Vec3>();
  const diedAt = new Map<number, number>();
  for (const spot of DUMMY_SPOTS) {
    const id = sim.addTarget({ kind: 'dummy', pos: spot, hp: DUMMY_HP, radius: DUMMY_RADIUS });
    homes.set(id, spot);
  }

  let focused = document.hasFocus();
  let building = 0;
  let model: GunModel | undefined;
  /** Prompts whose builds finished, in order. */
  const prompts: string[] = [];
  /** Prompts typed but still building, in order; shown at once with a trailing ellipsis. */
  const pendingPrompts: string[] = [];

  // Debug surface (window.__tag.debug): no effect until called.
  /** play(true): run without pointer lock or window focus. */
  let debugPlay = false;
  /** input(i): fields that override the real input every step. */
  let debugInput: DebugOverride | null = null;
  /** Whether the overridden trigger was down last step, for the press edge. */
  let debugFireWasDown = false;

  const locked = () => document.pointerLockElement === canvas;
  const paused = () => hud.asking || (!debugPlay && (!locked() || !focused));
  const phase = (): Phase => (hud.asking ? 'typing' : building > 0 ? 'building' : paused() ? 'paused' : 'playing');
  const input = new Input(canvas, () => !paused());

  function lock(): void {
    if (locked() || hud.asking) return;
    try {
      const r = canvas.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    } catch { /* not allowed without a user gesture; the pause notice asks for a click */ }
  }

  const describeGun = () => `${sim.recipe.look.name}: ${sim.recipe.description}`;

  function equip(r: Recipe): void {
    sim.setRecipe(r);
    gun.build(sim.recipe.look, sim.recipe.emitter);
    fx.setGun(sim.recipe.look, sim.recipe.emitter, gun.muzzle);
  }

  /** The original prompt in quotes, then each later change; prompts still building end in an ellipsis. */
  function showPrompts(): void {
    const line = (p: string, i: number) => (i === 0 ? `“${p}”` : `+ ${p}`);
    const n = prompts.length;
    hud.setPrompts([...prompts.map(line), ...pendingPrompts.map((p, i) => `${line(p, n + i)}…`)]);
    hud.setDescription(pendingPrompts.length > 0 ? `Building… (${describeGun()})` : describeGun());
  }

  async function build(text: string): Promise<InterpretResult> {
    building++;
    let built = false;
    try {
      // The first prompt makes a new gun; every later one changes the current gun.
      const previous = prompts.length > 0 ? sim.recipe : undefined;
      const useModel = model?.ready ? model : undefined;
      // The gun comes apart while it is rebuilt (the model takes seconds, the matcher none).
      gun.assemble(useModel ? MODEL_BUILD_S : MATCHER_BUILD_S);
      const result = await interpret(text, previous, { model: useModel });
      // Calibrated on the range before it is equipped (the range prices guns as room 1).
      equip(arm(result.recipe));
      built = true;
      prompts.push(text);
      // Report the gun actually equipped, with the description the HUD shows.
      return { ...result, recipe: sim.recipe };
    } finally {
      // A failed build puts the current gun back together.
      if (!built) gun.build(sim.recipe.look, sim.recipe.emitter);
      // Confirmed above, or rolled back when the build failed.
      pendingPrompts.splice(pendingPrompts.indexOf(text), 1);
      building--;
      showPrompts();
    }
  }

  // One build at a time, in the order they were asked for.
  let queue: Promise<unknown> = Promise.resolve();
  function typeGun(text: string): Promise<InterpretResult> {
    const t = text.trim();
    if (t === '') {
      // Nothing typed changes nothing.
      return Promise.resolve({ recipe: sim.recipe, via: 'matcher', ms: 0, coverage: 1, modelMs: null });
    }
    hud.cancelAsk();
    pendingPrompts.push(t);
    showPrompts();
    const run = queue.then(() => build(t));
    queue = run.catch(() => {});
    return run;
  }

  async function openBox(): Promise<void> {
    if (hud.asking) return;
    input.clear();
    if (locked()) document.exitPointerLock();
    const text = await hud.askForGun(prompts.length + pendingPrompts.length === 0 ? 'Describe your gun' : 'Change your gun');
    lock(); // still inside the Enter key's user gesture
    try {
      await typeGun(text);
    } catch (err) {
      console.error('building the gun failed', err);
    }
  }

  /** The real input for one step, with any debug overrides applied. */
  function stepInput(): { move: MoveInput; fire: FireInput } {
    const d = debugInput;
    if (d) {
      if (d.yaw !== undefined) input.yaw = d.yaw;
      if (d.pitch !== undefined) input.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, d.pitch));
    }
    const move = input.takeMove();
    const fire = input.takeFire();
    if (d) {
      if (d.fwd !== undefined) move.fwd = d.fwd;
      if (d.right !== undefined) move.right = d.right;
      if (d.jump !== undefined) move.jump = d.jump;
      if (d.dash !== undefined) move.dash = d.dash;
      if (d.reload !== undefined) fire.reload = d.reload;
      if (d.fire !== undefined) {
        fire.held = d.fire;
        fire.pressed = d.fire && !debugFireWasDown;
        debugFireWasDown = d.fire;
      }
    }
    return { move, fire };
  }

  function respawnDummies(): void {
    for (const tg of sim.targets) {
      const home = homes.get(tg.id);
      if (!home) continue;
      if (tg.alive) { diedAt.delete(tg.id); continue; }
      const t = diedAt.get(tg.id);
      if (t === undefined) { diedAt.set(tg.id, sim.time); continue; }
      if (sim.time - t < DUMMY_RESPAWN_S - 1e-9) continue;
      diedAt.delete(tg.id);
      tg.alive = true;
      tg.hp = tg.maxHp;
      tg.pos[0] = home[0]; tg.pos[1] = home[1]; tg.pos[2] = home[2];
      tg.vel[0] = 0; tg.vel[1] = 0; tg.vel[2] = 0;
      tg.status = {};
      tg.statusPower = {};
    }
  }

  function onEvent(e: SimEvent): void {
    if (e.t === 'playerMove') {
      me.pos[0] = e.pos[0]; me.pos[1] = e.pos[1]; me.pos[2] = e.pos[2];
      me.vel[0] = e.vel[0]; me.vel[1] = e.vel[1]; me.vel[2] = e.vel[2];
    } else if (e.t === 'playerHurt') {
      // The sim starts and counts down invulnerability (Sim.hurtPlayer, effects.ts).
      // Range mode is practice: running out of pips refills them.
      if (e.pips <= 0) sim.player.pips = PLAYER.pips;
      // A hit the shield absorbed is not a hurt: only the scene's shield flash shows it.
      if (e.absorbed) { view.onEvent(e); return; }
    }
    gun.onEvent(e);
    fx.onEvent(e);
    audio.onEvent(e, sim.recipe.look);
    view.onEvent(e);
  }

  function tick(): void {
    const { move, fire } = stepInput();
    stepPlayer(me, move, ARENA.solids, ARENA.bounds, DT);
    const sp = sim.player;
    sp.pos[0] = me.pos[0]; sp.pos[1] = me.pos[1]; sp.pos[2] = me.pos[2];
    sp.vel[0] = me.vel[0]; sp.vel[1] = me.vel[1]; sp.vel[2] = me.vel[2];
    sp.aim[0] = me.aim[0]; sp.aim[1] = me.aim[1]; sp.aim[2] = me.aim[2];
    sp.airborne = me.airborne;
    const events = sim.step(fire);
    for (const e of events) onEvent(e);
    respawnDummies();
  }

  // HUD text changes only when the value does.
  let shownPips = -1;
  let shownAmmo = '';
  let shownNotice: string | null = null;
  function updateHud(): void {
    if (sim.player.pips !== shownPips) { shownPips = sim.player.pips; hud.setPips(shownPips); }
    const ammo = sim.reloadLeft > 0 ? 'reloading' : `${sim.ammo}/${sim.recipe.emitter.magazine}`;
    if (ammo !== shownAmmo) {
      shownAmmo = ammo;
      hud.setAmmo(sim.reloadLeft > 0 ? 0 : sim.ammo, sim.recipe.emitter.magazine);
    }
    const notice = paused() && !hud.asking ? 'Paused · click to play · Enter to type a gun' : null;
    if (notice !== shownNotice) { shownNotice = notice; hud.setPaused(notice); }
  }

  /** Charge gun being held: 0..1 of the way to full; 0 otherwise. */
  function chargeFraction(): number {
    const e = sim.recipe.emitter;
    if (e.kind !== 'charge' || e.chargeS <= 0 || sim.reloadLeft > 0) return 0;
    return 1 - sim.chargeLeft / e.chargeS;
  }

  let acc = 0;
  /** The sim part of a frame: fixed steps for `dt` of real time. `run` ignores pause (debug.frames). */
  function simulate(dt: number, run: boolean): void {
    if (hud.asking || (!run && paused())) { acc = 0; return; }
    if (fx.hitStopped) return; // hit-stop: this frame's time is not counted
    acc += dt;
    let n = 0;
    while (acc >= DT && n < MAX_STEPS) { tick(); acc -= DT; n++; }
    if (acc >= DT) acc = 0; // too far behind: drop the rest
  }

  /** The presentation part of a frame, before rendering. */
  function present(dt: number): void {
    updateHud();
    shots.sync(sim.shots);
    gun.setCharge(chargeFraction());
    gun.update(dt, Math.hypot(me.vel[0], me.vel[2]), dt > 0 ? input.takeYawDelta() / dt : 0);
    fx.update(dt);
  }

  const eye: [number, number, number] = [0, 0, 0];
  function draw(dt: number): void {
    const s = fx.shakePos;
    eye[0] = me.pos[0] + s.x; eye[1] = me.pos[1] + PLAYER.eyeHeight + s.y; eye[2] = me.pos[2] + s.z;
    view.render(eye, input.yaw + fx.shakeYaw, input.pitch + fx.shakePitch, sim.targets, dt, sim.orbs);
  }

  let last = performance.now();
  function frame(now: number): void {
    requestAnimationFrame(frame);
    const dt = Math.min(MAX_FRAME_S, Math.max(0, (now - last) / 1000));
    last = now;
    simulate(dt, false);
    present(dt);
    draw(dt);
  }

  function frames(n: number, dt = DT): { simMs: number; drawMs: number } {
    const count = Math.max(1, Math.floor(n));
    let simMs = 0;
    let presentMs = 0;
    for (let i = 0; i < count; i++) {
      const t0 = performance.now();
      simulate(dt, true);
      const t1 = performance.now();
      present(dt);
      presentMs += performance.now() - t1;
      simMs += t1 - t0;
    }
    const t2 = performance.now();
    draw(dt);
    const renderMs = performance.now() - t2;
    return { simMs: simMs / count, drawMs: presentMs / count + renderMs };
  }

  // Pausing: focus and pointer lock.
  window.addEventListener('blur', () => { focused = false; input.clear(); });
  window.addEventListener('focus', () => { focused = true; });
  document.addEventListener('pointerlockchange', () => { if (!locked()) input.clear(); });
  window.addEventListener('mousedown', () => { if (!hud.asking && !locked()) lock(); });
  // Sound may only start inside a user gesture; capture so the text box's own handlers cannot hide it.
  window.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
  window.addEventListener('keydown', () => audio.unlock(), { capture: true });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.repeat && !hud.asking) { e.preventDefault(); void openBox(); }
  });

  // Boot: the starter gun, the model in the background, the text box open.
  hud.setRoom('RANGE');
  equip(STARTER);
  showPrompts();
  if (DEFAULT_MODEL && webgpuAvailable()) {
    hud.setModelStatus('model: starting');
    loadModel(DEFAULT_MODEL, (f) => hud.setModelStatus(`model: loading ${Math.round(f * 100)}%`)).then(
      (m) => { model = m; hud.setModelStatus('model ready'); },
      () => hud.setModelStatus('matcher only'),
    );
  } else {
    hud.setModelStatus('matcher only');
  }

  window.__tag = {
    sim,
    typeGun,
    state: () => ({ room: 0, pips: sim.player.pips, live: sim.liveShots, phase: phase() }),
    debug: {
      play(on) { debugPlay = on; },
      input(i) {
        debugInput = i ? { ...i } : null;
        if (!i || i.fire === undefined) debugFireWasDown = false;
      },
      frames,
      spawn(kind, x, z, room = 1) {
        if (!ENEMY_KINDS.includes(kind as EnemyKind)) throw new Error(`unknown enemy kind: ${kind}`);
        return spawnEnemy(sim, kind as EnemyKind, [x, 0, z], room);
      },
    },
  };

  void openBox();
  requestAnimationFrame(frame);
}
