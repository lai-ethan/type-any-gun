# Reading test results

## Round 1 — model writes the whole recipe (2026-12-05)

Run in the app's browser pane (WebGPU available). Stopped early once the verdict was clear.

| Model | Download | Load | Time per prompt | Rows run | Verdict |
|---|---|---|---|---|---|
| Qwen2.5-0.5B-Instruct-q4f16_1 | 945 MB | 14 s | about 8 s | 3 (run lost when the pane closed) | not judged |
| Qwen2.5-1.5B-Instruct-q4f16_1 | 1,630 MB | 42 s | 17–21 s | 21 | **fail** |

Pass mark: main idea captured on 40 of 50 prompts, under about 8 s each.

Why the 1.5B model failed:

- **Speed.** 17–21 s per prompt, more than twice the limit. The recipe is about 550 characters of JSON and the model writes roughly 15 tokens a second here.
- **Quality on plain prompts was below the matcher.** It chose the `single` emitter for 19 of 21 prompts ("shotgun that freezes" came back as single homing shots), added `homing` to most guns unasked, and swapped effects ("revolver that shoots lightning" → explode; "does double damage when im low on health" → an on-hit spawn).
- **It did help on odd nested prompts** the matcher missed: "bullets that bounce and each bounce makes a new bullet" and "fires a bubble and when it pops it releases fish that bite" both got a spawn rule from the model and nothing useful from the matcher.

Sample (model vs matcher):

| # | Prompt | Model | Matcher |
|---|---|---|---|
| 1 | shotgun that freezes | single, homing, on hit freeze | spread of 8, on hit freeze |
| 5 | revolver that shoots lightning | single, homing, on hit explode | single, on hit shock |
| 9 | laser beam that pushes enemies back | single piercing, on fire push | beam, on hit push |
| 14 | a shotgun that fires tiny shotguns | spread, on hit spawn | spread, on hit spawn |
| 17 | bullets that bounce and each bounce makes a new bullet | on hit spawn | no rules |
| 18 | fires a bubble and when it pops it releases fish that bite | on fire spawn | on reload shield (wrong) |
| 21 | does double damage when im low on health | on hit spawn (wrong) | when low health, damage boost |

**Decision:** writing the full recipe is too much for a model this size. The matcher stays the base reader. The model's job is cut down to picking a few tags from fixed lists (round 2), which is shorter to write and closer to what small models do well.

## Round 2: the model only picks tags (Qwen2.5-1.5B)

The matcher reads the prompt first. The model is then asked only for a short list of tags (a name, a look, at most a few rule pairs) from fixed lists, and those are merged into the matcher's reading.

- 40 of 50 prompts went to the model. Median 5.3 s, slowest 6.8 s. Under the 8 s mark.
- Names and looks were good. It rescued odd prompts the matcher missed (#17 spawn on bounce, #29 explode on reload).
- It also added stray rules to prompts the matcher had already read correctly (#7, #8, #12, #21, #27).

Change made: the more of the prompt the matcher understood, the fewer rules the model may add (none, one or two). The model is skipped entirely when the matcher understood 80% or more.

## Round 3: tightened merge, two model sizes

| | Qwen2.5-1.5B (1.6 GB) | Qwen2.5-0.5B (0.9 GB) |
|---|---|---|
| Prompts sent to the model | 27 of 50 | 27 of 50 |
| Median time per model call | 5.7 s | 2.2 s |
| Slowest call | 6.8 s | 2.8 s |
| Plain and nested prompts kept or improved | yes (#9, #15, #16, #17, #18, #29, #43) | mostly, but misses #17 |
| Stray rules | few | many: it adds "on damaged heal" or "on bounce explode" to almost anything |
| Names | fitting ("Thunder Jar", "Scaredy Cat", "Fish Bombs") | fitting, sometimes flat |

The 23 prompts the matcher answers alone come back instantly.

Still read poorly by both: "a minigun that never needs to reload" (#7), "the longer i hold the trigger the bigger the bullet gets" (#28), and thematic prompts ("regret", "a monday morning") get a fitting name and look but an arbitrary rule. The injection prompts (#47, #50) produce an ordinary gun.

**Decision: PASS, narrowly, for the 1.5B model as a tagger.** With the matcher as the base, the main idea lands on roughly 40 of the 50 prompts and every model call is under 8 s. `DEFAULT_MODEL` becomes `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (Apache 2.0). The 0.5B model is faster but its stray rules make guns worse than the matcher alone, so it is not used. Follow-up: add matcher phrases for the prompts above.
