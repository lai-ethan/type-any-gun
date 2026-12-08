// Counts said every way a player says them, read as one number before anything else reads the words:
// digits ("13"), words zero to a hundred ("thirteen", "twenty-five", "twenty five"), "a dozen", "a couple of",
// multiplicatives ("single", "double", "triple", "quad", "quintuple", "sextuple" ...) and their misspellings
// ("tripple", "dubble", "quadrupel"), joined by a space or a hyphen ("two-barrel", "3-shot").
//
// canonCounts() rewrites each count the reader would misread into the one form it reads exactly ("5-barrel",
// "5 shot", "13 bees") and says where it did (the same fixes as a misspelling, so every row stays on the words
// as typed). A word said again ("tiny tiny tiny") is read once, intensified ("very tiny"), and its row says how
// many times it was typed. Pure and deterministic.

/** A rewrite, at its place in the typed text (the same shape as matcher.SpellFix). */
export interface CountFix { start: number; end: number; from: string; to: string; note?: string; repeat?: number; look?: string }

const UNITS: Readonly<Record<string, number>> = {
  zero: 0, none: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Readonly<Record<string, number>> = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** Misspelt number words a player types (one letter off, said as they sound). */
const NUMBER_TYPOS: Readonly<Record<string, string>> = {
  thirten: 'thirteen', threeteen: 'thirteen', fourten: 'fourteen', fiveteen: 'fifteen', fiften: 'fifteen', sixten: 'sixteen',
  seventen: 'seventeen', eightteen: 'eighteen', eighten: 'eighteen', nineten: 'nineteen', ninteen: 'nineteen', twleve: 'twelve',
  twelv: 'twelve', elevn: 'eleven', tweny: 'twenty', twenny: 'twenty', thrity: 'thirty', fourty: 'forty', fivety: 'fifty', sevn: 'seven',
  hundered: 'hundred', hundread: 'hundred', dozzen: 'dozen', duzen: 'dozen', cuple: 'couple', coupel: 'couple',
};
/** Multiplicatives ("triple", "quad"), with the misspellings players type. */
const MULTIPLES: Readonly<Record<string, number>> = {
  single: 1, singel: 1, solo: 1, double: 2, dubble: 2, duble: 2, doubel: 2, doble: 2, twin: 2, dual: 2, duel: 2,
  triple: 3, tripple: 3, tripel: 3, trippel: 3, tripple3: 3, treble: 3, trible: 3, tri: 3,
  quad: 4, quadruple: 4, quadrupel: 4, quadrupple: 4, quadra: 4, quadrouple: 4, quadriple: 4, qaud: 4,
  quintuple: 5, quintupel: 5, quintupple: 5, quintiple: 5, quint: 5, penta: 5, pentuple: 5,
  sextuple: 6, sextupel: 6, sextupple: 6, hexa: 6, hextuple: 6, septuple: 7, septupel: 7, hepta: 7,
  octuple: 8, octupel: 8, octa: 8, nonuple: 9, decuple: 10,
};
/** The multiplicatives the reader itself reads before a gun noun ("triple shotgun" is ×3 of its shots). */
const READER_MULTIPLES = new Set(['single', 'double', 'twin', 'dual', 'triple', 'quad', 'quadruple']);
/** Number words the reader itself reads (matcher NUMBER_WORDS): only the others are said as digits. */
const READER_NUMBERS = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'twenty',
  'fifty', 'dozen', 'couple', 'few', 'several']);

/** The number one word says (a digit run, a number word, a multiplicative, a misspelling of one), or undefined. */
export function countWord(w0: string): number | undefined {
  const w = w0.toLowerCase();
  if (/^\d{1,4}$/.test(w)) return Number(w);
  const t = NUMBER_TYPOS[w] ?? w;
  if (t in UNITS) return UNITS[t];
  if (t in TENS) return TENS[t];
  if (t === 'hundred' || t === 'hundreds') return 100;
  // Huge counts are a thousand: the reader caps any count far below that (a start gun ×3, later ×8 at most).
  if (/^(?:thousands?|millions?|billions?|zillions?|gazillions?|bajillions?|kajillions?)$/.test(t)) return 1000;
  if (t === 'dozen') return 12;
  if (t === 'couple') return 2;
  if (w in MULTIPLES) return MULTIPLES[w];
  return undefined;
}

/** A multiplicative word ("triple", "tripple", "quintuple"). */
export function isMultiple(w: string): boolean {
  return Object.hasOwn(MULTIPLES, w.toLowerCase());
}

