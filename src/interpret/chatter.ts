// Chatter: a question, a greeting or small talk that names no weapon, no thing with an effect and no effect
// ("what is the weather", "hello how are you today"). It builds the plain default gun, and every word of it is said
// on the NOT BUILT line: never a gun guessed from the words. Pure.

import { ASK, ASK_FLIGHT, THING, withoutNotAsk } from './allow';
import type { ReadSpan } from './readback';

const OPENER = /^\s*(?:what(?:'?s)?|whats|who(?:'?s)?|where(?:'?s)?|when|why|how(?:'?s)?|is|are|am|was|were|do|does|did|can|could|would|will|should|shall|may|hello|hi|hiya|hey|heya|yo|sup|howdy|greetings|good\s+(?:morning|afternoon|evening|night)|thanks|thank\s+you|thx|ok|okay|lol|lmao|yes|yeah|yep|yup|nope|nah|sure|maybe|hmm+|idk|dunno|please|tell\s+me|i\s+(?:am|feel|think|like|love|want\s+to\s+know))\b/i;
/** Words that make a sentence about a gun after all. */
export const GUNNY = /\b(?:guns?|weapons?|pistols?|revolvers?|rifles?|shotguns?|snipers?|smgs?|uzis?|miniguns?|cannons?|launchers?|bazookas?|crossbows?|bows?|blasters?|lasers?|swords?|shoots?|fires?|shooting|firing|throws?|bullets?|ammo|shots?|make\s+it|turn\s+it)\b/i;
const FILLER = /^(?:a|an|the|is|are|am|was|were|do|does|did|you|your|i|me|my|it|its|to|of|in|on|at|for|and|or|but|so|what|whats|who|where|when|why|how|can|could|would|will|should|please)$/i;

/** True when `text` is chatter (see the header). */
export function isChatter(text: string): boolean {
  if (typeof text !== 'string' || !OPENER.test(text) || GUNNY.test(text)) return false;
  const t = withoutNotAsk(text);
  const hits = (res: Iterable<RegExp>, x: string) => [...res].some((re) => new RegExp(re.source, 'i').test(x));
  return !hits(Object.values(ASK), t) && !hits(Object.values(ASK_FLIGHT), t) && !hits(Object.values(THING), text);
}

/** One row a word: filler words as filler, every other word NOT BUILT. */
export function chatterRows(text: string): ReadSpan[] {
  const out: ReadSpan[] = [];
  for (const m of text.matchAll(/[\p{L}\p{N}'’]+/gu)) {
    const w = m[0];
    const filler = FILLER.test(w.replace(/['’]/g, ''));
    out.push({ text: w, start: m.index!, end: m.index! + w.length, status: filler ? 'filler' : 'unknown', became: filler ? '' : `NOT BUILT · ${w.toUpperCase()}` });
  }
  return out;
}

/** A question that is not about a gun ("why are bananas yellow"): a wh-word first, no gun word. */
const WH = /^\s*(?:why|what(?:'?s)?|whats|how(?:'?s)?|who(?:'?s)?|where(?:'?s)?|when|which|is|are|do|does|did)\b/i;

/**
 * The judge: a question is never silently built as a gun. Its leading asking words become one row that says it was a
 * question and which words the gun was taken from ("WHY ARE": "A QUESTION · TOOK BANANAS · YELLOW"). Rows unchanged
 * when it is not such a question or nothing was built.
 */
export function questionRows(text: string, rows: readonly ReadSpan[]): ReadSpan[] {
  if (!WH.test(text) || GUNNY.test(text)) return [...rows];
  const sorted = [...rows].sort((a, b) => a.start - b.start);
  const took = sorted.filter((s) => s.status === 'applied' || s.status === 'guess').map((s) => s.text.trim().toUpperCase()).filter((w) => w !== '');
  if (took.length === 0) return [...rows];
  const lead: ReadSpan[] = [];
  for (const s of sorted) { if (s.status !== 'filler') break; lead.push(s); }
  if (lead.length === 0) return [...rows];
  const start = lead[0]!.start, end = lead[lead.length - 1]!.end;
  const row: ReadSpan = { text: text.slice(start, end), start, end, status: 'applied', became: `A QUESTION · TOOK ${took.slice(0, 3).join(' · ')}`, kind: 'look' };
  return [row, ...sorted.filter((s) => !lead.includes(s))];
}
