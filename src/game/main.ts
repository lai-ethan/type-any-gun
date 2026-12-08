// The game shell: the run (run.ts: rooms, waves, typing a gun and one change per
// room) or the practice range (range.ts), the first-person player, the HUD with
// its text box, and the typed gun firing in the live sim. F1 or ` switches
// between the run and the range.
//
// Each frame accumulates real time and runs the active sim in fixed DT steps (at
// most MAX_STEPS per frame). The game owns the player's movement: before each sim
// step it copies position, velocity, aim and airborne into `sim.player` (and
// raises invulnerability to cover a dash: player.ts syncToSim); the sim owns
// pips, shield, invulnerability, the shots, enemies and their orbs.
// `playerMove` events (teleport, swap, recoil jump) are copied back onto the
// game's player. After each step the run or range hears the events and updates
// (waves, room clear, death; dummy respawns). The sim pauses while the text box
// is open, while the pointer is not locked, while the window is not focused,
// and after death.
//
// Presentation (gun view, shots, effects, sound, the arena HUD) reads the sim's
// events, its room notices (worldOf(sim).feed, read after every step since each
// step clears them) and state after the steps. Hit-stop on a kill slows only the
// rendered effects and robots for a few frames (fx.timeScale); screen shake and the
// kill punch move only the rendered camera. Neither touches the sim.

import * as THREE from 'three';
import type { InterpretDeps, InterpretResult } from '../interpret/index';
import { DEFAULT_MODEL, loadModel, webgpuAvailable } from '../interpret/model';
import type { Recipe } from '../recipe/schema';
import { DT, Sim, THROW_UP_SPEED, shotGravity, shotLife } from '../sim/sim';
import { MAX_PIPS, kindOf } from '../sim/enemies';
import { activeBuffs } from '../sim/buffs';
import type { FireInput, PlayerState, SimEvent, Vec3 } from '../sim/types';
import { worldOf } from '../sim/world';
import { windups, type Windup } from './render/danger';
import { cardElement } from './card';
import { createHud, emptyFrame } from './hud';
import {
  ARROW_ENEMIES, adsZoomStep, buffLine, comboMilestone, coneRadiusPx, coolHeat, crosshairGap, crosshairShape, fireHeat, hurtAngle, hurtTag, killLine, lobLandingNdcY,
  modelStatusLine, reloadProgress, scopeOverlay, screenPoint, toastFor, type ModelState, type ScreenPoint,
} from './hudmodel';
import { Input, PITCH_LIMIT } from './input';
import { NEUTRAL_BODY, PLAYER, motionOf, refillDash, resetMotion, setBody, stepPlayer, syncToSim, type BodyMods, type MoveInput } from './player';
import { Range } from './range';
import { ARENA_BOUNDS, BOSS_ROOM, LAYOUTS, MODIFIERS, MODIFIER_INFO, RANGE_LAYOUT, WALL_HEIGHT, freeSpot, type Layout, type RoomModifier } from './rooms';
import {
  ARENA_TUNE, bossFor, completeTutorial, dailySpec, gunFamilyWord, legalLoadout, loadSave, memoryStore, profileOf, setPinned, toggleChip, writeSave, applyRun,
  type KeyValueStore, type LockerEntry, type SaveData, type TutorialContext, type TutorialEvent,
} from './progress/index';
import { COMBO_WINDOW_S, FIRST_GUN_LABEL, PAD_RADIUS, Run, comboMultiplier, PICK_TAG, type RunOptions } from './run';
import { Screens, type HangarTab, type ScreenHint } from './screens';
import { showEvent } from './eventscreen';
import { eventView } from './eventview';
import { rangeToggleAllowed } from './rangekey';
import {
  FIGHT_CONTROLS, cacheView, cardGroups, challengesView, dailyView, draftView, firstRun, hangarView, hintSeen, hintsReset, mapView, perksLine, restView, runEndView, screenHint,
  recentLines, recordsLine, statsLines, tutorialLine, whereLine, workshopView, type HintKey, type RunEndView, wantsPause,
} from './screenmodel';
import { debugSpawn, grantSave, overrideInput, resetSaveData, type DebugInput, type Mode } from './tag';
import { Audio as GunAudio } from './render/audio';
import { Fx } from './render/fx';
import { MultiKill, clutter01, hitMarkerScale, multiKillName } from './render/feel';
import { GunView, viewKey } from './render/gunview';
import { setPlayerTyped } from './render/guntheme';
import { CONTROLS_CARD_S, FIGHT_HINT_S, bossLabel, extrasShown, floorTellTag, gunNote, gunNoun, shownGunName, type BannerItem } from './hudmodel';
import { feelLine } from './feelline';
import { causeFor } from '../sim/bosses';
import { GameScene, type ArenaLayout } from './render/scene';
import { ShotLayer } from './render/shots';
import { desperationLook } from './render/flightfx';
import { CamFeel } from './render/camfeel';
import { SpeedLines } from './render/speedlines';
import { CompanionLayer } from './render/companions3d';
import { BeaconLayer } from './render/beacon';
import { measureFrame, type FrameMeasure } from './render/measure';
import { companionsOf } from '../sim/companions';

/** Sim steps per frame at most; a longer stall is dropped rather than caught up. */
const MAX_STEPS = 5;
/** Real seconds counted per frame at most (a frame after a long stall). */
/** ADS zoom for every gun, and for a sniper (its scope). */
const ADS_MIN_ZOOM = 1.6;
const ADS_SNIPER_ZOOM = 3.5;
const MAX_FRAME_S = 0.25;
/** How long the gun's building animation is planned to last, by interpreter (seconds). */
const MODEL_BUILD_S = 6;
const MATCHER_BUILD_S = 0.5;
/** Keys (KeyboardEvent.code) that switch between the run and the range. R is reload. */
const RANGE_KEYS: ReadonlySet<string> = new Set(['F1', 'Backquote']);


const arenaOf = (layout: Layout): ArenaLayout => ({ bounds: ARENA_BOUNDS, wallHeight: WALL_HEIGHT, solids: layout.solids, name: layout.name, landmark: layout.landmark, dress: layout.dress });
const makeSim = (layout: Layout, seed: number) => new Sim({ seed, bounds: ARENA_BOUNDS, solids: layout.solids });
const newSeed = () => Date.now() % 2 ** 31;