const WORD = '[A-Za-z]+|\\d{1,4}';
/** One count: "a dozen", "a couple of", "twenty-five", "twenty five", a word or digits. */
const COUNT = `(?:an?\\s+)?(?:(?:${WORD})[\\s-]+(?:${WORD})|${WORD})(?:\\s+of)?`;

/** The number a count phrase says ("a dozen" 12, "twenty-five" 25, "quintuple" 5), or undefined. */
export function countPhrase(p: string): number | undefined {
  const ws = p.toLowerCase().replace(/^an?\s+/, '').replace(/\s+of$/, '').split(/[\s-]+/).filter(Boolean);
  if (ws.length === 1) return countWord(ws[0]!);
  if (ws.length === 2) {
    const [a, b] = ws as [string, string];
    const ta = NUMBER_TYPOS[a] ?? a, tb = NUMBER_TYPOS[b] ?? b;
    if (ta in TENS && tb in UNITS && UNITS[tb]! >= 1 && UNITS[tb]! <= 9) return TENS[ta]! + UNITS[tb]!;
    if (tb === 'hundred' && (ta === 'a' || ta === 'one')) return 100;
    if (/^(?:thousand|million|billion|zillion|gazillion)$/.test(tb) && (ta === 'a' || ta === 'one')) return 1000;
    if (tb === 'dozen' && countWord(ta) !== undefined) return countWord(ta)! * 12;
    // "ten thousand", "five hundred": as many as that (the reader caps it).
    if (/^(?:hundred|thousand|million)s?$/.test(tb) && countWord(ta) !== undefined) return Math.min(1000, countWord(ta)! * (tb.startsWith('hundred') ? 100 : 1000));
  }
  return undefined;
}

const BARREL_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${COUNT})[\\s-]+(barrel(?:l?ed|s)?)(?![\\p{L}\\p{N}])`, 'giu');
const SHOT_NOUNS = 'shots?|rounds?|bullets?|pellets?|projectiles?|bolts?|arrows?|darts?|shells?|missiles?|rockets?|lasers?|orbs?|nails?|blasts?';
const SHOT_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${COUNT})[\\s-]+(${SHOT_NOUNS})(?![\\p{L}\\p{N}])`, 'giu');
/** A count fired in one pull, said any way ("12 bullets per shot", "4 at once", "3 each pull", "2 at a time"). */
const PER_SHOT_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${COUNT}|twice|thrice)(?:[\\s-]+(?:${SHOT_NOUNS}))?\\s+(?:(?:per|each|every|a|an|with\\s+each|on\\s+each|in\\s+(?:one|a|each))\\s+(?:shot|pull|trigger(?:\\s+pull)?|click|press|squeeze|blast|go|fire)|(?:all\\s+)?at\\s+once|at\\s+a\\s+time|simultaneously|in\\s+one\\s+go)(?![\\p{L}\\p{N}])`, 'giu');
/** The pull words at the end of a count fired at once ("per shot", "at a time"). */
const PULL_TAIL = /\s*(?:(?:per|each|every|a|an|with\s+each|on\s+each|in\s+(?:one|a|each))\s+(?:shot|pull|trigger(?:\s+pull)?|click|press|squeeze|blast|go|fire)|(?:all\s+)?at\s+once|at\s+a\s+time|simultaneously|in\s+one\s+go)\s*$/i;
/** A multiplicative the reader does not read, before a gun noun ("quintuple pistol", "tripple shotgun"). */
const GUN_NOUNS = 'pistols?|revolvers?|rifles?|shotguns?|smgs?|snipers?|miniguns?|gatlings?|cannons?|launchers?|blasters?|crossbows?|bows?|guns?|lasers?|uzis?|magnums?|railguns?|carbines?';
const MULTI_GUN_RE = new RegExp(`(?<![\\p{L}\\p{N}])([A-Za-z]+)(?=[\\s-]+(?:[A-Za-z]+\\s+)?(?:${GUN_NOUNS})(?![\\p{L}\\p{N}]))`, 'giu');
/** Any other count word the reader does not know ("thirteen bees", "a dozen cats", "twenty-five rockets"). */
const LOOSE_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${COUNT})(?=\\s+[A-Za-z])`, 'giu');
/** Words said again ("tiny tiny tiny", "big, big"). */
const REPEAT_RE = /(?<![\p{L}\p{N}])([\p{L}]{2,})((?:[\s,]+\1)+)(?![\p{L}\p{N}])/giu;
/** Words a repeat says more strongly ("tiny tiny" is very tiny). */
const INTENSIFIABLE = new Set(('tiny small little mini big huge giant large massive fast quick slow strong powerful loud quiet hot cold '
  + 'heavy light long short bright dark angry sad happy spicy sticky bouncy shiny crazy wild far hard soft sharp deadly evil good bad '
  + 'super mega ultra extra rapid explosive explody fiery icy freezing burning toxic poisonous electric').split(' '));
