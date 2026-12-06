import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { matchDetailed, matchRecipe } from '../../src/interpret/matcher';
import { mergeTags, parseTags } from '../../src/interpret/tags';
import { candidatesFrom, listCandidateModels, webgpuAvailable, type GunModel } from '../../src/interpret/model';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { normalize, type Recipe } from '../../src/recipe/schema';

/** What interpret does to every matcher recipe: normalize and write every description. */
function finish(r: Recipe): Recipe {
  const out = normalize(r);
  const walk = (x: Recipe): Recipe => {
    for (const rule of x.rules) if (rule.effect.child) rule.effect.child = walk(rule.effect.child);
    x.description = describeRecipe(x);
    return x;
  };
  return walk(out);
}

/** A tag reply for a prompt the matcher reads poorly. */
const TAGS = {
  emitter: 'thrown', flights: ['bouncing'], rules: [{ when: 'onExpire', do: 'spawn' }], child: 'leech',
  power: 3, rate: 3, size: 4, speed: 3, name: 'Bubble Fish', emoji: '🫧', color: 'teal',
};
/** The matcher reads this one fully and finds a weapon noun. */
const CONFIDENT = 'shotgun that freezes';
/** The matcher reads half of this one and finds no weapon noun. */
const ODD = 'fires a glorp that bounces';
/** The matcher reads none of this one. */
const LOST = 'it is scared of the enemies and refuses to look at them';

/** A ready fake model that records what it was asked and replies with `reply`. */
function fake(reply: (text: string, previous?: Recipe, signal?: AbortSignal) => Promise<unknown>) {
  const calls: { text: string; previous?: Recipe; signal?: AbortSignal }[] = [];
  const model: GunModel = {
    ready: true,
    generate(text, previous, signal) {
      calls.push({ text, previous, signal });
      return reply(text, previous, signal);
    },
  };
  return { model, calls };
}

const replying = (value: unknown) => fake(async () => value);
const throwing = () => fake(async () => { throw new Error('GPU lost'); });

/** A recipe that is already normalized and has its description written. */
function isFinished(r: Recipe): void {
  expect(normalize(r)).toEqual(r);
  expect(r.description).toBe(describeRecipe(r));
}