export function boot(root: HTMLElement, canvas: HTMLCanvasElement): void {
  const hud = createHud(root);
  const view = new GameScene(canvas, arenaOf(RANGE_LAYOUT));
  const shots = new ShotLayer(view.scene);
  const gun = new GunView(view.camera);
  const fx = new Fx(view.scene, view.camera);
  fx.onBossDown = () => hud.bossDefeated();
  // The gun's companions (sim/companions.ts): drones, pets, turrets, orbs, decoys.
  const companions = new CompanionLayer(view.scene);
  const audio = new GunAudio();
  // A pick's new part snapping onto the gun: one quiet click.
  gun.onSnap = () => audio.ui('click');
  // Camera feel on top of the player's motion (camfeel.ts): FOV curve, slide drop and roll, landing thump, speed lines.
  const camFeel = new CamFeel();
  const speedLines = new SpeedLines(view.camera);
  // Columns of light over the challenge pad and the Mending Spring, seen from anywhere in the room.
  const beacons = new BeaconLayer(view.scene);
  // The newer flights' moments (shots.ts): an airdrop's whistle and impact, a phasing shot slipping into a wall.
  shots.onCue = {
    airdropFall(_pos, fallS) { audio.airdropFall(fallS); },
    airdropLand(pos, css) { audio.airdropLand(); fx.airdropImpact(pos, css); },
    phaseEnter(pos, css) { audio.phaseThrough(); fx.phaseRipple(pos, css); },
  };

  const me: PlayerState = { pos: [0, 0, 0], vel: [0, 0, 0], aim: [0, 0, -1], pips: PLAYER.pips, airborne: false, shieldS: 0, invulnS: 0 };
  let mode: Mode = 'run';

  // ------------------------------------------------------------ the save and the screens
  const store: KeyValueStore = (() => { try { return window.localStorage ?? memoryStore(); } catch { return memoryStore(); } })();
  const loaded = loadSave(store);
  let save: SaveData = { ...loaded.data, loadout: legalLoadout(loaded.data) };
  const saveReadOnly = loaded.readOnly;
  const persist = () => { writeSave(store, save, saveReadOnly); };
  const screens = new Screens(root, {
    click: () => audio.ui('click'), back: () => audio.ui('back'), perk: () => audio.perkPick(), levelUp: () => audio.levelUp(),
  });
  if (loaded.status === 'corrupt') screens.toast('SAVE DAMAGED · BACKUP KEPT · NEW SAVE');
  else if (loaded.status === 'newer') screens.toast('NEWER SAVE · READ ONLY');
  /** Between runs (the hangar is up). */
  let atHangar = true;
  let hangarTab: HangarTab = 'loadout';
  let hangarError: string | null = null;
  /** The finished run's sequence (XP, unlocks), once the career has it. */
  let endView: RunEndView | null = null;
  /** A locker gun's first prompt, typed into the next gun box. */
  let prefill: string | null = null;
  /** A gun box held back (none now: the first gun's box opens at once so no keystroke is lost). */
  let heldAsk: string | null = null;
  let focused = document.hasFocus();
  /** Shared by every interpret call; `model` is set once it has loaded. */
  const interpretDeps: InterpretDeps = {};

  // Debug surface (window.__tag.debug): no effect until called.
  /** play(true): run without pointer lock or window focus. */
  let debugPlay = false;
  /** input(i): fields that override the real input every step. */
  let debugInput: Partial<DebugInput> | null = null;
  /** Whether the overridden trigger was down last step, for the press edge. */
  let debugFireWasDown = false;

  const locked = () => document.pointerLockElement === canvas;
  /** Esc (or debug.pause) asked for the pause panel in a fight, pointer lock or not (wantsPause); cleared on resume. */
  let pauseAsked = false;
  const paused = () => hud.asking || screens.open || pauseAsked || (!debugPlay && (!locked() || !focused));
  const input = new Input(canvas, () => !paused());
  /** The view's zoom from aiming down sights (1 = none). */
  let adsZoom = 1;
  /** The sniper's scope overlay (index.html #scope). */
  const scopeEl = document.getElementById('scope') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'scope' }));
  const auraFeet = new THREE.Vector3();

  // The gun in hand, by its part layout: a new room (or a scaled copy of the same gun)
  // keeps it in hand instead of throwing it away and flying the same parts back in.
  let shownKey = '';
  let apart = false;
  // The model's status shows only until the first gun is in hand (hudmodel.modelStatusLine): never stuck.
  let modelState: ModelState = { kind: 'failed' };
  let gunIn = false;
  const showModel = () => hud.setModelStatus(modelStatusLine(modelState, gunIn));
  // What was typed for the gun in hand (its first prompt and each change): the view and its shots theme from it too.
  const promptsNow = (): readonly string[] => {
    try { return mode === 'range' ? range.prompts : run.state.prompts; } catch { return []; } // not built yet
  };
  // The gun card's note: "no change" when an edit changed nothing, how a charge gun fires.
  let noteFrom: Recipe | null = null;
  /** The start gun's typed thing (hudmodel.gunNoun), kept in the gun's shown name all run. */
  let startNoun: string | undefined;
  /** The gun's name as shown (shownGunName): the typed thing always in it. */
  const gunShownName = (r: Recipe) => shownGunName(r.look.name, startNoun, r.projectile.thing);
  /** The run's state for the end card, its gun named as shown (gunShownName). */
  const namedState = <S extends { recipe: Recipe }>(st: S): S => ({ ...st, recipe: { ...st.recipe, look: { ...st.recipe.look, name: gunShownName(st.recipe) } } });
  let notePrompts = 0;
  const showGun = (r: Recipe) => {
    if (!gunIn) { gunIn = true; showModel(); }
    const prompts = promptsNow();
    setPlayerTyped(r.look.name, prompts.join(' '));
    // The start gun's typed thing stays in its name all run; how it plays shows under it whenever that changes.
    if (prompts.length <= 1) startNoun = gunNoun(r);
    hud.setGunNoun(startNoun, r.projectile.thing);
    hud.setFeel(feelLine(r));
    const edited = prompts.length > notePrompts && notePrompts > 0;
    hud.setGunNote(gunNote(noteFrom, r, edited));
    noteFrom = r;
    notePrompts = prompts.length;
    // Keyed by everything the view shows (family, payload theme, colours): an edit always rebuilds the hand.
    const key = viewKey(r);
    if (key !== shownKey || apart) gun.build(r.look, r.emitter, r);
    shownKey = key;
    apart = false;
    fx.setGun(r.look, r.emitter, gun.muzzle, r.projectile.speed, r);
  };
  // The gun comes apart while it is rebuilt (the model takes seconds, the matcher none).
  const assemble = () => {
    apart = true;
    gun.assemble(interpretDeps.model?.ready ? MODEL_BUILD_S : MATCHER_BUILD_S);
  };

  /** The room number the theme and the music read: the boss room's for a boss, else the rooms in turn. */
  const themeRoom = () => (run.state.kind === 'boss' ? BOSS_ROOM : ((Math.max(1, run.state.room) - 1) % (BOSS_ROOM - 1)) + 1);
  const run = new Run({
    hud, interpretDeps, makeSim,
    ask: (label) => {
      // The box opens at once, focused, so no key typed after Enter is lost; the controls show in the first fight instead.
      if (label === FIRST_GUN_LABEL) learn('moved');
      void openBox(label);
    },
    on: {
      onBuild: () => { if (mode === 'run') assemble(); },
      onGun: (r) => { if (mode === 'run') showGun(r); },
      onRoom: (sim, layout) => { if (mode === 'run') { view.setBossLook(bossFor(run.progress.act).id); enterSim(sim, layout, true); } },
      onClearHeal: (_n, text) => hud.arena.toast(text, 'pip'),
      onOffers: () => { shownScreen = ''; },
      onDead: (state) => {
        // The card goes into the run-end screen; the cursor comes back for its buttons.
        deathCard = cardElement(namedState(state), false);
        finishRun();
      },
      // A win gets its card too (the gun, the prompts, the score, and its Save button), like a death.
      onWon: () => { hud.cancelAsk(); heldAsk = null; try { deathCard = cardElement(namedState(run.state), false); } catch { deathCard = null; } finishRun(); },
    },
  });
  /** A debug hook shaped the run in progress (killAll, die, room/node/boss jumps): it earns no challenges. */
  let debugUsed = false;
  /** The card of the run that just ended, until a new run starts. */
  let deathCard: HTMLElement | null = null;
  let shownCurse = '';
  function showDeathCard(): void {
    hud.setBanner(null);
    if (locked()) document.exitPointerLock();
  }

  /** The run ended (death or win): the career takes it, the save is written, the sequence shows. */
  function finishRun(): void {
    const r = run.state.recipe;
    const t = run.typedGun;
    const family = gunFamilyWord({ frame: t.look.frame, object: t.look.object, kind: t.emitter.kind, count: t.emitter.count, rate: t.emitter.rate });
    const report = applyRun(save, debugUsed ? { ...run.summary, debug: true } : run.summary, { name: r.look.name, description: r.description, family }, run.mods.xpMul);
    save = { ...report.save, loadout: legalLoadout(report.save) };
    debugUsed = false;
    persist();
    endView = runEndView(report, run.summary, gunShownName(r), { feel: feelLine(r), tagOf: (t) => takenTags.get(t) });
    shownScreen = '';
    if (mode === 'run') showDeathCard();
  }

  /** Starts a run with the hangar's loadout (a daily: tier 0 and the day's twist). */
  /** Each card taken this run, by its title: the tag it wore (YOU TYPED, EFFECT, a card of the gun's own: YOUR FRIDGE…). */
  const takenTags = new Map<string, string>();
  function noteTaken(i: number): void {
    const c = run.offers()?.[i];
    if (c) takenTags.set(c.title, (c as { tag?: string }).tag ?? PICK_TAG[c.cat] ?? '');
  }

  function startRun(daily = false): void {
    takenTags.clear();
    const pr = profileOf(save);
    const lo = save.loadout;
    const opts: RunOptions = {
      tier: daily ? 0 : lo.tier, chips: lo.chips, overclocked: lo.overclock, startBonus: daily ? null : lo.startBonus,
      pools: pr.pools, biomes: [...pr.biomes], objectives: pr.objectives, daily: daily ? today() : null,
    };
    atHangar = false;
    endView = null;
    deathCard = null;
    bannerRoom = -1;
    shownScreen = '';
    hud.hideCard();
    screens.hide();
    const started = run.start(newSeed(), Date.now(), opts);
    // A daily is the day's gun: everyone types the same words (dailySpec), so it is typed for the player.
    if (daily) void started.then(() => typeGun(dailySpec(today()).gun));
    lock();
  }
  const today = () => new Date().toISOString().slice(0, 10);

  function toHangar(): void {
    atHangar = true;
    hud.cancelAsk();
    hud.hideCard();
    hud.setBanner(null);
    if (locked()) document.exitPointerLock();
    shownScreen = '';
  }
  const range = new Range({
    hud, interpretDeps, makeSim,
    on: {
      onBuild: () => { if (mode === 'range') assemble(); },
      onGun: (r) => { if (mode === 'range') showGun(r); },
    },
  });
  // The run has the HUD first; a build finishing in the inactive mode leaves the HUD alone.
  range.setActive(false);
  const active = (): Run | Range => (mode === 'run' ? run : range);
  /** The BodyMods last given to setBody. */
  let shownBody: BodyMods | null = null;
  run.hooks.sink.dashRefill = (n) => refillDash(me, n);
  const dead = () => mode === 'run' && run.state.phase === 'dead';

  /** The player, camera and arena move into `sim`'s world (a new room, or switching run ↔ range). */
  function enterSim(sim: Sim, layout: Layout, faceForward: boolean): void {
    view.setArena({ ...arenaOf(layout), room: mode === 'run' ? themeRoom() : 0, biome: mode === 'run' ? run.progress.map.biome : undefined });
    hud.arena.reset();
    heat = 0;
    shownCombo = 0;
    multi.reset();
    const p = sim.player;
    me.pos = [...p.pos];
    me.vel = [...p.vel];
    me.airborne = false;
    resetMotion(me);
    companions.clear();
    if (faceForward) { input.yaw = 0; input.pitch = 0; }
    acc = 0;
    // A change being built moves into its room first; its own onGun shows the new gun.
    if (!(mode === 'run' && run.state.phase === 'building')) showGun(sim.recipe);
  }

  function lock(): void {
    if (locked() || hud.asking) return;
    try {
      const r = canvas.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    } catch { /* not allowed without a user gesture; the pause notice asks for a click */ }
  }

  /** Answers what is being asked: in the run, the first gun or the change (restarting a dead run first). */
  function typeGun(text: string): Promise<InterpretResult> {
    // An edit the reader says changed nothing (InterpretResult.noChange) puts its reason on the gun card.
    // The gun card's budget panel (what each word became, where the power went, what an edit traded) is the
    // run's and the range's own (Run.showBudget, Range.showBudget): they know the room's budget and tuning.
    const said = (p: Promise<InterpretResult>) => p.then((res) => {
      if (typeof res.noChange === 'string' && res.noChange !== '') hud.setGunNote(gunNote(null, res.recipe, true, res.noChange));
      return res;
    });
    hud.cancelAsk();
    if (mode === 'range') return said(range.type(text));
    // A won run goes to Victory first: text typed before its screen is up (a change box left open as the boss fell) starts nothing.
    if (run.state.phase === 'won' && screens.shown !== 'end') {
      heldAsk = null;
      return Promise.resolve({ recipe: run.state.recipe, via: 'matcher', ms: 0, coverage: 1, modelMs: null, unreadWords: [], readNotes: [] });
    }
    if (dead() || atHangar || run.state.phase === 'won') {
      restart();
      hud.cancelAsk();
      heldAsk = null;
    }
    return said(run.answer(text));
  }

  async function openBox(label: string): Promise<void> {
    if (hud.asking) return;
    input.clear();
    if (locked()) document.exitPointerLock();
    const asking = hud.askForGun(label);
    if (prefill !== null) {
      const box = root.querySelector<HTMLTextAreaElement>('.hud-box textarea');
      if (box) { box.value = prefill; box.dispatchEvent(new Event('input')); }
      prefill = null;
    }
    const text = await asking;
    lock(); // still inside the Enter key's user gesture
    if (text === null) return; // cancelled: Enter asks again
    try {
      await typeGun(text);
    } catch (err) {
      console.error('building the gun failed', err);
    }
  }

  function rangeLabel(): string {
    return range.prompts.length === 0 && !range.building ? FIRST_GUN_LABEL : 'CHANGE YOUR GUN · "NEW …" STARTS OVER';
  }

  function restart(): void {
    startRun(run.progress.daily !== null && !atHangar);
  }

  function toggleRange(): void {
    hud.cancelAsk();
    if (mode === 'run') {
      mode = 'range';
      hud.hideCard();
      run.setActive(false);
      range.enter(run.state.recipe, run.state.prompts, run.typedGun);
      enterSim(range.sim, range.layout, true);
      range.setActive(true);
    } else {
      mode = 'run';
      range.setActive(false);
      enterSim(run.sim, run.layout, false);
      // Repaints the run's HUD and asks what it still owes (first gun, change, or after a failed build).
      run.setActive(true);
      if (dead()) showDeathCard();
    }
    shownScreen = '';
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
    if (d) debugFireWasDown = overrideInput(d, move, fire, debugFireWasDown);
    return { move, fire };
  }

  /** Presentation for one sim event. */
  function onEvent(e: SimEvent, sim: Sim): void {
    if (e.t === 'kill') {
      // A killed enemy stays in sim.targets until the next step: its kind and rank are still there.
      const t = sim.targets.find((x) => x.id === e.target);
      if (t && t.kind !== 'dummy') { const l = killLine(kindOf(t), t.rank, run.state.boss?.name); hud.arena.kill(l.text, l.tone); }
      const head = e.crit === true && !!t && t.kind !== 'dummy';
      hud.arena.killMark(head);
      killAt[0] = e.pos[0]; killAt[1] = e.pos[1]; killAt[2] = e.pos[2];
      killedThisStep = true;
      const n = multi.kill();
      // A multi-kill outranks the headshot callout (the sting and the gold X still say headshot).
      if (n >= 2) { hud.arena.callout(multiKillName(n), n >= 4 ? 3 : n >= 3 ? 2 : 1); audio.multiKill(n); }
      else if (head) hud.arena.callout('HEADSHOT', 'head');
    } else if (e.t === 'hit') {
      // The step's hits show as one marker (settle): its biggest hit, gold if any was a crit (e.crit).
      stepHitScale = Math.max(stepHitScale, hitMarkerScale(e.damage));
      if (e.crit === true) stepHitCrit = true;
      stepHitTarget = e.target;
    } else if (e.t === 'fire') {
      heat = fireHeat(heat, sim.recipe.emitter.kick, sim.recipe.emitter.rate);
    } else if (e.t === 'playerHurt') {
      hurtThisStep = true;
      if (!e.absorbed) { hurtLost = true; hurtCause = e.cause; hurtFrom = e.from ?? null; }
    } else if (e.t === 'bossPhase') {
      hud.arena.toast(`${bossLabel(run.state.boss?.name)} · PHASE ${e.phase}`, 'phase');
    }
    if (e.t === 'playerMove') {
      me.pos[0] = e.pos[0]; me.pos[1] = e.pos[1]; me.pos[2] = e.pos[2];
      me.vel[0] = e.vel[0]; me.vel[1] = e.vel[1]; me.vel[2] = e.vel[2];
    } else if (e.t === 'playerHurt' && e.absorbed) {
      // A hit the shield absorbed is not a hurt: only the scene's shield flash shows it (and the sound).
      view.onEvent(e);
      audio.onEvent(e, sim);
      return;
    }
    gun.onEvent(e);
    fx.onEvent(e);
    audio.onEvent(e, sim);
    view.onEvent(e);
  }

  /** Events to the presentation, then the step's room notices, then to the run or range, which then updates. */
  /** This step's hits, shown as one hit marker once its events are read. */
  let stepHitScale = 0, stepHitCrit = false, stepHitTarget = -1;
  function settle(cur: Run | Range, events: SimEvent[]): void {
    hurtThisStep = false;
    hurtCause = undefined;
    hurtFrom = null;
    hurtLost = false;
    killedThisStep = false;
    const scoreBefore = run.state.score;
    stepHitScale = 0; stepHitCrit = false; stepHitTarget = -1;
    for (const e of events) onEvent(e, cur.sim);
    if (stepHitScale > 0) {
      // A marked target (the mark adds damage) shows as a second, magenta cue: one lookup per step, not per hit.
      let marked = false;
      for (const x of cur.sim.targets) if (x.id === stepHitTarget) { marked = (x.status.mark ?? 0) > 0; break; }
      hud.arena.hit(stepHitScale, stepHitCrit, marked);
    }
    const feed = worldOf(cur.sim).feed;
    let hazardHurt = false;
    for (const f of feed) {
      audio.onFeed(f);
      const toast = f.t === 'phase' ? null : toastFor(f, run.state.boss?.name); // a phase change toasts from its bossPhase event
      if (toast) hud.arena.toast(toast.text, toast.tone);
      if (f.t === 'hazard') hazardHurt = true;
    }
    if (hurtThisStep) showHurtDirection(cur.sim, feed, hazardHurt);
    if (hurtThisStep) graceFrom = cur.sim.time;
    cur.onSimEvents(events);
    cur.update();
    // The score a kill earned pops up where the enemy died.
    const gained = Math.round(run.state.score - scoreBefore);
    if (killedThisStep && gained > 0 && cur === run && extras.scorePops) fx.scorePop(killAt, `+${gained}`);
  }
  /** Where this step's last kill happened, for its score pop; multi-kill chains. */
  const killAt: Vec3 = [0, 0, 0];
  let killedThisStep = false;
  const multi = new MultiKill();

  // ------------------------------------------------------------ damage direction

  /** The hostile orb nearest the player before the step (the one that hits is gone after it). */
  const orbNear = { d2: Infinity, x: 0, z: 0, vx: 0, vz: 0 };
  let hurtThisStep = false;
  /** This step's health loss: what it was and where it came from (the sim's playerHurt cause and from). */
  let hurtCause: string | undefined;
  let hurtFrom: Vec3 | null = null;
  let hurtLost = false;
  /** Sim time of the last hit taken: the health bar shows its grace (no further hit lands) while invulnS runs after it. */
  let graceFrom = -Infinity;
  function noteNearestOrb(sim: Sim): void {
    orbNear.d2 = Infinity;
    const p = sim.player.pos;
    for (const o of sim.orbs) {
      const dx = o.pos[0] - p[0], dy = o.pos[1] - p[1] - 1, dz = o.pos[2] - p[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < orbNear.d2) { orbNear.d2 = d2; orbNear.x = o.pos[0]; orbNear.z = o.pos[2]; orbNear.vx = o.vel[0]; orbNear.vz = o.vel[2]; }
    }
  }
  /**
   * A hit landed: a wedge points where it came from — a blast going off this step,
   * else the orb that was about to hit (back along its flight), else the nearest enemy.
   */
  function showHurtDirection(sim: Sim, feed: readonly { t: string; pos: Vec3 }[], underfoot = false): void {
    const p = sim.player.pos;
    // Only a health lost is tagged (a shield's block shows its own flash).
    const tag = hurtLost ? hurtTag(hurtCause) : undefined;
    // A floor hazard is under the player's feet: the tag says it, no arrow points anywhere.
    if (underfoot || hurtCause === 'LAVA' || hurtCause === 'SPIKES') { if (tag) hud.arena.hurt(null, tag); return; }
    let sx = NaN, sz = NaN;
    if (hurtFrom) { sx = hurtFrom[0]; sz = hurtFrom[2]; }
    if (Number.isNaN(sx)) for (const f of feed) if (f.t === 'blast') { sx = f.pos[0]; sz = f.pos[2]; }
    if (Number.isNaN(sx) && orbNear.d2 < 16) {
      // Where the orb came from: back along its velocity.
      sx = orbNear.x - orbNear.vx * 0.3; sz = orbNear.z - orbNear.vz * 0.3;
    }
    if (Number.isNaN(sx)) {
      let best = Infinity;
      for (const t of sim.targets) {
        if (!t.alive || t.kind === 'dummy') continue;
        const d2 = (t.pos[0] - p[0]) ** 2 + (t.pos[2] - p[2]) ** 2;
        if (d2 < best) { best = d2; sx = t.pos[0]; sz = t.pos[2]; }
      }
    }
    if (Number.isNaN(sx) || (Math.abs(sx - p[0]) < 1e-3 && Math.abs(sz - p[2]) < 1e-3)) { if (tag) hud.arena.hurt(null, tag); return; }
    const ang = hurtAngle(p[0], p[2], input.yaw, sx, sz);
    hud.arena.hurt(ang, tag);
    fx.hurtFrom(ang);
  }

  function tick(): void {
    const cur = active();
    const sim = cur.sim;
    const { move, fire } = stepInput();
    // The run's body (chips and perks); the range is the plain body.
    const want = mode === 'run' ? run.body : NEUTRAL_BODY;
    if (want !== shownBody) { shownBody = want; setBody(me, want); }
    stepPlayer(me, move, cur.layout.solids, ARENA_BOUNDS, DT);
    const moveEvents = motionOf(me).events;
    if (mode === 'run') for (const ev of moveEvents) if (ev.t === 'dash' || ev.t === 'jump' || ev.t === 'land' || ev.t === 'slide') run.onMove(ev.t);
    audio.onMove(moveEvents);
    for (const ev of moveEvents) if (ev.t === 'land') camFeel.land(ev.impact);
    // Position, velocity, aim, airborne, and the dash's moment of invulnerability.
    syncToSim(me, sim.player);
    noteNearestOrb(sim);
    settle(cur, sim.step(fire));
  }

  function phase(): string {
    if (mode === 'run') {
      const p = run.state.phase;
      return p === 'fighting' && paused() && !hud.asking ? 'paused' : p;
    }
    return hud.asking ? 'typing' : range.building ? 'building' : paused() ? 'paused' : 'playing';
  }

  function pauseNotice(): string | null {
    if (!paused() || hud.asking || dead()) return null;
    if (mode === 'range') return 'PAUSED · ENTER TYPE GUN · ` BACK TO RUN';
    return null; // the run's pause panel (screens.pause) says it
  }

  // HUD: everything is written through hud.arena.frame, which writes only what changed.
  let shownNotice: string | null = null;
  /** Crosshair fire heat (0..1). */
  let heat = 0;
  /** The run's combo last frame (milestones), and the room whose modifier banner has shown. */
  let shownCombo = 0;
  let bannerRoom = -1;
  const hf = emptyFrame();
  /** What shows beyond the basics (hudmodel.extrasShown): nothing extra until a first run is over. */
  let extras = extrasShown(firstRun(save));
  function updateHud(dt: number): void {
    const sim = active().sim;
    const st = run.state;
    const inRun = mode === 'run';
    const mo = motionOf(me);
    heat = coolHeat(heat, dt);
    hf.run = inRun;
    extras = extrasShown(firstRun(save));
    hf.simple = !extras.score;
    hf.pips = sim.player.pips;
    hf.maxPips = mode === 'run' ? run.progress.health.maxPips : 0;
    hf.shieldS = sim.player.shieldS;
    // The grace after a hit: the health bar flashes while no further hit can land (not for a dash's moment).
    hf.grace = sim.player.invulnS > 0 && sim.time - graceFrom < 1.5 && sim.player.pips > 0;
    hf.boostS = sim.damageBoostS;
    // Desperation (flightfx.ts): the gun's heat and the screen edge, by missing health.
    const desp = desperationLook(sim.recipe.emitter.desperation ?? 0, sim.player.pips, MAX_PIPS);
    hf.desp01 = desp.level;
    // Standing in a landing zone about to go off: "STOMP · MOVE" by the crosshair (the boss's pattern names it).
    const wd = worldOf(sim);
    let tellCause: string | undefined;
    for (const b of wd.bosses.values()) if (b.state === 'tell' && b.pattern && (b.pattern.shape === 'circles' || b.pattern.shape === 'slam')) { tellCause = causeFor(b.pattern); break; }
    // Lava underfoot marks the player's feet the same way (sim/enemies.ts): it says LAVA, as its toast does.
    hf.floorTell = wd.lavaStoodS > 0 ? 'LAVA · MOVE' : floorTellTag(wd.telegraphs, sim.player.pos[0], sim.player.pos[2], tellCause) ?? '';
    gun.setDesperation(desp.level, desp.rate);
    gun.setTunes(mode === 'run' ? run.tunes : 0);
    hf.ammo = sim.ammo;
    hf.mag = sim.recipe.emitter.magazine;
    hf.melee = sim.recipe.emitter.kind === 'melee';
    hf.reload01 = reloadProgress(sim.reloadLeft, sim.recipe.emitter.reloadS);
    hf.charge01 = chargeFraction();
    hf.dash01 = mo.dashReady01;
    hf.speed = mo.hSpeed;
    // Aimed down sights the crosshair tightens with the gun's pose.
    hf.gap = crosshairGap(sim.recipe.emitter.spreadDeg, heat, mo.speed01 + Math.max(0, (mo.hSpeed - PLAYER.speed) / PLAYER.speed), me.airborne) * (1 - 0.55 * gun.ads);
    const rc = sim.recipe;
    hf.shape = crosshairShape(rc.emitter.kind);
    if (hf.shape === 'circle') hf.ringPx = coneRadiusPx(rc.emitter.spreadDeg, view.camera.fov, window.innerHeight, hf.gap);
    if (hf.shape === 'lob') {
      const ndc = lobLandingNdcY(rc.projectile.speed, THROW_UP_SPEED, shotGravity(rc), input.pitch, PLAYER.eyeHeight + mo.eyeOffset, view.camera.fov, shotLife(rc));
      hf.landPx = Number.isFinite(ndc) ? (-ndc * window.innerHeight) / 2 : Number.NaN;
    }
    if (inRun) {
      hf.score = st.score;
      hf.combo = st.combo;
      hf.comboMult = comboMultiplier(st.combo);
      hf.combo01 = st.comboS / COMBO_WINDOW_S;
      const fighting = st.phase === 'fighting';
      if (fighting) {
        // The room's wave entries due so far of all.
        const wp = run.waveProgress();
        hf.wave = wp.due;
        hf.waves = wp.of;
      } else { hf.wave = 0; hf.waves = 0; }
      hf.boss = st.boss !== null;
      hf.bossHp01 = st.boss ? Math.max(0, st.boss.hp / st.boss.maxHp) : 0;
      if (st.boss) hf.bossName = st.boss.name;
      hf.bossPhase = st.boss?.phase ?? 1;
      // Combo milestones, and the room's modifiers as its fight starts.
      const m = comboMilestone(shownCombo, st.combo);
      if (m > 0 && extras.comboCallouts) { hud.arena.callout(`${m} KILL COMBO`, m >= 20 ? 3 : m >= 10 ? 2 : 1); audio.comboMilestone(m); }
      // A chain of 3 or more running out mid-fight (its timer, or a hit taken) is heard breaking.
      if (fighting && shownCombo >= 3 && st.combo === 0) audio.comboBreak(shownCombo);
      shownCombo = st.combo;
      if (fighting && bannerRoom !== st.room) {
        bannerRoom = st.room;
        const items: BannerItem[] = st.modifiers.map((k) => MODIFIER_INFO[k]);
        if (st.kind === 'boss') { const b = bossFor(st.act); items.unshift({ label: b.name.toUpperCase(), blurb: b.title, boss: true }); }
        // The room's elite mutators ("Splitting charger") join the arena's modifiers.
        for (const m of run.mutators()) items.push({ label: m.toUpperCase(), blurb: 'ELITE' });
        // A challenge says its goal first, in caps ("STAND ON THE PAD 18 S").
        const goal = run.challengeBanner();
        if (goal) items.unshift(goal);
        hud.arena.modifiers(items);
        if (items.length > 0) audio.banner();
      }
      // A kind met for the first time this run says how to beat it ("SHIELD · HIT IT FROM BEHIND OR BREAK IT").
      const lessons = run.takeLessons();
      if (fighting && lessons.length > 0) { hud.arena.modifiers(lessons); audio.banner(); }
    }
    hud.arena.frame(hf, dt);
    syncScreens(dt);
    const notice = pauseNotice();
    if (notice !== shownNotice) { shownNotice = notice; hud.setPaused(notice); }
  }

  // ------------------------------------------------------------ screens, tutorial, objective

  /** A key for what the screen layer shows: it is redrawn only when this changes. */
  let shownScreen = '';
  let shownProgress: unknown = null;
  /** The pause panel's run phase: redrawn when it changes. */
  function syncScreens(dt: number): void {
    if (mode !== 'run') { if (screens.open) screens.hide(); shownScreen = ''; screens.objective(null); screens.tutorial(null); return; }
    let want = '';
    if (atHangar) want = 'hangar';
    else if (endView && (dead() || run.state.phase === 'won')) want = 'end';
    else if (run.screen()) want = run.screen()!;
    // The intro's held gun box (heldAsk) does not block the pause: Escape in the first seconds pauses too.
    else if (!hud.asking && !dead() && wantsPause({ asked: pauseAsked, debugPlay, locked: locked(), focused })) want = 'pause';
    if (want !== 'pause') pauseAsked = false;
    const key = `${want}|${want === 'hangar' ? hangarTab + (hangarError ?? '') : ''}|${run.state.phase}|${want === 'pick' ? run.offers()?.length ?? -1 : ''}`;
    if (key !== shownScreen || (want !== 'pause' && want !== 'hangar' && want !== 'end' && shownProgress !== run.progress)) {
      shownScreen = key;
      shownProgress = run.progress;
      drawScreen(want);
    }
    // Every screen frees the cursor so its cards and buttons can be clicked (the number keys still work).
    if (want !== '' && locked()) document.exitPointerLock();
    // The objective line, the tutorial line.
    const o = run.state.objective;
    const inRoom = !atHangar && !screens.open && run.state.phase === 'fighting';
    // A won challenge says what it paid (objectiveLine, from run.objectiveReward).
    const otext = inRoom && o ? run.objectiveText() : null;
    // A timed goal (the pad, a clock) fills its chip as a progress bar.
    const timed = o && (o.kind === 'holdPad' || o.kind === 'survive' || o.kind === 'carrier') && o.goal > 0;
    screens.objective(otext, o?.status ?? 'active', timed ? (o.kind === 'carrier' ? 1 - o.progress / o.goal : o.progress / o.goal) : null);
    // The run's curses, under the top-left block while they last.
    const curse = mode === 'run' && !atHangar ? run.curseText() : '';
    if (curse !== shownCurse) { shownCurse = curse; hud.setCurses(curse); }
    tutorialTick(dt);
  }

  function drawScreen(want: string): void {
    const p = run.progress;
    // Leaving a screen (any choice on it) counts as having seen its first-time note.
    const after = () => { if (hintFor) seeHint(hintFor); hintFor = null; shownScreen = ''; if (run.state.phase === 'fighting') lock(); };
    const hint = (k: HintKey): ScreenHint | null => {
      const text = screenHint(save, k);
      hintFor = text ? k : null;
      return text ? { text, dismiss: () => { seeHint(k); hintFor = null; } } : null;
    };
    switch (want) {
      case '': screens.hide(); return;
      case 'hangar': drawHangar(); return;
      case 'end': if (endView) screens.runEnd(endView, deathCard, { again: () => startRun(false), hangar: toHangar }); return;
      case 'pick': {
        const cost = run.pickRerollCost();
        screens.pick({
          where: whereLine(p), health: run.clearHealthLine(), reroll: cost === null ? null : cost === 0 ? `Reroll (${p.rerolls})` : `Reroll · ${cost} scrap`,
          cards: run.offers()?.map((c) => ({ ...c, cat: c.tag ?? PICK_TAG[c.cat] })) ?? null,
        }, {
          pick: (i) => { try { noteTaken(i); run.pick(i); learn('picked'); } catch (err) { screens.toast(String((err as Error).message), 2); } after(); },
          reroll: () => { try { run.rerollPick(); } catch (err) { screens.toast(String((err as Error).message), 2); } after(); },
        }, hint('pick'));
        return;
      }
      case 'draft': {
        const v = draftView(p);
        if (v) screens.draft(v, {
          pick: (id) => { run.pickPerk(id); after(); },
          reroll: () => { run.reroll(); after(); },
          skip: () => { run.skipPerk(); after(); },
        }, run.state.phase === 'building', hint('draft'), hud.lastBudget);
        return;
      }
      case 'map': screens.map(mapView(p), {
        pick: (id) => { run.chooseNode(id); learn('nodeChosen'); after(); },
        boss: () => { run.enterBoss(); after(); },
      }, hint('map')); return;
      case 'workshop': {
        const v = workshopView(p);
        if (v) screens.workshop(v, {
          buy: (it) => { try { run.buy(it.buy); learn('workshopUsed'); } catch (err) { screens.toast(String((err as Error).message), 2); } after(); },
          leave: () => { run.leaveWorkshop(); run.showBudget('quiet'); after(); },
        }, hint('workshop'));
        // The workshop keeps the gun's POWER panel open at the budget its chips buy.
        run.showBudget('hold');
        return;
      }
      case 'rest': screens.rest(restView(p), { heal: () => { run.rest('heal'); after(); }, fortify: () => { run.rest('fortify'); after(); }, both: () => { run.rest('both'); after(); } }, hint('rest')); return;
      case 'cache': { const v = cacheView(p); if (v) screens.cache(v, { leave: () => { run.leaveCache(); after(); } }, hint('cache')); return; }
      case 'event': {
        const v = eventView(p);
        if (v) showEvent(screens, v, (i) => { run.chooseEvent(i); if (run.progress.eventResult) screens.toast(run.progress.eventResult, 4); after(); }, hint('event'));
        return;
      }
      case 'won': screens.hide(); return; // the run-end sequence follows once the career has it
      case 'pause': {
        const st = run.state;
        screens.pause({
          depth: whereLine(p), scrap: p.scrap, perks: perksLine(p.perks), prompts: st.prompts, gun: gunShownName(active().sim.recipe), feel: feelLine(active().sim.recipe),
          cards: cardGroups(st.prompts.slice(1), (t) => takenTags.get(t)), objective: run.objectiveText(),
          volume: { ...audio.settings }, howTo: pauseHowTo,
        }, {
          howTo: () => { pauseHowTo = !pauseHowTo; shownScreen = ''; },
          restart: () => { pauseHowTo = false; startRun(false); },
          resetTips: () => { save = { ...save, tutorial: hintsReset(save.tutorial) }; persist(); screens.toast('TIPS RESET', 3); },
          resume: () => { pauseHowTo = false; pauseAsked = false; screens.hide(); shownScreen = 'resumed'; const label = heldAsk === null ? run.prompt() : null; if (label) void openBox(label); else lock(); },
          abandon: () => { pauseHowTo = false; toHangar(); },
          volume: (ch, v) => audio.setVolume(ch, v),
          mute: () => { audio.toggleMute(); shownScreen = ''; },
          range: () => toggleRange(),
        });
        return;
      }
    }
  }

  function drawHangar(): void {
    const tab = hangarTab;
    const pr = profileOf(save);
    screens.hangar(hangarView(save), {
      tab, error: hangarError, locker: save.locker, challenges: challengesView(save), stats: statsLines(save),
      daily: dailyView(save, today()), recent: recentLines(save), records: recordsLine(save), newBadges: {},
    }, {
      start: () => startRun(false),
      daily: () => startRun(true),
      tab: (t) => { hangarTab = t; hangarError = null; shownScreen = ''; },
      chip: (id) => {
        const lo = save.loadout;
        const r = toggleChip(lo.chips, id, pr.chips, pr.slots, pr.features.has('overclock') && lo.overclock);
        hangarError = r.error;
        if (!r.error) { save = { ...save, loadout: { ...lo, chips: r.equipped } }; learn('chipEquipped'); persist(); }
        shownScreen = '';
      },
      overclock: () => { save = { ...save, loadout: { ...save.loadout, overclock: !save.loadout.overclock } }; save = { ...save, loadout: legalLoadout(save) }; persist(); shownScreen = ''; },
      bonus: (id) => { save = { ...save, loadout: { ...save.loadout, startBonus: id } }; persist(); shownScreen = ''; },
      tier: (n) => { save = { ...save, loadout: { ...save.loadout, tier: n } }; persist(); shownScreen = ''; },
      play: (e: LockerEntry) => { prefill = e.prompts[0] ?? null; startRun(false); },
      pin: (e: LockerEntry) => { save = { ...save, locker: setPinned(save.locker, e.key, !e.pinned) }; persist(); shownScreen = ''; },
    }, hangarView(save).newPilot ? null : hangarHint());
  }

  /** The Hangar's first-time note (its own: the hangar redraws on every change, so closing it redraws too). */
  function hangarHint(): ScreenHint | null {
    const text = screenHint(save, 'hangar');
    return text ? { text, dismiss: () => { seeHint('hangar'); shownScreen = ''; } } : null;
  }

  /** The screen whose first-time note is up (marked seen when the player leaves the screen). */
  let hintFor: HintKey | null = null;
  /** The pause panel shows How to play. */
  let pauseHowTo = false;
  /** A screen's first-time note was seen: the save remembers it. */
  function seeHint(k: HintKey): void {
    const t = hintSeen(save.tutorial, k);
    if (t.length === save.tutorial.length) return;
    save = { ...save, tutorial: t };
    persist();
  }

  /** A tutorial step's event: the save remembers it. */
  function learn(e: TutorialEvent): void {
    const done = completeTutorial(new Set(save.tutorial), e);
    if (done.size === save.tutorial.length) return;
    save = { ...save, tutorial: [...done] };
    persist();
  }

  /** Seconds the controls card has been up; seconds of the current fight (the fight hint shows its first FIGHT_HINT_S). */
  let controlsS = 0;
  let fightS = 0;
  function tutorialTick(dt: number): void {
    if (mode !== 'run' || atHangar) { screens.tutorial(null); hud.setControls(null); return; }
    const st = run.state;
    // The first fight's controls card: up for CONTROLS_CARD_S seconds of fighting, then never again (the pause
    // screen's How to play lists them; "show the first-time notes again" brings the card back).
    const controls = st.phase === 'fighting' && !screens.open && !hud.asking && !save.tutorial.includes('hint:controls');
    if (controls && !paused()) {
      controlsS += dt;
      if (controlsS >= CONTROLS_CARD_S) { save = { ...save, tutorial: [...save.tutorial, 'hint:controls'] }; persist(); controlsS = 0; }
    } else if (controlsS > 0 && st.phase !== 'fighting' && !save.tutorial.includes('hint:controls')) {
      // The first room is over: the card has had its room.
      save = { ...save, tutorial: [...save.tutorial, 'hint:controls'] }; persist(); controlsS = 0;
    }
    if (st.phase !== 'fighting') fightS = 0;
    else if (!paused()) fightS += dt;
    hud.setControls(controls ? FIGHT_CONTROLS : null);
    if (st.prompts.length >= 1) learn('gunBuilt');
    if (run.summary.nodesByAct.some((n) => n > 0)) learn('roomCleared');
    let ctx: TutorialContext = 'other';
    if (screens.open) ctx = 'other'; // the screens show their own tips
    else if (heldAsk !== null) ctx = 'intro';
    else if (hud.asking) ctx = st.phase === 'typing' ? 'typingGun' : 'other';
    else if (st.phase === 'fighting') ctx = fightS <= FIGHT_HINT_S ? 'fighting' : 'other';
    // A boss banner holds the centre: the hint waits under it (hud.centreBusy).
    screens.tutorial(hud.arena.centreBusy() ? null : tutorialLine(save, ctx));
  }

  /** Arrows to the last few enemies when they are off screen. */
  const arrowPts: ScreenPoint[] = Array.from({ length: ARROW_ENEMIES }, () => ({ onScreen: true, x: 0, y: 0, angle: 0, dist: 0 }));
  const enemyPos: Vec3 = [0, 0, 0];
  function updateArrows(eyeAt: Vec3, yaw: number, pitch: number): void {
    const sim = active().sim;
    let living = 0;
    for (const t of sim.targets) if (t.alive && t.kind !== 'dummy') living++;
    let n = 0;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    // The boss always has an arrow (however many adds are up): it is never lost off-screen.
    const boss = dead() ? undefined : sim.targets.find((t) => t.alive && t.kind === 'boss');
    if (boss) {
      enemyPos[0] = boss.pos[0]; enemyPos[1] = boss.pos[1]; enemyPos[2] = boss.pos[2];
      screenPoint(arrowPts[n++]!, eyeAt, yaw, pitch, enemyPos, view.camera.fov, aspect);
    }
    if (living > 0 && living <= ARROW_ENEMIES && !dead()) {
      for (const t of sim.targets) {
        if (!t.alive || t.kind === 'dummy' || t === boss || n >= ARROW_ENEMIES) continue;
        enemyPos[0] = t.pos[0]; enemyPos[1] = t.pos[1]; enemyPos[2] = t.pos[2];
        screenPoint(arrowPts[n++]!, eyeAt, yaw, pitch, enemyPos, view.camera.fov, aspect);
      }
    }
    // A pad to hold, off the player's feet: its own arrow while it is off screen.
    const ob = mode === 'run' && !dead() ? run.state.objective : null;
    let pad: ScreenPoint | null = null;
    if (ob && ob.status === 'active' && ob.kind === 'holdPad' && !ob.onPad && run.pad) {
      enemyPos[0] = run.pad[0]!; enemyPos[1] = (run.pad[1] ?? 0) + 0.5; enemyPos[2] = run.pad[2]!;
      pad = screenPoint(padPt, eyeAt, yaw, pitch, enemyPos, view.camera.fov, aspect);
    }
    hud.arena.arrows(arrowPts, n, window.innerWidth, window.innerHeight, boss !== undefined, pad);
    // Shots being wound up at the player off screen: a danger marker on the screen's edge, pointing at each.
    let k = 0;
    if (!dead()) {
      const wn = windups(worldOf(sim).telegraphs, sim.targets, sim.player.pos, windupList);
      for (let i = 0; i < wn && k < threatPts.length; i++) {
        const w = windupList[i]!;
        screenPoint(threatPts[k]!, eyeAt, yaw, pitch, w.pos, view.camera.fov, aspect);
        if (threatPts[k]!.onScreen) continue;
        threatU[k++] = w.u;
      }
    }
    hud.arena.threats(threatPts, threatU, k, window.innerWidth, window.innerHeight);
  }
  const windupList: Windup[] = [];
  const threatPts: ScreenPoint[] = Array.from({ length: 4 }, () => ({ onScreen: true, x: 0, y: 0, angle: 0, dist: 0 }));
  const threatU: number[] = [0, 0, 0, 0];
  const padPt: ScreenPoint = { onScreen: true, x: 0, y: 0, angle: 0, dist: 0 };

  /** On-screen points of what could be aimed at (each enemy's centre, a boss's top and bottom too): the gun fades over them. */
  const behindPts: { x: number; y: number }[] = [];
  const behindSp: ScreenPoint = { onScreen: true, x: 0, y: 0, angle: 0, dist: 0 };
  function updateBehind(eyeAt: Vec3, yaw: number, pitch: number): void {
    const sim = active().sim;
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    let n = 0;
    for (const t of sim.targets) {
      if (!t.alive || n >= 24) continue;
      const ys = t.kind === 'boss' ? [-0.7, 0, 0.7] : [0];
      for (const k of ys) {
        enemyPos[0] = t.pos[0]; enemyPos[1] = t.pos[1] + k * t.radius; enemyPos[2] = t.pos[2];
        screenPoint(behindSp, eyeAt, yaw, pitch, enemyPos, view.camera.fov, aspect);
        if (!behindSp.onScreen) continue;
        const p = behindPts[n] ?? (behindPts[n] = { x: 0, y: 0 });
        p.x = behindSp.x; p.y = behindSp.y; n++;
      }
    }
    behindPts.length = n;
    gun.setBehind(behindPts);
  }

  /** Charge gun being held: 0..1 of the way to full; 0 otherwise. */
  function chargeFraction(): number {
    const sim = active().sim;
    const e = sim.recipe.emitter;
    if (e.kind !== 'charge' || e.chargeS <= 0 || sim.reloadLeft > 0) return 0;
    return 1 - sim.chargeLeft / e.chargeS;
  }

  let acc = 0;
  /** The sim part of a frame: fixed steps for `dt` of real time. `go` ignores pause (debug.frames). */
  function simulate(dt: number, go: boolean): void {
    if (hud.asking || dead() || (!go && paused())) { acc = 0; return; }
    acc += dt;
    let n = 0;
    // A room clear or death mid-frame opens the box or stops the run: no more steps this frame.
    while (acc >= DT && n < MAX_STEPS && !hud.asking && !dead()) { tick(); acc -= DT; n++; }
    if (acc >= DT) acc = 0; // too far behind: drop the rest
  }

  /** The presentation part of a frame, before rendering. */
  function present(dt: number): void {
    updateHud(dt);
    gun.setCharge(chargeFraction());
    // Sideways speed relative to the view (right = (cos yaw, 0, -sin yaw)), for the gun's dash lean.
    gun.setMotion(motionOf(me), me.airborne, me.vel[1], me.vel[0] * Math.cos(input.yaw) - me.vel[2] * Math.sin(input.yaw));
    gun.update(dt, Math.hypot(me.vel[0], me.vel[2]), dt > 0 ? input.takeYawDelta() / dt : 0);
    multi.step(dt);
    fx.update(dt);
    fx.syncZones(active().sim.zones, dt * fx.timeScale);
    fx.syncMatter(active().sim, dt * fx.timeScale);
    const sim = active().sim;
    audio.frame(dt, { sim, phase: phase(), room: mode === 'run' ? themeRoom() : 0, enemies: mode === 'run' ? run.enemiesLeft() : 0, charge01: chargeFraction(), speed: motionOf(me).hSpeed, combo: mode === 'run' ? run.state.combo : 0 });
  }

  const eye: Vec3 = [0, 0, 0];
  /** debug.view's parked camera: x, y, z, yaw, pitch (null: the player's eye). */
  let debugView: [number, number, number, number, number] | null = null;
  const eyeW = new THREE.Vector3();
  const muzzleW = new THREE.Vector3();
  /** Seconds on the current map stop's diorama (its camera sway). */
  let stopT = 0;
  function draw(dt: number): void {
    const s = fx.shakePos;
    const sim = active().sim;
    // eyeOffset: head bob, landing dip and crouch (player.ts); the renderer may read the rest of motionOf(me).
    const mo = motionOf(me);
    // Sideways speed across the view (right = (cos yaw, 0, -sin yaw)): a slide cants away from it.
    camFeel.step(dt, mo, me.vel[0] * Math.cos(input.yaw) - me.vel[2] * Math.sin(input.yaw));
    eye[0] = me.pos[0] + s.x; eye[1] = me.pos[1] + PLAYER.eyeHeight + mo.eyeOffset + camFeel.drop + s.y; eye[2] = me.pos[2] + s.z;
    view.setFovKick(Math.max(mo.fovKick, camFeel.fov));
    // Aiming down sights with a scoped gun (Emitter.zoom) narrows the view on top of the speed kick.
    // Every gun zooms when aimed (ADS_MIN_ZOOM); a sniper at least ADS_SNIPER_ZOOM behind a scope overlay.
    const aiming = (debugInput?.ads ?? input.ads) && !dead();
    const scoped = gun.family === 'sniper';
    const zoomTo = Math.max(scoped ? ADS_SNIPER_ZOOM : ADS_MIN_ZOOM, sim.recipe.emitter.zoom ?? 1);
    adsZoom = adsZoomStep(adsZoom, aiming, zoomTo, dt);
    view.setZoom(adsZoom);
    gun.setAds(aiming, scoped);
    gun.setShieldRearm(sim.shieldRearmS);
    gun.setGuard(sim.guardUp, sim.guardHits, sim.shieldRearmS);
    // A bolt-action or a typed scope: a light ring while aimed in (scopeOverlay), never darkening the view.
    const overlay = scopeOverlay(sim.recipe, gun.family);
    scopeEl.classList.toggle('on', overlay !== 'none' && gun.ads > 0.85 && !debugView);
    scopeEl.classList.toggle('ring', overlay === 'ring');
    document.body.classList.toggle('ads', gun.ads > 0.5);
    // Running buffs and boosts, seconds left.
    const timers: { name: string; s: number }[] = activeBuffs(sim);
    if (sim.damageBoostS > 0) timers.push({ name: 'damage', s: sim.damageBoostS });
    if (sim.rateBoostS > 0) timers.push({ name: 'rapid', s: sim.rateBoostS });
    if (sim.player.shieldS > 0) timers.push({ name: 'shield', s: sim.player.shieldS });
    hud.setBuffs(buffLine(timers));
    // Buff auras: speed lines at the feet, a shield bubble, a glow on the gun.
    auraFeet.set(me.pos[0], me.pos[1], me.pos[2]);
    view.setAuras(dt, {
      speed: timers.some((t) => t.name === 'speed') ? 1 : 0,
      shield: sim.player.shieldS > 0 || sim.player.invulnS > 0 ? 1 : 0,
      damage: sim.damageBoostS > 0 ? 1 : 0,
    }, auraFeet, dead() ? null : gun.muzzle);
    speedLines.update(dt, dead() ? 0 : camFeel.lines, mo.hSpeed, Math.tan((view.camera.fov * Math.PI) / 360), view.camera.aspect);
    view.setDarkness(mode === 'run' && run.dark());
    updateArrows(eye, input.yaw, input.pitch);
    updateBehind(eye, input.yaw, input.pitch);
    // The shots are drawn against this frame's camera and gun: a gun's shot leaves its barrel.
    let yaw = input.yaw + fx.shakeYaw, pitch = input.pitch + fx.shakePitch + camFeel.pitch;
    // debug.view: a parked camera for captures (the gun hides).
    if (debugView) { eye[0] = debugView[0]; eye[1] = debugView[1]; eye[2] = debugView[2]; yaw = debugView[3]; pitch = debugView[4]; }
    // A Cache, Rest or Workshop stop: the camera visits its diorama (render/diorama.ts), with one quiet sting on arrival.
    const stop = mode === 'run' && !atHangar && (screens.shown === 'cache' || screens.shown === 'rest' || screens.shown === 'workshop') && screens.open ? screens.shown : null;
    if (stop !== view.dioramas.current) {
      view.dioramas.show(stop);
      stopT = 0;
      if (stop) audio.ui(stop === 'cache' ? 'nodeCache' : stop === 'rest' ? 'nodeRest' : 'nodeWorkshop');
    }
    if (stop && !debugView) { stopT += dt; const v = view.dioramas.pose(stop, stopT); eye[0] = v[0]; eye[1] = v[1]; eye[2] = v[2]; yaw = v[3]; pitch = v[4]; }
    gun.setVisible(!debugView && !stop);
    view.pose(eye, yaw, pitch, camFeel.roll);
    gun.muzzle.getWorldPosition(muzzleW);
    shots.setSolids(active().layout.solids);
    // A busy screen thins the gun's own effects and outlines every enemy (feel.ts clutter01).
    let own = 0;
    for (const s of sim.shots) if (!s.dead && !s.hostile) own++;
    const busy = clutter01(own);
    shots.clutter = busy;
    view.setClutter(busy);
    shots.sync(sim.shots, eyeW.set(eye[0], eye[1], eye[2]), muzzleW);
    companions.sync(companionsOf(sim), dt * fx.timeScale);
    // The challenge's world markers: the pad, the carrier.
    const om = view.objectiveMarks;
    const ob = mode === 'run' ? run.state.objective : null;
    om.pad = ob && ob.status === 'active' ? run.pad : null;
    om.padRadius = PAD_RADIUS;
    om.on = ob?.onPad === true;
    om.progress01 = ob && ob.goal > 0 ? Math.min(1, ob.progress / ob.goal) : 0;
    const carrier = ob && ob.status === 'active' && run.carrier >= 0 ? sim.targets.find((t) => t.id === run.carrier && t.alive) : undefined;
    om.carrier = carrier ? carrier.pos : null;
    beacons.begin();
    if (om.pad) beacons.add(om.pad, 0x6ad8ff, PAD_RADIUS, om.on, true);
    if (mode === 'run' && run.spring) beacons.add(run.spring, 0x5aff9a, ARENA_TUNE.springRadiusM);
    beacons.end(dt);
    // No effect, nor a pile of them, may blind the player (glare.ts).
    fx.guardGlare(dt);
    // Robots animate on the effects' clock: a kill's hit-stop slows them too.
    { const pp = sim.player.pos; view.playerPos[0] = pp[0]; view.playerPos[1] = pp[1]; view.playerPos[2] = pp[2]; }
    view.render(eye, yaw, pitch, sim.targets, dt * fx.timeScale, sim.orbs, camFeel.roll, worldOf(sim));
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

  /** A fight is running and nothing else is up: Esc / debug.pause may open the pause panel. */
  function canAskPause(): boolean {
    return mode === 'run' && !atHangar && !dead() && !hud.asking && !screens.open && run.screen() === null && run.state.phase === 'fighting';
  }

  // Pausing: focus and pointer lock.
  window.addEventListener('blur', () => { focused = false; input.clear(); });
  window.addEventListener('focus', () => { focused = true; });
  document.addEventListener('pointerlockchange', () => { if (!locked()) input.clear(); });
  // On the death card the cursor stays free for its Save button.
  window.addEventListener('mousedown', (e) => {
    if (screens.open && !(screens.shown === 'pause' && screens.isBackdrop(e.target))) return;
    if (screens.open) { if (screens.shown === 'pause') pauseAsked = false; screens.hide(); shownScreen = 'resumed'; }
    if (!hud.asking && !locked() && !dead() && !atHangar) lock();
  });
  // Sound may only start inside a user gesture; capture so the text box's own handlers cannot hide it.
  window.addEventListener('pointerdown', () => audio.unlock(), { capture: true });
  window.addEventListener('keydown', (e) => {
    audio.unlock();
    if (hud.asking && !e.repeat && (e.key.length === 1 || e.key === 'Backspace')) audio.typeTick(e.key);
  }, { capture: true });
  // The text box stops its own key events, so typing ` or Enter there never reaches these.
  window.addEventListener('keydown', (e) => {
    if (e.repeat || hud.asking) return;
    // Esc in a fight opens the pause panel whether or not the pointer is locked (a locked pointer's Esc frees it,
    // and the lost lock pauses as before). An open screen takes its own Esc first (screens.ts, capture).
    if (e.key === 'Escape' && !screens.open && canAskPause()) { e.preventDefault(); pauseAsked = true; return; }
    if (e.code === 'KeyM') { audio.toggleMute(); return; }
    if (RANGE_KEYS.has(e.code)) { e.preventDefault(); if (rangeToggleAllowed({ atHangar, screen: screens.shown, mode })) toggleRange(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (mode === 'range') void openBox(rangeLabel());
    else if (dead() || atHangar) return; // their screens take Enter
    else {
      const label = run.prompt();
      if (label) void openBox(label);
    }
  });

  // Boot: the run asking for the first gun. The game makes no network request of its own: the in-browser model
  // (a download from a model host) loads only when asked for with ?model in the address; the matcher reads alone.
  const modelAsked = typeof location !== 'undefined' && new URLSearchParams(location.search).has('model');
  if (modelAsked && DEFAULT_MODEL && webgpuAvailable()) {
    modelState = { kind: 'loading', f: 0 };
    showModel();
    loadModel(DEFAULT_MODEL, (f) => { modelState = { kind: 'loading', f }; showModel(); }).then(
      (m) => { interpretDeps.model = m; modelState = { kind: 'ready' }; showModel(); },
      () => { modelState = { kind: 'failed' }; showModel(); },
    );
  } else {
    showModel();
  }

  window.__tag = {
    get sim() { return active().sim; },
    typeGun,
    state: () => {
      const sim = active().sim;
      return {
        room: mode === 'run' ? run.state.room : 0, pips: sim.player.pips, live: sim.liveShots, phase: phase(), mode,
        enemies: mode === 'run' ? run.enemiesLeft() : 0,
        score: run.state.score, combo: run.state.combo, bestCombo: run.state.bestCombo, modifiers: [...run.state.modifiers],
        act: run.depth().act, step: run.depth().step, mapRoom: Math.min(5, run.depth().step + 1), node: run.progress.node?.type ?? (run.progress.phase === 'boss' ? 'boss' : null),
        scrap: run.progress.scrap, perks: { ...run.progress.perks }, level: profileOf(save).level, screen: screens.shown,
        offers: run.offers()?.map((c) => ({ title: c.title, tag: c.tag ?? PICK_TAG[c.cat], say: c.say, ...(c.cost ? { cost: c.cost } : {}), rows: c.rows.map((r) => r.text) })) ?? null,
        held: run.heldBack.map((h) => h.say),
        panel: hud.budgetShown,
      };
    },
    debug: {
      play(on) { debugPlay = on; },
      input(i) {
        debugInput = i ? { ...i } : null;
        if (!i || i.fire === undefined) debugFireWasDown = false;
      },
      frames,
      spawn(kind, x, z, room = 1, rank) {
        return debugSpawn(active().sim, kind, x, z, room, rank);
      },
      killAll() {
        debugUsed = true;
        const cur = active();
        cur.update();
        const events: SimEvent[] = [];
        cur.sim.killEnemies(events, true);
        settle(cur, events);
      },
      run: () => ({ ...run.state, prompts: [...run.state.prompts] }),
      teleport(x, y, z) {
        // Never inside a solid: the nearest free spot (a pillar's side, not its middle).
        [x, z] = freeSpot(active().layout.solids, x, y, z, PLAYER.radius);
        me.pos = [x, y, z];
        me.vel = [0, 0, 0];
        me.airborne = y > 0;
        resetMotion(me);
        syncToSim(me, active().sim.player);
      },
      room(n, opts = {}) {
        debugUsed = true;
        if (mode !== 'run') toggleRange();
        const l = opts.layout;
        const layout = l === undefined ? undefined : typeof l === 'number' ? LAYOUTS[((l % LAYOUTS.length) + LAYOUTS.length) % LAYOUTS.length] : LAYOUTS.find((x) => x.name === l);
        if (l !== undefined && !layout) throw new Error(`unknown layout: ${String(l)}`);
        const mods = opts.modifiers?.map((m) => {
          if (!MODIFIERS.includes(m as RoomModifier)) throw new Error(`unknown modifier: ${m}`);
          return m as RoomModifier;
        });
        hud.cancelAsk();
        hud.hideCard();
        run.debugRoom(n, layout, mods);
        bannerRoom = -1;
      },
      die() {
        debugUsed = true;
        if (mode !== 'run') toggleRange();
        if (dead()) return;
        const events: SimEvent[] = [];
        run.sim.hurtPlayer(run.sim.player.pips, events);
        settle(run, events);
      },
      headZones(on) { view.setHeadZones(on); },
      view(v) { debugView = v ? [v[0], v[1], v[2], v[3], v[4]] : null; },
      glare() { const g = fx.glare; return { strong: g.last.strong, worst: g.last.worst, cuts: g.cuts }; },
      measure(opts = {}) {
        const one = (blame = opts.blame): FrameMeasure => measureFrame({
          renderer: view.renderer, scene: view.scene, camera: view.camera, gun: gun.root,
          enemies: view.measureTargets(), cssHeight: view.renderer.domElement.clientHeight || window.innerHeight,
        }, opts.alpha ?? 0.35, opts.width ?? 160, { blame });
        const n = Math.max(0, Math.floor(opts.frames ?? 0));
        // snap: this frame as a JPEG (rendered to the canvas and read in the same task, so no preserved buffer is needed).
        const snap = (): string | undefined => {
          if (!opts.snap) return undefined;
          view.renderer.render(view.scene, view.camera);
          return view.renderer.domElement.toDataURL('image/jpeg', 0.85);
        };
        if (n === 0) return { last: one(), series: [], peakFx: 0, overFxMs: 0, peakView: 0, snap: snap() };
        const dt = opts.dt ?? DT;
        const series: { fx: number; view: number }[] = [];
        let run = 0, overFxMs = 0, peakFx = 0, peakView = 0;
        let last = one(false);
        let peak: FrameMeasure | undefined;
        let snapAt: string | undefined, best = -1;
        for (let i = 0; i < n; i++) {
          frames(1, dt);
          last = one(false);
          // blame: the peak frame's effects, each alone.
          if (opts.blame && last.fx > peakFx) peak = one(true);
          // The frame with the most effect cover (or the gun's, with snap 'view') is the one snapped.
          const score = opts.snap === 'view' ? last.view : last.fx;
          if (opts.snap && score > best) { best = score; snapAt = snap(); }
          series.push({ fx: +last.fx.toFixed(3), view: +last.view.toFixed(3) });
          peakFx = Math.max(peakFx, last.fx); peakView = Math.max(peakView, last.view);
          run = last.fx > (opts.cap ?? 0.15) ? run + dt * 1000 : 0;
          overFxMs = Math.max(overFxMs, run);
        }
        return { last, series, peakFx, overFxMs, peakView, snap: snapAt, peak };
      },
      grant(g) {
        if (g.xp !== undefined || g.level !== undefined || g.chip !== undefined) { save = grantSave(save, g); persist(); }
        if (g.scrap !== undefined || g.perk !== undefined) run.debugGrant(g);
        shownScreen = '';
      },
      async card(id) {
        debugUsed = true;
        const ok = await run.debugCard(id);
        shownScreen = '';
        return ok;
      },
      async pick(i) {
        await run.offersReady();
        noteTaken(i);
        run.pick(i);
        learn('picked');
        shownScreen = '';
      },
      node(type, step = 2, objective) {
        debugUsed = true;
        if (mode !== 'run') toggleRange();
        if (atHangar) startRun(false);
        hud.cancelAsk();
        run.debugJump(run.progress.act, type, step, undefined, undefined, objective as Parameters<Run['debugJump']>[5]);
        bannerRoom = -1;
        shownScreen = '';
      },
      boss(act) {
        debugUsed = true;
        if (mode !== 'run') toggleRange();
        if (atHangar) startRun(false);
        hud.cancelAsk();
        run.debugJump(act, 'boss');
        bannerRoom = -1;
        shownScreen = '';
      },
      pause() {
        if (!canAskPause()) return false;
        pauseAsked = true;
        syncScreens(0);
        return true;
      },
      resetSave() {
        save = resetSaveData();
        persist();
        toHangar();
      },
    },
  };

  // Boot into the hangar, the first room's arena loaded behind it.
  enterSim(run.sim, run.layout, true);
  requestAnimationFrame(frame);
}
