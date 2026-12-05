import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake web-llm engine: replies come from `nextReply`, and unload is recorded.
const engine = {
  nextReply: {} as Record<string, unknown>,
  unloaded: 0,
  chat: { completions: { create: async () => engine.nextReply } },
  interruptGenerate: async () => {},
  unload: async () => { engine.unloaded += 1; },
};

vi.mock('@mlc-ai/web-llm', () => ({
  CreateMLCEngine: async () => engine,
  prebuiltAppConfig: { model_list: [] },
}));

const { loadModel } = await import('../../src/interpret/model');

const reply = (content: string, usage?: Record<string, number>) => ({
  choices: [{ message: { content } }],
  ...(usage ? { usage } : {}),
});

describe('loadModel', () => {
  beforeEach(() => { engine.unloaded = 0; });

  it('starts with no prompt token count', async () => {
    const model = await loadModel('fake-model', () => {});
    expect(model.promptTokens).toBeNull();
  });

  it('records prompt tokens from the reply usage', async () => {
    const model = await loadModel('fake-model', () => {});
    engine.nextReply = reply('{"rules":[]}', { prompt_tokens: 1834, completion_tokens: 50, total_tokens: 1884 });
    expect(await model.generate('a gun')).toEqual({ rules: [] });
    expect(model.promptTokens).toBe(1834);
  });

  it('sets prompt tokens back to null when a reply has no usage', async () => {
    const model = await loadModel('fake-model', () => {});
    engine.nextReply = reply('{}', { prompt_tokens: 10, completion_tokens: 1, total_tokens: 11 });
    await model.generate('a gun');
    engine.nextReply = reply('{}');
    await model.generate('a gun');
    expect(model.promptTokens).toBeNull();
  });

  it('unload frees the engine and marks the model not ready', async () => {
    const model = await loadModel('fake-model', () => {});
    await model.unload?.();
    expect(engine.unloaded).toBe(1);
    expect(model.ready).toBe(false);
  });
});