/** Words whose repeat says nothing more ("very very", "really really"): read once. */
const SAID_ONCE = new Set('very really so super extra the a an and of that it is too much more'.split(' '));

interface Found { start: number; end: number; to: string; note?: string; repeat?: number; look?: string }
const WEAPON_NOUNS = `${GUN_NOUNS}|swords?|hammers?|axes?|daggers?|knives|knife|katanas?|spears?|wands?|staffs?|bazookas?|maces?|clubs?|bats?`;
/** A see-through material before a weapon noun ("glass cannon"). */
const MADE_OF_RE = new RegExp(`(?<![\\p{L}\\p{N}])(glass|crystal)(?=\\s+(?:[a-z]+\\s+){0,4}(?:${WEAPON_NOUNS})(?![\\p{L}\\p{N}])|\\s+(?!(?:that|which|who|and|with|or|but|when|while|if|of|shards?|shatters?|bullets?|shots?|rounds?|balls?|bottles?|jars?)\\b)[a-z]{3,}(?![\\p{L}\\p{N}]))`, 'giu');

/** `text` with every count said the one way the reader reads, and where each rewrite is in `text`. */
export function canonCounts(text: string): { text: string; fixes: CountFix[] } {
  if (typeof text !== 'string' || text === '') return { text, fixes: [] };
  const found: Found[] = [];
  const free = (s: number, e: number) => !found.some((f) => s < f.end && f.start < e);
  const add = (f: Found) => { if (free(f.start, f.end) && text.slice(f.start, f.end) !== f.to) found.push(f); };
  // "quintuple barrel", "thirteen barrels", "two-barrel", "a dozen barrels": "<n>-barrel".
  for (const m of text.matchAll(BARREL_RE)) {
    const n = countPhrase(m[1]!);
    if (n === undefined || n < 1) continue;
    const typed = m[0];
    // "double barrel" is the double-barrel shotgun's own name (and reads as 2 barrels on any other gun).
    // "double barrel" is the double-barrel shotgun's own name (alone, or before "shotgun") and two barrels on a gun;
    // before another thing ("dubble barrel umbrella") it is two barrels of that thing.
    const after = text.slice(m.index! + typed.length);
    const shotgunName = /^\s*(?:shot\s*guns?\b|$|[,.;!?])/i.test(after);
    const gunNext = /^\s+(?:pistols?|revolvers?|rifles?|smgs?|snipers?|cannons?|launchers?|crossbows?|blasters?|guns?|uzis?|miniguns?)\b/i.test(after);
    if (/^double[\s-]+barrel/i.test(typed) && (shotgunName || gunNext)) continue;
    // Digits ("7 barrels") the reader reads as they are (intent.ts).
    const p0 = m[1]!.toLowerCase();
    if (/^\d+$/.test(p0)) continue;
    if (/^(?:dubble|duble|doubel|doble)[\s-]+barrel/i.test(typed) && (shotgunName || gunNext)) {
      const w = /^[a-z]+/i.exec(typed)![0];
      add({ start: m.index!, end: m.index! + w.length, to: 'double' });
      continue;
    }
    const lead = /^an?\s+/i.test(m[1]!) && !/^an?\s+(?:dozen|couple|hundred)/i.test(m[1]!) ? m[1]!.match(/^an?\s+/i)![0].length : 0;
    add({ start: m.index! + lead, end: m.index! + typed.length, to: `${n}-barrel`, note: `${n} barrels` });
  }
  // "a dozen bullets per shot", "fires 4 at once", "3 each pull", "2 at a time": "<n> shot" (that many a pull).
  for (const m of text.matchAll(PER_SHOT_RE)) {
    // The count is somewhere in the words before the pull ("fires 5 bullets per shot", "a dozen bullets per shot").
    const toks = [...m[0].matchAll(/[A-Za-z]+|\d{1,4}/g)];
    let n: number | undefined, at = -1, after = -1;
    for (let k = 0; k < toks.length && n === undefined; k++) {
      const two = toks[k + 1] ? countPhrase(`${toks[k]![0]} ${toks[k + 1]![0]}`) : undefined;
      const one = countPhrase(toks[k]![0]) ?? ({ twice: 2, thrice: 3 } as Record<string, number>)[toks[k]![0].toLowerCase()];
      if (two !== undefined && !/^an?$/i.test(toks[k]![0])) { n = two; at = toks[k]!.index!; after = toks[k + 1]!.index! + toks[k + 1]![0].length; }
      else if (one !== undefined && !/^an?$/i.test(toks[k]![0])) { n = one; at = toks[k]!.index!; after = at + toks[k]![0].length; }
      else if (/^an?$/i.test(toks[k]![0]) && toks[k + 1] && /^(?:dozen|couple|hundred|thousand)$/i.test(toks[k + 1]![0])) { n = countPhrase(`a ${toks[k + 1]![0]}`); at = toks[k]!.index!; after = toks[k + 1]!.index! + toks[k + 1]![0].length; }
    }
    if (n === undefined || n < 2) continue;
    // The words between the count and the pull are what is fired ("nine bees at a time"): kept.
    const between = m[0].slice(after).replace(PULL_TAIL, '').replace(/^\s*of\s+/i, '').trim();
    // Before a revolver "<n> shot" is its cylinder (stats.ts): "<n> shot each" is that many a pull.
    const cyl = /^\s+(?:revolvers?|six[\s-]?shooters?)\b/i.test(text.slice(m.index! + m[0].length));
    // A thing fired ("rockets", "darts", "arrows") stays what is fired: "<n> rockets".
    const noun = between !== '' ? between.toLowerCase() : undefined;
    const thing = noun && !/^(?:shots?|rounds?|bullets?|pellets?|projectiles?|blasts?|shells?|bolts?|times?)$/.test(noun) ? noun : undefined;
    add({ start: m.index! + at, end: m.index! + m[0].length, to: thing ? `${n} ${thing}` : `${n} shot${cyl ? ' each' : ''}`, note: `${n} per shot` });
  }
  // "3-shot", "quintuple shot", "thirteen rounds", "a dozen bullets": "<n> shot".
  for (const m of text.matchAll(SHOT_RE)) {
    const p = m[1]!;
    const n = countPhrase(p);
    if (n === undefined || n < 1) continue;
    const ws = p.toLowerCase().replace(/\s+of$/, '').split(/[\s-]+/);
    const plain = ws.length === 1 && /^\d+$/.test(ws[0]!) && !/-/.test(m[0]);
    if (plain) continue;
    // The reader reads its own number words before a noun ("five shot burst rifle", "two shots").
    if (ws.length === 1 && READER_NUMBERS.has(ws[0]!) && !/-/.test(m[0]) && !/^an?\s/i.test(p)) continue;
    if (ws.length === 1 && READER_MULTIPLES.has(ws[0]!) && !/-/.test(m[0])) continue;
    const lead = /^an?\s+/i.test(p) && !/^an?\s+(?:dozen|couple|hundred|thousand|million|billion|zillion|gazillion)/i.test(p) ? p.match(/^an?\s+/i)![0].length : 0;
    const noun = m[2]!;
    // Only the count is rewritten ("a dozen" darts → "12" darts): the noun keeps its own row.
    if (!/-/.test(m[0]) && /\s$/.test(m[0].slice(0, m[1]!.length + 1))) add({ start: m.index! + lead, end: m.index! + m[1]!.length, to: String(n), note: `${n} ${noun.toLowerCase()}` });
    else add({ start: m.index! + lead, end: m.index! + m[0].length, to: `${n} ${noun.toLowerCase()}`, note: `${n} ${noun.toLowerCase()}` });
  }
  // "quintuple pistol", "tripple shotgun": the multiplicative as the reader's own ("triple") or its shots ("5 shot").
  for (const m of text.matchAll(MULTI_GUN_RE)) {
    const w = m[1]!.toLowerCase();
    if (!isMultiple(w) || READER_MULTIPLES.has(w)) continue;
    const n = MULTIPLES[w]!;
    const canon = n === 2 ? 'double' : n === 3 ? 'triple' : n === 4 ? 'quadruple' : `${n} shot`;
    if (n === 1) continue;
    add({ start: m.index!, end: m.index! + m[1]!.length, to: canon, note: `${n} shots` });
  }
  // A misspelt multiplicative anywhere ("dubble", "tripple") is the word it stands for.
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])([A-Za-z]+)(?![\p{L}\p{N}])/gu)) {
    const w = m[1]!.toLowerCase();
    if (!isMultiple(w) || READER_MULTIPLES.has(w)) continue;
    const n = MULTIPLES[w]!;
    const to = n === 1 ? 'single' : n === 2 ? 'double' : n === 3 ? 'triple' : n === 4 ? 'quadruple' : undefined;
    if (to) add({ start: m.index!, end: m.index! + m[1]!.length, to });
  }
  // "thirteen bees", "a dozen cats", "twenty-five rockets": the count as digits.
  for (const m of text.matchAll(LOOSE_RE)) {
    let p = m[1]!;
    // "a thousand tiny needles": the count is the first word when the two together say no number.
    if (countPhrase(p) === undefined && /\s/.test(p.replace(/^an?\s+/i, '').trim())) {
      const one = /^((?:an?\s+)?\S+)/i.exec(p)![1]!;
      if (countPhrase(one) !== undefined) p = one;
    }
    const ws = p.toLowerCase().replace(/^an?\s+/, '').replace(/\s+of$/, '').split(/[\s-]+/);
    if (ws.every((w) => /^\d+$/.test(w))) continue;
    if (ws.some((w) => isMultiple(w))) continue;
    if (ws.length === 1 && READER_NUMBERS.has(ws[0]!)) continue;
    const n = countPhrase(p);
    if (n === undefined || n < 2) continue;
    const lead = /^an?\s+/i.test(p) && !/^an?\s+(?:dozen|couple|hundred|thousand|million|billion|zillion|gazillion)/i.test(p) ? p.match(/^an?\s+/i)![0].length : 0;
    add({ start: m.index! + lead, end: m.index! + p.length, to: String(n), note: String(n) });
  }
  // "tiny tiny tiny": once, more strongly ("very tiny"), its row saying the count.
  for (const m of text.matchAll(REPEAT_RE)) {
    const w = m[1]!.toLowerCase();
    if (/^\d+$/.test(w)) continue;
    const k = m[0].split(/[\s,]+/).filter(Boolean).length;
    // A word said over and over (a wall of "zorp") is not a word said again for effect: left as typed.
    if (k > 5) continue;
    // A doubled word is often a thing's own name ("yo yo", "pew pew", "bang bang"): only a size or a power doubles.
    if (k === 2 && !INTENSIFIABLE.has(w)) continue;
    const once = SAID_ONCE.has(w);
    add({ start: m.index!, end: m.index! + m[0].length, to: once || !INTENSIFIABLE.has(w) ? m[1]! : `very ${m[1]!}`, ...(once ? {} : { repeat: k }) });
  }
  // "glass cannon", "crystal sword": what the weapon is made of, a look (never shards, never a cost to the holder).
  for (const m of text.matchAll(MADE_OF_RE)) add({ start: m.index!, end: m.index! + m[1]!.length, to: 'translucent', note: 'a glass look', look: m[1]!.toLowerCase() });
  if (found.length === 0) return { text, fixes: [] };
  found.sort((a, b) => a.start - b.start);
  let out = '';
  let at = 0;
  const fixes: CountFix[] = [];
  for (const f of found) {
    out += text.slice(at, f.start) + f.to;
    at = f.end;
    fixes.push({ start: f.start, end: f.end, from: text.slice(f.start, f.end).toLowerCase(), to: f.to, ...(f.note ? { note: f.note } : {}), ...(f.repeat ? { repeat: f.repeat } : {}), ...(f.look ? { look: f.look } : {}) });
  }
  return { text: out + text.slice(at), fixes };
}

/**
 * Fixes made on `canon` (the text canonCounts gave, at its offsets) moved onto the typed text, merged with the
 * count fixes themselves, in typed order.
 */
export function composeFixes<T extends { start: number; end: number }>(counts: readonly CountFix[], later: readonly T[]): (T | CountFix)[] {
  const out: (T | CountFix)[] = [...counts];
  for (const f of later) {
    let d = 0;
    let inside = false;
    for (const c of counts) {
      const cs = c.start + d;
      const ce = cs + c.to.length;
      if (f.start >= ce) { d += c.to.length - (c.end - c.start); continue; }
      if (f.end > cs) inside = true;
      break;
    }
    if (inside) continue;
    out.push({ ...f, start: f.start - d, end: f.end - d });
  }
  return out.sort((a, b) => a.start - b.start);
}
