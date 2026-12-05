// The reading test page: runs the 50 gate prompts through candidate in-browser
// models and through the matcher, and shows the readings side by side.
// `reading-test.html?models=<id1>,<id2>` runs those models without any clicks;
// `&confidentAt=<number>` overrides interpret's threshold (0 sends every prompt to the model).
// Progress and results are published on `window.__readingTest` for automation.

import { GATE_PROMPTS, PROMPT_GROUPS, type GatePrompt, type PromptGroup } from '../tests/fixtures/prompts';
import { interpret } from './interpret/index';
import { matchDetailed } from './interpret/matcher';
import { listCandidateModels, loadModel, webgpuAvailable, type GunModel } from './interpret/model';
import { describe } from './recipe/describe';
import type { Recipe } from './recipe/schema';

/** Slow models are measured, not cut off: well above the game's own timeout. */
const MODEL_TIMEOUT_MS = 60000;

/** `coverage` is the matcher's (2 decimals); `modelMs` is null when the model was not asked. */
export interface Row {
  id: number; group: PromptGroup; text: string; via: 'model' | 'matcher'; ms: number; coverage: number; modelMs: number | null;
  description: string; ruleKinds: string[]; emitter: string; name: string;
}
export interface ModelResult {
  model: string; loadMs: number; promptTokens: number | null; rows: Row[]; medianMs: number; error?: string;
}
export interface ReadingTest {
  status: string;
  results: ModelResult[];
  matcher: Row[];
  /** Full recipes, kept apart so `results` stays small: recipes[model or 'matcher'][prompt id]. */
  recipes: Record<string, Record<number, Recipe>>;
  toMarkdown(): string;
}

