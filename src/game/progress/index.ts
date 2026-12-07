/**
 * The progression layer: in-run structure (acts, map, rooms, drafts, scrap,
 * workshop, rests, objectives, bosses) and across-run growth (XP and levels,
 * chips and slots, unlocks, challenges, locker, tiers, daily, stats, tutorial).
 * Every module here is pure and deterministic: no Date.now, no Math.random, no
 * DOM. Randomness comes from seeds (rng.ts), storage from an injected
 * KeyValueStore (save.ts), dates from the caller (daily.ts).
 *
 * Nothing here limits what the player may TYPE. Progression widens the gun's
 * power budget, the body, the economy, the options and the content.
 *
 * ============================================================================
 * WIRING GUIDE (for the integration pass after sim/, interpret/, recipe/,
 * balance/, run/main/player/hud and render/ land)
 * ============================================================================
 *
 * 0. Vocabulary
 *    - RunProgress (runstate.ts): the run's progression state. Run holds one
 *      as `this.progress` and replaces it with the return value of every call.
 *    - RunMods (mods.ts): the folded numbers + hooks + synergies. Read
 *      `progress.mods`; after every gun build call
 *      `modsForGun(progress.mods, gunTags(recipe))` and give THAT to the sim.
 *    - gunTags(recipe) (write it in run.ts, 6 lines): { emitter:
 *      recipe.emitter.kind, flights: recipe.flight list, effects: every
 *      rule's effect kind, triggers: every rule's trigger }.
 *    - RunSummary (summary.ts): fed by tally(summary, event) as things happen.
 *
 * 1. Boot (main.ts)
 *    const store = (() => { try { return localStorage; } catch { return null; } })() ?? memoryStore();
 *    let { data: save, readOnly } = loadSave(store);
 *    save = { ...save, loadout: legalLoadout(save) };
 *    const profile = profileOf(save);
 *    Persist with writeSave(store, save, readOnly) after: a run ends, the
 *    hangar changes, a tutorial step completes. Show a one-line toast when
 *    loadSave says 'corrupt' ("Save was damaged; a backup was kept") or
 *    'newer' ("Progress from a newer version: read-only").
 *
 * 2. Hangar (NEW screen, between runs and on the death card's "Hangar" key)
 *    - Pilot level bar: profile.level, profile.into / profile.need, and the
 *      next unlock: unlocksBetween(level, level + 1)[0] (or nextUnlockOf).
 *    - Chips: grid of CHIPS (locked ones greyed with their level from
 *      UNLOCK_TRACK), slot meter `validateLoadout(...).used / profile.slots`,
 *      click = toggleChip(save.loadout.chips, id, profile.chips, profile.slots,
 *      profile.features.has('overclock') && save.loadout.overclock); show its
 *      `error` as a shake + text. Overclock toggle once the feature is unlocked
 *      (label: "+1 slot, −1 pip, slower patching").
 *    - Start bonus picker: START_BONUSES ∩ profile.startBonuses, or none.
 *    - Tier picker: TIERS[0..profile.maxTier], each with twistsUpTo(t) listed.
 *    - Tabs: Locker (save.locker: name, prompts, best depth "Act 2 · step 3",
 *      best score, runs/wins, pin toggle = setPinned, "Play" = start a run with
 *      the first prompt pre-filled in the gun box, still editable), Challenges
 *      (CHALLENGES with done ticks from save.achievements, hidden ones "???",
 *      progress(life) bars, reward text), Stats (save.stats), Daily (if
 *      profile.features.has('daily'): today's dailySpec(date).twist and
 *      save.daily[date] top 10), Cosmetics (profile.skins / profile.titles →
 *      save.cosmetics).
 *    - NEW badges: unseenUnlocks(save); markSeen when the tab is opened.
 *    - Tutorial: currentPrompt(done, 'hangar') (optional step).
 *
 * 3. Run start (run.ts start())
 *    this.progress = startRun({ seed, tier: save.loadout.tier, daily: date|null,
 *      chips: save.loadout.chips, overclocked: legal overclock flag, startBonus,
 *      pools: profile.pools, biomes: [...profile.biomes], objectives: profile.objectives });
 *    this.summary = emptySummary(progress.seed, tier, daily, chips, used slots);
 *    pips: sim.player.pips = progress.health.pips (replaces PLAYER.pips).
 *    If progress.phase === 'draft' (a start bonus) show the draft first.
 *    Today's room 1 + gun box stays: act 1 step 0 is always a Fight (runmap
 *    guarantees it), so the run auto-picks step 0's first node, loads that
 *    room and opens the gun box as now. The map screen first appears after
 *    the first clear (which is also where the tutorial teaches it).
 *
 * 4. Map (NEW screen; replaces "next room" after every node)
 *    - Draw progress.map.steps as 5 columns of 2–3 nodes, edges from node.next,
 *      the path so far highlighted, the boss at the end with bossFor(act).name.
 *    - Pickable: mapChoices(progress); when bossNext(progress) the only button
 *      is the boss. Node label/legend: NODE_INFO; challenge nodes show
 *      OBJECTIVES[node.objective].brief(goal(act)).
 *    - Header: ACT_SPECS[act].name, BIOME_BY_ID.get(map.biome).name/blurb,
 *      pips, scrap, owned perks (icons), changes allowed.
 *    - Pick → chooseNode(progress, id) (or enterBoss). tally 'node'.
 *      Tutorial: completeTutorial(done, 'nodeChosen').
 *
 * 5. A combat room (run.ts loadRoom/startFight) — fight, elite, challenge, boss
 *    const setup = roomSetup(progress);
 *    - Layout: LAYOUTS.find(l => l.name === setup.layout) ?? (boss arena:
 *      bossFor(act).arena). Modifiers: keep modifiersFor, but biome
 *      modifierBias doubles that modifier's chance.
 *    - Waves: setup.plan.rows replace wavesFor(room) one-for-one ({kind,
 *      count, atS, rank}); pass row.affix to queueSpawn (new optional arg).
 *      LIVE_CAP logic in run.ts stays as is. Delete the overtime scaling.
 *    - Gun: arm(recipe, …) must use setup.budget instead of
 *      budgetForRoom(room): calibrate(recipe, setup.budget).
 *    - Enemy scaling: wherever the sim takes `room` for HP_PER_ROOM /
 *      FIRE_PER_ROOM, pass setup.scalingRoom.
 *    - Boss: setup.boss → spawn the boss with BOSS_BY_ID.get(id) (step 9).
 *    - Objective: if setup.objective, state = startObjective(kind, act);
 *      feed it time/hurt/kill/pad/combo/carrierEscaped/clear (objectives.ts
 *      ObjectiveEvent); HUD line = objectiveLine(state); when
 *      endsRoomOnWin(state) end the room (kill what is left, no score);
 *      spawnMode 'endless' = re-roll the plan and repeat its rows until the
 *      objective ends; 'carrier' = one extra fleeing target (see notes).
 *    - Room start: sim shield charges += mods.startShield; fire hooks 'roomStart'.
 *
 * 6. During the fight (run.ts onSimEvents)
 *    - kill: progress = earn(progress, killScrap(kind, rank, mods.scrapMul));
 *      tally 'kill' {kind, rank, crit}; hooks 'kill' / 'eliteKill' /
 *      'headshotKill' / 'airKill'. Boss kill: tally 'bossKill' {act, emitter:
 *      recipe.emitter.kind, clean, pips}.
 *    - combo: when a combo breaks or the room ends: earn(comboScrap(n,
 *      scrapMul)); tally 'combo'; every 10th kill in a chain → hook 'comboTier'.
 *    - playerHurt (not absorbed): progress = setPips(progress, pips); tally
 *      'hurt'; hooks 'hurt', and 'lowHealth' when pips becomes 1. A hit that
 *      would take the last pip first runs 'lethal' hooks (revive cancels it).
 *    - dash / slide / jump / land / reload / fire / pickup: hooks of that name;
 *      dash also tallies 'dash' {act}.
 *    - HUD: scrap counter beside the score; perks row; objective line.
 *
 * 7. Hooks (a small HookRunner in sim/ or game/, ~80 lines)
 *    For each RunMods.hooks entry: on its event, check perRun / perRoom
 *    counters, cooldownS since it last fired, `every` (count events), roll
 *    `chance` with the SIM's rng (replays stay deterministic), then apply
 *    HOOK_ACTIONS[do] with amount/durationS/radius. Buffs (damageBuff,
 *    fireRateBuff, speedBuff) add to the matching multiplier for durationS;
 *    the same source refreshes rather than stacks.
 *
 * 8. RunMods: who must honour which field
 *    player.ts:  speedMul (× speed and maxSpeed), jumpMul, airJumps (adds to
 *                PlayerMods.airJumps), dashCharges (stored dashes),
 *                dashCooldownMul, dashGraceMul (main.ts writes the grace).
 *    sim (gun):  damageMul, fireRateMul, reloadSpeedMul (reloadS ÷),
 *                magazineMul (round, ≥1), critMul (× CRIT_MULT/BOSS_CRIT_MULT),
 *                spreadMul, shotSpeedMul, effectPowerMul, effectRadiusMul —
 *                applied at fire time, AFTER calibration, never written back
 *                into the recipe (the card shows the typed gun).
 *    run.ts:     budgetMul (via setup.budget), picksPerClear (clearRoom),
 *                maxPips/startShield (room start), scoreMul (score += … ×).
 *    economy:    scrapMul, startScrap, priceMul, healOnClear, healOnBoss,
 *                restHeal (all already applied inside runstate/economy).
 *    draft:      draftChoices, draftRerolls, rarityLuck (inside runstate).
 *    sim drops:  dropChanceMul (pip/overcharge drop rolls).
 *    sim enemies: enemyHpMul, bossHpMul, enemySpeedMul, enemyFireRateMul,
 *                orbSpeedMul, telegraphMul (every wind-up via tellSeconds(),
 *                floored at TELL_MIN_S).
 *    composeRoom: threatMul, eliteChanceAdd, affixChanceAdd (inside roomSetup).
 *    career:     xpMul (applyRun's argument).
 *
 * 9. The three bosses (acts.ts BOSSES: phases, patterns, tells as data)
 *    - Act I, The Warden: the existing stepBoss, kept as the teacher. Add the
 *      listed tells (0.6–1.0 s, glow + sound) before every ring/fan/spiral/
 *      sweep; its phase-2 swarm call respects maxAlive 16.
 *    - Act II, The Lamplighter: walks between quadrants; Mortar Volley
 *      (landing circles fill for 1.1 s, leave 3 s burn patches), Ember Trail
 *      (burning stride line), Flame Sweep (120° beam traced 1 s ahead),
 *      Lantern Toss (phase 3; shoot the lantern to stagger 1.5 s). Phase 2
 *      shockwave ring on entry; phase 3 darkness with lit trails.
 *    - Act III, The Foundry Mind: stationary core + two arm turrets (25% hp
 *      each, killing one exposes the core 6 s); Lattice (3 rotating beams
 *      after 1.2 s guide lines), Rivet Burst, Arm Slam (shadow marks impact),
 *      Overload (core open and crit-able during its 1.5 s tell). Phase 3
 *      turns the outer ring to lava after a 2 s glow; summons are capped.
 *    Every tell duration passes through tellSeconds(pattern.tellS, mods).
 *    Phase index: bossPhaseAt(spec, hp/maxHp, previous). HUD bar shows
 *    `${name} — ${title}` and the phase pips.
 *
 * 10. After a combat room clears (run.ts clear())
 *    progress = clearRoom(progress, { clean: no pip lost, objectiveWon });
 *    tally 'nodeDone', 'roomClear' {seconds}, 'objective' {won} if any.
 *    Then PICK A CHANGE (progress phase 'pick', runstate.ts clearRoom): no
 *    typing after the start gun. The run draws picksCards(progress) cards
 *    (game/picks.ts offerPlan, from the seed, act, step, source and draws),
 *    each worked out on a copy of the gun through the edit path, and the
 *    player takes one (run.pick → pickTaken). picksPerClear picks (plus any
 *    extraPicks), then the map, or after a boss the next act's map; act III's
 *    boss goes straight to the win screen. tally 'prompt' each. Tutorial
 *    'picked'.
 *    Cleared rooms heal patches (healOnClear, a whole pip at base) inside
 *    clearRoom: the HUD toasts "+1 HEALTH"; a fraction left over shows as a partial pip.
 *
 * 11. Perk drafts (a cache's, an event's, a start bonus's): progress.draft.offers
 *    as 3 (or 4) cards: name, rarity colour, blurb, stack count "2/3" if owned.
 *    Buttons: pick → pickPerk; Reroll (if progress.rerolls > 0) → rerollOffer;
 *    Skip → skipDraft. tally 'perk'. A rarity floor is said in the header only
 *    when an offer meets it.
 *
 * 12. Non-combat nodes (NEW screens; the arena stays loaded and harmless)
 *    - Workshop: progress.workshop.shelf (3 perk cards with prices from
 *      prices.perk[rarity]), Repair 1 pip (healsLeft of 2), +1 max pip (once),
 *      EXTRA PICK (opens a PICK A CHANGE now; its cards can be rerolled for the
 *      workshop's reroll price), Reroll shelf (price rises ×1.5). Each is
 *      buy(progress, …) with cannotBuy's reason shown on disabled buttons.
 *      Leave → leaveWorkshop. Tutorial 'workshopUsed'. tally 'scrap' on spend.
 *    - Rest: two big buttons: "Patch up (+restHeal pips)" / "Reinforce (+1 max
 *      pip)" → restAt.
 *    - Cache: "+N scrap" and, if cache.perkFloor, "and a perk" → leaveCache
 *      (opens the draft).
 *
 * 13. Run end (death or win)
 *    tally 'end'; const report = applyRun(save, summary, { name, description },
 *    progress.mods.xpMul); save = report.save; writeSave.
 *    Death card (card.ts) gains: depth "Act II · step 3" instead of room,
 *    perks row, XP gained. Then, in order, only if non-empty: XP breakdown
 *    (report.xp.lines + challengeXp) with the level bar filling; level-up
 *    screen per report.levelUps (each unlock with its label); challenges
 *    completed (report.challenges, reward text); new tier
 *    (TIERS[report.newTier]: "Tier 2 unlocked: Lean Times — …"); "New best
 *    for this gun" (report.lockerBest); daily rank (report.dailyRank / 10).
 *    Enter → new run (as today); H → hangar.
 *
 * 14. Tutorial prompts (hud.ts: one line under the crosshair, dismissable)
 *    Each time the context changes: currentPrompt(new Set(save.tutorial),
 *    context). Context: 'intro' (first run, before the gun box: hold the box
 *    until the player has moved 3 m; after 6 s open it anyway and report
 *    'moved'), 'typingGun', 'fighting', 'pick', 'map',
 *    'workshop', 'hangar'. Report events with completeTutorial and save.
 *
 * 15. Tests to move over: tests/game/fullrun.test.ts plays rooms 1–8; after
 *    integration it should play act I (map picks by a fixed rule) and check
 *    the same difficulty promises per act instead of per room.
 */

export * from './acts';
export * from './arena';
export * from './career';
export * from './challenges';
export * from './chips';
export * from './curses';
export * from './daily';
export * from './difficulty';
export * from './draft';
export * from './economy';
export * from './events';
export * from './locker';
export * from './mods';
export * from './nodetext';
export * from './hangar';
export * from './objectives';
export * from './perks';
export * from './records';
export * from './rng';
export * from './runmap';
export * from './runstate';
export * from './save';
export * from './starts';
export * from './summary';
export * from './tutorial';
export * from './xp';
