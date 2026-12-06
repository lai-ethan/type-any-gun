// The small language model that runs in the player's browser on WebGPU, via
// @mlc-ai/web-llm. The library is imported only when it is needed, so this module
// loads in Node tests and on machines without WebGPU.

import type { ModelRecord } from '@mlc-ai/web-llm';
import type { Recipe } from '../recipe/schema';
import { buildTagMessages } from './prompt';
import { TAG_SCHEMA } from './tags';

export interface GunModel {
  ready: boolean;
  /** The tags as parsed JSON (see TAG_SCHEMA), or the raw text when it does not parse. */
  generate(text: string, previous?: Recipe, signal?: AbortSignal): Promise<unknown>;
  /** Prompt tokens of the last reply, when the engine reports usage; otherwise null. */
  promptTokens?: number | null;
  /** Frees the model's GPU memory; the model is not ready afterwards. */
  unload?(): Promise<void>;
}

/**
 * The model the game downloads in the background (chosen by the reading test, gate round 3).
 * null means matcher only.
 */
export const DEFAULT_MODEL: string | null = 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC';

export function webgpuAvailable(): boolean {
  return typeof navigator !== 'undefined' && Boolean((navigator as { gpu?: unknown }).gpu);
}

const TEMPERATURE = 0.3;
/** A full tag reply is about 60-100 tokens. */
const MAX_TOKENS = 160;
/** The tag prompt is about 900 tokens with its examples; models are still asked for 4k so the list stays the same. */
const MIN_CONTEXT = 4096;
const MAX_SIZE_MB = 2500;
/** Base model licence Apache 2.0 or MIT. */
const PERMISSIVE = /^(qwen|phi|smollm)/i;
/**
 * Excluded although their names start with an allowed family: the Qwen2.5 3B models are
 * under the Qwen Research licence, not Apache 2.0.
 */
const NOT_PERMISSIVE = /^qwen2\.5-(coder-)?3b-/i;

/** Text-only chat models that are permissively licensed, fit the prompt, and are small enough to download. */
export function candidatesFrom(list: readonly ModelRecord[]): { id: string; sizeMB: number | null }[] {
  return list
    .filter((m) => PERMISSIVE.test(m.model_id) && !NOT_PERMISSIVE.test(m.model_id))
    .filter((m) => !m.model_type) // 0 or absent is a chat model; 1 is embedding, 2 is vision
    .filter((m) => (m.overrides?.context_window_size ?? MIN_CONTEXT) >= MIN_CONTEXT)
    .map((m) => ({ id: m.model_id, sizeMB: m.vram_required_MB ?? null }))
    .filter((m) => m.sizeMB === null || m.sizeMB <= MAX_SIZE_MB);
}

/**
 * Candidates from web-llm's prebuilt model list. The size is `vram_required_MB`,
 * the only size the list gives, used as a stand-in for the download size.
 */
export async function listCandidateModels(): Promise<{ id: string; sizeMB: number | null }[]> {
  const { prebuiltAppConfig } = await import('@mlc-ai/web-llm');
  return candidatesFrom(prebuiltAppConfig.model_list);
}

/** Resolves once `turn` settles, or rejects as soon as `signal` aborts (whichever comes first). */
function waitTurn(turn: Promise<void>, signal: AbortSignal | undefined): Promise<void> {
  if (!signal) return turn;
  return new Promise<void>((resolve, reject) => {
    const abort = () => reject(new Error('aborted'));
    signal.addEventListener('abort', abort, { once: true });
    void turn.then(() => { signal.removeEventListener('abort', abort); resolve(); });
  });
}

function parse(content: string): unknown {
  try {
    return JSON.parse(content) as unknown;
  } catch {
    return content;
  }
}

/** Downloads (or loads from the browser cache) and starts `modelId`. Needs WebGPU. */
export async function loadModel(modelId: string, onProgress: (fraction: number, note: string) => void): Promise<GunModel> {
  const webllm = await import('@mlc-ai/web-llm');
  const engine = await webllm.CreateMLCEngine(modelId, {
    initProgressCallback: (report) => onProgress(report.progress, report.text),
  });
  // Qwen3 models think out loud unless told not to; the reply must be the tags alone.
  const noThinking = /^qwen3/i.test(modelId) ? { extra_body: { enable_thinking: false } } : {};
  // One generate at a time on the engine (a run build and a range build can overlap):
  // each call waits for every call before it. It settles only, never rejects.
  let queue: Promise<void> = Promise.resolve();

  const model: GunModel = {
    ready: true,
    promptTokens: null,
    async unload() {
      model.ready = false;
      await engine.unload();
    },
    async generate(text, previous, signal) {
      if (signal?.aborted) throw new Error('aborted');
      const before = queue;
      let done!: () => void;
      const mine = new Promise<void>((resolve) => { done = resolve; });
      // The next call waits for this one and, if this one leaves early, for the ones before it.
      queue = before.then(() => mine);
      const stop = () => { void engine.interruptGenerate(); };
      try {
        // Aborted (timed out) while waiting: it never runs.
        await waitTurn(before, signal);
        if (signal?.aborted) throw new Error('aborted');
        signal?.addEventListener('abort', stop, { once: true });
        const reply = await engine.chat.completions.create({
          messages: buildTagMessages(text, previous),
          temperature: TEMPERATURE,
          max_tokens: MAX_TOKENS,
          response_format: { type: 'json_object', schema: JSON.stringify(TAG_SCHEMA) },
          ...noThinking,
        });
        model.promptTokens = reply.usage?.prompt_tokens ?? null;
        return parse(reply.choices[0]?.message.content ?? '');
      } finally {
        signal?.removeEventListener('abort', stop);
        done();
      }
    },
  };
  return model;
}