declare global {
  interface Window { __readingTest: ReadingTest }
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function rowFrom(prompt: GatePrompt, recipe: Recipe, via: Row['via'], ms: number, coverage: number, modelMs: number | null): Row {
  return {
    id: prompt.id, group: prompt.group, text: prompt.text, via, ms: Math.round(ms),
    coverage: Math.round(coverage * 100) / 100, modelMs: modelMs === null ? null : Math.round(modelMs),
    description: recipe.description,
    ruleKinds: recipe.rules.map((r) => `${r.trigger}:${r.effect.kind}`),
    emitter: recipe.emitter.kind,
    name: recipe.look.name,
  };
}

/** Prompts the model was asked about, and its median and slowest time over those. */
export function modelStats(rows: Row[]): { sent: number; medianMs: number; slowestMs: number } {
  const times = rows.flatMap((r) => (r.modelMs === null ? [] : [r.modelMs]));
  return { sent: times.length, medianMs: median(times), slowestMs: times.length ? Math.max(...times) : NaN };
}

/** The `confidentAt` query parameter as a number, or undefined when absent or not a number. */
export function confidentAtFrom(search: string): number | undefined {
  const raw = new URLSearchParams(search).get('confidentAt');
  if (raw === null || raw.trim() === '') return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

const seconds = (ms: number) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : 'n/a');
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');

/** A model row's description, marked with how it was answered. */
function modelCell(row: Row | undefined): string {
  if (!row) return '';
  if (row.modelMs === null) return `(matcher alone) ${row.description}`;
  if (row.via === 'matcher') return `(fell back to matcher after ${seconds(row.modelMs)}) ${row.description}`;
  return `${row.description} (model ${seconds(row.modelMs)})`;
}

/** One model's summary: load, overall median, prompts sent to the model and its times, tokens, answers. */
function summary(r: ModelResult): string {
  const viaModel = r.rows.filter((row) => row.via === 'model').length;
  const m = modelStats(r.rows);
  return `load ${seconds(r.loadMs)}, median ${seconds(r.medianMs)}, sent to model ${m.sent}/${r.rows.length}, `
    + `model median ${seconds(m.medianMs)}, model slowest ${seconds(m.slowestMs)}, prompt tokens ${r.promptTokens ?? 'n/a'}, `
    + `answered by model ${viaModel}/${r.rows.length}`;
}

/** The whole comparison: a summary line per model, then one table per prompt group. */
export function toMarkdown(results: ModelResult[], matcher: Row[]): string {
  const lines: string[] = ['# Reading test results', ''];
  for (const r of results) {
    lines.push(`- **${r.model}**: ${summary(r)}` + (r.error ? `, error: ${cell(r.error)}` : ''));
  }
  const byId = (rows: Row[]) => new Map(rows.map((row) => [row.id, row]));
  const matcherRows = byId(matcher);
  const modelRows = results.map((r) => byId(r.rows));
  for (const group of PROMPT_GROUPS) {
    lines.push('', `## ${group}`, '');
    const head = ['id', 'prompt', 'matcher', ...results.map((r) => cell(r.model))];
    lines.push(`| ${head.join(' | ')} |`, `|${' --- |'.repeat(head.length)}`);
    for (const p of GATE_PROMPTS.filter((q) => q.group === group)) {
      const m = matcherRows.get(p.id);
      const cells = [String(p.id), cell(p.text), cell(m ? `${m.description} (coverage ${m.coverage})` : ''),
        ...modelRows.map((rows) => cell(modelCell(rows.get(p.id))))];
      lines.push(`| ${cells.join(' | ')} |`);
    }
  }
  return lines.join('\n') + '\n';
}

// ── Page ─────────────────────────────────────────────────────────────────────

const state: ReadingTest = {
  status: 'starting',
  results: [],
  matcher: [],
  recipes: {},
  toMarkdown: () => toMarkdown(state.results, state.matcher),
};

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function setStatus(status: string): void {
  state.status = status;
  el('status').textContent = status;
}

function render(): void {
  const table = el<HTMLTableElement>('results');
  const head = ['id', 'group', 'prompt', 'matcher', ...state.results.map((r) => r.model)];
  const matcherRows = new Map(state.matcher.map((row) => [row.id, row]));
  const modelRows = state.results.map((r) => new Map(r.rows.map((row) => [row.id, row])));
  table.replaceChildren();
  const tr = table.createTHead().insertRow();
  for (const h of head) tr.appendChild(document.createElement('th')).textContent = h;
  const body = table.createTBody();
  for (const p of GATE_PROMPTS) {
    const row = body.insertRow();
    row.insertCell().textContent = String(p.id);
    row.insertCell().textContent = p.group;
    row.insertCell().textContent = p.text;
    [matcherRows.get(p.id), ...modelRows.map((m) => m.get(p.id))].forEach((r, column) => {
      const c = row.insertCell();
      if (!r) return;
      c.textContent = r.description;
      const model = r.modelMs === null ? '' : ` · model ${r.modelMs} ms`;
      c.appendChild(document.createElement('small')).textContent = `${r.via} · ${r.ms} ms · coverage ${r.coverage}${model}`;
      // A model column answered by the matcher after asking the model means the model failed on this prompt.
      if (column > 0 && r.via === 'matcher' && r.modelMs !== null) c.className = 'fallback';
    });
  }
  el('summary').textContent = state.results
    .map((r) => `${r.model}: ${summary(r)}${r.error ? `, error: ${r.error}` : ''}`).join('\n');
}

async function runMatcher(): Promise<void> {
  state.recipes.matcher = {};
  state.matcher = [];
  for (const p of GATE_PROMPTS) {
    setStatus(`running matcher ${p.id}/${GATE_PROMPTS.length}`);
    const start = performance.now();
    const { recipe, coverage } = await matchDetailed(p.text);
    recipe.description = describe(recipe);
    state.recipes.matcher[p.id] = recipe;
    state.matcher.push(rowFrom(p, recipe, 'matcher', performance.now() - start, coverage, null));
  }
  render();
}

async function runModel(id: string): Promise<void> {
  const result: ModelResult = { model: id, loadMs: 0, promptTokens: null, rows: [], medianMs: NaN };
  state.results = [...state.results.filter((r) => r.model !== id), result];
  state.recipes[id] = {};
  let model: GunModel | undefined;
  try {
    setStatus(`loading ${id} 0%`);
    const start = performance.now();
    model = await loadModel(id, (fraction) => setStatus(`loading ${id} ${Math.round(fraction * 100)}%`));
    result.loadMs = Math.round(performance.now() - start);
    render();
    const tokens: number[] = [];
    for (const p of GATE_PROMPTS) {
      setStatus(`running ${id} ${p.id}/${GATE_PROMPTS.length}`);
      model.promptTokens = null;
      const out = await interpret(p.text, undefined, { model, timeoutMs: MODEL_TIMEOUT_MS, confidentAt: confidentAtFrom(location.search) });
      if (out.modelMs !== null && typeof model.promptTokens === 'number') tokens.push(model.promptTokens);
      state.recipes[id]![p.id] = out.recipe;
      result.rows.push(rowFrom(p, out.recipe, out.via, out.ms, out.coverage, out.modelMs));
      result.medianMs = median(result.rows.map((r) => r.ms));
      render();
    }
    // Prompt length varies a little with the player's text; the median is representative.
    result.promptTokens = tokens.length ? Math.round(median(tokens)) : null;
  } catch (err) {
    result.error = err instanceof Error ? err.message : String(err);
  } finally {
    try { await model?.unload?.(); } catch { /* the next model still gets its turn */ }
    render();
  }
}

async function runModels(ids: string[]): Promise<void> {
  const button = el<HTMLButtonElement>('run');
  button.disabled = true;
  try {
    for (const id of ids) await runModel(id);
    setStatus('done');
  } catch (err) {
    setStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    button.disabled = !webgpuAvailable();
  }
}

async function fillPicker(): Promise<void> {
  const picker = el<HTMLSelectElement>('picker');
  for (const m of await listCandidateModels()) {
    const option = picker.appendChild(document.createElement('option'));
    option.value = m.id;
    option.textContent = `${m.id} (${m.sizeMB === null ? '? ' : Math.round(m.sizeMB)} MB)`;
  }
}

export async function start(): Promise<void> {
  window.__readingTest = state;
  const gpu = webgpuAvailable();
  if (!gpu) el('nogpu').hidden = false;
  // Run stays off until the matcher column is done, so two runs never overlap.
  el<HTMLButtonElement>('run').disabled = true;
  el('run').addEventListener('click', () => {
    const ids = Array.from(el<HTMLSelectElement>('picker').selectedOptions, (o) => o.value);
    if (ids.length) void runModels(ids);
  });
  el('copy').addEventListener('click', () => { void navigator.clipboard.writeText(state.toMarkdown()); });

  // The picker needs web-llm's model list; the matcher column fills in without it.
  fillPicker().catch((err) => { el('listerror').textContent = `Model list unavailable: ${String(err)}`; });
  try {
    await runMatcher();
  } catch (err) {
    setStatus(`error: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }

  const ids = (new URLSearchParams(location.search).get('models') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  el<HTMLButtonElement>('run').disabled = !gpu;
  if (ids.length === 0) setStatus('done');
  else if (!gpu) setStatus('error: WebGPU is not available in this browser; only the matcher column was filled');
  else await runModels(ids);
}