describe('interpret', () => {
  it('a confident matcher reading answers alone: the model is not called', async () => {
    const { model, calls } = replying(TAGS);
    const res = await interpret(CONFIDENT, undefined, { model });
    expect(calls).toHaveLength(0);
    expect(res.via).toBe('matcher');
    expect(res.modelMs).toBeNull();
    expect(res.coverage).toBeGreaterThanOrEqual(0.8);
    expect(res.recipe).toEqual(finish(await matchRecipe(CONFIDENT)));
    expect(res.ms).toBeGreaterThanOrEqual(0);
  });

  it('low coverage: the model is called and its tags merged over the matcher', async () => {
    const { model, calls } = replying(TAGS);
    const res = await interpret(ODD, undefined, { model });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.text).toBe(ODD);
    expect(res.via).toBe('model');
    expect(res.coverage).toBeLessThan(0.8);
    expect(res.modelMs).not.toBeNull();
    expect(res.modelMs!).toBeGreaterThanOrEqual(0);
    expect(res.recipe).toEqual(mergeTags(await matchDetailed(ODD), parseTags(TAGS)!));
    expect(res.recipe.rules.some((r) => r.trigger === 'onExpire' && r.effect.kind === 'spawn')).toBe(true);
    expect(res.recipe.look.name).toBe('Bubble Fish');
    isFinished(res.recipe);
  });

  it('high coverage without a weapon noun skips the model too (it is not asked just for a name)', async () => {
    const { model, calls } = replying(TAGS);
    const detail = await matchDetailed('kills everything instantly');
    expect(detail.archetypeFound).toBe(false);
    expect(detail.coverage).toBeGreaterThanOrEqual(0.9);
    const res = await interpret('kills everything instantly', undefined, { model });
    expect(calls).toHaveLength(0);
    expect(res.via).toBe('matcher');
    expect(res.modelMs).toBeNull();
  });

  it('very low coverage: the tags emitter is used', async () => {
    const res = await interpret(LOST, undefined, { model: replying(TAGS).model });
    expect(res.coverage).toBeLessThan(0.5);
    expect(res.via).toBe('model');
    expect(res.recipe.emitter.kind).toBe('thrown');
  });

  it('accepts the tags as a JSON string', async () => {
    const res = await interpret(ODD, undefined, { model: replying(JSON.stringify(TAGS)).model });
    expect(res.via).toBe('model');
    expect(res.recipe.look.name).toBe('Bubble Fish');
  });

  it('confidentAt moves the threshold; 0 sends every prompt to the model', async () => {
    const strict = replying(TAGS);
    await interpret(CONFIDENT, undefined, { model: strict.model, confidentAt: 1.01 });
    expect(strict.calls).toHaveLength(1);
    const all = replying(TAGS);
    const res = await interpret(CONFIDENT, undefined, { model: all.model, confidentAt: 0 });
    expect(all.calls).toHaveLength(1);
    expect(res.via).toBe('model');
    const lax = replying(TAGS);
    await interpret(ODD, undefined, { model: lax.model, confidentAt: 0.4 });
    expect(lax.calls).toHaveLength(0); // coverage 0.5 is confident at 0.4, weapon noun or not
  });

  it('falls back to the matcher when the model throws', async () => {
    const { model, calls } = throwing();
    const res = await interpret(ODD, undefined, { model });
    expect(calls).toHaveLength(1);
    expect(res.via).toBe('matcher');
    expect(res.modelMs).not.toBeNull();
    // The matcher's gun, its guess said in the description ("(guess from ...)", index.ts markGuesses).
    expect(res.recipe.guess).toBeDefined();
    expect(res.recipe.description).toMatch(/^\(guess from /);
    expect({ ...res.recipe, guess: undefined, description: '' }).toEqual({ ...finish(await matchRecipe(ODD)), guess: undefined, description: '' });
  });

  it('falls back on timeout', async () => {
    const { model, calls } = fake(() => new Promise(() => {}));
    const res = await interpret(ODD, undefined, { model, timeoutMs: 50 });
    expect(res.via).toBe('matcher');
    expect(res.ms).toBeLessThan(500);
    expect(calls[0]!.signal!.aborted).toBe(true);
    expect({ ...res.recipe, guess: undefined, description: '' }).toEqual({ ...finish(await matchRecipe(ODD)), guess: undefined, description: '' });
  });

  it('falls back on junk and truncated replies', async () => {
    for (const junk of ['{"emitter":"spr', 'not json', 42, null, [], true, {}, { hello: 1 }]) {
      const res = await interpret(ODD, undefined, { model: replying(junk).model });
      expect(res.via, JSON.stringify(junk)).toBe('matcher');
      isFinished(res.recipe);
    }
  });

  it('no model (no WebGPU) or a model that is not ready: matcher, model not called', async () => {
    const none = await interpret(ODD, undefined, {});
    expect(none.via).toBe('matcher');
    expect(none.modelMs).toBeNull();
    const { model, calls } = replying(TAGS);
    model.ready = false;
    const res = await interpret(ODD, undefined, { model });
    expect(res.via).toBe('matcher');
    expect(calls).toHaveLength(0);
  });

  it('blank text gives a working gun without calling the model', async () => {
    for (const text of ['', '   ']) {
      const { model, calls } = replying(TAGS);
      const res = await interpret(text, undefined, { model });
      expect(res.via).toBe('matcher');
      expect(calls).toHaveLength(0);
      expect(res.modelMs).toBeNull();
      expect(res.coverage).toBe(1);
      expect(res.recipe.emitter.kind).toBe('single');
      expect(res.recipe.projectile.damage).toBeGreaterThan(0);
      isFinished(res.recipe);
    }
  });

  it('a blank change keeps the previous gun', async () => {
    const previous = (await interpret(CONFIDENT, undefined, {})).recipe;
    const res = await interpret('  ', previous, { model: replying(TAGS).model });
    expect(res.recipe).toEqual(previous);
  });

  it('2,000 characters are cut to 300 before the matcher and the model', async () => {
    const { model, calls } = replying(TAGS);
    const long = 'zorp '.repeat(400);
    await interpret(long, undefined, { model });
    expect(Array.from(calls[0]!.text)).toHaveLength(300);
  });

  it('cuts after trimming, by character, never splitting an emoji', async () => {
    const { model, calls } = replying(TAGS);
    await interpret(' '.repeat(400) + 'zorp ' + '🐝'.repeat(400), undefined, { model });
    expect(calls[0]!.text).toBe('zorp ' + '🐝'.repeat(295));
  });

  it('never throws', async () => {
    const junk: unknown[] = [42, null, undefined, [], 'not json', true, { emitter: 'x', rules: 'y' },
      { rules: [{ when: 'onHit', do: 'spawn' }], child: 'spawn', name: { a: 1 }, emoji: 7 }];
    for (const value of junk) {
      const res = await interpret(ODD, undefined, { model: replying(value).model });
      isFinished(res.recipe);
    }
    const odd = await interpret(undefined as unknown as string, undefined, undefined as unknown as object);
    isFinished(odd.recipe);
    const badPrevious = await interpret('bigger', 'nonsense' as unknown as Recipe, { model: replying(TAGS).model });
    isFinished(badPrevious.recipe);
  });

  it('with previous and a confident reading, the matcher edits without the model', async () => {
    const previous = (await interpret(CONFIDENT, undefined, {})).recipe;
    const { model, calls } = replying(TAGS);
    const res = await interpret('make it bounce', previous, { model });
    expect(calls).toHaveLength(0);
    expect(res.recipe.emitter.kind).toBe('spread');
    expect(res.recipe.projectile.flight).toContain('bouncing');
  });

  it('with previous and an odd change: the model gets the previous gun; tags only add', async () => {
    const previous = (await interpret(CONFIDENT, undefined, {})).recipe;
    const { model, calls } = replying({ ...TAGS, rules: [{ when: 'onKill', do: 'heal' }] });
    const res = await interpret('make it blorpy', previous, { model });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.previous).toEqual(previous);
    expect(res.via).toBe('model');
    expect(res.recipe.emitter).toEqual(previous.emitter);
    expect(res.recipe.look).toEqual(previous.look);
    expect(res.recipe.rules.some((r) => r.trigger === 'onKill' && r.effect.kind === 'heal')).toBe(true);
    expect(res.recipe.rules.some((r) => r.effect.kind === 'freeze')).toBe(true);
    isFinished(res.recipe);
  });

  it('with previous: falls back to the matcher editing the previous gun', async () => {
    const previous = (await interpret(CONFIDENT, undefined, {})).recipe;
    const res = await interpret('make it blorpy and burn', previous, { model: throwing().model });
    expect(res.via).toBe('matcher');
    expect(res.recipe.emitter.kind).toBe('spread');
    expect(res.recipe.rules.some((r) => r.effect.kind === 'burn')).toBe(true);
  });
});

