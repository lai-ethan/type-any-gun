# Type Any Gun

A first-person roguelike shooter in the browser. You type a description of a gun ("shotgun that fires smaller shotguns", "freezing bouncy minigun") and the game builds it, then you fight through eight rooms and a boss, typing one change to your gun after each room. When you die you get a card with the gun's name, the prompts that made it and how far you got.

## Running it

```
npm install
npm run dev
```

Open the localhost URL that Vite prints in a desktop Chromium browser (Chrome, Edge, Brave). The game is fully playable straight away with no download. If the browser has WebGPU, a small language model also loads in the background to help read unusual prompts. That download is about 1.6 GB the first time and is cached after that; until it finishes (or if it never does) the game reads prompts without it.

## Controls

| Key | Action |
| --- | --- |
| W A S D | move |
| Mouse | look |
| Click | fire (hold for automatic guns; charge guns fire on release) |
| Space | jump (tap for a short hop, hold for full height) |
| C or Left Ctrl | crouch; slide when running |
| Shift | dash (a moment of invulnerability, then a fast run; 1 s cooldown) |
| R | reload |
| M | mute or unmute all sound (remembered) |
| Enter | type a gun or a change, or start a new run from the death card |
| F1 or Backquote (`) | switch between the run and the practice range |

Movement keeps momentum. Crouch while running to slide (a speed boost that carries); jump out of a slide to keep the speed, and hold crouch as you land to slide again, so slide-hops build speed up to a cap. Jumping the moment you land also keeps your speed, and turning in the air with A or D held keeps it too. Left Ctrl works for crouch, but Ctrl+W still closes the tab in most browsers, so C is the safer key.

All sound is synthesised in the browser (no audio files): every gun sounds different according to its recipe, and the music speeds up with the room and the enemies left.

In the practice range, typing a change edits the gun you are holding. Start with "new: ..." (for example "new: laser that splits") to build a fresh gun instead.

## How the gun reading works

A rule-based matcher reads every prompt first and turns the words it knows into a recipe: how the gun fires, what its shots do in flight, and what happens on hit. When the matcher is unsure and the in-browser model has loaded, the model adds a few tags that are merged over the matcher's reading. Every gun is then test-fired at dummies in a quick headless simulation and scaled to the room's power budget. Everything runs on your machine: nothing you type leaves it, and there are no paid services.

The original plan also gave the matcher a small embedding model to match words it does not know by meaning. The shipped matcher uses only its rules and word lists, and the game never loads an embedder, although the matcher still accepts one for later use.

## Tests

```
npm test            # unit tests, plus full seeded runs played by a headless bot
npm run typecheck
npm run build
```

`tests/game/fullrun.test.ts` plays whole runs through the real game loop with a simple bot, three guns over five seeds each. For every gun it checks that each run reaches room 3 and ends in death rather than stalling, that at least four of the five reach room 4 and at least one reaches room 6, and that no run clears the boss room (room 8) without losing a pip. It also checks that player shots stay at or under 400 and enemy orbs at or under 96 on every step.

The four test files with wall-clock limits (calibration, a runaway sim step, stepping 400 live shots, the matcher) run after all the others, one at a time, so a busy machine is less likely to fail them.

### Balance script

```
npx tsx scripts/bulk-range.ts [count=2000] [seed=1] [budget=100] [--calibrate] [--json=path]
```

Builds thousands of guns from random phrase combinations, measures each on the test range and prints how far their damage lands from the target, with the worst outliers. Use it when changing effect costs.

## Not done yet

- Hosting (it runs locally only for now)
- A prompt asking before the first-visit model download (the model currently loads in the background)
- An abuse filter for typed text
- Links that share a gun
- A clip button for recording a fight
