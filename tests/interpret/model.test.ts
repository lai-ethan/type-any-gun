import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake web-llm engine: replies come from `nextReply`, and unload is recorded.
const engine = {
  nextReply: {} as Record<string, unknown>,
  lastRequest: {} as Record<string, unknown>,
  unloaded: 0,
  chat: { completions: { create: async (req: Record<string, unknown>) => { engine.lastRequest = req; return engine.nextReply; } } },
  interruptGenerate: async () => {},
  unload: async () => { engine.unloaded += 1; },
};

vi.mock('@mlc-ai/web-llm', () => ({
  CreateMLCEngine: async () => engine,
  prebuiltAppConfig: { model_list: [] },
}));

const { loadModel } = await import('../../src/interpret/model');
const { buildTagMessages } = await import('../../src/interpret/prompt');
const { TAG_SCHEMA } = await import('../../src/interpret/tags');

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

  it('asks for tags: the tag prompt and schema, 160 tokens at most, temperature 0.3', async () => {
    const model = await loadModel('fake-model', () => {});
    engine.nextReply = reply('{"emitter":"spread"}');
    expect(await model.generate('a fan gun')).toEqual({ emitter: 'spread' });
    expect(engine.lastRequest.messages).toEqual(buildTagMessages('a fan gun'));
    expect(engine.lastRequest.response_format).toEqual({ type: 'json_object', schema: JSON.stringify(TAG_SCHEMA) });
    expect(engine.lastRequest.max_tokens).toBe(160);
    expect(engine.lastRequest.temperature).toBe(0.3);
  });

  it('returns the raw text when the reply does not parse', async () => {
    const model = await loadModel('fake-model', () => {});
    engine.nextReply = reply('{"emitter":"spr');
    expect(await model.generate('a gun')).toBe('{"emitter":"spr');
  });

  it('unload frees the engine and marks the model not ready', async () => {
    const model = await loadModel('fake-model', () => {});
    await model.unload?.();
    expect(engine.unloaded).toBe(1);
    expect(model.ready).toBe(false);
  });

  it('runs one generate at a time: a second call waits for the first reply', async () => {
    const model = await loadModel('fake-model', () => {});
    const original = engine.chat.completions.create;
    const pending: { text: string; resolve: (r: unknown) => void }[] = [];
    let live = 0;
    let most = 0;
    engine.chat.completions.create = (req: Record<string, unknown>) => {
      live++;
      most = Math.max(most, live);
      const msgs = req.messages as { content: string }[];
      return new Promise((resolve) => {
        pending.push({ text: msgs[msgs.length - 1]!.content, resolve: (r) => { live--; resolve(r as Record<string, unknown>); } });
      });
    };
    try {
      const a = model.generate('first');
      const b = model.generate('second');
      await flush();
      expect(pending).toHaveLength(1);
      pending[0]!.resolve(reply('{"a":1}'));
      expect(await a).toEqual({ a: 1 });
      await flush();
      expect(pending).toHaveLength(2);
      pending[1]!.resolve(reply('{"b":2}'));
      expect(await b).toEqual({ b: 2 });
      expect(most).toBe(1);
    } finally {
      engine.chat.completions.create = original;
    }
  });

  it('a call aborted (timed out) while queued never runs, and the queue keeps going', async () => {
    const model = await loadModel('fake-model', () => {});
    const original = engine.chat.completions.create;
    const pending: ((r: unknown) => void)[] = [];
    let live = 0;
    let most = 0;
    engine.chat.completions.create = () => {
      live++;
      most = Math.max(most, live);
      return new Promise((resolve) => { pending.push((r) => { live--; resolve(r as Record<string, unknown>); }); });
    };
    try {
      const a = model.generate('first');
      const c = new AbortController();
      const b = model.generate('second', undefined, c.signal);
      const d = model.generate('third');
      await flush();
      c.abort();
      await expect(b).rejects.toThrow(/abort/);
      await flush();
      // The aborted call left the queue, but the third still waits for the first.
      expect(pending).toHaveLength(1);
      pending[0]!(reply('{"a":1}'));
      expect(await a).toEqual({ a: 1 });
      await flush();
      expect(pending).toHaveLength(2);
      pending[1]!(reply('{"d":4}'));
      expect(await d).toEqual({ d: 4 });
      expect(most).toBe(1);
    } finally {
      engine.chat.completions.create = original;
    }
  });
});

/** Lets pending promise callbacks run. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}
