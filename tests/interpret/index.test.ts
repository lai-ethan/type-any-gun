import { describe, expect, it } from 'vitest';
import { interpret } from '../../src/interpret/index';
import { candidatesFrom, listCandidateModels, webgpuAvailable, type GunModel } from '../../src/interpret/model';
import { describe as describeRecipe } from '../../src/recipe/describe';
import { STARTER, normalize, type Recipe } from '../../src/recipe/schema';

const SPREAD = {
  emitter: { kind: 'spread', count: 7, spreadDeg: 30 },
  projectile: { damage: 9 },
  rules: [{ trigger: 'onHit', effect: { kind: 'spawn', count: 2, child: { emitter: { kind: 'spread', count: 3 }, projectile: { size: 0.07 } } } }],
  look: { name: 'Fan Gun', primary: '#112233', secondary: '#445566', sound: 'boom', recoil: 'heavy', body: 'wide' },
};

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
const throwing = fake(async () => { throw new Error('GPU lost'); }).model;

/** A recipe that is already normalized and has its description written. */
function isFinished(r: Recipe): void {
  expect(normalize(r)).toEqual(r);
  expect(r.description).toBe(describeRecipe(r));
}

describe('interpret', () => {
  it('uses the model when ready', async () => {
    const { model, calls } = replying(SPREAD);
    const res = await interpret('a fan of shotguns', undefined, { model });
    expect(res.via).toBe('model');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.text).toBe('a fan of shotguns');
    expect(res.recipe.emitter.kind).toBe('spread');
    expect(res.recipe.emitter.count).toBe(7);
    expect(res.recipe.look.name).toBe('Fan Gun');
    expect(res.recipe.rules[0]!.effect.child!.emitter.kind).toBe('spread');
    isFinished(res.recipe);
    expect(res.recipe.rules[0]!.effect.child!.description).toBe(describeRecipe(res.recipe.rules[0]!.effect.child!));
    expect(res.ms).toBeGreaterThanOrEqual(0);
  });

  it('accepts a JSON string that parses', async () => {
    const res = await interpret('a fan of shotguns', undefined, { model: replying(JSON.stringify(SPREAD)).model });
    expect(res.via).toBe('model');
    expect(res.recipe.emitter.count).toBe(7);
  });

  it('ignores a description the model writes', async () => {
    const res = await interpret('a fan of shotguns', undefined, { model: replying({ ...SPREAD, description: 'lies' }).model });
    expect(res.recipe.description).toBe(describeRecipe(res.recipe));
  });

  it('falls back when the model throws', async () => {
    const res = await interpret('shotgun', undefined, { model: throwing });
    expect(res.via).toBe('matcher');
    expect(res.recipe.emitter.kind).toBe('spread');
  });

  it('falls back on timeout', async () => {
    const { model, calls } = fake(() => new Promise(() => {}));
    const res = await interpret('shotgun', undefined, { model, timeoutMs: 50 });
    expect(res.via).toBe('matcher');
    expect(res.ms).toBeLessThan(500);
    expect(calls[0]!.signal!.aborted).toBe(true);
  });

  it('falls back on truncated JSON string', async () => {
    const res = await interpret('shotgun', undefined, { model: replying('{"emitter":{"kind":"spr').model });
    expect(res.via).toBe('matcher');
    expect(res.recipe.emitter.kind).toBe('spread');
  });

  it('falls back when no model is given (no WebGPU case)', async () => {
    const res = await interpret('shotgun', undefined, {});
    expect(res.via).toBe('matcher');
    expect(res.recipe.emitter.kind).toBe('spread');
  });

  it('falls back when the model is not ready, without calling it', async () => {
    const { model, calls } = replying(SPREAD);
    model.ready = false;
    const res = await interpret('shotgun', undefined, { model });
    expect(res.via).toBe('matcher');
    expect(calls).toHaveLength(0);
  });

  it('empty prompt gives a working gun', async () => {
    for (const text of ['', '   ']) {
      const { model, calls } = replying(SPREAD);
      const res = await interpret(text, undefined, { model });
      expect(res.via).toBe('matcher');
      expect(calls).toHaveLength(0);
      expect(res.recipe.emitter.kind).toBe('single');
      expect(res.recipe.projectile.damage).toBeGreaterThan(0);
      isFinished(res.recipe);
    }
  });

  it('an empty change keeps the previous gun', async () => {
    const previous = (await interpret('a fan of shotguns', undefined, { model: replying(SPREAD).model })).recipe;
    const res = await interpret('  ', previous, { model: replying({ emitter: { kind: 'beam' } }).model });
    expect(res.recipe).toEqual(previous);
  });

  it('2,000 characters are cut to 300 before the model', async () => {
    const { model, calls } = replying(SPREAD);
    await interpret('shotgun '.repeat(250), undefined, { model });
    expect(Array.from(calls[0]!.text)).toHaveLength(300);
  });

  it('cuts by character, never splitting an emoji', async () => {
    const { model, calls } = replying(SPREAD);
    await interpret('🐝'.repeat(400), undefined, { model });
    expect(calls[0]!.text).toBe('🐝'.repeat(300));
  });

  it('never throws', async () => {
    const junk: unknown[] = [42, null, undefined, [], 'not json', true, { emitter: 'x', rules: 'y' },
      JSON.parse('{"rules":[{"trigger":"onHit","effect":{"kind":"spawn","child":' + '{"rules":[{"trigger":"onHit","effect":{"kind":"spawn","child":'.repeat(30) + '{}' + '}}]}'.repeat(30) + '}}]}')];
    for (const value of junk) {
      const res = await interpret('a laser that freezes', undefined, { model: replying(value).model });
      isFinished(res.recipe);
    }
    for (const value of [42, null, [], 'not json', true]) {
      expect((await interpret('a laser that freezes', undefined, { model: replying(value).model })).via).toBe('matcher');
    }
    const odd = await interpret(undefined as unknown as string, undefined, undefined as unknown as object);
    isFinished(odd.recipe);
    const badPrevious = await interpret('bigger', 'nonsense' as unknown as Recipe, { model: replying(SPREAD).model });
    isFinished(badPrevious.recipe);
  });

  it('treats a plain-pistol answer to a non-plain request as a failed read', async () => {
    const plain = { emitter: STARTER.emitter, projectile: STARTER.projectile, rules: [], look: { name: 'Laser Cannon' } };
    const res = await interpret('laser cannon', undefined, { model: replying(plain).model });
    expect(res.via).toBe('matcher');
    const asked = await interpret('just a plain pistol', undefined, { model: replying(plain).model });
    expect(asked.via).toBe('model');
    expect(asked.recipe.look.name).toBe('Laser Cannon');
  });

  it('with previous: passes it to the model and keeps fields the model leaves out', async () => {
    const previous = (await interpret('a fan of shotguns', undefined, { model: replying(SPREAD).model })).recipe;
    const { model, calls } = replying({ emitter: { rate: 9 }, look: { primary: '#ff0000' } });
    const res = await interpret('fire faster and make it red', previous, { model });
    expect(res.via).toBe('model');
    expect(calls[0]!.previous).toEqual(previous);
    expect(res.recipe.emitter.rate).toBe(9);
    expect(res.recipe.emitter.kind).toBe('spread');
    expect(res.recipe.emitter.count).toBe(7);
    expect(res.recipe.rules).toEqual(previous.rules);
    expect(res.recipe.look.primary).toBe('#ff0000');
    expect(res.recipe.look.name).toBe('Fan Gun');
    isFinished(res.recipe);
  });

  it('with previous: falls back to the matcher editing the previous gun', async () => {
    const previous = (await interpret('a fan of shotguns', undefined, { model: replying(SPREAD).model })).recipe;
    const res = await interpret('make it freeze', previous, { model: throwing });
    expect(res.via).toBe('matcher');
    expect(res.recipe.emitter.kind).toBe('spread');
    expect(res.recipe.rules.some((r) => r.effect.kind === 'freeze')).toBe(true);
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