describe('model module without WebGPU', () => {
  it('webgpuAvailable is false in Node', () => {
    expect(webgpuAvailable()).toBe(false);
  });

  it('listCandidateModels keeps only small, permissively licensed families', async () => {
    const models = await listCandidateModels();
    expect(models.length).toBeGreaterThan(0);
    for (const m of models) {
      expect(m.id).toMatch(/^(qwen|phi|smollm)/i);
      expect(m.id).not.toMatch(/llama|gemma|mistral|deepseek|hermes/i);
      if (m.sizeMB !== null) expect(m.sizeMB).toBeLessThanOrEqual(2500);
    }
  });

  it('candidatesFrom drops research licences, short contexts, vision models and big downloads', () => {
    const rec = (model_id: string, extra: object = {}) => ({ model: '', model_lib: '', model_id, ...extra });
    const ids = candidatesFrom([
      rec('Qwen3-1.7B-q4f16_1-MLC', { vram_required_MB: 2036 }),
      rec('SmolLM2-1.7B-Instruct-q4f16_1-MLC'),
      rec('Qwen2.5-3B-Instruct-q4f16_1-MLC', { vram_required_MB: 2000 }),
      rec('Qwen2.5-Coder-3B-Instruct-q4f16_1-MLC', { vram_required_MB: 2000 }),
      rec('Phi-3.5-mini-instruct-q4f16_1-MLC-1k', { vram_required_MB: 2000, overrides: { context_window_size: 1024 } }),
      rec('Phi-3.5-vision-instruct-q4f16_1-MLC', { vram_required_MB: 2000, model_type: 2 }),
      rec('Phi-4-mini-instruct-q4f16_1-MLC', { vram_required_MB: 3437 }),
      rec('Llama-3.2-1B-Instruct-q4f16_1-MLC', { vram_required_MB: 879 }),
      rec('DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC', { vram_required_MB: 900 }),
      rec('Hermes-3-Llama-3.2-3B-q4f16_1-MLC', { vram_required_MB: 900 }),
      rec('gemma3-1b-it-q4f16_1-MLC', { vram_required_MB: 711 }),
    ]);
    expect(ids).toEqual([
      { id: 'Qwen3-1.7B-q4f16_1-MLC', sizeMB: 2036 },
      { id: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC', sizeMB: null },
    ]);
  });
});
